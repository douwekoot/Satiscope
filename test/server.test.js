import {existsSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {CompanionServer, STATIC_ENDPOINTS} from '../src/server.js';
import {staticLayers, liveLayers, flattenPath, parseMaybe} from '../src/geometry.js';
import {layersFromObjects} from '../src/save.js';
import {loadFixtures} from './fixtures/load.js';
import {RecipeBook} from '../src/recipes.js';

function get(port, path, host = `127.0.0.1:${port}`) {
    return new Promise((resolve, reject) => {
        const req = http.get({host: '127.0.0.1', port, path, headers: {Host: host}}, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => resolve({status: res.statusCode, type: res.headers['content-type'], body}));
        });
        req.on('error', reject);
    });
}

const fakeStatic = {
    getBelts: [{ID: 'b1', Name: 'Belt', SplineData: [{x: 0, y: 0}, {x: 1000, y: 0}], ItemsPerMinute: 60}],
    getTrainRails: [{ID: 'r1', Name: 'Railway', SplineData: JSON.stringify([{x: 0, y: 0}, {x: 0, y: 5000}])}],
    getCables: [{ID: 'c1', Name: 'Power Line', location0: {x: 1, y: 2}, location1: {x: 3000, y: 4}}],
    getResourceNode: [{ID: 'n1', Name: 'Iron Ore', Purity: 'Pure', location: {x: 10, y: 20}}],
};

test('geometry: flattenPath thins close points but keeps the last one', () => {
    const pts = [{x: 0, y: 0}, {x: 50, y: 0}, {x: 300, y: 0}, {x: 310, y: 0}];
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

test('geometry: collectibles from power slugs, artifacts and drop pods', () => {
    const at = {x: 100, y: 200, z: 300};
    const s = staticLayers({
        getPowerSlug: [
            {ID: 's1', Name: 'Blue Power Slug', ClassName: 'BP_Crystal_C', location: at},
            {ID: 's2', Name: 'Yellow Power Slug', ClassName: 'BP_Crystal_mk2_C', location: at},
            {ID: 's3', Name: '', ClassName: 'BP_Crystal_mk3_C', location: at},
        ],
        getArtifacts: [
            {ID: 'a1', Name: 'Mercer Sphere', ClassName: 'BP_WAT2_C', location: at},
            {ID: 'a2', Name: 'Somersloop', ClassName: 'BP_WAT1_C', location: at},
            {ID: 'a3', Name: 'Something else', ClassName: 'BP_Other_C', location: at},
        ],
        getDropPod: [{ID: 'p1', location: at, Opened: true, Looted: false, RequiredItem: {Name: 'Modular Frame', Amount: 5}, RequiredPower: 0}],
    });
    assert.deepEqual(s.collectibles.map((c) => c.kind), ['slugBlue', 'slugYellow', 'slugPurple', 'mercer', 'somersloop', 'dropPod']);
    const pod = s.collectibles.at(-1);
    assert.equal(pod.opened, true);
    assert.equal(pod.looted, false);
    assert.deepEqual(pod.need, {item: 'Modular Frame', amount: 5});
    assert.equal(pod.powerMw, undefined);
    assert.equal(pod.z, 300);
    assert.deepEqual(staticLayers({}).collectibles, []);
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
        fetchFn: async (e) => {
            calls.push(e);
            return fakeStatic[e] ?? [];
        },
    });
    const addr = await srv.listen();
    t.after(() => srv.close());
    assert.equal(addr.address, '127.0.0.1');
    srv.port = addr.port; // port 0 -> real port for the Host check

    assert.equal((await get(srv.port, '/../package.json')).status, 404);

    assert.equal((await get(srv.port, '/api/status', 'evil.example:80')).status, 403);
    assert.equal((await get(srv.port, '/api/status', `localhost:${srv.port}`)).status, 200);
    const status = JSON.parse((await get(srv.port, '/api/status')).body);
    assert.equal(status.mode, 'live'); // the app refuses a companion of the wrong kind
    assert.match(status.version, /^[0-9]+.[0-9]+.[0-9]+/);

    const st = JSON.parse((await get(srv.port, '/api/static')).body);
    assert.equal(st.belts.length, 1);
    assert.deepEqual(calls.sort(), [...STATIC_ENDPOINTS].sort());
    await get(srv.port, '/api/static'); // cached: no new FRM calls
    assert.equal(calls.length, STATIC_ENDPOINTS.length);

    srv.addTips([{text: 'a', severity: 3}, 'b']);
    srv.addTips(['c']);
    const tips = JSON.parse((await get(srv.port, '/api/tips?since=1')).body);
    assert.deepEqual(tips.map((x) => x.text), ['b', 'c']);
});

