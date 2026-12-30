// Sharing per world (src/sharehub.js): a link shows the world it was made for, whatever the host picks or plays.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {CompanionServer} from '../src/server.js';
import {BoardStore} from '../src/board.js';
import {DiscordHook} from '../src/discord.js';
import {HistoryStore} from '../src/history.js';
import {DEMO_WORLD, createDemoWorlds} from '../src/demo.js';
import {makeSnapshot} from './fixtures/load.js';

const A = DEMO_WORLD;
const B = 'Test world';
const J = {'Content-Type': 'application/json'};
const hostOf = (world) => (world === A ? 'a.example' : 'b.example');

function rq(port, {method = 'GET', path: p = '/', host, headers = {}, body = null} = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({host: '127.0.0.1', port, path: p, method, headers: {Host: host, ...headers}}, (res) => {
            let text = '';
            res.on('data', (c) => (text += c));
            res.on('end', () => resolve({status: res.statusCode, headers: res.headers, body: text}));
        });
        req.on('error', reject);
        req.end(body == null ? undefined : JSON.stringify(body));
    });
}

const fakeTunnel = () => ({on() {}, info: () => ({state: 'stopped', found: true, url: null, message: null}), start: async () => {}, stop: async () => {}, detect: async () => true});

async function make(t, {share = {}, dir = null} = {}) {
    const clock = {t: Date.now()};
    const history = new HistoryStore({file: ':memory:'});
    const board = new BoardStore();
    const srv = new CompanionServer({
        port: 0, fetchFn: async () => [], history, board, worlds: createDemoWorlds(), settingsFile: null,
        share: {opts: {port: 0}, dir, joinPage: null, directory: null, now: () => clock.t, tunnel: fakeTunnel, protect: null, ...share},
    });
    srv.port = (await srv.listen()).port;
    t.after(() => srv.close());
    await srv.worlds.init();
    const poll = (world, extra) => srv.updateSnapshot({...makeSnapshot(), time: Date.now()}, 'text', {world}, extra);
    poll(A);
    srv.online = true;
    const origin = `http://127.0.0.1:${srv.port}`;
    const post = (p, body) => fetch(origin + p, {method: 'POST', headers: {...J, Origin: origin}, body: JSON.stringify(body)}).then(async (r) => ({status: r.status, body: await r.json()}));
    const get = (p) => fetch(origin + p).then(async (r) => ({status: r.status, body: await r.json()}));
    /** Share a world and give one friend a link: {gate, get(path), cookie}. */
    const open = async (world, scope = 'board') => {
        assert.equal((await post('/api/share/start', {world})).status, 200);
        assert.equal((await post('/api/share/address', {world, url: `https://${hostOf(world)}`})).status, 200);
        const {body} = await post('/api/share/invite', {world, name: 'Kim', scope});
        const gate = srv.share.gates.get(world);
        const host = hostOf(world);
        const r = await rq(gate.port, {method: 'POST', path: '/share/redeem', host, headers: {...J, Origin: `https://${host}`}, body: {t: body.link.split('#t=')[1]}});
        assert.equal(r.status, 200, r.body);
        const cookie = r.headers['set-cookie'][0].split(';')[0];
        const ask = (p, more = {}) => rq(gate.port, {path: p, host, headers: {Cookie: cookie}, ...more});
        return {gate, cookie, host, link: body.link, ask, json: async (p) => JSON.parse((await ask(p)).body)};
    };
    return {srv, clock, history, board, post, get, poll, open};
}

const worldsSeen = async (f) => {
    const [me, live, status, board] = await Promise.all(['/share/me', '/api/live', '/api/status', '/api/board'].map(f.json));
    return [me.world, live.world, status.health.world, board.world];
};

test('two worlds shared at once each show their own, whatever the host picks or plays', async (t) => {
    const {srv, clock, post, poll, open} = await make(t);
    const a = await open(A);
    const b = await open(B);
    assert.notEqual(a.gate.port, b.gate.port);
    const all = async (what) => {
        clock.t += 60000; // past the short caches
        assert.deepEqual(await worldsSeen(a), [A, A, A, A], what);
        assert.deepEqual(await worldsSeen(b), [B, B, B, B], what);
    };
    await all('A is played');
    assert.equal((await a.json('/api/status')).online, true);
    assert.equal((await b.json('/api/status')).online, false);
    assert.ok((await a.json('/api/live')).factories.length > (await b.json('/api/live')).factories.length);
    await post('/api/worlds/view', {world: B});
    await all('B is picked');
    await post('/api/worlds/view', {world: 'Fresh start'});
    await all('a third world is picked');
    poll(B);
    await all('B is played');
    assert.equal((await b.json('/api/status')).online, true);
    assert.equal((await a.json('/api/status')).online, false);
    assert.ok((await a.json('/api/live')).factories.length, 'A keeps its last state');
    poll('Someone else');
    await all('a third world is played');
    await srv.share.check();
    await all('after the next look at the saves');
});

