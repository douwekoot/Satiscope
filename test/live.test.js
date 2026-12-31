// Live updates from our mod, against a stand-in (test/helpers/fakemod.js): the long poll, the companion passing
// changes on without waiting for a poll, and the small `move` event for what moves.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {EventEmitter} from 'node:events';
import {ModFeed} from '../src/modfeed.js';
import {Poller} from '../src/poller.js';
import {startCore} from '../src/core.js';
import {CompanionServer} from '../src/server.js';
import {fetchEndpoint, FrmError, isNotReady} from '../src/frm.js';
import {FrmSource} from '../src/source.js';
import {setMoves, moved} from '../web/src/moves.js';
import {livePick} from '../web/src/map/flowcore.js';
import {createFakeMod} from './helpers/fakemod.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what, ms = 5000) {
    const end = Date.now() + ms;
    for (;;) {
        const got = await check();
        if (got) return got;
        if (Date.now() > end) assert.fail(`timed out: ${what}`);
        await sleep(10);
    }
}

test('the long poll reports what changed, a new world, and a mod that stops answering', async () => {
    const mod = await createFakeMod();
    const feed = new ModFeed({host: mod.host, minGapMs: 5, backoffStartMs: 10, backoffMaxMs: 20});
    const events = [];
    for (const name of ['up', 'down', 'world']) feed.on(name, () => events.push(name));
    const batches = [];
    feed.on('changed', (list) => batches.push(list));
    try {
        feed.start();
        await until(() => batches.length === 1, 'the first answer names everything');
        assert.ok(batches[0].includes('getFactory'));
        await until(() => mod.waiting === 1, 'the next request waits');
        mod.set('getTrains', []);
        await until(() => batches.length === 2, 'a change is reported');
        assert.deepEqual(batches[1], ['getTrains']);

        await until(() => mod.waiting === 1, 'waiting again');
        mod.loadWorld('Other World');
        await until(() => events.includes('world'), 'the new world is noticed');
        await until(() => batches.length === 3, 'and everything in it is named again');
        assert.ok(batches[2].includes('getFactory'));
        assert.deepEqual(events.filter((e) => e !== 'world'), ['up', 'down', 'up']);

        await mod.close();
        await until(() => feed.connected === false, 'the closed game is noticed');
    } finally {
        feed.stop();
    }
});

test('stop() ends a waiting request at once', async () => {
    const mod = await createFakeMod();
    const feed = new ModFeed({host: mod.host, minGapMs: 5});
    try {
        feed.start();
        await until(() => mod.waiting === 1, 'a request waits');
        feed.stop();
        await until(() => mod.waiting === 0, 'the request is dropped');
    } finally {
        feed.stop();
        await mod.close();
    }
});

// A feed the test drives by hand, and a source whose answers carry their version.
function rig(opts = {}) {
    const changes = Object.assign(new EventEmitter(), {connected: true});
    const version = {getSessionInfo: 0, getFactory: 0, getTrains: 0};
    const asked = [];
    const fetchFn = async (e) => {
        asked.push(e);
        return e === 'getSessionInfo' ? [{SessionName: 'W', v: version[e]}] : [{ID: e, v: version[e]}];
    };
    const poller = new Poller({
        host: 'x', endpoints: Object.keys(version), intervalMs: 60000, fetchFn, changes, liveGapMs: 40, liveCostFactor: 0, moveGapMs: 10, ...opts,
    });
    const change = (...list) => {
        for (const e of list) version[e]++;
        changes.emit('changed', list);
    };
    return {poller, changes, asked, change, version};
}

test('only the changed endpoints are read, laid over the last snapshot, at most once per gap', async () => {
    const {poller, asked, change} = rig();
    const snapshots = [];
    poller.on('snapshot', (s) => snapshots.push(s));
    poller.start();
    try {
        await until(() => snapshots.length === 1, 'the first poll');
        asked.length = 0;
        await sleep(50);
        change('getFactory');
        await until(() => snapshots.length === 2, 'the change arrives long before the next poll', 1000);
        assert.deepEqual(asked, ['getFactory']);
        assert.equal(snapshots[1].data.getFactory[0].v, 1);
        assert.equal(snapshots[1].data.getTrains, snapshots[0].data.getTrains, 'what did not change is carried over');

        // Changes in quick succession share one snapshot.
        for (let i = 0; i < 5; i++) change('getFactory');
        await until(() => snapshots.length === 3, 'one snapshot for the burst');
        await sleep(80);
        assert.equal(snapshots.length, 3);
        assert.equal(snapshots[2].data.getFactory[0].v, 6);
    } finally {
        poller.stop();
    }
});