test('server: falls back to the save loader when FRM is down, and shows the save as the factory', async () => {
    const recipes = new RecipeBook();
    recipes.recipes.set('Recipe_IngotIron_C', {name: 'Iron Ingot', out: [['Desc_IronIngot_C', 30]], in: [['Desc_OreIron_C', 30]]});
    recipes.items.set('Desc_IronIngot_C', {name: 'Iron Ingot', fluid: false, stack: 100});
    recipes.items.set('Desc_OreIron_C', {name: 'Iron Ore', fluid: false, stack: 100});
    const smelter = {
        id: 'Build_SmelterMk1_C_1', cls: 'Build_SmelterMk1_C', kind: 'factory', x: 0, y: 0, z: 0,
        recipe: 'Recipe_IngotIron_C', clock: 0.5, productivity: 0.5, paused: false, input: [], output: [{item: 'Desc_IronIngot_C', n: 100}],
    };
    const srv = new CompanionServer({
        recipes,
        fetchFn: async () => {
            throw new Error('offline');
        },
        loadSave: async () => ({
            static: {belts: []}, live: {}, file: 'a.sav', time: 1, header: {sessionName: 'Test world'},
            facts: {machines: [smelter], storage: [{id: 'S1', cls: 'Build_StorageContainerMk1_C', x: 0, y: 0, z: 0, stacks: [{item: 'Desc_OreIron_C', n: 100}, {item: null, n: 0}]}], switches: [], elevators: [], stations: []},
        }),
    });
    const st = await srv.getStatic();
    assert.deepEqual(st, {belts: []});
    assert.equal(srv.live.factories.length, 1);
    assert.equal(srv.live.factories[0].recipe, 'Iron Ingot');
    assert.equal(srv.live.factories[0].speed, 50);
    assert.deepEqual(srv.live.storage[0].contents, ['Iron Ore 100']);
    assert.deepEqual(srv.health.items, [{name: 'Iron Ingot', made: 7.5, used: 0}, {name: 'Iron Ore', made: 0, used: 7.5}].sort((x, y) => (x.made - x.used) - (y.made - y.used)));
    assert.equal(srv.health.power, null);
    assert.equal(srv.live.doctor, undefined);
    const save = srv.status().save;
    assert.equal(save.file, 'a.sav');
    assert.equal(save.world, 'Test world');
});

test('server: without FRM or save loader, getStatic rejects with a clear message', async () => {
    const srv = new CompanionServer({
        fetchFn: async () => {
            throw new Error('offline');
        }
    });
    await assert.rejects(srv.getStatic(), /no save fallback/);
});

test('save: objects are classified by class path; splines are offset by the actor position', () => {
    const objs = [
        {
            typePath: '/Game/X/Build_SmelterMk1.Build_SmelterMk1_C',
            instanceName: 's1',
            transform: {translation: {x: 100, y: 200, z: 0}}
        },
        {
            typePath: '/Game/X/Build_ConveyorBeltMk3.Build_ConveyorBeltMk3_C',
            instanceName: 'b1',
            transform: {translation: {x: 1000, y: 0, z: 0}},
            properties: {
                mSplineData: {
                    values: [
                        {value: {properties: {Location: {value: {x: 0, y: 0, z: 0}}}}},
                        {value: {properties: {Location: {value: {x: 500, y: 0, z: 0}}}}},
                    ]
                }
            }
        },
        {
            typePath: '/Game/X/Build_PowerPoleMk1.Build_PowerPoleMk1_C',
            instanceName: 'p1',
            transform: {translation: {x: 1, y: 2, z: 0}}
        },
        {
            typePath: '/Game/X/Build_Foundation_8x4.Build_Foundation_8x4_C',
            instanceName: 'f1',
            transform: {translation: {x: 1, y: 2, z: 0}}
        },
    ];
    const {static: st, live} = layersFromObjects(objs);
    assert.equal(live.factories.length, 1);
    assert.equal(live.factories[0].name, 'Smelter');
    assert.deepEqual(st.belts[0].path, [1000, 0, 1500, 0]);
    assert.equal(st.powerPoles.length, 1);
});

