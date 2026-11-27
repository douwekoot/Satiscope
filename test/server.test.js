import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { CompanionServer, STATIC_ENDPOINTS } from '../src/server.js';
import { staticLayers, liveLayers, flattenPath, parseMaybe } from '../src/geometry.js';
import { layersFromObjects } from '../src/save.js';
import { loadFixtures } from './fixtures/load.js';

function get(port, path, host = `127.0.0.1:${port}`) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers: { Host: host } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
    });
    req.on('error', reject);
  });
}

const fakeStatic = {
  getBelts: [{ ID: 'b1', Name: 'Belt', SplineData: [{ x: 0, y: 0 }, { x: 1000, y: 0 }], ItemsPerMinute: 60 }],
  getTrainRails: [{ ID: 'r1', Name: 'Railway', SplineData: JSON.stringify([{ x: 0, y: 0 }, { x: 0, y: 5000 }]) }],
  getCables: [{ ID: 'c1', Name: 'Power Line', location0: { x: 1, y: 2 }, location1: { x: 3000, y: 4 } }],
  getResourceNode: [{ ID: 'n1', Name: 'Iron Ore', Purity: 'Pure', location: { x: 10, y: 20 } }],
};

test('geometry: flattenPath thins close points but keeps the last one', () => {
  const pts = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 300, y: 0 }, { x: 310, y: 0 }];
  assert.deepEqual(flattenPath(pts), [0, 0, 300, 0, 310, 0]);
  assert.equal(parseMaybe('[1]')[0], 1);
  assert.equal(parseMaybe('nope'), undefined);
});

test('geometry: static layers accept array and string SplineData, and location0/1', () => {
  const s = staticLayers(fakeStatic);
  assert.deepEqual(s.belts[0].path, [0, 0, 1000, 0]);
  assert.deepEqual(s.rails[0].path, [0, 0, 0, 5000]);
  assert.deepEqual(s.powerLines[0].path, [1, 2, 3000, 4]);
  assert.equal(s.resourceNodes[0].purity, 'Pure');
  assert.deepEqual(s.pipes, []);
});

test('geometry: live layers from fixtures classify machine states', () => {
  const l = liveLayers(loadFixtures());
  assert.equal(l.factories.length, 40);
  const states = new Set(l.factories.map((f) => f.state));
  for (const s of states) assert.ok(['producing', 'blocked', 'idle', 'paused', 'unpowered', 'off'].includes(s), s);
  assert.ok(l.trains.every((t) => Number.isFinite(t.x) && Number.isFinite(t.y)));
});

test('server: binds to 127.0.0.1, serves pages and APIs, rejects foreign Host', async (t) => {
  const calls = [];
  const srv = new CompanionServer({
    port: 0,
    fetchFn: async (e) => { calls.push(e); return fakeStatic[e] ?? []; },
  });
  const addr = await srv.listen();
  t.after(() => srv.close());
  assert.equal(addr.address, '127.0.0.1');
  srv.port = addr.port; // port 0 -> real port for the Host check

  const page = await get(srv.port, '/');
  assert.equal(page.status, 200);
  assert.match(page.type, /text\/html/);
  assert.equal((await get(srv.port, '/map.js')).status, 200);
  assert.equal((await get(srv.port, '/../package.json')).status, 404);
  const models = JSON.parse((await get(srv.port, '/api/models')).body);
  assert.ok(Array.isArray(models), 'models list (empty until you extract one)');

  assert.equal((await get(srv.port, '/api/status', 'evil.example:80')).status, 403);
  assert.equal((await get(srv.port, '/api/status', `localhost:${srv.port}`)).status, 200);

  const st = JSON.parse((await get(srv.port, '/api/static')).body);
  assert.equal(st.belts.length, 1);
  assert.deepEqual(calls.sort(), [...STATIC_ENDPOINTS].sort());
  await get(srv.port, '/api/static'); // cached: no new FRM calls
  assert.equal(calls.length, STATIC_ENDPOINTS.length);

  srv.addTips([{ text: 'a', severity: 3 }, 'b'], 'rule');
  srv.addTips(['c'], 'ai');
  const tips = JSON.parse((await get(srv.port, '/api/tips?since=1')).body);
  assert.deepEqual(tips.map((x) => [x.text, x.source]), [['b', 'rule'], ['c', 'ai']]);
});

test('server: falls back to the save loader when FRM is down', async () => {
  const srv = new CompanionServer({
    fetchFn: async () => { throw new Error('offline'); },
    loadSave: async () => ({ static: { belts: [] }, live: { factories: [{ id: 'x' }] }, file: 'a.sav', time: 1 }),
  });
  const st = await srv.getStatic();
  assert.deepEqual(st, { belts: [] });
  assert.equal(srv.live.factories.length, 1);
  assert.equal(srv.status().save.file, 'a.sav');
});

test('server: without FRM or save loader, getStatic rejects with a clear message', async () => {
  const srv = new CompanionServer({ fetchFn: async () => { throw new Error('offline'); } });
  await assert.rejects(srv.getStatic(), /no save fallback/);
});