test('the history keeps its spacing in time however often snapshots arrive', async () => {
    const {poller, change} = rig({liveGapMs: 5, historySize: 10, intervalMs: 60000});
    let count = 0;
    poller.on('snapshot', () => count++);
    poller.start();
    try {
        await until(() => count === 1, 'the first poll');
        for (let i = 0; i < 6; i++) {
            change('getFactory');
            await until(() => count === i + 2, 'a merged snapshot');
        }
        assert.equal(poller.history.length, 2, 'the newest is replaced until the interval has passed');
    } finally {
        poller.stop();
    }
});

test('what moves is also read on its own, between snapshots', async () => {
    const {poller, asked, change} = rig({liveGapMs: 60000});
    const moves = [];
    let count = 0;
    poller.on('snapshot', () => count++);
    poller.on('move', (data) => moves.push(data));
    poller.start();
    try {
        await until(() => count === 1, 'the first poll');
        asked.length = 0;
        change('getTrains', 'getFactory');
        await until(() => moves.length === 1, 'the move', 1000);
        assert.deepEqual(asked, ['getTrains']);
        assert.equal(moves[0].getTrains[0].v, 1);
        assert.equal(count, 1, 'no snapshot for it');
    } finally {
        poller.stop();
    }
});

test('a slow cycle does not put a train back where it was before the last move', async () => {
    let release = null;
    let hold = false;
    const version = {getSessionInfo: 0, getTrains: 0, getFactory: 0};
    const fetchFn = async (e) => {
        const answer = e === 'getSessionInfo' ? [{SessionName: 'W'}] : [{ID: e, v: version[e]}];
        if (e === 'getFactory' && hold) await new Promise((resolve) => (release = resolve));
        return answer;
    };
    const {poller, changes} = rig({fetchFn});
    const snapshots = [];
    const moves = [];
    poller.on('snapshot', (s) => snapshots.push(s));
    poller.on('move', (data) => moves.push(data));
    poller.start();
    try {
        await until(() => snapshots.length === 1, 'the first poll');
        hold = true;
        version.getTrains = 1;
        changes.emit('changed', ['getTrains', 'getFactory']);
        await until(() => release, 'the merge waits on the factory, with the trains already read', 1000);
        const seen = moves.length;
        version.getTrains = 2;
        changes.emit('changed', ['getTrains']);
        await until(() => moves.slice(seen).some((m) => m.getTrains[0].v === 2), 'the newer move', 1000);
        hold = false;
        release();
        await until(() => snapshots.length >= 2, 'the merged snapshot', 1000);
        assert.equal(snapshots[1].data.getTrains[0].v, 2);
    } finally {
        hold = false;
        release?.();
        poller.stop();
    }
});

test('a line built while the lines reload is read after that reload', async (t) => {
    let belts = 0;
    let release = null;
    const fetchFn = async (e) => {
        if (e === 'getBelts') belts++;
        if (e === 'getPipes' && !release) await new Promise((resolve) => (release = resolve));
        return [];
    };
    const srv = new CompanionServer({port: 0, fetchFn, staticLiveMs: 0});
    t.after(() => srv.close());
    srv.online = true;
    srv.listening = () => true;
    srv.endpointsChanged(['getBelts']);
    await until(() => release, 'the first reload', 1000);
    srv.endpointsChanged(['getBelts']);
    await sleep(20);
    assert.equal(belts, 1);
    release();
    await until(() => belts === 2, 'the second reload', 1000);
});

test('another world is read in full, never laid over the one before', async () => {
    const {poller, changes, asked, version} = rig();
    let count = 0;
    poller.on('snapshot', () => count++);
    poller.start();
    try {
        await until(() => count === 1, 'the first poll');
        asked.length = 0;
        version.getSessionInfo++;
        changes.emit('world');
        await until(() => count === 2, 'a whole cycle', 1000);
        assert.deepEqual(asked, ['getSessionInfo', 'getFactory', 'getTrains']);
    } finally {
        poller.stop();
    }
});