test('save: belt spline points are rotated by the actor quaternion', () => {
    const q90 = {x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2}; // 90 degrees around Z
    const {static: st} = layersFromObjects([{
        typePath: '/X/Build_ConveyorBeltMk1.Build_ConveyorBeltMk1_C', instanceName: 'b',
        transform: {translation: {x: 100, y: 0, z: 0}, rotation: q90},
        properties: {
            mSplineData: {
                values: [
                    {properties: {Location: {value: {x: 0, y: 0, z: 0}}}},
                    {properties: {Location: {value: {x: 1000, y: 0, z: 0}}}},
                ]
            }
        },
    }]);
    assert.deepEqual(st.belts[0].path, [100, 0, 100, 1000]);
});

test('save: power lines come from mWireInstances absolute locations', () => {
    const {static: st} = layersFromObjects([{
        typePath: '/X/Build_PowerLine.Build_PowerLine_C', instanceName: 'w',
        properties: {
            mWireInstances: {
                values: [{
                    properties: {
                        Locations: [{value: {x: 1, y: 2, z: 0}}, {
                            value: {
                                x: 3000,
                                y: 4,
                                z: 0
                            }
                        }]
                    }
                }]
            }
        },
    }]);
    assert.deepEqual(st.powerLines[0].path, [1, 2, 3000, 4]);
});

test('server: serves page files, refuses paths outside the allow-list', async (t) => {
    const srv = new CompanionServer({
        port: 0, fetchFn: async () => {
            throw new Error('offline');
        }
    });
    const addr = await srv.listen();
    srv.port = addr.port;
    t.after(() => srv.close());
    assert.equal((await get(addr.port, '/ink.js')).type, 'text/javascript; charset=utf-8');
    assert.equal((await get(addr.port, '/plugin-sdk.css')).type, 'text/css; charset=utf-8');
    for (const p of ['/tips', '/model', '/assets/../src/server.js', '/fonts/x.ttf', '/assets/a.png', '/fonts/sub/x.woff2']) {
        assert.equal((await get(addr.port, p)).status, 404, p);
    }
});

test('analysis: healthOf keeps the sheet compact', async () => {
    const {healthOf} = await import('../src/analysis.js');
    const h = healthOf({
        power: {circuits: [{}], consumedMW: 100.4, capacityMW: 200, productionMW: 175.2, maxConsumedMW: 150, anyFuseTripped: false},
        items: Array.from({length: 9}, (_, i) => ({name: `I${i}`, status: 'deficit', netPerMin: -i - 0.04})),
        trains: {total: 3, moving: 1, derailed: [{id: 'a'}], stuck: [{id: 'b'}]},
        storage: {full: [{}, {}]},
    }, {paused: true, world: 'W'});
    assert.deepEqual(h.power, {usedMW: 100, capacityMW: 200, productionMW: 175, peakMW: 150, fuse: false, circuits: []});
    const f = healthOf({
        power: {
            circuits: [
                {id: 3, fuseTripped: true, batteryCapacity: 0, circuits: [3, 4]},
                {
                    id: 5,
                    fuseTripped: false,
                    batteryCapacity: 400,
                    batteryPct: 17.6,
                    batteryOutputMW: 240,
                    batteryInputMW: 0,
                    batteryEmptySec: 360,
                    consumedMW: 10,
                    productionMW: 5,
                    circuits: []
                },
                {id: 6, fuseTripped: false, batteryCapacity: 0},
            ]
        }
    });
    assert.deepEqual(f.power.circuits, [
        {id: 3, fuse: true, batteryPct: null, draining: false, minutesLeft: null, short: false, circuits: [3, 4]},
        {id: 5, fuse: false, batteryPct: 18, draining: true, minutesLeft: 6, short: true, circuits: [5]},
    ]);
    assert.equal(h.short.length, 6);
    assert.deepEqual(h.trains, {total: 3, moving: 1, derailed: ['a'], stuck: ['b']});
    assert.equal(h.storageFull, 2);
    assert.equal(h.paused, true);
    assert.equal(h.world, 'W');
    assert.equal(healthOf({power: {circuits: []}}).power, null);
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
            return [{ID: `b${n}`}];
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

test('server: alerts reach /api/alerts and SSE clients that ask for them only', async (t) => {
    const srv = new CompanionServer({port: 0});
    const {port} = await srv.listen();
    srv.port = port;
    t.after(() => srv.close());
    const events = await new Promise((resolve, reject) => {
        const req = http.get({
            host: '127.0.0.1',
            port,
            path: '/api/events?only=alerts',
            headers: {Host: `127.0.0.1:${port}`}
        }, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (c) => {
                body += c;
                if (body.includes('event: alerts')) {
                    req.destroy();
                    resolve(body);
                }
            });
            // The stream is open: send tips (filtered out) and an alert batch.
            setTimeout(() => {
                srv.addTips(['a tip']);
                srv.addAlerts([{key: 'fuse:1', kind: 'fuse', title: 'Fuse tripped on circuit 1'}]);
            }, 50);
        });
        req.on('error', reject);
    });
    assert.doesNotMatch(events, /event: (status|tips|live)/);
    assert.match(events, /Fuse tripped on circuit 1/);
    const list = JSON.parse((await get(port, '/api/alerts')).body);
    assert.equal(list[0].key, 'fuse:1');
});

