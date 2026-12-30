import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {gunzipSync} from 'node:zlib';
import {existsSync, mkdtempSync, readFileSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {CompanionServer} from '../src/server.js';
import {BoardStore} from '../src/board.js';
import {FriendFactories} from '../src/friendfactories.js';
import {FriendWorld, sharedId} from '../src/friendworld.js';
import {cleanHealth, cleanHistory, cleanLive, cleanStatic} from '../src/friendshape.js';
import {HistoryStore} from '../src/history.js';
import {WorldStore} from '../src/worlds.js';
import {createDemoFetch} from '../src/demo.js';
import {liveLayers, staticLayers} from '../src/geometry.js';
import {makeSnapshot} from './fixtures/load.js';

const ONE = 'one.trycloudflare.com';
const TWO = 'two.trycloudflare.com';
const J = {'Content-Type': 'application/json'};
const wait = async (ok, what) => {
    for (let i = 0; i < 300; i++) {
        if (await ok()) return;
        await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail(`never: ${what}`);
};

/** The internet: tunnel hosts -> share ports on this PC. It keeps what was asked, as fetch would send it. */
function internet() {
    const net = {ports: new Map(), asked: [], fake: null};
    net.fetch = async (url, {method = 'GET', headers = {}, body = null, signal, redirect} = {}) => {
        const u = new URL(url);
        net.asked.push({host: u.host, path: u.pathname, search: u.search, method, headers, redirect});
        const made = net.fake?.(u, {method, headers, body});
        if (made) return made;
        const port = net.ports.get(u.host);
        if (!port) throw new TypeError('fetch failed');
        return new Promise((resolve, reject) => {
            const req = http.request({host: '127.0.0.1', port, path: u.pathname + u.search, method, headers: {'Accept-Encoding': 'gzip', ...headers, Host: u.host}, signal}, (res) => {
                const chunks = [];
                res.on('data', (c) => chunks.push(c));
                res.on('end', () => {
                    let data = Buffer.concat(chunks);
                    if (res.headers['content-encoding'] === 'gzip') data = gunzipSync(data); // as fetch does
                    const h = new Headers();
                    for (const [k, v] of Object.entries(res.headers)) for (const x of [].concat(v)) h.append(k, x);
                    resolve(new Response([204, 304].includes(res.statusCode) ? null : data, {status: res.statusCode, headers: h}));
                });
            });
            req.on('error', reject);
            if (body != null) req.write(body);
            req.end();
        });
    };
    return net;
}

/** A friend's Satiscope with its share port open at `host`. */
async function hostAt(net, host = ONE, {world = 'Kim world', name = 'A smelter'} = {}) {
    const board = new BoardStore();
    const history = new HistoryStore({file: ':memory:'});
    const srv = new CompanionServer({port: 0, fetchFn: async () => [], history, share: {opts: {port: 0}, board, joinPage: null, directory: null}});
    srv.port = (await srv.listen()).port;
    srv.updateSnapshot(makeSnapshot(), 'theirs', {world, paused: false});
    srv.online = true;
    srv.static = {belts: [{id: 'b1', name, path: [0, 0, 100, 0]}], pipes: [], rails: [], powerPoles: []};
    await srv.share.start();
    const at = (h) => {
        srv.share.setAddress(`https://${h}`);
        net.ports.set(h, srv.share.port);
    };
    at(host);
    const link = async (scope = 'board') => {
        const inv = await srv.share.createInvite({name: 'Sam', scope});
        return {inv, token: inv.link.split('#t=')[1]};
    };
    return {srv, gate: srv.share, board, history, at, link, world};
}

/** This PC: a companion that plays 'My world', with friend factories. */
async function mine(net, {dir = null} = {}) {
    const clock = {t: Date.now()};
    const ff = new FriendFactories({directory: null, fetch: net.fetch, protect: null, now: () => clock.t});
    const history = new HistoryStore({file: ':memory:'});
    const board = new BoardStore({dir: dir && path.join(dir, 'boards')});
    const store = new WorldStore({file: dir && path.join(dir, 'worlds.json')});
    const srv = new CompanionServer({
        port: 0, fetchFn: async () => [], history, board, friendFactories: ff,
        worlds: {store, list: async () => []}, cacheFile: dir && path.join(dir, 'last-state.json'), settingsFile: dir && path.join(dir, 'settings.json'),
        share: {opts: {port: 0}, joinPage: null, directory: null},
    });
    srv.port = (await srv.listen()).port;
    await srv.worlds.init();
    srv.updateSnapshot(makeSnapshot(), 'mine', {world: 'My world', paused: false});
    srv.online = true;
    const origin = `http://127.0.0.1:${srv.port}`;
    const get = (p) => fetch(origin + p).then(async (r) => ({status: r.status, body: await r.json()}));
    const post = (p, body) => fetch(origin + p, {method: 'POST', headers: {...J, Origin: origin}, body: JSON.stringify(body)}).then(async (r) => ({status: r.status, body: await r.json()}));
    const add = async (token, host = ONE) => `shared:${(await ff.add(`satiscope://join#to=${host}&t=${token}`)).id}`;
    const events = [];
    const real = srv.toPages.bind(srv);
    srv.toPages = (e, d) => {
        events.push([e, d]);
        real(e, d);
    };
    const round = (f = srv.worlds.friend) => {
        clock.t += 3000;
        return f.tick();
    };
    return {srv, ff, clock, store, history, board, get, post, add, events, round, origin};
}

async function both(t, opts) {
    const net = internet();
    const host = await hostAt(net);
    const me = await mine(net, opts);
    // FriendWorld reads the clock of this test
    t.after(() => Promise.all([me.srv.close(), host.srv.close()]));
    return {net, host, me};
}

test('a shared factory opens as a world: status, live data, layers, history and forecast are the friend\'s', async (t) => {
    const {host, me} = await both(t);
    const {token} = await host.link();
    const key = await me.add(token);
    assert.equal(sharedId(key), key.slice(7));
    let w = (await me.get('/api/status')).body.world;
    assert.equal(w.shown, 'My world');
    assert.deepEqual(w.list.at(-1), {
        name: key, label: 'Kim world', time: null, playSeconds: null, modded: false, kind: 'shared', state: 'open', placeholder: false, hidden: false,
    });
    assert.equal(w.friend, null);

    const r = await me.post('/api/worlds/view', {world: key});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const status = (await me.get('/api/status')).body;
    w = status.world;
    assert.deepEqual([w.shown, w.pick, w.followed, w.away, w.from], [key, key, 'My world', true, 'live']);
    assert.deepEqual(w.friend, {id: sharedId(key), scope: 'board', state: 'open'});
    assert.deepEqual([status.online, status.frmOnline, status.health.world, status.summary], [false, true, key, '']);
    const live = (await me.get('/api/live')).body;
    assert.equal(live.world, key);
    assert.equal(live.factories.length, host.srv.live.factories.length);
    assert.deepEqual(live.areas, JSON.parse(JSON.stringify(host.srv.live.areas)));
    assert.equal((await me.get('/api/static')).body.belts[0].name, 'A smelter');
    assert.equal((await me.get('/api/resources')).status, 200);
    assert.equal((await me.post('/api/plans/import', {plans: []})).status === 500, false);

    const now = Date.now();
    host.history.db.prepare('INSERT INTO samples (t, powerUsedMW, world) VALUES (?, ?, ?)').run(now - 20000, 123, 'Kim world'); // the host rounds the range to 30 s
    const h = (await me.get(`/api/history?from=${now - 60000}&to=${now}&metrics=powerUsedMW,nonsense`)).body;
    assert.deepEqual(h.series, {powerUsedMW: [123]});
    assert.equal((await me.get('/api/history/info')).body.samples, host.history.info().samples);
    assert.ok((await me.get('/api/forecast')).body.power);
    for (const p of ['/api/history/sessions', '/api/history/recap', '/api/flow', '/api/suggest']) assert.equal((await me.get(p)).status, 404, p);
    for (const p of ['/api/areas/edit', '/api/floors/name']) {
        assert.deepEqual(await me.post(p, {x: 1, y: 1, z: 1, name: 'Mine'}), {status: 409, body: {error: 'Only the host can change this'}});
    }
    for (const p of ['/api/worlds/edit', '/api/worlds/delete']) assert.equal((await me.post(p, {world: key, label: 'x'})).status, 409);
    assert.ok(!(await me.get('/api/worlds')).body.some((x) => x.kind === 'shared' || sharedId(x.name)));

    assert.equal((await me.post('/api/worlds/view', {world: null})).body.shown, 'My world');
    assert.equal(me.srv.worlds.friend, null);
    assert.equal((await me.get('/api/live')).body.world, 'My world');
});

test('a shared factory: rounds bring what changed, only while a page listens, and refresh asks at once', async (t) => {
    const {net, host, me} = await both(t);
    const key = await me.add((await host.link()).token);
    await me.post('/api/worlds/view', {world: key});
    const f = me.srv.worlds.friend;
    f.now = () => me.clock.t;
    f.at.me = f.at.static = f.at.board = me.clock.t;
    assert.equal(f.listening(), false);
    const only = await fetch(`${me.origin}/api/events?only=alerts,status`);
    assert.equal(f.listening(), false, 'the app\'s own listener does not count');
    const page = await fetch(`${me.origin}/api/events`);
    await wait(() => f.listening(), 'a page listens');
    await f.ticking;
    net.asked.length = 0;
    me.events.length = 0;
    await me.round();
    assert.deepEqual(net.asked.map((a) => a.path).sort(), ['/api/live', '/api/status']);
    assert.ok(net.asked.every((a) => a.headers['If-None-Match'] && a.redirect === 'error'));
    assert.deepEqual(me.events.map((e) => e[0]), ['status'], 'nothing else is new');

    host.srv.updateSnapshot(makeSnapshot(), 'theirs', {world: 'Kim world', paused: true});
    host.srv.static = {...host.srv.static, belts: []};
    await new Promise((r) => setTimeout(r, 1100)); // the host keeps an answer for a second
    me.events.length = 0;
    await me.round();
    assert.ok(me.events.some((e) => e[0] === 'live'));
    assert.equal((await me.get('/api/status')).body.health.paused, true);
    assert.equal((await me.get('/api/static')).body.belts.length, 1, 'not due yet');
    host.gate.cache.clear();
    assert.equal((await me.get('/api/refresh')).status, 200);
    assert.equal((await me.get('/api/static')).body.belts.length, 0);
    await Promise.all([only.body.cancel(), page.body.cancel()]);
});

test('a shared factory: tasks go both ways on the friend\'s board, and none stay here', async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'fw-'));
    const {host, me} = await both(t, {dir});
    host.board.write('Kim world', {set: {'sc-work-user': {rev: 0, value: [{key: 'a', text: 'theirs'}]}}}, {name: 'Host'});
    const key = await me.add((await host.link()).token);
    await me.post('/api/worlds/view', {world: key});
    const f = me.srv.worlds.friend;
    let b = (await me.get('/api/board')).body;
    assert.deepEqual([b.world, b.rev, b.keys['sc-work-user'].value[0].text], [key, 1, 'theirs']);
    const set = (rev, value) => me.post('/api/board', {world: key, set: {'sc-work-user': {rev, value}}});
    assert.deepEqual(await set(1, [{key: 'b'}]), {status: 200, body: {rev: 2, keys: {'sc-work-user': {rev: 2}}}});
    assert.deepEqual(host.board.read('Kim world').keys['sc-work-user'].value, [{key: 'b'}]);
    assert.deepEqual(me.events.findLast((e) => e[0] === 'board')[1], {world: key, rev: 2, keys: {'sc-work-user': 2}});
    const stale = await set(1, [{key: 'c'}]);
    assert.deepEqual([stale.status, stale.body.keys['sc-work-user'].rev, stale.body.keys['sc-work-user'].value], [409, 2, [{key: 'b'}]]);
    await me.get('/api/board');

    host.board.write('Kim world', {set: {'sc-work-user': {rev: 2, value: [{key: 'd'}]}}}, {name: 'Host'});
    f.at.board = 0;
    f.at.try = 0;
    await f.tick();
    assert.deepEqual(me.events.findLast((e) => e[0] === 'board')[1], {world: key, rev: 3, keys: {'sc-work-user': 3}});

    // The host goes to another world: its board starts lower, but the page must take it.
    host.srv.updateSnapshot(makeSnapshot(), 'theirs', {world: 'Other', paused: false});
    host.gate.cache.clear();
    await f.tick();
    b = (await me.get('/api/board')).body;
    assert.ok(b.keys['sc-work-user'].rev > 3);
    assert.deepEqual(b.keys['sc-work-user'].value, []);
    assert.equal((await me.get('/api/status')).body.world.list.at(-1).label, 'Other');
    const old = await set(3, [{key: 'late'}]);
    assert.equal(old.status, 409);
    assert.equal(old.body.keys, undefined);
    assert.equal((await set(b.keys['sc-work-user'].rev, [{key: 'new'}])).status, 200);
    assert.deepEqual(host.board.read('Other').keys['sc-work-user'], {rev: 1, value: [{key: 'new'}]});
    assert.deepEqual(host.board.read('Kim world').keys['sc-work-user'].value, [{key: 'd'}]);

    await me.post('/api/worlds/view', {world: null});
    assert.equal((await set(1, [{key: 'late'}])).status, 409, 'an edit that arrives after leaving');
    assert.equal((await me.get('/api/board')).body.world, 'My world');
    assert.ok(!existsSync(path.join(dir, 'boards')), 'no board was written on this PC');
});