/** The companion's event stream, as [event, data] pairs. */
function listen(port) {
    const events = [];
    let buffer = '';
    const req = http.get({host: '127.0.0.1', port, path: '/api/events', headers: {Host: `127.0.0.1:${port}`}}, (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
            buffer += chunk;
            let end;
            while ((end = buffer.indexOf('\n\n')) >= 0) {
                const frame = buffer.slice(0, end);
                buffer = buffer.slice(end + 2);
                const event = /^event: (.*)$/m.exec(frame)?.[1];
                const data = /^data: (.*)$/m.exec(frame)?.[1];
                if (event && data) events.push([event, JSON.parse(data)]);
            }
        });
    });
    return {events, of: (name) => events.filter(([e]) => e === name).map(([, d]) => d), close: () => req.destroy()};
}

const freePort = () => new Promise((resolve) => {
    const s = http.createServer().listen(0, '127.0.0.1', () => {
        const {port} = s.address();
        s.close(() => resolve(port));
    });
});

test('a change in the mod reaches an open page without waiting for the next poll', async () => {
    const mod = await createFakeMod();
    const port = await freePort();
    const core = await startCore({
        demo: true, // no saves, game watch or files of this PC
        fetchFn: async () => {
            throw new Error('FRM must not be asked while the mod answers');
        },
        enableMod: true,
        modFetchFn: fetchEndpoint,
        modHost: mod.host,
        intervalS: 3600,
        port,
        history: {enabled: false},
        live: {liveGapMs: 600, liveCostFactor: 0, moveGapMs: 20}, // moves arrive well before the next snapshot
    });
    const page = listen(port);
    let closed = false;
    try {
        const live = async () => (await (await fetch(`http://127.0.0.1:${port}/api/live`)).json());
        await until(async () => (await live()).factories?.length, 'the first snapshot');
        await until(() => mod.waiting === 1, 'the companion waits on the mod');
        assert.equal((await (await fetch(`http://127.0.0.1:${port}/api/status`)).json()).source, 'mod');

        // A machine stops: the next live event says so.
        const factory = mod.get('getFactory');
        const machine = factory[0];
        Object.assign(machine, {IsPaused: true, IsProducing: false});
        const before = page.of('live').length;
        mod.set('getFactory', factory);
        await until(() => page.of('live').slice(before).some((l) => l.factories.find((f) => f.id === machine.ID)?.state === 'paused'),
            'the stopped machine reaches the page', 2000);

        // A train and a player move: a small `move` event carries the new places.
        const trains = mod.get('getTrains');
        trains[0].location.x += 5000;
        const players = mod.get('getPlayer');
        players[0].location.x += 700;
        mod.set('getTrains', trains);
        mod.set('getPlayer', players);
        await until(() => page.of('move').some((m) => m.trains.some((t) => t.id === trains[0].ID && t.x === Math.round(trains[0].location.x))), 'the train moves', 2000);
        await until(() => page.of('move').some((m) => m.players.some((p) => p.x === Math.round(players[0].location.x))), 'the player moves', 2000);
        const moved = page.of('move').at(-1);
        assert.ok(moved.players.every((p) => !('inv' in p)), 'no inventories in it');
        assert.equal((await live()).trains.find((t) => t.id === trains[0].ID).x, Math.round(trains[0].location.x), '/api/live is up to date too');

        // Fluids are asked for by their page: it is told they changed.
        mod.set('getFluids', {});
        await until(() => page.of('changed').some((c) => c.endpoints.includes('getFluids')), 'the page hears about fluids', 3000);

        // These three answers are one object, not a list: the pages still get what is in them.
        mod.set('getFluids', {Buffers: [{ID: 'Buffer1', FluidClass: 'Desc_Water_C', Content: 100, Capacity: 400}]});
        mod.set('getCentralStorage', {Researched: true, Built: true, Items: []});
        mod.set('getProgression', {SpaceElevator: {CurrentPhase: {Number: 3}, Parts: []}});
        const page3 = async (name) => (await (await fetch(`http://127.0.0.1:${port}/api/${name}`)).json());
        await until(async () => (await page3('fluids')).buffers?.length === 1, 'the fluid buffer reaches its page', 8000);
        await until(async () => (await page3('inventory')).depot?.researched === true, 'the Depot reaches its page', 8000);
        await until(async () => (await page3('progression')).spaceElevator, 'the Space Elevator reaches its page', 8000);

        // The game is closed: the companion notices long before the next poll is due.
        await mod.close();
        closed = true;
        await until(async () => (await (await fetch(`http://127.0.0.1:${port}/api/status`)).json()).online === false, 'offline is noticed', 5000);
    } finally {
        page.close();
        await core.stop();
        if (!closed) await mod.close();
    }
});

