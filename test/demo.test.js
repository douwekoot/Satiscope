import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoFetch, demoPower, demoStatic, DEMO_WORLD, seedDemoHistory} from '../src/demo.js';
import {checkAnswer} from '../src/contract.js';
import {HistoryStore} from '../src/history.js';
import {loadFixtures} from './fixtures/load.js';
import {Poller, FAST_ENDPOINTS} from '../src/poller.js';
import {CompanionServer, STATIC_ENDPOINTS} from '../src/server.js';
import {staticLayers} from '../src/geometry.js';

test('demo: answers every polled and static endpoint, with fresh copies', async () => {
    const fetchFn = createDemoFetch();
    for (const e of [...FAST_ENDPOINTS, ...STATIC_ENDPOINTS]) assert.ok(await fetchFn(e) !== undefined, e);
    const a = await fetchFn('getFactory');
    a[0].Name = 'changed';
    assert.notEqual((await fetchFn('getFactory'))[0].Name, 'changed');
    assert.equal((await fetchFn('getSessionInfo')).SessionName, DEMO_WORLD);
});

test('demo main menu: FRM is offline while the game process is running', async () => {
    const fetchFn = createDemoFetch({menu: true});
    const srv = new CompanionServer({fetchFn});
    srv.setGameRunning(true);
    const poller = new Poller({fetchFn, endpoints: ['getSessionInfo']});
    poller.on('offline', () => srv.setOnline(false));
    await poller.pollOnce();
    assert.equal(srv.status().online, false);
    assert.equal(srv.status().game.running, true);
});

test('demo: static layers have belts, rails and power lines', () => {
    const s = staticLayers(demoStatic());
    assert.ok(s.belts.length > 0);
    assert.ok(s.rails.length > 0);
    assert.ok(s.powerLines.length > 0);
});

test('demo: a poll cycle feeds the server live layers and areas', async () => {
    const fetchFn = createDemoFetch();
    const poller = new Poller({fetchFn});
    const srv = new CompanionServer({fetchFn});
    poller.on('snapshot', (snap) => srv.updateSnapshot(snap, ''));
    await poller.pollOnce();
    assert.deepEqual(poller.latest.errors, {});
    assert.equal(srv.live.factories.length, 40);
    assert.ok(srv.live.areas.length > 0);
    assert.ok((await srv.getStatic()).belts.length > 0);
});

test('demo: demoPower derives grid figures from fixtures and matches seeded history', async () => {
    const fx = loadFixtures();
    const grid = demoPower(fx);
    assert.deepEqual(checkAnswer('getPower', grid), []);
    assert.equal(grid.length, fx.getPower.length);
    const [c] = grid;
    const expectedCap = Math.round(fx.getGenerators
        .filter((g) => Number.isFinite(g.PowerInfo?.CircuitGroupID) && g.PowerInfo.CircuitGroupID >= 0)
        .reduce((n, g) => n + (g.ProductionCapacity || 0), 0) * 100) / 100;
    const expectedUsed = Math.round(fx.getFactory.reduce((n, f) => n + (f.PowerInfo?.PowerConsumed || 0), 0) * 100) / 100;
    const expectedMax = Math.round(fx.getFactory.reduce((n, f) => n + (f.PowerInfo?.MaxPowerConsumed || 0), 0) * 100) / 100;
    assert.equal(c.PowerProduction, c.PowerCapacity);
    assert.equal(c.PowerCapacity, expectedCap);
    assert.equal(c.PowerConsumed, expectedUsed);
    assert.equal(c.PowerMaxConsumed, expectedMax);
    assert.deepEqual(await createDemoFetch()('getPower'), grid);

    // Unwired or null-circuit generators do not count toward capacity.
    const [custom] = demoPower({
        getPower: [{CircuitGroupID: 0, FuseTriggered: false}],
        getGenerators: [
            {ProductionCapacity: 75, PowerInfo: {CircuitGroupID: 0}},
            {ProductionCapacity: 20, PowerInfo: {CircuitGroupID: -1}},
            {ProductionCapacity: 30, PowerInfo: {CircuitGroupID: null}},
            {ProductionCapacity: 40},
        ],
        getFactory: [{PowerInfo: {PowerConsumed: 12.345, MaxPowerConsumed: 30}}],
    });
    assert.equal(custom.PowerProduction, 75);
    assert.equal(custom.PowerCapacity, 75);
    assert.equal(custom.PowerConsumed, 12.35);
    assert.equal(custom.PowerMaxConsumed, 30);

    // Seeded history ends on the same figures.
    const now = Date.UTC(2027, 0, 1, 12, 0, 0);
    const store = new HistoryStore({now: () => now});
    try {
        seedDemoHistory(store, {days: 1, now, fx});
        const q = store.query({from: now - 60000, to: now, stepSeconds: 60});
        assert.equal(q.series.powerCapacityMW.at(-1), Math.round(c.PowerCapacity));
        assert.equal(q.series.powerUsedMW.at(-1), c.PowerConsumed);
        assert.equal(q.series.powerMaxMW.at(-1), c.PowerMaxConsumed);
    } finally {
        store.close();
    }
});
