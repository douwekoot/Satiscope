import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FrmSource, fromFrm, sanitize} from '../src/source.js';
import {networkInterfaces} from 'node:os';
import {FrmError, fetchEndpoint} from '../src/frm.js';
import {blameEndpoint, tryProcess} from '../src/blame.js';
import {startCore} from '../src/core.js';
import {loadFixtures} from './fixtures/load.js';

test('source: sanitize keeps lists of objects, wraps one object, refuses the rest', () => {
    assert.deepEqual(sanitize('getPower', [{a: 1}]), [{a: 1}]);
    assert.deepEqual(sanitize('getPower', [{a: 1}, null, 3, 'x', [1]]), [{a: 1}]);
    assert.deepEqual(sanitize('getSessionInfo', {SessionName: 'W'}), [{SessionName: 'W'}]);
    for (const bad of [null, 'oops', 5, {error: 'not ready'}]) {
        assert.throws(() => sanitize('getPower', bad), (e) => e instanceof FrmError && e.kind === 'shape');
    }
});

test('source: tracks health per endpoint, quarantines and releases', async () => {
    let t = 1000;
    const answers = {getPower: [{x: 1}], getTrains: 'garbage'};
    const src = new FrmSource({
        now: () => t,
        quarantineMs: 5000,
        fetchFn: async (e) => {
            if (e === 'getFactory') throw new FrmError('getFactory: HTTP 500', {endpoint: e, kind: 'http'});
            if (e === 'offline') throw new FrmError('refused', {endpoint: e, kind: 'offline'});
            return answers[e];
        },
    });
    assert.deepEqual(await src.fetch('getPower'), [{x: 1}]);
    await assert.rejects(src.fetch('getTrains'), {kind: 'shape'});
    await assert.rejects(src.fetch('getFactory'), {kind: 'http'});
    await assert.rejects(src.fetch('offline'), {kind: 'offline'});
    assert.deepEqual(src.info().map((s) => [s.endpoint, s.kind]), [['getFactory', 'http'], ['getTrains', 'shape']]);

    src.quarantine('getPower', 'its data broke processing');
    await assert.rejects(src.fetch('getPower'), {kind: 'quarantined'});
    assert.ok(src.isQuarantined('getPower'));
    t += 5001; // quarantine over: asked again
    assert.deepEqual(await src.fetch('getPower'), [{x: 1}]);
    assert.ok(!src.info().some((s) => s.endpoint === 'getPower'));

    src.quarantine('getPower', 'again');
    src.releaseAll();
    assert.deepEqual(await src.fetch('getPower'), [{x: 1}]);
});

test('blame: names the endpoint whose data breaks processing', () => {
    const data = loadFixtures();
    assert.equal(tryProcess(data), null);
    assert.equal(blameEndpoint(data), null);
    // A circuit entry without the fields analysis reads.
    const bad = {...data, getPower: [null]};
    const found = blameEndpoint(bad);
    assert.equal(found.endpoint, 'getPower');
    assert.ok(found.error instanceof Error);
});

test('core: an endpoint whose data breaks processing is skipped; the rest keeps working', async (t) => {
    const fx = loadFixtures();
    let breakPower = true;
    // Bypasses sanitize's null filter on purpose: an object FRM might send that analysis cannot read.
    const poison = [{CircuitGroupID: 1, get PowerConsumed() { throw new Error('boom'); }}];
    const lines = [];
    const core = await startCore({
        // demo: in-memory history and no real save backups (a test must never touch USER_DIR)
        host: 'http://127.0.0.1:1', intervalS: 60, serve: false, demo: true, alerts: {}, log: (l) => lines.push(l),
        fetchFn: async (e) => (e === 'getPower' && breakPower ? poison : fx[e] ?? []),
    });
    t.after(() => core.stop());
    // The first poll throws in processing, so the poller reports it as process-error (core then reprocesses it).
    const [, snap] = await new Promise((r) => core.poller.once('process-error', (...a) => r(a)));
    await new Promise((r) => setImmediate(r));
    assert.ok(!('getPower' in snap.data), 'the poll was processed without getPower');
    assert.ok(core.source.isQuarantined('getPower'));
    assert.ok(lines.some((l) => /getPower sent data the companion cannot use/.test(l)), lines.join('\n'));
    assert.ok(core.poller.running, 'polling goes on');
    breakPower = false;
});

test('source: requests run one at a time, a failure does not block the next', async () => {
    let active = 0, peak = 0;
    const order = [];
    const fetchFn = async (e) => {
        active++; peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 10));
        active--; order.push(e);
        if (e === 'bad') throw new FrmError('bad: down', {endpoint: e, kind: 'http'});
        return [{e}];
    };
    const source = new FrmSource({host: 'x', fetchFn});
    const res = await Promise.allSettled(['a', 'bad', 'c', 'd'].map((e) => source.fetch(e)));
    assert.equal(peak, 1);
    assert.deepEqual(order, ['a', 'bad', 'c', 'd']);
    assert.deepEqual(res.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
});