test('two players with the same name move independently by ID, falling back to name only without IDs', (t) => {
    t.after(() => setMoves(null));
    const srv = new CompanionServer({port: 0});
    t.after(() => srv.close());
    const sent = [];
    srv.listening = () => true;
    srv.toPages = (event, data) => sent.push([event, data]);
    srv.updateSnapshot({
        time: Date.now(),
        data: {
            getSessionInfo: [{SessionName: 'W'}],
            getPlayer: [
                {ID: 'Char_Player_C_1', Name: 'Sam', Online: true, location: {x: 100, y: 200, z: 0, rotation: 0}, PlayerHP: 100},
                {ID: 'Char_Player_C_2', Name: 'Sam', Online: true, location: {x: 900, y: 800, z: 0, rotation: 90}, PlayerHP: 100},
            ],
        },
    }, '', {world: 'W'});
    srv.moved({
        getPlayer: [
            {ID: 'Char_Player_C_1', Name: 'Sam', Online: true, location: {x: 500, y: 600, z: 0, rotation: 10}, PlayerHP: 100},
            {ID: 'Char_Player_C_2', Name: 'Sam', Online: true, location: {x: 1500, y: 1600, z: 0, rotation: 180}, PlayerHP: 100},
        ],
    }, []);
    assert.deepEqual(srv.live.players.map((p) => [p.id, p.x, p.y]), [
        ['Char_Player_C_1', 500, 600],
        ['Char_Player_C_2', 1500, 1600],
    ]);
    const ev = sent.find(([e]) => e === 'move')?.[1];
    assert.ok(ev, 'move event sent');
    assert.deepEqual(ev.players.map((p) => [p.id, p.name, p.x, p.y]), [
        ['Char_Player_C_1', 'Sam', 500, 600],
        ['Char_Player_C_2', 'Sam', 1500, 1600],
    ]);

    // Client move patching (web/src/moves.js): matches by ID, never moves a third same-name player whose ID is absent.
    setMoves(ev);
    const out = moved([
        {id: 'Char_Player_C_1', name: 'Sam', xy: [1, 2]},
        {id: 'Char_Player_C_2', name: 'Sam', xy: [9, 8]},
        {id: 'Char_Player_C_3', name: 'Sam', xy: [30, 40]},
    ], 'players');
    assert.deepEqual(out.map((p) => [p.id, p.xy]), [
        ['Char_Player_C_1', [5, 6]],
        ['Char_Player_C_2', [15, 16]],
        ['Char_Player_C_3', [30, 40]],
    ]);

    // Map selection tracking (web/src/map/flowcore.js): keeps the right same-name player picked after moving.
    const picked = livePick({players: out}, {id: 'player-Char_Player_C_2', kind: 'player', name: 'Sam', xy: [9, 8]});
    assert.deepEqual(picked?.xy, [15, 16]);
    assert.equal(livePick({players: out.slice(0, 1)}, {id: 'player-Char_Player_C_2', kind: 'player', name: 'Sam', xy: [9, 8]}), null);

    // Fallback to name when no ID is present.
    setMoves({players: [{name: 'Ann', x: 700, y: 800, online: true}]});
    assert.deepEqual(moved([{name: 'Ann', xy: [0, 0]}], 'players')[0].xy, [7, 8]);
    srv.live = {...srv.live, players: [{name: 'Ann', x: 0, y: 0, online: true}]};
    srv.moved({getPlayer: [{Name: 'Ann', Online: true, location: {x: 400, y: 500, z: 0}}]}, []);
    assert.deepEqual([srv.live.players[0].x, srv.live.players[0].y], [400, 500]);
});