test('a shared factory: a view-only link reads and writes nothing', async (t) => {
    const {host, me} = await both(t);
    const {inv, token} = await host.link('read');
    const key = await me.add(token);
    await me.post('/api/worlds/view', {world: key});
    assert.equal((await me.get('/api/status')).body.world.friend.scope, 'read');
    const r = await me.post('/api/board', {world: key, set: {'sc-work-user': {rev: 0, value: []}}});
    assert.deepEqual(r, {status: 403, body: {error: 'Your link is read-only'}});
    assert.equal(host.board.read('Kim world').rev, 0);
    assert.ok(inv.id);
});

test('a shared factory: sharing stops and comes back, at another address, without a pick', async (t) => {
    const net = internet();
    const host = await hostAt(net);
    const me = await mine(net);
    t.after(() => Promise.all([me.srv.close(), host.srv.close()]));
    const key = await me.add((await host.link()).token);
    await me.post('/api/worlds/view', {world: key});
    const f = me.srv.worlds.friend;
    f.now = () => me.clock.t;
    const world = async () => (await me.get('/api/status')).body.world;
    net.ports.clear();
    await me.round();
    await me.round();
    assert.equal((await world()).friend.state, 'open', 'two misses are nothing');
    await me.round();
    let w = await world();
    assert.deepEqual([w.friend.state, w.from, w.shown, w.list.at(-1).state], ['closed', 'last', key, 'closed']);
    assert.ok(w.time > 0);
    assert.ok((await me.get('/api/live')).body.factories.length, 'the last data stays');
    assert.equal((await me.get('/api/history')).status, 503);
    net.asked.length = 0;
    await me.round();
    assert.equal(net.asked.length, 0, 'a closed one is asked less often');

    // Back at a new address, which the link service knows.
    host.at(TWO);
    net.ports.delete(ONE);
    me.ff.locate = async (id) => {
        me.ff.items.get(id).to = TWO;
        return null;
    };
    me.clock.t += 20000;
    await f.tick();
    w = await world();
    assert.deepEqual([w.friend.state, w.from], ['open', 'live']);
    const two = net.asked.filter((a) => a.host === TWO);
    assert.equal(two[0].path, '/share/redeem');
    assert.equal(two[0].headers.Cookie, undefined, 'the cookie of the old address stays there');

    // The host's companion restarts without its sessions: 401, and one more redeem.
    host.gate.sessions.clear();
    net.asked.length = 0;
    await me.round();
    assert.equal(net.asked.filter((a) => a.path === '/share/redeem').length, 1);
    assert.equal((await world()).friend.state, 'open');
});