test('a link of one world opens nothing at the other', async (t) => {
    const {open} = await make(t);
    const a = await open(A);
    const b = await open(B);
    assert.equal((await rq(b.gate.port, {path: '/api/live', host: b.host, headers: {Cookie: a.cookie}})).status, 401);
    assert.equal((await rq(b.gate.port, {path: '/api/live', host: a.host, headers: {Cookie: a.cookie}})).status, 421);
    const tok = a.link.split('#t=')[1];
    assert.equal((await rq(b.gate.port, {method: 'POST', path: '/share/redeem', host: b.host, headers: {...J, Origin: `https://${b.host}`}, body: {t: tok}})).status, 403);
    const guest = JSON.parse((await rq(b.gate.port, {path: '/api/live', host: b.host})).body);
    assert.equal(guest.world, B, 'the bare address shows its own world too');
});

test('history, forecast and the work list stay with the world of the link', async (t) => {
    const {srv, history, board, open} = await make(t);
    history.owner = A;
    const now = Date.now();
    for (const [world, n] of [[A, 5], [B, 2]]) for (let i = 1; i <= n; i++) history.insertRow(now - i * 60000 - (world === B ? 5000 : 0), {}, world);
    const a = await open(A);
    const b = await open(B);
    assert.equal((await a.json('/api/history/info')).samples, 5);
    const info = await b.json('/api/history/info');
    assert.equal(info.samples, 2);
    assert.equal(info.sizeBytes, null);
    assert.equal((await b.ask('/api/forecast')).status, 404);
    const write = (f, world) => f.ask('/api/board', {method: 'POST', headers: {...J, Cookie: f.cookie, Origin: `https://${f.host}`}, body: {world, set: {'sc-work-user': {rev: 0, value: []}}}});
    const said = [];
    for (const f of [a, b]) f.gate.streams.add({res: {writableLength: 0, write: (x) => said.push([f.host, JSON.parse(x.split('data: ')[1]).world]), end() {}}, only: new Set(['board']), sent: {}});
    assert.equal((await write(b, A)).status, 409);
    assert.equal((await write(b, B)).status, 200);
    assert.equal(board.read(A).keys['sc-work-user']?.rev ?? 0, 0);
    assert.deepEqual(said, [[b.host, B]]);
    srv.share.gates.forEach((g) => g.streams.clear());
});

test('a poll that may hold two worlds is not shown to friends', async (t) => {
    const {srv, clock, poll, open} = await make(t);
    const a = await open(A);
    const before = srv.live;
    poll(A, {sure: false}); // no name in the answer
    assert.notEqual(srv.live, before);
    assert.equal(a.gate.host.live, before);
    poll(B, {sure: false}); // the first poll after a change
    clock.t += 60000;
    assert.equal((await a.json('/api/live')).world, A);
    assert.equal(a.gate.host.live, before);
    const b = srv.share.gates.get(B);
    assert.equal(b?.host.live ?? null, null);
    poll(B);
    assert.equal(srv.held, null);
    assert.equal(a.gate.host.own, false);
    assert.equal(a.gate.host.live, before, 'A keeps the state from before the change');
});

test('map layers wait for a poll that says whose they are', async (t) => {
    const {srv, poll, open} = await make(t);
    const a = await open(A);
    const mine = {belts: [{id: 'a'}]};
    Object.assign(srv, {static: mine, staticAt: Date.now() - 1000, staticFromSave: false});
    poll(A);
    assert.equal(a.gate.host.static, mine);
    // The game loaded B and its layers came in before the poll that notices it.
    Object.assign(srv, {static: {belts: [{id: 'b'}]}, staticAt: Date.now() - 1});
    assert.equal(a.gate.host.static, mine);
    poll(B, {sure: false});
    assert.deepEqual(a.gate.host.static, mine, 'the layers from before the change stay');
    // Layers from the newest save, which is of another world.
    Object.assign(srv, {staticOf: {layers: {belts: [{id: 'c'}]}, world: 'Other'}});
    assert.notDeepEqual(a.gate.host.static, {belts: [{id: 'c'}]});
});