test('server: settings panel changes alert options; only same-origin JSON posts, saved to the settings file', async (t) => {
    const {AlertEngine} = await import('../src/alerts.js');
    const {mkdtempSync, readFileSync, writeFileSync} = await import('node:fs');
    const os = await import('node:os');
    const pathMod = await import('node:path');
    const dir = mkdtempSync(pathMod.join(os.tmpdir(), 'satiscope-'));
    const file = pathMod.join(dir, 'config.json');
    writeFileSync(file, JSON.stringify({port: 9000, areas: {hubName: 'X'}}));
    const engine = new AlertEngine();
    const srv = new CompanionServer({port: 0, alertEngine: engine, settingsFile: file});
    const {port} = await srv.listen();
    srv.port = port;
    t.after(() => srv.close());
    const post = (body, headers = {}) => new Promise((resolve, reject) => {
        const req = http.request({
            host: '127.0.0.1', port, path: '/api/settings', method: 'POST', headers: {
                Host: `127.0.0.1:${port}`,
                Origin: `http://127.0.0.1:${port}`,
                'Content-Type': 'application/json', ...headers
            }
        }, (res) => {
            let b = '';
            res.on('data', (c) => (b += c));
            res.on('end', () => resolve({status: res.statusCode, body: b}));
        });
        req.on('error', reject);
        req.end(typeof body === 'string' ? body : JSON.stringify(body));
    });

    const got = JSON.parse((await get(port, '/api/settings')).body);
    assert.equal(got.alerts.storageFull, false);
    assert.equal(got.saved, true);

    assert.equal((await post({alerts: {fuse: false}}, {Origin: 'https://evil.example'})).status, 403);
    assert.equal((await post({alerts: {fuse: false}}, {Origin: ''})).status, 403);
    assert.equal((await post('alerts', {'Content-Type': 'text/plain'})).status, 403);
    assert.equal(engine.opts.fuse, true, 'refused posts change nothing');
    assert.equal((await post({alerts: {batteryMinutes: 0}})).status, 400);
    assert.equal((await post({alerts: {quietHours: '25:00-07:00'}})).status, 400);

    const ok = await post({alerts: {fuse: false, storageFull: true, quietHours: '23:00-07:00', batteryMinutes: 15}});
    assert.equal(ok.status, 200);
    assert.equal(engine.opts.fuse, false);
    assert.equal(engine.opts.batteryMinutes, 15);
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(saved.port, 9000, 'other settings stay');
    assert.equal(saved.areas.hubName, 'X');
    assert.deepEqual(
        {
            fuse: saved.alerts.fuse,
            storageFull: saved.alerts.storageFull,
            quietHours: saved.alerts.quietHours,
            remindMin: saved.alerts.remindMin
        },
        {fuse: false, storageFull: true, quietHours: '23:00-07:00', remindMin: 30},
    );
    assert.equal((await get(port, '/api/settings', `127.0.0.1:${port}`)).status, 200);
});

test('analysis: healthOf lists every item with its made and used rate', async () => {
    const {healthOf} = await import('../src/analysis.js');
    const h = healthOf({
        items: [{
            name: 'Fuel',
            status: 'deficit',
            prodPerMin: 440,
            consPerMin: 480,
            netPerMin: -40
        }, {name: 'Rod', status: 'surplus', prodPerMin: 10, consPerMin: 2, netPerMin: 8}]
    });
    assert.deepEqual(h.items, [{name: 'Fuel', made: 440, used: 480}, {name: 'Rod', made: 10, used: 2}]);
});

