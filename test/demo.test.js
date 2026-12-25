import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoFetch, demoStatic, DEMO_WORLD} from '../src/demo.js';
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
