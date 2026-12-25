import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateAlerts, AlertEngine, inQuietHours, hmsToSec, alertOptions, cleanAlertSettings} from '../src/alerts.js';
import {analyze} from '../src/analysis.js';
import {createDemoFetch, demoAlertAt, DEMO_ALERT_STEPS} from '../src/demo.js';
import {Poller} from '../src/poller.js';

const circuit = (o = {}) => ({
    id: 1, circuits: [1, 2], productionMW: 100, consumedMW: 50, fuseTripped: false,
    batteryCapacity: 0, batteryPct: 0, batteryInputMW: 0, batteryOutputMW: 0, batteryEmptySec: 0, ...o,
});
const power = (...circuits) => ({power: {circuits}});
const kinds = (list) => list.map((a) => a.kind);

test('alerts: hmsToSec reads FRM battery times', () => {
    assert.equal(hmsToSec('00:06:30'), 390);
    assert.equal(hmsToSec('12:00:00'), 43200);
    assert.equal(hmsToSec(''), 0);
    assert.equal(hmsToSec('soon'), 0);
});

test('alerts: tripped fuse targets the circuit with its associated circuit ids', () => {
    const [a] = evaluateAlerts(power(circuit({
        fuseTripped: true,
        batteryCapacity: 100,
        batteryOutputMW: 50,
        batteryEmptySec: 60
    })));
    assert.equal(a.kind, 'fuse');
    assert.equal(a.key, 'fuse:1');
    assert.deepEqual(a.target, {
        type: 'circuit',
        id: 1,
        circuits: [1, 2],
        usedMW: 50,
        madeMW: 100,
        batteryPct: 0,
        hasBatteries: true
    });
    assert.equal(evaluateAlerts(power(circuit({fuseTripped: true}))).length, 1, 'no battery alert on a tripped circuit');
});

test('alerts: batteries draining fire only under the time threshold', () => {
    const drain = (sec) => power(circuit({
        batteryCapacity: 100,
        batteryPct: 30,
        batteryOutputMW: 80,
        batteryEmptySec: sec
    }));
    assert.deepEqual(kinds(evaluateAlerts(drain(9 * 60))), ['batteryLow']);
    assert.match(evaluateAlerts(drain(9 * 60))[0].body, /9 min/);
    assert.deepEqual(evaluateAlerts(drain(11 * 60)), []);
    assert.deepEqual(kinds(evaluateAlerts(drain(25 * 60), {batteryMinutes: 30})), ['batteryLow']);
    // Charging, or no batteries on the circuit: nothing.
    assert.deepEqual(evaluateAlerts(power(circuit({
        batteryCapacity: 100,
        batteryInputMW: 80,
        batteryEmptySec: 60
    }))), []);
    assert.deepEqual(evaluateAlerts(power(circuit({batteryOutputMW: 80, batteryEmptySec: 60}))), []);
});

test('alerts: batteries empty only while the circuit uses more than it makes', () => {
    const empty = (consumedMW) => power(circuit({batteryCapacity: 100, batteryPct: 0, consumedMW}));
    assert.deepEqual(kinds(evaluateAlerts(empty(120))), ['batteryEmpty']);
    assert.deepEqual(evaluateAlerts(empty(80)), [], 'empty but the grid holds: no alert');
});

test('alerts: derailed trains and newly full storage; storage is off by default', () => {
    const s = {
        trains: {derailed: [{id: 't1', name: 'Train to Coal'}, {id: 't2', name: 'Iron Express'}]},
        storage: {
            full: [{id: 's1', name: 'Storage Container', newlyFull: true}, {
                id: 's2',
                name: 'Old',
                newlyFull: false
            }]
        },
    };
    const a = evaluateAlerts(s);
    assert.deepEqual(a.map((x) => x.title), ['Train to Coal derailed', 'Train Iron Express derailed']);
    assert.deepEqual(a[0].target, {type: 'trains', id: 't1'});
    const b = evaluateAlerts(s, {storageFull: true});
    assert.deepEqual(b.filter((x) => x.kind === 'storageFull').map((x) => x.target.id), ['s1']);
});