test('not-ready static map layers (HTTP 503 or "not ready") are retried with backoff and cleared from sources once ready', async (t) => {
    const ready = new Set();
    const tries = new Map();
    const source = new FrmSource({
        host: 'http://127.0.0.1:8093',
        fetchFn: async (e) => {
            tries.set(e, (tries.get(e) ?? 0) + 1);
            if ((e === 'getDropPod' || e === 'getPowerSlug' || e === 'getArtifacts') && !ready.has(e)) {
                throw new FrmError(`${e}: HTTP 503`, {endpoint: e, kind: 'http', status: 503});
            }
            if ((e === 'getBelts' || e === 'getResourceNode') && !ready.has(e)) {
                return {error: 'not ready'};
            }
            if (e === 'getBelts') return [{ID: 'b1', Name: 'Belt', location0: {x: 0, y: 0}, location1: {x: 1000, y: 0}}];
            if (e === 'getResourceNode') return [{ID: 'n1', Name: 'Iron Ore', Purity: 'Pure', location: {x: 10, y: 20}}];
            if (e === 'getDropPod') return [{ID: 'p1', location: {x: 100, y: 200, z: 0}, Opened: false, Looted: false}];
            if (e === 'getPowerSlug') return [{ID: 's1', Name: 'Blue Power Slug', ClassName: 'BP_Crystal_C', location: {x: 50, y: 60, z: 0}}];
            if (e === 'getArtifacts') return [{ID: 'a1', Name: 'Somersloop', ClassName: 'BP_WAT1_C', location: {x: 70, y: 80, z: 0}}];
            return [];
        },
    });
    const srv = new CompanionServer({
        port: 0,
        source,
        fetchFn: source.fetch,
        staticRetryMs: 40,
        staticRetryMaxMs: 200,
        staticLiveMs: 60000,
    });
    t.after(() => srv.close());
    const statusEvents = [];
    const staticEvents = [];
    const origBroadcast = srv.broadcast.bind(srv);
    srv.broadcast = (event, data) => {
        if (event === 'status') statusEvents.push(data);
        if (event === 'static') staticEvents.push(data);
        origBroadcast(event, data);
    };

    await srv.getStatic();
    assert.deepEqual(
        srv.status().sources.map((s) => s.endpoint).sort(),
        ['getArtifacts', 'getBelts', 'getDropPod', 'getPowerSlug', 'getResourceNode'],
    );
    assert.equal(srv.static.belts.length, 0);
    assert.equal(srv.static.collectibles.length, 0);
    const polesBefore = tries.get('getPowerPoles');

    // Layers stay not ready briefly: retries back off instead of flooding, and already-loaded layers are not re-asked.
    await sleep(90);
    assert.equal(tries.get('getPowerPoles'), polesBefore, 'ready layers are not re-fetched during not-ready retries');
    assert.ok(tries.get('getDropPod') <= 3, `expected backoff without flooding, got ${tries.get('getDropPod')} tries`);

    // Layers finish loading in the mod: retries succeed, map layers populate and status.sources clears.
    for (const e of ['getDropPod', 'getPowerSlug', 'getArtifacts', 'getBelts', 'getResourceNode']) ready.add(e);
    srv.endpointsChanged(['getDropPod', 'getBelts']);
    await until(() => srv.status().sources.length === 0, 'all layers recover and clear from status.sources', 1000);
    assert.equal(srv.static.belts.length, 1);
    assert.equal(srv.static.resourceNodes.length, 1);
    assert.equal(srv.static.collectibles.length, 3);
    assert.ok(statusEvents.at(-1)?.sources.length === 0, 'cleared status was broadcast');
    assert.ok(staticEvents.length >= 2, 'updated static layers were broadcast');
});