test('server: / is the new app, bundle paths stay flat', async (t) => {
    const srv = new CompanionServer({port: 0, frmHost: 'http://127.0.0.1:1', fetchFn: async () => []});
    const addr = await srv.listen();
    t.after(() => srv.close());
    srv.port = addr.port;
    const root = await get(srv.port, '/');
    assert.equal(root.status, existsSync(new URL('../public/app/index.html', import.meta.url)) ? 200 : 404);
    for (const p of ['/app/assets/nothing.js', '/app/assets/../../src/server.js', '/app/assets/sub/x.js', '/app/x.js']) {
        assert.equal((await get(srv.port, p)).status, 404, p);
    }
});

test('server: the last known state is kept on disk and shown without the game, unless the save is newer', async () => {
    const {mkdtempSync, existsSync} = await import('node:fs');
    const {tmpdir} = await import('node:os');
    const dir = mkdtempSync(path.join(tmpdir(), 'sc-last-'));
    const file = path.join(dir, 'last-state.json');
    const down = async () => {
        throw new Error('offline');
    };
    const a = new CompanionServer({cacheFile: file, fetchFn: down});
    a.updateSnapshot({
        time: Date.now(),
        data: {getFactory: [{ID: 'm1', Name: 'Smelter', location: {x: 0, y: 0, z: 0}}]}
    }, 'text', {world: 'W'});
    a.setOnline(true);
    a.setOnline(false); // closing the game writes the cache at once
    for (let i = 0; i < 50 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 20));
    const b = new CompanionServer({
        cacheFile: file,
        fetchFn: down,
        loadSave: async () => ({static: {}, live: {factories: []}, file: 'a.sav', time: 1})
    });
    b.loadCached();
    assert.equal(b.live.factories.length, 1);
    assert.equal(b.status().last.world, 'W');
    await b.getStatic(); // an older save does not replace it
    assert.equal(b.live.factories.length, 1);
    const c = new CompanionServer({
        cacheFile: file,
        fetchFn: down,
        loadSave: async () => ({static: {}, live: {factories: []}, file: 'b.sav', time: Date.now() + 3600000})
    });
    c.loadCached();
    await c.getStatic(); // a newer save wins
    assert.equal(c.live.factories.length, 0);
    assert.equal(c.status().last, null);
});