test('alerts: each kind and the master switch can be turned off', () => {
    const s = {...power(circuit({fuseTripped: true})), trains: {derailed: [{id: 't1', name: 'T'}]}};
    assert.deepEqual(kinds(evaluateAlerts(s, {fuse: false})), ['derailed']);
    assert.deepEqual(evaluateAlerts(s, {enabled: false}), []);
    assert.equal(alertOptions(null).remindMin, 30);
});

test('alerts: quiet hours, including ranges past midnight', () => {
    const at = (h, m = 0) => new Date(2026, 0, 1, h, m);
    assert.ok(inQuietHours('23:00-07:00', at(23, 30)));
    assert.ok(inQuietHours('23:00-07:00', at(6, 59)));
    assert.ok(!inQuietHours('23:00-07:00', at(7, 0)));
    assert.ok(inQuietHours('13:00-14:00', at(13, 15)));
    assert.ok(!inQuietHours('13:00-14:00', at(12, 59)));
    assert.ok(!inQuietHours(null, at(1)));
    assert.ok(!inQuietHours('later', at(1)));
});

test('engine: fires once, reminds after remindMin, re-fires only after the problem cleared for clearMin', () => {
    let t = 0;
    const min = 60000;
    const e = new AlertEngine({remindMin: 30, clearMin: 5, quietHours: null}, {now: () => t});
    const bad = power(circuit({fuseTripped: true}));
    const ok = power(circuit());
    assert.equal(e.update(bad).length, 1);
    t = 10 * min;
    assert.equal(e.update(bad).length, 0, 'still tripped, inside the cooldown');
    t = 30 * min;
    const [r] = e.update(bad);
    assert.equal(r.reminder, true, '30 min later: one reminder');
    t = 31 * min;
    assert.equal(e.update(ok).length, 0);
    t = 33 * min;
    assert.equal(e.update(bad).length, 0, 'back within clearMin: the same problem, no new toast');
    t = 34 * min;
    e.update(ok);
    t = 40 * min;
    e.update(ok); // gone for 6 min: fixed
    const [again] = e.update(bad);
    assert.equal(again.reminder, false, 'a new trip after a fix fires again');
});

test('engine: remindMin 0 never repeats', () => {
    let t = 0;
    const e = new AlertEngine({remindMin: 0}, {now: () => t});
    const bad = power(circuit({fuseTripped: true}));
    assert.equal(e.update(bad).length, 1);
    t = 5 * 3600000;
    assert.equal(e.update(bad).length, 0);
});

test('engine: holds while paused and during quiet hours, then fires', () => {
    let t = new Date(2026, 0, 1, 23, 30).getTime();
    const e = new AlertEngine({quietHours: '23:00-07:00'}, {now: () => t});
    const bad = power(circuit({fuseTripped: true}));
    assert.equal(e.update(bad).length, 0, 'quiet');
    t = new Date(2026, 0, 2, 7, 5).getTime();
    assert.equal(e.update(bad, {paused: true}).length, 0, 'paused');
    const [a] = e.update(bad);
    assert.equal(a.reminder, false, 'first toast once quiet hours end');
});

test('demo alerts: the script raises every kind in turn from the recorded data', async () => {
    const step = 1000;
    assert.equal(demoAlertAt(0, 0, step), null);
    assert.equal(demoAlertAt(step, 0, step), DEMO_ALERT_STEPS[0]);
    let t = 0;
    const fetchFn = createDemoFetch({alerts: true, stepMs: step, now: () => t});
    const poller = new Poller({fetchFn, historySize: 10});
    const e = new AlertEngine({storageFull: true, clearMin: 0}, {now: () => t});
    const seen = [];
    for (let i = 0; i < DEMO_ALERT_STEPS.length * 2; i++) {
        t = i * step;
        await poller.pollOnce();
        seen.push(...e.update(analyze(poller.history)).map((a) => a.kind));
    }
    assert.deepEqual(seen, DEMO_ALERT_STEPS);
    // Without the flag the demo stays calm.
    const calm = new Poller({fetchFn: createDemoFetch({stepMs: step, now: () => step})});
    await calm.pollOnce();
    assert.deepEqual(evaluateAlerts(analyze(calm.history), {storageFull: true}), []);
});