test('alerts go to the friends and the Discord channel of the world they are about', async (t) => {
    const sent = {};
    const hooks = [];
    const {srv, post, open, poll} = await make(t, {share: {discord: () => {
        const h = new DiscordHook({protect: (x) => x, unprotect: (x) => x});
        hooks.push(h);
        return h;
    }}});
    const a = await open(A);
    const b = await open(B);
    for (const [w, f] of [[A, a], [B, b]]) {
        assert.equal((await post('/api/share/discord', {world: w, url: `https://discord.com/api/webhooks/1/${'x'.repeat(30)}`})).status, 200);
        f.gate.discord.send = async (list) => (sent[w] ??= []).push(...list.map((x) => x.title));
    }
    srv.addAlerts([{key: '1', kind: 'fuse', title: 'in A'}]);
    srv.addAlerts([{key: '2', kind: 'fuse', title: 'in B'}], {world: B, sure: false}); // raised before the server knows of the change
    poll(B, {sure: false});
    srv.addAlerts([{key: '3', kind: 'fuse', title: 'later in B'}], {world: B});
    srv.addAlerts([{key: 'test', kind: 'test', test: true, title: 'test'}]);
    assert.deepEqual(sent, {[A]: ['in A'], [B]: ['in B', 'later in B', 'test']});
    assert.deepEqual((await a.json('/api/alerts')).map((x) => x.title), []);
    assert.deepEqual((await b.json('/api/alerts')).map((x) => x.title).filter((x) => x !== 'test'), ['later in B']);
});

test('the host routes follow the world on show, or the one they name', async (t) => {
    const {srv, post, get, open} = await make(t);
    await open(A);
    let r = (await get('/api/share')).body;
    assert.deepEqual([r.world, r.on, r.invites.length], [A, true, 1]);
    await post('/api/worlds/view', {world: B});
    r = (await get('/api/share')).body;
    assert.deepEqual([r.world, r.on, r.invites.length, r.address], [B, false, 0, null]);
    assert.deepEqual(r.sharing.map((s) => [s.world, s.friends]), [[A, 1]], 'the strip still names the shared one');
    // A click made just before the switch reaches the world it was made in.
    await post('/api/share/options', {world: A, showInventory: true});
    assert.equal((await get('/api/share')).body.options.showInventory, false);
    assert.equal((await get(`/api/share?world=${encodeURIComponent(A)}`)).body.options.showInventory, true);
    for (const world of ['shared:abc', 'Nowhere', 'Co-op factory']) assert.equal((await post('/api/share/start', {world})).status, 409, world);
    const same = await post('/api/share/address', {world: B, url: 'https://a.example:8443'});
    assert.equal(same.status, 409);
    assert.match(same.body.error, /already uses this address/);
    await post('/api/share/start', {world: B});
    assert.equal((await get('/api/share')).body.sharing.length, 2);
    for (const world of [A, B]) assert.equal((await post('/api/share/stop', {world})).status, 200);
    assert.equal(srv.share.on, false);
});

test('starting twice at once leaves one listener, and stop closes it', async (t) => {
    const {srv, post} = await make(t);
    await Promise.all([post('/api/share/start', {world: A}), post('/api/share/start', {world: A})]);
    const {port} = srv.share.gates.get(A);
    await post('/api/share/stop', {world: A});
    await assert.rejects(rq(port, {host: 'a.example'}), /ECONNREFUSED/);
});

test('a port in use by another program is skipped, unless your own tunnel points at it', async (t) => {
    const busy = http.createServer();
    await new Promise((r) => busy.listen(0, '127.0.0.1', r));
    t.after(() => busy.close());
    const {port} = busy.address();
    const m = await make(t, {share: {opts: {port}}});
    assert.equal((await m.post('/api/share/address', {world: B, url: 'https://b.example'})).status, 200);
    const own = await m.post('/api/share/start', {world: B});
    assert.equal(own.status, 409);
    assert.match(own.body.error, /is in use/);
    const r = await m.post('/api/share/start', {world: A});
    assert.equal(r.status, 200);
    assert.ok(r.body.port > port);
    assert.equal(r.body.options.port, r.body.port);
});

