import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FrmSource, sanitize} from '../src/source.js';
import {FrmError} from '../src/frm.js';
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