test('poller retries not-ready fast endpoints with backoff and clears them once ready', async () => {
    assert.equal(isNotReady(new FrmError('x: HTTP 503', {endpoint: 'x', kind: 'http', status: 503})), true);
    assert.equal(isNotReady(new FrmError('x: FRM error (not ready)', {endpoint: 'x', kind: 'shape'})), true);
    assert.equal(isNotReady(new FrmError('x: HTTP 500', {endpoint: 'x', kind: 'http', status: 500})), false);

    let ready = false;
    let factoryTries = 0;
    const source = new FrmSource({
        host: 'x',
        fetchFn: async (e) => {
            if (e === 'getSessionInfo') return {SessionName: 'W'};
            if (e === 'getFactory') {
                factoryTries++;
                if (!ready) throw new FrmError('getFactory: HTTP 503', {endpoint: e, kind: 'http', status: 503});
                return [{ID: 'm1'}];
            }
            return [];
        },
    });
    const changes = Object.assign(new EventEmitter(), {connected: true});
    const poller = new Poller({
        host: 'x',
        endpoints: ['getSessionInfo', 'getFactory'],
        intervalMs: 60000,
        fetchFn: source.fetch,
        changes,
        liveGapMs: 10,
        liveCostFactor: 0,
        notReadyStartMs: 25,
        notReadyMaxMs: 100,
    });
    const snapshots = [];
    poller.on('snapshot', (s) => snapshots.push(s));
    poller.start();
    try {
        await until(() => snapshots.length === 1, 'initial poll with not-ready endpoint');
        assert.ok(snapshots[0].errors.getFactory);
        assert.deepEqual(source.info().map((s) => s.endpoint), ['getFactory']);

        ready = true;
        await until(() => snapshots.at(-1).data.getFactory?.length === 1, 'not-ready endpoint retried and recovered', 1000);
        assert.equal(snapshots.at(-1).errors.getFactory, undefined);
        assert.deepEqual(source.info(), []);
        assert.ok(factoryTries >= 2);
    } finally {
        poller.stop();
    }

    // Without ModFeed (plain polling), pollOnce returns a short backoff delay until the endpoint is ready.
    let ok = false;
    const p2 = new Poller({
        host: 'x', endpoints: ['getSessionInfo', 'getFactory'], intervalMs: 60000, notReadyStartMs: 20, notReadyMaxMs: 50,
        fetchFn: async (e) => {
            if (e === 'getFactory' && !ok) throw new FrmError('getFactory: HTTP 503', {endpoint: e, kind: 'http', status: 503});
            return [];
        },
    });
    assert.equal(await p2.pollOnce(), 20);
    assert.equal(await p2.pollOnce(), 40);
    assert.equal(await p2.pollOnce(), 50);
    ok = true;
    assert.equal(await p2.pollOnce(), 60000);
});