test('frm: requests to one FRM never overlap, whatever address is used, and a failure frees the queue', async (t) => {
    let active = 0, peak = 0;
    t.mock.method(globalThis, 'fetch', async (url) => {
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        if (url.endsWith('getPower')) throw new TypeError('fetch failed');
        return Response.json([{SessionName: 'S'}]);
    });
    const own = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address ?? '127.0.0.2';
    const source = new FrmSource({host: 'http://127.0.0.1:18081'});
    const res = await Promise.allSettled([
        source.fetch('getPower'), source.fetch('getFactory'),
        new FrmSource({host: 'http://localhost:18081'}).fetch('getFactory'),
        fetchEndpoint('getPower', {host: 'http://[::1]:18081'}),
        fetchEndpoint('getSessionInfo', {host: `http://${own}:18081`, timeoutMs: 2500}),
    ]);
    assert.equal(peak, 1);
    assert.deepEqual(res.map((r) => r.status), ['rejected', 'fulfilled', 'fulfilled', 'rejected', 'fulfilled']);
    // Another PC's FRM is not held up.
    await Promise.all([source.fetch('getFactory'), fetchEndpoint('getFactory', {host: 'http://10.255.0.9:18081'})]);
    assert.equal(peak, 2);
});

test('blame: names a vehicle endpoint whose data breaks processing; an empty inventory slot breaks nothing', () => {
    const data = loadFixtures();
    data.getVehicles[0].Inventory = [null];
    data.getVehicles[0].FuelInventory = [null];
    data.getDroneStation[0].InputInventory = [null];
    assert.equal(tryProcess(data), null);
    const bad = {...data, getTruckStation: [{ID: 'x', Name: 'T', location: {get x() { throw new Error('boom'); }}}]};
    assert.equal(blameEndpoint(bad).endpoint, 'getTruckStation');
});

test('core: another world loaded through the main menu starts alerts and trends over; trends reach the train tip', async (t) => {
    let world = 'A';
    const core = await startCore({
        host: 'http://127.0.0.1:1', intervalS: 10, serve: false, demo: true, alerts: {},
        fetchFn: async (e) => {
            if (!world) throw new FrmError('refused', {endpoint: e, kind: 'offline'});
            if (e === 'getSessionInfo') return {SessionName: world};
            return e === 'getPower' ? [{CircuitGroupID: 1, PowerConsumed: 1, PowerCapacity: 2, FuseTriggered: true}] : [];
        },
    });
    t.after(() => core.stop());
    if (!core.poller.latest) await new Promise((r) => core.poller.once('snapshot', r));
    assert.ok(core.poller.historySize >= 12, 'a stuck train needs 12 polls in a row');
    let resets = 0;
    const reset = core.alerts.reset.bind(core.alerts);
    core.alerts.reset = () => (resets++, reset());
    world = null;
    await core.poller.pollOnce();
    world = 'A';
    await core.poller.pollOnce();
    assert.equal(resets, 0, 'the same world again');
    world = null;
    await core.poller.pollOnce();
    world = 'B';
    await core.poller.pollOnce();
    assert.equal(resets, 1);
    assert.equal(core.poller.history.length, 1);
});

test('source: an FRM error object is refused, data with an error field is not, and quarantine ends on time', async () => {
    assert.throws(() => sanitize('getX', {error: 'nope', code: 1}), /FRM error \(nope\)/);
    assert.deepEqual(sanitize('getX', {error: 'none', a: 1, b: 2}), [{error: 'none', a: 1, b: 2}]);
    assert.throws(() => sanitize('getX', null), /got null/);
    assert.throws(() => sanitize('getX', 'text'), /got string/);
    let t = 1000;
    const source = new FrmSource({fetchFn: async () => [], quarantineMs: 500, now: () => t});
    source.quarantine('getX', 'broke it');
    t = 1499;
    await assert.rejects(source.fetch('getX'), /skipped \(broke it\)/);
    assert.throws(() => source.accept('getX', []), /skipped \(broke it\)/);
    assert.equal(source.isQuarantined('getX'), true);
    assert.deepEqual(source.info().map((i) => [i.endpoint, i.kind, i.until]), [['getX', 'quarantined', 1500]]);
    t = 1500;
    assert.equal(source.isQuarantined('getX'), false);
    assert.deepEqual(await source.fetch('getX'), []);
    assert.deepEqual(source.info(), []);
});

test('source: FRM\'s sink fraction becomes 0-100', async () => {
    const source = new FrmSource({fetchFn: async () => [{Percent: 0.996}], tidy: fromFrm});
    assert.equal((await source.fetch('getResourceSink'))[0].Percent, 99.6);
    assert.equal(source.accept('getResourceSink', [{Percent: 0.5}])[0].Percent, 50);
    assert.equal((await source.fetch('getPower'))[0].Percent, 0.996);
});