test('a shared factory: a revoked link says so, on show and when picked', async (t) => {
    const {host, me} = await both(t);
    const {inv, token} = await host.link();
    const key = await me.add(token);
    await me.post('/api/worlds/view', {world: key});
    const f = me.srv.worlds.friend;
    f.now = () => me.clock.t;
    host.gate.revoke(inv.id);
    await me.round();
    const w = (await me.get('/api/status')).body.world;
    assert.deepEqual([w.friend.state, w.from, w.list.at(-1).state], ['gone', 'last', 'gone']);
    await me.post('/api/worlds/view', {world: null});
    assert.deepEqual(await me.post('/api/worlds/view', {world: key}), {status: 409, body: {error: 'This link no longer works. Ask the host for a new one.'}});
    assert.equal((await me.get('/api/status')).body.world.shown, 'My world');
});

test('a shared factory: closed, full and unknown answer a sentence and leave what is on show', async (t) => {
    const {net, host, me} = await both(t);
    const key = await me.add((await host.link()).token);
    net.ports.clear();
    assert.deepEqual(await me.post('/api/worlds/view', {world: key}), {status: 409, body: {error: 'Kim world is not shared right now'}});
    net.fake = (u) => (u.pathname === '/share/redeem' ? Response.json({error: 'x'}, {status: 409}) : null);
    assert.deepEqual(await me.post('/api/worlds/view', {world: key}), {status: 409, body: {error: 'This link is open on 3 devices. Close one and try again in a minute.'}});
    assert.equal((await me.post('/api/worlds/view', {world: `shared:${'x'.repeat(16)}`})).status, 409);
    assert.equal((await me.get('/api/status')).body.world.shown, 'My world');
});