test('mod page caches drop on in-flight invalidation, source change, offline, and live balance updates', async (t) => {
    const port = await freePort();
    const source = {current: 'mod', info: () => []};
    let fluidsVersion = 1;
    let fluidsHold = true;
    let releaseFluids = null;
    let fluidsCalls = 0;
    let progVersion = 3;
    let progCalls = 0;
    let invVersion = 1;
    let invCalls = 0;
    const fetchFn = async (endpoint) => {
        if (endpoint === 'getFluids') {
            fluidsCalls++;
            const v = fluidsVersion;
            if (fluidsHold) await new Promise((r) => (releaseFluids = r));
            return {Buffers: [{ID: 'Buffer1', FluidClass: 'Desc_Water_C', Content: v * 100, Capacity: 400}]};
        }
        if (endpoint === 'getProgression') {
            progCalls++;
            return {SpaceElevator: {CurrentPhase: {Number: progVersion}, Parts: []}};
        }
        if (endpoint === 'getPlayer') {
            invCalls++;
            return [{ID: 'p1', Name: 'Sam', Online: true, Slots: []}];
        }
        if (endpoint === 'getCentralStorage') {
            return {Researched: true, Built: true, Items: [{ClassName: 'Desc_IronPlate_C', Name: 'Iron Plate', Amount: invVersion * 10}]};
        }
        return [];
    };
    const srv = new CompanionServer({port, source, fetchFn, changedMs: 10});
    await srv.listen();
    t.after(() => srv.close());
    const get = async (p) => (await fetch(`http://127.0.0.1:${port}${p}`)).json();

    // An endpoint changes while an older read is still in flight: the old answer must not stay cached for its TTL.
    const first = get('/api/fluids');
    await until(() => releaseFluids, 'in-flight fluids read', 1000);
    fluidsVersion = 2;
    srv.endpointsChanged(['getFluids']);
    fluidsHold = false;
    releaseFluids();
    assert.equal((await first).buffers[0].now, 100);
    assert.equal((await get('/api/fluids')).buffers[0].now, 200);
    assert.equal(fluidsCalls, 2);

    // Live production changes recompute fluid balance without re-reading getFluids; move-only patches reuse the cached result.
    srv.updateSnapshot({
        time: Date.now(),
        data: {
            getSessionInfo: [{SessionName: 'W'}],
            getFactory: [{ID: 'f1', Name: 'Refinery', location: {x: 0, y: 0, z: 0}}],
            getProdStats: [{Name: 'Water', CurrentProd: 120, MaxProd: 120, CurrentConsumed: 60, MaxConsumed: 60}],
            getTrains: [{ID: 't1', Name: 'T1', location: {x: 0, y: 0, z: 0}}],
        },
    }, '', {world: 'W'});
    const f1 = await get('/api/fluids');
    assert.equal(f1.balance.find((b) => b.fluid === 'Water')?.made, 120);
    assert.equal(fluidsCalls, 2);
    const cachedResult = srv.fluidsResult;
    srv.moved({getTrains: [{ID: 't1', Name: 'T1', location: {x: 500, y: 0, z: 0}}]}, []);
    await get('/api/fluids');
    assert.equal(srv.fluidsResult, cachedResult, 'move-only update reuses analyzed fluid result');

    srv.updateSnapshot({
        time: Date.now(),
        data: {
            getSessionInfo: [{SessionName: 'W'}],
            getFactory: [{ID: 'f1', Name: 'Refinery', location: {x: 0, y: 0, z: 0}}],
            getProdStats: [{Name: 'Water', CurrentProd: 300, MaxProd: 300, CurrentConsumed: 60, MaxConsumed: 60}],
            getTrains: [{ID: 't1', Name: 'T1', location: {x: 500, y: 0, z: 0}}],
        },
    }, '', {world: 'W'});
    const f2 = await get('/api/fluids');
    assert.equal(f2.balance.find((b) => b.fluid === 'Water')?.made, 300);
    assert.equal(fluidsCalls, 2);

    // sourceChanged() and setOnline(false) both drop the mod page caches.
    assert.equal((await get('/api/progression')).spaceElevator.currentPhase.number, 3);
    assert.equal((await get('/api/inventory')).depot.items[0].amount, 10);
    progVersion = 4;
    invVersion = 2;
    assert.equal((await get('/api/progression')).spaceElevator.currentPhase.number, 3, 'still cached within TTL');
    assert.equal((await get('/api/inventory')).depot.items[0].amount, 10, 'still cached within TTL');
    srv.sourceChanged();
    assert.equal((await get('/api/progression')).spaceElevator.currentPhase.number, 4);
    assert.equal((await get('/api/inventory')).depot.items[0].amount, 20);
    assert.equal(progCalls, 2);
    assert.equal(invCalls, 2);

    progVersion = 5;
    srv.setOnline(false);
    assert.equal((await get('/api/progression')).spaceElevator.currentPhase.number, 5);
    assert.equal(progCalls, 3);
});