test('server: the game launch endpoint refuses foreign posts and a running game', async () => {
    const srv = new CompanionServer({
        port: 0, fetchFn: async () => {
            throw new Error('offline');
        }
    });
    await srv.listen();
    const port = srv.http.address().port;
    srv.port = port;
    const post = (headers) => new Promise((resolve, reject) => {
        const r = http.request({
            host: '127.0.0.1',
            port,
            path: '/api/game/launch',
            method: 'POST',
            headers: {Host: `127.0.0.1:${port}`, ...headers}
        }, (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
        });
        r.on('error', reject);
        r.end('{}');
    });
    assert.equal(await post({'Content-Type': 'application/json', Origin: 'http://evil.example'}), 403);
    srv.setOnline(true);
    assert.equal(await post({'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`}), 409);
    // Quit: a foreign post is refused, and with no game running there is nothing to quit.
    const quit = (headers) => new Promise((resolve, reject) => {
        const r = http.request({
            host: '127.0.0.1', port, path: '/api/game/quit', method: 'POST',
            headers: {Host: `127.0.0.1:${port}`, ...headers}
        }, (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
        });
        r.on('error', reject);
        r.end('{}');
    });
    assert.equal(await quit({'Content-Type': 'application/json', Origin: 'http://evil.example'}), 403);
    assert.equal(await quit({'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`}), 409);
    await srv.close();
});

test('server: POST /api/stop calls onStop only with the same-Origin JSON guard', async (t) => {
    let stopped = 0;
    const srv = new CompanionServer({port: 0, mode: 'demo', fetchFn: async () => [], onStop: () => stopped++});
    const addr = await srv.listen();
    srv.port = addr.port; // port 0 -> real port for the Origin check
    t.after(() => srv.close());
    const origin = `http://127.0.0.1:${addr.port}`;
    const post = (headers) => fetch(`${origin}/api/stop`, {method: 'POST', headers, body: '{}'});
    assert.equal((await post({'Content-Type': 'application/json', Origin: 'http://evil.example'})).status, 403);
    assert.equal((await post({'Content-Type': 'text/plain', Origin: origin})).status, 403);
    assert.equal((await post({'Content-Type': 'application/json', Origin: origin})).status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(stopped, 1);
    const st = await (await fetch(`${origin}/api/status`)).json();
    assert.equal(st.mode, 'demo');
});

test('server: tips are kept from pages while another world is viewed, and sent again on return', async (t) => {
    const srv = new CompanionServer({port: 0});
    const {port} = await srv.listen();
    srv.port = port;
    t.after(() => srv.close());
    srv.addTips(['before']);
    srv.worlds = {view: {name: 'Other'}};
    const frames = await new Promise((resolve, reject) => {
        const req = http.get({
            host: '127.0.0.1',
            port,
            path: '/api/events?only=tips',
            headers: {Host: `127.0.0.1:${port}`}
        }, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (c) => {
                body += c;
                const found = [...body.matchAll(/event: tips\ndata: (.*)\n\n/g)].map((m) => JSON.parse(m[1]).map((x) => x.text));
                if (found.length === 1) {
                    srv.addTips(['while away']);
                    srv.worlds = null;
                    srv.resendTips();
                }
                if (found.length >= 2) {
                    req.destroy();
                    resolve(found);
                }
            });
        });
        req.on('error', reject);
    });
    assert.deepEqual(frames, [[], ['before', 'while away']]);
});

test('server: a poll without its machines is never kept as the last known state', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'half-')), 'last-state.json');
    const s = new CompanionServer({cacheFile: file, fetchFn: async () => { throw new Error('down'); }});
    const data = loadFixtures();
    s.online = true;
    s.updateSnapshot({time: Date.now(), data, errors: {}}, '', {world: 'W'});
    const count = () => JSON.parse(readFileSync(file, 'utf8')).live.factories.length;
    await new Promise((r) => setTimeout(r, 100));
    const full = count();
    assert.ok(full > 0);
    s.updateSnapshot({time: Date.now(), data: {...data, getFactory: undefined}, errors: {getFactory: 'timed out'}}, '', {world: 'W'});
    s.setOnline(false);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(count(), full);
});

test('server: map layers stop asking a FRM that does not answer', async () => {
    let asked = 0;
    const s = new CompanionServer({fetchFn: async () => { asked++; throw Object.assign(new Error('silent'), {kind: 'timeout'}); }});
    await assert.rejects(s.getStatic(), /FRM unreachable/);
    assert.equal(asked, 2);
});

test('server: a layer whose request failed keeps its last answer, until another world is played', async () => {
    let bad = null;
    let gate = null;
    const srv = new CompanionServer({port: 0, fetchFn: async (e) => {
        await gate;
        if (e === bad) throw new Error('timeout');
        return fakeStatic[e] || [];
    }});
    assert.equal((await srv.getPlayedStatic()).belts.length, 1);
    bad = 'getBelts';
    await srv.refreshStatic();
    assert.equal(srv.static.belts.length, 1);
    assert.equal(srv.static.rails.length, 1);
    srv.worldChanged();
    await srv.refreshStatic();
    assert.equal(srv.static.belts.length, 0, 'nothing of the other world');
    // a load that started in the previous world is not used
    bad = null;
    let go;
    gate = new Promise((r) => { go = r; });
    let asked = 0;
    const real = srv.fetchFn;
    srv.fetchFn = (e, o) => (e === 'getBelts' && asked++, real(e, o));
    const load = srv.refreshStatic();
    srv.worldChanged();
    go();
    await load;
    assert.equal(srv.static.belts.length, 1);
    assert.equal(srv.static.rails.length, 1);
});

test('server: progression, inventory and fluids follow the picked world, not the followed one', async (t) => {
    const srv = new CompanionServer({port: 0});
    const {port} = await srv.listen();
    srv.port = port;
    t.after(() => srv.close());
    const slot = (name) => ({players: [{id: name, name, slots: []}], depot: []});
    srv.saveInventory = {data: slot('followed'), time: 1};
    const get = () => fetch(`http://127.0.0.1:${port}/api/inventory`);
    srv.worlds = {view: {name: 'Picked', stored: {inventory: slot('picked'), time: 2}}};
    const picked = await (await get()).json();
    assert.equal(picked.players[0].name, 'picked');
    assert.equal(picked.saveTime, 2);
    srv.worlds = {view: {name: 'Picked', stored: null}}; // nothing of its own: say so, never the followed world's
    assert.equal((await get()).status, 503);
    srv.worlds = null;
    assert.equal((await (await get()).json()).players[0].name, 'followed');
});