test('a shared factory: opened five times it stays one device', async (t) => {
    const {host, me} = await both(t);
    const key = await me.add((await host.link()).token);
    for (let i = 0; i < 5; i++) {
        assert.equal((await me.post('/api/worlds/view', {world: key})).status, 200);
        await me.post('/api/worlds/view', {world: null});
    }
    assert.equal(host.gate.sessions.size, 1);
});

test('a shared factory: the link for everyone needs no cookie, and follows what the host allows', async (t) => {
    const {net, host, me} = await both(t);
    const token = 'g'.repeat(43);
    const {createHash} = await import('node:crypto');
    host.gate.general = {tokenHash: createHash('sha256').update(token).digest('hex')};
    const key = await me.add(token);
    const r = await me.post('/api/worlds/view', {world: key});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await me.get('/api/status')).body.world.friend.scope, 'read');
    assert.ok(net.asked.every((a) => !a.headers.Cookie));
    host.gate.setGuestAccess('board');
    assert.equal((await me.post('/api/board', {world: key, set: {'sc-work-user': {rev: 0, value: [{key: 'g'}]}}})).status, 200);
});

test('a shared factory: removing the one on show goes back to the followed world', async (t) => {
    const {host, me} = await both(t);
    const key = await me.add((await host.link()).token);
    await me.post('/api/worlds/view', {world: key});
    assert.equal((await me.post('/api/friend-factories/remove', {id: sharedId(key)})).status, 200);
    await wait(async () => (await me.get('/api/status')).body.world.shown === 'My world', 'back');
    assert.equal((await me.get('/api/status')).body.world.list.length, 1);
    assert.equal(me.ff.sessions.size, 0);
});