test('livePick tracks static map objects and problem marks as live and static layers update', () => {
    const line1 = {id: 'b1', kind: 'line', layer: 'belts', name: 'Conveyor Belt Mk.3', ipm: 270, xy: [10, 20]};
    const S1 = {
        nodes: [{id: 'node-0', kind: 'node', name: 'Iron Ore', purity: 'Pure', used: false, xy: [100, 200]}],
        collect: [
            {id: 'col-pod', kind: 'collect', ckind: 'dropPod', name: 'Drop pod', opened: false, looted: false, xy: [50, 60]},
            {id: 'col-slug', kind: 'collect', ckind: 'slugBlue', name: 'Blue Power Slug', xy: [70, 80]},
        ],
        poles: [{id: 'pole-0', kind: 'pole', name: 'Power Pole Mk.1', xy: [30, 40]}],
        entrances: [{id: 'ent-0', kind: 'entrance', name: 'Hypertube Entrance', xy: [15, 25]}],
        lineById: new Map([['b1', line1]]),
    };
    const S2 = {
        nodes: [{id: 'node-0', kind: 'node', name: 'Iron Ore', purity: 'Pure', used: true, xy: [100, 200]}],
        collect: [{id: 'col-pod', kind: 'collect', ckind: 'dropPod', name: 'Drop pod', opened: true, looted: true, xy: [50, 60]}],
        poles: [],
        entrances: [{id: 'ent-0', kind: 'entrance', name: 'Hypertube Entrance', xy: [15, 25]}],
        lineById: new Map([['b1', {...line1, name: 'Conveyor Belt Mk.4', ipm: 480}]]),
    };
    const M0 = {machines: [], extractors: [], generators: [], storage: [], trains: [], vehicles: [], stations: [], switches: [], players: [], doctor: []};

    assert.equal(livePick(M0, S1.nodes[0], S2)?.used, true);
    assert.deepEqual(
        [livePick(M0, S1.collect[0], S2)?.opened, livePick(M0, S1.collect[0], S2)?.looted],
        [true, true],
    );
    assert.equal(livePick(M0, S1.collect[1], S2), null, 'picked-up collectible closes its card');
    const updatedLine = livePick(M0, {...line1, at: [12, 22]}, S2);
    assert.equal(updatedLine?.ipm, 480);
    assert.deepEqual(updatedLine?.at, [12, 22]);
    assert.equal(livePick(M0, {...line1, at: [12, 22]}, {...S2, lineById: new Map()}), null, 'dismantled belt closes its card');
    assert.equal(livePick(M0, S1.poles[0], S2), null, 'dismantled pole closes its card');
    assert.equal(livePick(M0, S1.entrances[0], S2)?.name, 'Hypertube Entrance');

    // Problem marks follow live machine state and doctor diagnoses, and clear once resolved.
    const M1 = {
        ...M0,
        machines: [{id: 'm1', name: 'Smelter', state: 'unpowered', xy: [10, 10]}],
        doctor: [
            {key: 'd1', sev: 'orange', title: 'Starved', item: 'Iron Ore', area: 'a1', areaName: 'North', where: '2 Smelters', machines: [{id: 'm2'}]},
            {key: 'd2', sev: 'blocked', title: 'Backed up', area: 'a1', areaName: 'North', machines: [{id: 'm3'}]},
        ],
    };
    const pPower = {id: 'prob-p', kind: 'problem', problem: {type: 'power', ref: 'machine', unit: M1.machines[0], xy: [10, 10], where: 'Smelter'}};
    const pDoc = {id: 'prob-d', kind: 'problem', problem: {type: 'supply', doc: M1.doctor[0], ids: ['m2'], title: 'Starved: Iron Ore', where: 'North · 2 Smelters', red: false}};
    const pBacked = {id: 'prob-b', kind: 'problem', problem: {type: 'backed', area: 'a1', docs: [M1.doctor[1]], ids: ['m3'], where: 'North'}};
    const cluster = {id: 'pc-1', kind: 'pcluster', list: [pPower.problem, pDoc.problem]};

    const M2 = {
        ...M0,
        machines: [{id: 'm1', name: 'Smelter', state: 'producing', xy: [10, 10]}],
        doctor: [{key: 'd1', sev: 'red', title: 'Starved', item: 'Iron Ore', area: 'a1', areaName: 'North', where: '3 Smelters', machines: [{id: 'm2'}, {id: 'm4'}]}],
    };
    assert.equal(livePick(M2, pPower), null, 'powered machine clears its problem card');
    const updatedDoc = livePick(M2, pDoc);
    assert.equal(updatedDoc?.problem.red, true);
    assert.deepEqual(updatedDoc?.problem.ids, ['m2', 'm4']);
    assert.equal(livePick(M2, pBacked), null, 'cleared backed-up area closes its problem card');
    const updatedCluster = livePick(M2, cluster);
    assert.equal(updatedCluster?.list.length, 1);
    assert.equal(updatedCluster?.list[0].red, true);
    assert.equal(livePick(M0, cluster), null, 'cluster closes when all problems resolve');
});