test('alerts: settings from the panel are checked', async () => {
    const {cleanAlertSettings} = await import('../src/alerts.js');
    assert.deepEqual(cleanAlertSettings({fuse: false, remindMin: 0, quietHours: ' 22:30 - 6:00 ', other: 1}),
        {fuse: false, remindMin: 0, quietHours: '22:30-6:00'});
    assert.deepEqual(cleanAlertSettings({quietHours: null}), {quietHours: null});
    assert.throws(() => cleanAlertSettings({fuse: 'no'}), /true or false/);
    assert.throws(() => cleanAlertSettings({batteryMinutes: 2.5}), /whole number/);
    assert.throws(() => cleanAlertSettings({remindMin: -1}), /whole number/);
    assert.throws(() => cleanAlertSettings({quietHours: '7pm'}), /23:00-07:00/);
    assert.throws(() => cleanAlertSettings(null), /object/);
});

test('alerts: limits of the battery and quiet hour rules', () => {
    const batteries = (o) => power(circuit({batteryCapacity: 100, batteryPct: 30, batteryOutputMW: 80, ...o}));
    assert.deepEqual(kinds(evaluateAlerts(batteries({batteryEmptySec: 10 * 60}))), ['batteryLow'], 'exactly batteryMinutes counts');
    assert.deepEqual(evaluateAlerts(batteries({batteryEmptySec: 0, batteryOutputMW: 80})), [], 'no time to empty, nothing to say');
    assert.match(evaluateAlerts(batteries({batteryEmptySec: 59}))[0].body, /under a minute/);
    assert.match(evaluateAlerts(batteries({batteryEmptySec: 60}))[0].body, /1 min/);
    assert.deepEqual(evaluateAlerts(batteries({batteryPct: 1, consumedMW: 120})), [], '1% is not empty');
    assert.deepEqual(evaluateAlerts(batteries({batteryPct: 0, consumedMW: 100, batteryEmptySec: 0})), [], 'the grid still covers it');
    const at = (h, m) => new Date(2026, 0, 1, h, m);
    assert.ok(inQuietHours('13:00-14:00', at(13, 0)));
    assert.ok(!inQuietHours('13:00-14:00', at(14, 0)));
    assert.ok(inQuietHours('23:00-07:00', at(23, 0)));
    assert.ok(inQuietHours('09:30-10:15', at(10, 14)));
    assert.ok(!inQuietHours('09:30-10:15', at(10, 15)));
});

test('alerts: settings at the ends of their range, and how many are firing', () => {
    for (const [k, lo, hi] of [['batteryMinutes', 1, 120], ['remindMin', 0, 1440]]) {
        assert.equal(cleanAlertSettings({[k]: lo})[k], lo);
        assert.equal(cleanAlertSettings({[k]: hi})[k], hi);
        assert.throws(() => cleanAlertSettings({[k]: lo - 1}), new RegExp(k));
        assert.throws(() => cleanAlertSettings({[k]: hi + 1}), new RegExp(k));
    }
    const e = new AlertEngine({quietHours: '00:00-23:59'}, {now: () => new Date(2026, 0, 1, 12).getTime()});
    e.update(power(circuit({fuseTripped: true})));
    assert.equal(e.firing, 0, 'held by quiet hours: not raised yet');
    e.setOptions({quietHours: null});
    e.update(power(circuit({fuseTripped: true})));
    assert.equal(e.firing, 1);
});