test('a shared factory never reaches this host\'s own friends, disk or a restart', async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'fw-'));
    const {host, me} = await both(t, {dir});
    assert.equal((await me.post('/api/share/start', {})).status, 200);
    await me.post('/api/share/address', {url: 'https://mine.trycloudflare.com'});
    const gate = me.srv.share.gates.get('My world');
    const sent = [];
    const onEvent = gate.onEvent.bind(gate);
    gate.onEvent = (e, d) => {
        sent.push([e, d]);
        onEvent(e, d);
    };
    const {token} = await host.link();
    const key = await me.add(token);
    me.srv.static = {belts: [], pipes: []};
    sent.length = 0;
    await me.post('/api/worlds/view', {world: key});
    await me.get('/api/refresh');
    await me.post('/api/board', {world: key, set: {'sc-work-user': {rev: 0, value: []}}});
    const net = internet();
    net.ports.set('mine.trycloudflare.com', gate.port);
    for (const p of ['/api/status', '/api/live', '/api/static', '/api/board', '/share/me']) {
        const body = await (await net.fetch(`https://mine.trycloudflare.com${p}`)).text();
        assert.ok(!body.includes('shared:') && !body.includes('Kim world') && !body.includes('A smelter'), p);
    }
    assert.deepEqual(sent, []);
    assert.equal((await me.post('/api/share/start', {})).status, 409, 'a friend\'s factory is not shared on');
    assert.equal((await me.get('/api/share')).body.world, null);

    me.srv.updateSnapshot(makeSnapshot(), 'mine', {world: 'My world', paused: false});
    await new Promise((r) => setTimeout(r, 100));
    const walk = (d) => readdirSync(d, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const file of walk(dir)) {
        const text = readFileSync(file, 'utf8');
        for (const secret of [key, sharedId(key), 'Kim world', 'A smelter', token]) assert.ok(!text.includes(secret), `${secret} in ${file}`);
    }
    assert.equal(me.store.data.pick, null);
    assert.equal(me.history.daysOf(key), 0);
    const all = JSON.stringify([await me.get('/api/status'), await me.get('/api/friend-factories'), await me.get('/api/worlds')]);
    assert.ok(!all.includes(token) && !all.includes('sc_share'));
});