test('save: objects are classified by class path; splines are offset by the actor position', () => {
  const objs = [
    { typePath: '/Game/X/Build_SmelterMk1.Build_SmelterMk1_C', instanceName: 's1', transform: { translation: { x: 100, y: 200, z: 0 } } },
    { typePath: '/Game/X/Build_ConveyorBeltMk3.Build_ConveyorBeltMk3_C', instanceName: 'b1', transform: { translation: { x: 1000, y: 0, z: 0 } },
      properties: { mSplineData: { values: [
        { value: { properties: { Location: { value: { x: 0, y: 0, z: 0 } } } } },
        { value: { properties: { Location: { value: { x: 500, y: 0, z: 0 } } } } },
      ] } } },
    { typePath: '/Game/X/Build_PowerPoleMk1.Build_PowerPoleMk1_C', instanceName: 'p1', transform: { translation: { x: 1, y: 2, z: 0 } } },
    { typePath: '/Game/X/Build_Foundation_8x4.Build_Foundation_8x4_C', instanceName: 'f1', transform: { translation: { x: 1, y: 2, z: 0 } } },
  ];
  const { static: st, live } = layersFromObjects(objs);
  assert.equal(live.factories.length, 1);
  assert.equal(live.factories[0].name, 'Smelter');
  assert.deepEqual(st.belts[0].path, [1000, 0, 1500, 0]);
  assert.equal(st.powerPoles.length, 1);
});

test('save: belt spline points are rotated by the actor quaternion', () => {
  const q90 = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }; // 90 degrees around Z
  const { static: st } = layersFromObjects([{
    typePath: '/X/Build_ConveyorBeltMk1.Build_ConveyorBeltMk1_C', instanceName: 'b',
    transform: { translation: { x: 100, y: 0, z: 0 }, rotation: q90 },
    properties: { mSplineData: { values: [
      { properties: { Location: { value: { x: 0, y: 0, z: 0 } } } },
      { properties: { Location: { value: { x: 1000, y: 0, z: 0 } } } },
    ] } },
  }]);
  assert.deepEqual(st.belts[0].path, [100, 0, 100, 1000]);
});

test('save: power lines come from mWireInstances absolute locations', () => {
  const { static: st } = layersFromObjects([{
    typePath: '/X/Build_PowerLine.Build_PowerLine_C', instanceName: 'w',
    properties: { mWireInstances: { values: [{ properties: { Locations: [{ value: { x: 1, y: 2, z: 0 } }, { value: { x: 3000, y: 4, z: 0 } }] } }] } },
  }]);
  assert.deepEqual(st.powerLines[0].path, [1, 2, 3000, 4]);
});

test('server: serves fonts and stylesheets, refuses paths outside the allow-list', async (t) => {
  const srv = new CompanionServer({ port: 0, fetchFn: async () => { throw new Error('offline'); } });
  const addr = await srv.listen();
  srv.port = addr.port;
  t.after(() => srv.close());
  const font = await get(addr.port, '/fonts/archivo-latin.woff2');
  assert.equal(font.status, 200);
  assert.equal(font.type, 'font/woff2');
  assert.equal((await get(addr.port, '/sheet.css')).type, 'text/css; charset=utf-8');
  for (const p of ['/assets/../src/server.js', '/fonts/x.ttf', '/assets/a.png', '/fonts/sub/x.woff2']) {
    assert.equal((await get(addr.port, p)).status, 404, p);
  }
});

test('analysis: healthOf keeps the sheet compact', async () => {
  const { healthOf } = await import('../src/analysis.js');
  const h = healthOf({
    power: { circuits: [{}], consumedMW: 100.4, capacityMW: 200, maxConsumedMW: 150, anyFuseTripped: false },
    items: Array.from({ length: 9 }, (_, i) => ({ name: `I${i}`, status: 'deficit', netPerMin: -i - 0.04 })),
    trains: { total: 3, moving: 1, derailed: [{ id: 'a' }], stuck: [{ id: 'b' }] },
    storage: { full: [{}, {}] },
  }, { paused: true, world: 'W' });
  assert.deepEqual(h.power, { usedMW: 100, capacityMW: 200, peakMW: 150, fuse: false });
  assert.equal(h.short.length, 6);
  assert.deepEqual(h.trains, { total: 3, moving: 1, derailed: ['a'], stuck: ['b'] });
  assert.equal(h.storageFull, 2);
  assert.equal(h.paused, true);
  assert.equal(h.world, 'W');
  assert.equal(healthOf({ power: { circuits: [] } }).power, null);
});

test('server: an expired layer copy is served at once while a fresh one loads', async () => {
  let n = 0;
  let release;
  const srv = new CompanionServer({
    staticTtlMs: 0,
    fetchFn: async (e) => {
      if (e !== 'getBelts') return [];
      n++;
      if (n > 1) await new Promise((r) => (release = r)); // the refresh hangs until released
      return [{ ID: `b${n}` }];
    },
  });
  const first = await srv.getStatic();
  const stale = await srv.getStatic(); // expired (ttl 0): returned without waiting for the hanging refresh
  assert.equal(stale, first);
  assert.ok(srv.staticLoading, 'refresh started');
  release();
  await srv.staticLoading;
  assert.notEqual(srv.static, first);
  assert.equal(await srv.staticJson(), JSON.stringify(srv.static));
});