test("a share port never takes the game mod's, also not one saved earlier", async (t) => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'sc-hub-')), 'shares');
    const one = await make(t, {dir, share: {opts: {port: 8093}}});
    assert.equal((await one.post('/api/share/address', {world: A, url: 'https://a.example'})).status, 200);
    assert.equal(one.srv.share.gates.get(A).opts.port, 8094);

    const file = path.join(dir, readdirSync(dir).find((f) => f.endsWith('.json')));
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    saved.address = null;
    saved.options.port = 8093;
    writeFileSync(file, JSON.stringify(saved));
    const two = await make(t, {dir, share: {opts: {port: 8092}}});
    assert.equal(two.srv.share.gates.get(A).opts.port, 8092);
});

test('each world keeps its own port, links and options over a restart', async (t) => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'sc-hub-')), 'shares');
    const share = {opts: {port: 18092}};
    const one = await make(t, {dir, share});
    await one.post('/api/share/options', {world: A, showInventory: true});
    await one.post('/api/share/options', {world: B, autoOffHours: 0});
    await one.srv.close();
    const two = await make(t, {dir, share});
    const opts = async (w) => (await two.get(`/api/share?world=${encodeURIComponent(w)}`)).body.options;
    assert.deepEqual([(await opts(A)).port, (await opts(A)).showInventory, (await opts(A)).autoOffHours], [18092, true, 4]);
    assert.deepEqual([(await opts(B)).port, (await opts(B)).showInventory, (await opts(B)).autoOffHours], [18093, false, 0]);
    assert.equal((await opts('Fresh start')).port, 18094);
});

test('links from before go to the world they showed, once, with their options', async (t) => {
    const root = mkdtempSync(path.join(tmpdir(), 'sc-hub-'));
    const dir = path.join(root, 'shares');
    const legacy = {file: path.join(root, 'share.json'), discord: path.join(root, 'share-discord.dat')};
    writeFileSync(legacy.file, JSON.stringify({version: 1, invites: [{id: 'x1', name: 'Kim', scope: 'read', tokenHash: 'h', createdAt: 1, expiresAt: null}], sessions: [], seq: 7}));
    writeFileSync(legacy.discord, 'secret');
    const share = {legacy, opts: {port: 0, showInventory: true}, discord: (file) => new DiscordHook({file})};
    const one = await make(t, {dir, share});
    const of = async (m, w) => (await m.get(`/api/share?world=${encodeURIComponent(w)}`)).body;
    const a = await of(one, A); // the newest save
    assert.deepEqual([a.invites.map((i) => i.name), a.options.showInventory, a.discord.set], [['Kim'], true, true]);
    const b = await of(one, B);
    assert.deepEqual([b.invites, b.options.showInventory, b.discord.set], [[], false, false]);
    assert.ok(!existsSync(legacy.file) && !existsSync(legacy.discord));
    await one.srv.close();
    const two = await make(t, {dir, share});
    assert.equal((await of(two, A)).invites.length, 1);
});

test('a deleted world takes its links along, also when the link service is away', async (t) => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'sc-hub-')), 'shares');
    let up = true;
    const records = [];
    const xor = {protect: async (x) => `p${x}`, unprotect: async (x) => x.slice(1)};
    const share = {joinPage: 'https://satiscope.app/join/', directory: 'https://links.example', ...xor, fetch: async (_, o) => {
        if (!up) throw new Error('away');
        records.push(JSON.parse(o.body));
        return {ok: true};
    }};
    const m = await make(t, {dir, share});
    await m.post('/api/share/address', {world: B, url: 'https://two-words.trycloudflare.com'});
    await m.post('/api/share/invite', {world: B, name: 'Kim'});
    const gate = m.srv.share.gates.get(B);
    await gate.publishing;
    assert.equal(Object.keys(records.at(-1).entries).length, 1);
    up = false;
    await m.post('/api/worlds/delete', {world: B});
    await gate.publishing;
    const [file] = readdirSync(dir);
    const kept = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
    assert.deepEqual([kept.forgotten, kept.invites, kept.address], [true, [], null]);
    up = true;
    await gate.publish();
    assert.equal(Object.keys(records.at(-1).entries).length, 0);
    assert.deepEqual(readdirSync(dir), []);
    // Sharing it again starts clean.
    await m.post('/api/share/options', {world: B, autoOffHours: 1});
    assert.equal(readdirSync(dir).length, 1);
});