test('a shared factory: hostile answers show nothing, crash nothing and ask nobody else', async (t) => {
    const {net, host, me} = await both(t);
    const key = await me.add((await host.link()).token);
    const view = () => me.post('/api/worlds/view', {world: key});
    const only = (p, make) => (net.fake = (u) => (u.pathname === p ? make() : null));
    let sent = 0;
    const endless = () => new Response(new ReadableStream({
        pull(c) {
            sent += 1 << 20;
            c.enqueue(new Uint8Array(1 << 20).fill(32));
        },
    }));
    only('/api/live', endless);
    assert.equal((await view()).status, 409);
    assert.ok(sent < 40 * (1 << 20), `stopped after ${sent}`);
    sent = 0;
    only('/share/me', endless);
    assert.equal((await view()).status, 409);
    assert.ok(sent < 4 * (1 << 20));
    for (const body of ['', '[]', 'null', '"x"', '{"factories":5}', '['.repeat(200000)]) {
        only('/api/live', () => new Response(body));
        assert.equal((await view()).status, 409, body.slice(0, 20));
    }
    only('/share/redeem', () => new Response('<h1>403</h1>', {status: 403}));
    me.ff.sessions.clear();
    assert.match((await view()).body.error, /not shared right now/, 'a page of the tunnel is not the host\'s no');
    only('/share/redeem', () => new Response('{"ok":true}', {headers: {'Set-Cookie': '__Host-sc_share=x\ty; Path=/'}}));
    await view();
    assert.equal(me.ff.sessions.get(sharedId(key))?.cookie ?? null, null);

    me.ff.sessions.clear();
    only('/api/live', () => new Response(`{"factories":[5,null,{"id":"m","x":"1","y":2},{"id":"ok","x":1,"y":2,"inputs":"no","rates":7,"__proto__":{"bad":1},"kind":{"a":1}}],
        "areas":{"length":9},"trains":"all","world":"My world","plugins":{"problems":[{"title":"Buy now"}]},"extra":{"a":1},"__proto__":{"admin":true}}`));
    assert.equal((await view()).status, 200);
    const live = (await me.get('/api/live')).body;
    assert.deepEqual(live.factories, [{id: 'ok', x: 1, y: 2, inputs: [], rates: {out: [], in: []}, kind: '', outputs: []}]);
    assert.deepEqual([live.areas, live.trains, live.world, live.plugins, live.extra], [[], [], key, {heard: [], problems: []}, undefined]);
    assert.equal({}.admin, undefined);
    assert.equal((await me.get('/api/resources')).status, 200);
    assert.ok(net.asked.every((a) => a.host === ONE && a.redirect === 'error'));
    const paths = new Set(net.asked.map((a) => a.path));
    for (const p of paths) assert.ok(['/share/me', '/share/redeem', '/api/status', '/api/live', '/api/static', '/api/board'].includes(p), p);
    await assert.rejects(new FriendWorld({...me.ff, items: new Map([['x', {id: 'x', to: '127.0.0.1:8080'}]]), hostOk: me.ff.hostOk, locate: async () => null, note() {}}, 'x').open());
    assert.ok(net.asked.every((a) => a.host === ONE));
});

test('friend data: what an honest host sends comes through whole', async () => {
    const fetchFn = createDemoFetch();
    const d = {};
    for (const e of ['getFactory', 'getExtractor', 'getGenerators', 'getStorageInv', 'getTrainStation', 'getTrains', 'getPlayer', 'getProdStats', 'getSwitches',
        'getBelts', 'getPipes', 'getTrainRails', 'getHypertube', 'getCables', 'getPowerPoles', 'getResourceNode', 'getHyperEntrance', 'getPowerSlug', 'getArtifacts', 'getDropPod']) {
        d[e] = await fetchFn(e, {}).catch(() => []);
    }
    const as = (v) => JSON.parse(JSON.stringify(v));
    const layers = as(liveLayers(d));
    const live = as(cleanLive(layers, 'k'));
    for (const k of Object.keys(layers)) assert.deepEqual(live[k], layers[k], k);
    assert.ok(live.factories.length && live.trains.length);
    const st = as(staticLayers(d));
    assert.deepEqual(as(cleanStatic(st)), st);
    const srv = new CompanionServer({port: 0, fetchFn: async () => []});
    srv.updateSnapshot(makeSnapshot(), '', {world: 'k', paused: false});
    const whole = as(srv.live);
    assert.deepEqual(as(cleanLive(whole, 'k')), {...whole, plugins: {heard: [], problems: []}, sink: whole.sink ?? null});
    assert.equal(cleanHealth(null, 'k').world, 'k');
    assert.deepEqual(cleanHistory({t: [1, 'x', 2], series: {powerUsedMW: [5, 'x'], __proto__: {a: 1}}}).series, {powerUsedMW: [5, null]});
    await srv.close();
});
