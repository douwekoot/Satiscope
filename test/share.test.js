import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {CompanionServer} from '../src/server.js';
import {ROUTES, SHARE_DEFAULTS, cleanShareSettings} from '../src/share.js';
import {Tunnel, reachable} from '../src/tunnel.js';
import devrestart from '../electron/devrestart.cjs';
import {BoardStore} from '../src/board.js';
import {DiscordHook} from '../src/discord.js';
import {HistoryStore} from '../src/history.js';
import {makeSnapshot} from './fixtures/load.js';

const {restartWhenNotSharing} = devrestart;

const HOST = 'friends.example';
const ORIGIN = `https://${HOST}`;

function rq(port, {method = 'GET', path: p = '/', host = HOST, headers = {}, body = null} = {}) {
    return new Promise((resolve, reject) => {
        const data = body == null ? null : typeof body === 'string' ? body : JSON.stringify(body);
        const req = http.request({host: '127.0.0.1', port, path: p, method, headers: {Host: host, ...headers}}, (res) => {
            let text = '';
            res.on('data', (c) => (text += c));
            res.on('end', () => resolve({status: res.statusCode, headers: res.headers, body: text}));
        });
        req.on('error', reject);
        if (data != null) req.write(data);
        req.end();
    });
}

const J = {'Content-Type': 'application/json'};

async function make({share = {}, board = null, health = {world: 'World A'}} = {}) {
    const clock = {t: Date.now()};
    const srv = new CompanionServer({
        port: 0,
        fetchFn: async () => [],
        share: {opts: {port: 0}, board, now: () => clock.t, joinPage: null, ...share}, // null: no contact with the live link service
    });
    const addr = await srv.listen();
    srv.port = addr.port;
    srv.updateSnapshot(makeSnapshot(), 'summary text', health);
    srv.static = {belts: [{id: 'b1', path: [0, 0, 100, 0]}], pipes: [], rails: []};
    await srv.share.start();
    srv.share.setAddress(ORIGIN);
    const gate = srv.share;
    const friend = async ({scope = 'read', name = 'Kim', days} = {}) => {
        const inv = await gate.createInvite({name, scope, days});
        const tok = inv.link.split('#t=')[1];
        const r = await rq(gate.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN}, body: {t: tok}});
        assert.equal(r.status, 200, r.body);
        const cookie = r.headers['set-cookie'][0].split(';')[0];
        return {inv, tok, cookie, setCookie: r.headers['set-cookie'][0], get: (p, extra = {}) => rq(gate.port, {path: p, headers: {Cookie: cookie, ...extra}})};
    };
    return {srv, gate, clock, friend};
}

test('share: off until started, loopback only, Host pinned to the address', async (t) => {
    const {srv, gate} = await make();
    t.after(() => srv.close());
    assert.equal(gate.http.address().address, '127.0.0.1');
    assert.equal((await rq(gate.port, {path: '/join', host: 'evil.example'})).status, 421);
    assert.equal((await rq(gate.port, {path: '/join', host: `127.0.0.1:${gate.port}`})).status, 421);
    assert.equal((await rq(gate.port, {path: '/join'})).status, 200);
    gate.clearAddress();
    assert.equal((await rq(gate.port, {path: '/join'})).status, 421);
    const fresh = new CompanionServer({port: 0, fetchFn: async () => [], share: {opts: {port: 0}}});
    assert.equal(fresh.share.on, false);
    assert.equal(fresh.share.info().on, false);
});

test('share: the address alone reads the followed world and writes nothing', async (t) => {
    const board = new BoardStore();
    const {srv, gate} = await make({board});
    t.after(() => srv.close());
    for (const p of ['/api/status', '/api/static', '/api/board']) assert.equal((await rq(gate.port, {path: p})).status, 200, p);
    const me = JSON.parse((await rq(gate.port, {path: '/share/me'})).body);
    assert.deepEqual([me.name, me.scope, me.general], ['Guest', 'read', true]);
    for (const p of ['/api/settings', '/api/share', '/api/backups']) assert.equal((await rq(gate.port, {path: p})).status, 404, p);
    const write = (headers = {}) => rq(gate.port, {method: 'POST', path: '/api/board', headers: {...J, Origin: ORIGIN, ...headers}, body: {set: {'sc-work-user': {rev: 0, value: [{key: 'g'}]}}}});
    assert.equal((await write()).status, 403, 'Viewer');
    gate.setGuestAccess('board');
    assert.equal((await write({Origin: 'https://evil.example'})).status, 403, 'other Origin');
    assert.equal((await write()).status, 200, 'Editor');
    await gate.stop();
    assert.equal(gate.info().guestAccess, 'read', 'Editor ends with sharing');
});

test('share: a cookie that stopped matching gets 401 on calls, and loading the page drops it', async (t) => {
    const {srv, gate} = await make();
    t.after(() => srv.close());
    const headers = {Cookie: '__Host-sc_share=AAAAAAAAAAAAAAAAAAAAAAAA'};
    assert.equal((await rq(gate.port, {path: '/api/live', headers})).status, 401);
    const page = await rq(gate.port, {path: '/', headers});
    assert.match(page.headers['set-cookie'][0], /^__Host-sc_share=; .*Max-Age=0$/);
});

test('share: the host can copy a link again, which opens it for another 24 h', async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'share-'));
    const file = path.join(dir, 'share.json');
    const protect = async (x) => `enc:${Buffer.from(x).toString('base64')}`;
    const unprotect = async (x) => Buffer.from(x.slice(4), 'base64').toString();
    const {srv, gate, clock} = await make({share: {file, protect, unprotect}});
    t.after(() => srv.close());
    const {id, link} = await gate.createInvite({name: 'Kim'});
    assert.ok(!readFileSync(file, 'utf8').includes(link.split('#t=')[1]), 'the token is not on disk in clear');
    clock.t += 25 * 3600000;
    gate.tokens.clear(); // as after a restart
    assert.deepEqual(await gate.link(id), {id, link});
    const r = await rq(gate.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN}, body: {t: link.split('#t=')[1]}});
    assert.equal(r.status, 200);
    delete gate.invites.get(id).tokenEnc; // an invite made before links were kept
    gate.tokens.clear();
    const renewed = await gate.link(id);
    assert.equal(renewed.renewed, true);
    assert.notEqual(renewed.link, link);
    clock.t += 30 * 86400000;
    await assert.rejects(gate.link(id), /expired/);
});

test('share: invite is redeemed once into a Secure HttpOnly cookie, the token is stored hashed', async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'share-'));
    const file = path.join(dir, 'share.json');
    const {srv, gate, friend} = await make({share: {file}});
    t.after(() => srv.close());
    const f = await friend();
    assert.match(f.inv.link, /^https:\/\/friends\.example\/join#t=[\w-]{20,}$/);
    const raw = readFileSync(file, 'utf8');
    assert.ok(!raw.includes(f.tok), 'the token is not on disk');
    assert.ok(!raw.includes(f.cookie.split('=')[1]), 'the session token is not on disk');
    const r = await rq(gate.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN}, body: {t: f.tok}});
    assert.match(r.headers['set-cookie'][0], /^__Host-sc_share=[\w-]+; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=\d+$/);
    const me = JSON.parse((await f.get('/share/me')).body);
    assert.deepEqual([me.name, me.scope, me.world], ['Kim', 'read', 'World A']);
    const info = gate.info().invites[0];
    assert.equal(info.opened, true);
    assert.equal(JSON.stringify(info).includes(f.tok), false);
});

test('share: redeem needs JSON, a matching Origin and a good token, and says the same for every failure', async (t) => {
    const {srv, gate, clock} = await make();
    t.after(() => srv.close());
    const {link} = await gate.createInvite({name: 'Mara'});
    const tok = link.split('#t=')[1];
    const go = (o) => rq(gate.port, {method: 'POST', path: '/share/redeem', ...o});
    assert.equal((await go({headers: J, body: {t: tok}})).status, 403, 'no Origin');
    assert.equal((await go({headers: {...J, Origin: 'https://evil.example'}, body: {t: tok}})).status, 403, 'other Origin');
    assert.equal((await go({headers: {'Content-Type': 'text/plain', Origin: ORIGIN}, body: JSON.stringify({t: tok})})).status, 403, 'not JSON');
    const unknown = await go({headers: {...J, Origin: ORIGIN}, body: {t: 'nope'}});
    clock.t += 25 * 3600000; // never opened within 24 h
    const late = await go({headers: {...J, Origin: ORIGIN}, body: {t: tok}});
    assert.equal(unknown.status, 403);
    assert.equal(late.status, 403);
    assert.equal(unknown.body, late.body);
});

test('share: a renewed link works again, an expired invite stops its session', async (t) => {
    const {srv, gate, clock, friend} = await make();
    t.after(() => srv.close());
    const f = await friend();
    const again = (await gate.rotate(f.inv.id)).link.split('#t=')[1];
    const old = await rq(gate.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN}, body: {t: f.tok}});
    assert.equal(old.status, 403, 'the old link no longer works');
    const ok = await rq(gate.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN}, body: {t: again}});
    assert.equal(ok.status, 200);
    assert.equal((await f.get('/api/status')).status, 200, 'the open session stays');
    clock.t += 8 * 86400000;
    assert.equal((await f.get('/api/status')).status, 401, 'expired with the invite');
});

test('share: a link without an end date keeps working until it is revoked', async (t) => {
    const {srv, gate, clock, friend} = await make();
    t.after(() => srv.close());
    await assert.rejects(gate.createInvite({name: 'Kim', days: null}), RangeError);
    await assert.rejects(gate.createInvite({name: 'Kim', days: -1}), RangeError);
    assert.throws(() => cleanShareSettings({expiryDays: 0}), RangeError, 'never the default');
    const f = await friend({days: 0});
    assert.match(f.setCookie, /Max-Age=34560000$/);
    assert.deepEqual(gate.info().invites.map((i) => [i.expiresAt, i.expired]), [[null, false]]);
    clock.t += 399 * 86400000;
    assert.equal((await f.get('/api/status')).status, 200);
    clock.t += 2 * 86400000;
    assert.equal((await f.get('/api/status')).status, 401, 'the browser has dropped the cookie by now, so a copy of it ends too');
    const again = (await gate.link(f.inv.id)).link.split('#t=')[1];
    assert.equal(again, f.tok, 'the same link');
    const r = await rq(gate.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN}, body: {t: again}});
    const cookie = r.headers['set-cookie'][0].split(';')[0];
    const status = () => rq(gate.port, {path: '/api/status', headers: {Cookie: cookie}}).then((x) => x.status);
    assert.equal(await status(), 200);
    await gate.rotate(f.inv.id);
    assert.equal(await status(), 401, 'a new link ends what the old one opened');
    gate.revoke(f.inv.id);
    assert.equal(gate.info().invites.length, 0);
});

test('share: an invite whose end date cannot be read counts as expired', async (t) => {
    const {srv, gate, friend} = await make();
    t.after(() => srv.close());
    const f = await friend();
    for (const bad of [undefined, NaN, 'never', false]) {
        gate.invites.get(f.inv.id).expiresAt = bad;
        assert.equal(gate.info().invites[0].expired, true, String(bad));
    }
    assert.equal((await f.get('/api/status')).status, 401);
});

test('share: at most 3 sessions per invite, the oldest is dropped', async (t) => {
    const {srv, gate} = await make();
    t.after(() => srv.close());
    const {link} = await gate.createInvite({name: 'Kim'});
    const tok = link.split('#t=')[1];
    const cookies = [];
    for (let i = 0; i < 4; i++) {
        const r = await rq(gate.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN}, body: {t: tok}});
        cookies.push(r.headers['set-cookie'][0].split(';')[0]);
    }
    const status = (c) => rq(gate.port, {path: '/api/status', headers: {Cookie: c}}).then((r) => r.status);
    assert.equal(await status(cookies[0]), 401);
    for (const c of cookies.slice(1)) assert.equal(await status(c), 200);
});

test('share: guessing is limited per address', async (t) => {
    const {srv, gate} = await make();
    t.after(() => srv.close());
    let last;
    for (let i = 0; i < 12; i++) {
        last = await rq(gate.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN, 'X-Forwarded-For': '203.0.113.9'}, body: {t: `guess${i}`}});
    }
    assert.equal(last.status, 429);
    const other = await rq(gate.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN, 'X-Forwarded-For': '203.0.113.10'}, body: {t: 'x'}});
    assert.equal(other.status, 403, 'another address is not blocked');
});

test('share: friends read the followed world, never the picked one', async (t) => {
    const {srv, friend} = await make();
    t.after(() => srv.close());
    const f = await friend();
    srv.worlds = {view: {live: {factories: [], areas: [], players: [{name: 'picked'}], world: 'Other'}, health: {world: 'Other'}, static: {belts: []}, summaryText: 'other'}};
    const live = JSON.parse((await f.get('/api/live')).body);
    assert.equal(live.world, 'World A');
    assert.ok(live.factories.length > 0);
    assert.equal(JSON.parse((await f.get('/api/status')).body).health.world, 'World A');
    assert.equal(JSON.parse((await f.get('/share/me')).body).world, 'World A');
    srv.worlds = null;
});

test('share: inventories are hidden unless the host allows them', async (t) => {
    const {srv, gate, friend} = await make();
    t.after(() => srv.close());
    assert.ok(srv.live.players.some((p) => p.inv?.length), 'the host sees inventories');
    const f = await friend();
    const hidden = JSON.parse((await f.get('/api/live')).body);
    assert.ok(hidden.players.length > 0);
    assert.ok(hidden.players.every((p) => !('inv' in p) && 'name' in p && 'dead' in p));
    gate.setOptions({showInventory: true});
    const shown = JSON.parse((await f.get('/api/live')).body);
    assert.ok(shown.players.some((p) => p.inv?.length));
});

test('share: the status holds no paths and no host details', async (t) => {
    const {srv, friend} = await make();
    t.after(() => srv.close());
    srv.save = {file: 'C:\\Users\\Host\\AppData\\Local\\FactoryGame\\Saved\\SaveGames\\76561198000000000\\a.sav', time: 5, world: 'World A', rates: 'game'};
    srv.summaryText = 'C:\\secret';
    const f = await friend();
    const s = JSON.parse((await f.get('/api/status')).body);
    assert.deepEqual(Object.keys(s.save), ['time', 'world']);
    assert.equal(s.summary, '');
    assert.deepEqual(s.sources, []);
    assert.equal(s.game, null);
    assert.equal(s.world, undefined);
});

test('share: no allowed reply holds a local path, a Steam id or the user name', async (t) => {
    const {srv, friend} = await make();
    t.after(() => srv.close());
    srv.save = {file: 'C:\\Users\\Host\\AppData\\x.sav', time: 5, world: 'World A'};
    srv.alerts.push({kind: 'fuse', title: 'Fuse', body: 'A circuit lost power', target: {}});
    const f = await friend();
    const bad = /[A-Za-z]:\\|AppData|\/Users\/|\/home\/|7656119\d{10}|Host\\/;
    for (const p of ['/api/status', '/api/live', '/api/static', '/api/doctor', '/api/alerts', '/api/tips', '/api/forecast', '/api/resources', '/api/history', '/api/history/info', '/share/me']) {
        const r = await f.get(p);
        assert.notEqual(r.status, 500, p);
        assert.doesNotMatch(r.body, bad, p);
    }
});

test('share: the main server has no route that the share table has not decided', () => {
    const src = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
    const found = new Set();
    for (const m of src.matchAll(/p === '(\/[^']*)'/g)) found.add(m[1]);
    for (const m of src.matchAll(/p\.startsWith\('(\/[^']*)'\)/g)) found.add(m[1]);
    const norm = (r) => (r.length > 1 ? r.replace(/\/$/, '') : r);
    const decided = new Set([...ROUTES.allow, ...ROUTES.deny].map(norm));
    const open = [...found].map(norm).filter((r) => !decided.has(r));
    assert.deepEqual(open, [], 'decide these routes in src/share.js ROUTES (allow or deny)');
    for (const r of ROUTES.allow) assert.ok(!ROUTES.deny.includes(r), r);
});

test('share: routes that are not on the list answer 404 to a friend, for every method', async (t) => {
    const {srv, friend} = await make();
    t.after(() => srv.close());
    const f = await friend({scope: 'board'});
    for (const p of ['/api/settings', '/api/refresh', '/api/backups', '/api/update', '/api/models', '/api/worlds', '/api/server/x', '/api/share',
        '/api/game/launch', '/api/stop', '/map', '/map.js', '/model', '/../package.json', '/api/areas/edit']) {
        assert.equal((await f.get(p)).status, 404, p);
    }
    for (const p of ['/api/settings', '/api/backups/restore', '/api/areas/edit', '/api/game/quit', '/api/share/invite', '/api/stop']) {
        const r = await rq(srv.share.port, {method: 'POST', path: p, headers: {...J, Origin: ORIGIN, Cookie: f.cookie}, body: {}});
        assert.equal(r.status, 404, p);
    }
});

test('share: the board takes writes only with the board scope, same Origin and JSON', async (t) => {
    const writes = [];
    const board = {
        read: (w) => ({world: w, rev: 3, tasks: []}),
        write: (w, b, who) => {
            writes.push([w, b, who.name]);
            return b.rev === 0 ? {status: 409, body: {error: 'Someone changed this task'}} : {status: 200, body: {rev: 4}};
        },
    };
    const {srv, gate, friend} = await make({board});
    t.after(() => srv.close());
    const ro = await friend({name: 'Read'});
    const rw = await friend({scope: 'board', name: 'Board'});
    assert.equal(JSON.parse((await ro.get('/api/board')).body).rev, 3);
    const post = (f, o = {}) => rq(gate.port, {method: 'POST', path: '/api/board', headers: {...J, Origin: ORIGIN, Cookie: f.cookie, ...o}, body: {rev: 1}});
    assert.equal((await post(ro)).status, 403);
    assert.equal((await post(rw, {Origin: 'https://evil.example'})).status, 403);
    assert.equal((await post(rw, {'Content-Type': 'text/plain'})).status, 403);
    assert.equal(writes.length, 0);
    assert.equal((await post(rw)).status, 200);
    assert.deepEqual(writes, [['World A', {rev: 1}, 'Board']]);
    const stale = await rq(gate.port, {method: 'POST', path: '/api/board', headers: {...J, Origin: ORIGIN, Cookie: rw.cookie}, body: {rev: 0}});
    assert.equal(stale.status, 409);
    const big = await rq(gate.port, {method: 'POST', path: '/api/board', headers: {...J, Origin: ORIGIN, Cookie: rw.cookie}, body: JSON.stringify({x: 'a'.repeat(300000)})});
    assert.equal(big.status, 400);
});

test('share: revoking an invite ends its stream and its cookie at once', async (t) => {
    const {srv, gate, friend} = await make();
    t.after(() => srv.close());
    const f = await friend();
    const keep = await friend({name: 'Mara'});
    const ended = (c) => new Promise((resolve) => {
        const req = http.get({host: '127.0.0.1', port: gate.port, path: '/api/events', headers: {Host: HOST, Cookie: c}}, (res) => {
            res.on('data', () => {
            });
            res.on('end', () => resolve(true));
            res.on('close', () => resolve(true));
            res.resume();
            setTimeout(() => resolve(false), 1500).unref();
        });
        req.on('error', () => resolve(true));
    });
    const pending = ended(f.cookie);
    const other = ended(keep.cookie);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(gate.streams.size, 2);
    gate.revoke(f.inv.id);
    assert.equal(await pending, true);
    assert.equal((await f.get('/api/status')).status, 401);
    assert.equal((await keep.get('/api/status')).status, 200);
    assert.equal(gate.streams.size, 1);
    gate.stop();
    assert.equal(await other, true);
});

test('share: the event stream carries only the allowed events', async (t) => {
    const {srv, gate, friend} = await make();
    t.after(() => srv.close());
    const f = await friend();
    const seen = [];
    await new Promise((resolve) => {
        const req = http.get({host: '127.0.0.1', port: gate.port, path: '/api/events', headers: {Host: HOST, Cookie: f.cookie}}, (res) => {
            res.setEncoding('utf8');
            res.on('data', (c) => {
                for (const m of c.matchAll(/event: (\w+)/g)) seen.push(m[1]);
            });
        });
        req.on('error', () => {
        });
        setTimeout(() => {
            srv.broadcast('settings', {overlay: {}});
            srv.broadcast('update', {x: 1});
            srv.broadcast('server', {x: 1});
            srv.broadcast('alerts', [{kind: 'fuse'}]);
            setTimeout(() => {
                req.destroy();
                resolve();
            }, 150);
        }, 100);
    });
    assert.ok(seen.includes('status'));
    assert.ok(seen.includes('alerts'));
    for (const bad of ['settings', 'update', 'server']) assert.ok(!seen.includes(bad), bad);
    assert.ok(!srv.clients.size, 'friends are not in the main server stream list');
});

test('share: the host routes need the same-origin guard and make links', async (t) => {
    const {srv} = await make();
    t.after(() => srv.close());
    const mine = {Host: `127.0.0.1:${srv.port}`, Origin: `http://127.0.0.1:${srv.port}`, ...J};
    const bare = await rq(srv.port, {method: 'POST', path: '/api/share/invite', host: mine.Host, headers: J, body: {name: 'Kim'}});
    assert.equal(bare.status, 403);
    const ok = await rq(srv.port, {method: 'POST', path: '/api/share/invite', host: mine.Host, headers: {Origin: mine.Origin, ...J}, body: {name: 'Kim', scope: 'board', days: 3}});
    assert.equal(ok.status, 200);
    const body = JSON.parse(ok.body);
    assert.match(body.link, /^https:\/\/friends\.example\/join#t=/);
    assert.equal(body.info.invites[0].scope, 'board');
    assert.equal(JSON.stringify(body.info).includes(body.link.split('#t=')[1]), false, 'info never holds the token');
    const badName = await rq(srv.port, {method: 'POST', path: '/api/share/invite', host: mine.Host, headers: {Origin: mine.Origin, ...J}, body: {name: ''}});
    assert.equal(badName.status, 400);
    const get = JSON.parse((await rq(srv.port, {path: '/api/share', host: mine.Host})).body);
    assert.equal(get.on, true);
    assert.equal(get.invites.length, 1);
});

test('share: addresses must be https (or loopback http), without a login', () => {
    const srv = new CompanionServer({port: 0, fetchFn: async () => [], share: {opts: {port: 0}}});
    const g = srv.share;
    assert.throws(() => g.setAddress('http://friends.example'), RangeError);
    assert.throws(() => g.setAddress('https://a:b@friends.example'), RangeError);
    assert.throws(() => g.setAddress('nonsense'), RangeError);
    assert.equal(g.setAddress('https://quiet-maple.trycloudflare.com/x?y=1'), 'https://quiet-maple.trycloudflare.com');
    assert.equal(g.setAddress('http://127.0.0.1:9000'), 'http://127.0.0.1:9000');
});

test('share: options are checked', () => {
    assert.deepEqual(cleanShareSettings({}), SHARE_DEFAULTS);
    assert.equal(cleanShareSettings({showInventory: true}).showInventory, true);
    assert.throws(() => cleanShareSettings({showInventory: 'yes'}), RangeError);
    assert.throws(() => cleanShareSettings({autoOffHours: 100}), RangeError);
    assert.throws(() => cleanShareSettings({expiryDays: 0}), RangeError);
    assert.throws(() => cleanShareSettings({nope: 1}), RangeError);
    assert.throws(() => cleanShareSettings(null), RangeError);
});

test('share: sharing turns itself off after the set time', async (t) => {
    const {srv, gate} = await make({share: {opts: {port: 0, autoOffHours: 0.0001}}});
    t.after(() => srv.close());
    assert.ok(gate.offAt > Date.now() - 1000);
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(gate.on, false);
});

test('tunnel: reads the address a program prints and stops only its own process', async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tun-'));
    const script = path.join(dir, 'fake.js');
    writeFileSync(script, "console.error('INF +------+'); console.error('https://quiet-maple-lamp-1.trycloudflare.com'); setInterval(() => {}, 1000);");
    const tun = new Tunnel({command: process.execPath, args: () => [script], check: async () => true});
    assert.equal(await tun.detect(), true);
    const got = new Promise((resolve) => tun.once('url', resolve));
    await tun.start(1234);
    assert.equal(await got, 'https://quiet-maple-lamp-1.trycloudflare.com');
    assert.equal(tun.info().state, 'running');
    await tun.stop();
    assert.equal(tun.info().state, 'stopped');
    assert.equal(tun.info().url, null);
    const none = new Tunnel({command: 'definitely-not-installed-xyz'});
    assert.equal(await none.detect(), false);
    assert.equal(none.info().state, 'notfound');
});

test('tunnel: the gate takes the tunnel address and drops it when the tunnel stops', async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tun-'));
    const script = path.join(dir, 'fake.js');
    writeFileSync(script, "console.log('https://calm-river-2.trycloudflare.com'); setInterval(() => {}, 1000);");
    const tun = new Tunnel({command: process.execPath, args: () => [script], check: async () => true});
    const {srv, gate} = await make({share: {tunnel: tun}});
    t.after(() => srv.close());
    gate.clearAddress();
    const got = new Promise((resolve) => tun.once('url', resolve));
    await tun.start(gate.port);
    await got;
    assert.equal(gate.info().address, 'https://calm-river-2.trycloudflare.com');
    assert.equal(gate.info().addressFromTunnel, true);
    await tun.stop();
    assert.equal(gate.info().address, null);
});

test('board: the host and a friend with the board scope share one board and see each other', async (t) => {
    const board = new BoardStore();
    const clock = {t: Date.now()};
    const srv = new CompanionServer({port: 0, fetchFn: async () => [], board, share: {opts: {port: 0}, now: () => clock.t}});
    const addr = await srv.listen();
    srv.port = addr.port;
    srv.updateSnapshot(makeSnapshot(), '', {world: 'World A'});
    await srv.share.start();
    srv.share.setAddress(ORIGIN);
    t.after(() => srv.close());
    const mine = {Origin: `http://127.0.0.1:${srv.port}`, ...J};
    const hostPost = (b) => rq(srv.port, {method: 'POST', path: '/api/board', host: `127.0.0.1:${srv.port}`, headers: mine, body: b});
    assert.equal((await rq(srv.port, {method: 'POST', path: '/api/board', host: `127.0.0.1:${srv.port}`, headers: J, body: {set: {}}})).status, 403);
    const w1 = await hostPost({set: {'sc-work-user': {rev: 0, value: [{key: 'a', text: 'Build smelters'}]}}});
    assert.equal(w1.status, 200);
    const inv = await srv.share.createInvite({name: 'Kim', scope: 'board'});
    const tok = inv.link.split('#t=')[1];
    const red = await rq(srv.share.port, {method: 'POST', path: '/share/redeem', headers: {...J, Origin: ORIGIN}, body: {t: tok}});
    const cookie = red.headers['set-cookie'][0].split(';')[0];
    const seen = JSON.parse((await rq(srv.share.port, {path: '/api/board', headers: {Cookie: cookie}})).body);
    assert.equal(seen.keys['sc-work-user'].value[0].text, 'Build smelters');
    const w2 = await rq(srv.share.port, {method: 'POST', path: '/api/board', headers: {...J, Origin: ORIGIN, Cookie: cookie}, body: {set: {'sc-work-user': {rev: 1, value: []}}}});
    assert.equal(w2.status, 200);
    const stale = await hostPost({set: {'sc-work-user': {rev: 1, value: [{key: 'b'}]}}});
    assert.equal(stale.status, 409);
    assert.equal(JSON.parse(stale.body).keys['sc-work-user'].rev, 2);
});

test('discord: the host sets a webhook, alerts go to it, and no reply shows the address', async (t) => {
    const sent = [];
    const hook = new DiscordHook({fetchFn: async (u, o) => (sent.push([u, JSON.parse(o.body)]), {ok: true, status: 204}), minGapMs: 0});
    const srv = new CompanionServer({port: 0, fetchFn: async () => [], share: {opts: {port: 0}, discord: hook}});
    const addr = await srv.listen();
    srv.port = addr.port;
    t.after(() => srv.close());
    const url = 'https://discord.com/api/webhooks/123456789/abcdefghijklmnopqrstuvwxyz0123';
    const post = (u) => rq(srv.port, {method: 'POST', path: '/api/share/discord', host: `127.0.0.1:${srv.port}`, headers: {Origin: `http://127.0.0.1:${srv.port}`, ...J}, body: {url: u}});
    assert.equal((await post('https://evil.example/api/webhooks/1/abcdefghijklmnopqrstuvwxyz')).status, 400);
    const ok = await post(url);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.includes('abcdefghij'), false);
    assert.equal(JSON.parse(ok.body).discord.set, true);
    srv.addAlerts([{kind: 'fuse', title: 'Fuse blew', body: 'Circuit 3 lost power'}]);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(sent.length, 1);
    assert.equal(sent[0][1].embeds[0].title, 'Fuse blew');
    assert.deepEqual(sent[0][1].allowed_mentions, {parse: []});
    assert.equal(JSON.parse((await post(null)).body).discord.set, false);
});

test('share: the app files and the calls have separate request limits', async (t) => {
    const {srv, friend} = await make();
    t.after(() => srv.close());
    const f = await friend();
    const burst = async (path, n) => (await Promise.all(Array.from({length: n}, () => f.get(path)))).map((r) => r.status);
    assert.ok(!(await burst('/app/assets/none.js', 70)).includes(429));
    assert.equal((await f.get('/api/status')).status, 200);
    assert.ok((await burst('/api/status', 80)).includes(429));
    assert.ok((await burst('/app/assets/none.js', 80)).includes(429));
    assert.ok(!(await burst('/assets/world-map.jpg', 6)).includes(429));
    assert.ok((await burst('/assets/world-map.jpg', 2)).includes(429));
});

test('share: an unknown history metric is a bad request, not a server error', async (t) => {
    const {srv, friend} = await make();
    t.after(() => srv.close());
    srv.history = new HistoryStore();
    const f = await friend();
    const bad = await f.get('/api/history?metrics=bogus');
    assert.equal(bad.status, 400, bad.body);
    assert.doesNotMatch(bad.body, /bogus/);
    assert.equal((await f.get('/api/history?metrics=powerUsedMW')).status, 200);
});

const program = (code, o = {}) => new Tunnel({command: process.execPath, args: () => ['-e', code], check: async () => true, ...o});
const until = async (ok) => {
    for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(ok());
};

test('tunnel: a start that fails says why, and a check does not clear it', async () => {
    const tun = program("console.error('2026-12-22T10:00:00Z ERR failed to request quick Tunnel: Post \\\"https://api.trycloudflare.com/tunnel\\\": no such host');process.exit(1)");
    await tun.start(1);
    await until(() => tun.state === 'error');
    assert.equal(tun.url, null);
    assert.match(tun.message, /^The tunnel stopped before it gave an address: failed to request quick Tunnel/);
    await tun.detect();
    assert.equal(tun.info().state, 'error');
    await tun.stop();
    assert.deepEqual([tun.state, tun.message], ['stopped', null]);
});

test('tunnel: an address Cloudflare has not published yet is not used, and the tunnel is left running', async (t) => {
    const logs = [];
    let published = false;
    const tun = program("console.log('https://a-b-c.trycloudflare.com');setInterval(()=>{},1000)", {check: async () => published, checkMs: 10, log: (m) => logs.push(m)});
    const {srv, gate} = await make({share: {tunnel: tun}});
    t.after(() => srv.close());
    gate.clearAddress();
    await tun.start(gate.port);
    await until(() => tun.state === 'waiting');
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual([gate.info().address, tun.info().url, tun.state], [null, null, 'waiting']);
    assert.match(tun.message, /^Waiting for Cloudflare/);
    await assert.rejects(gate.createInvite({name: 'Kim'}).then(() => gate.link('everyone')), /Start a tunnel/);
    const {pid} = tun.child;
    published = true;
    await until(() => tun.state === 'running');
    assert.equal(tun.child.pid, pid);
    assert.equal(gate.info().address, 'https://a-b-c.trycloudflare.com');
    assert.equal(tun.message, null);
    assert.match(logs.at(-1), /address works after \d+ s/);
});

test('tunnel: stopping while it waits, and an address this PC cannot check', async () => {
    const code = "console.log('https://a-b-c.trycloudflare.com');setInterval(()=>{},1000)";
    const waiting = program(code, {check: async () => false, checkMs: 10});
    await waiting.start(1);
    await until(() => waiting.state === 'waiting');
    await waiting.stop();
    assert.deepEqual([waiting.state, waiting.message, waiting.url], ['stopped', null, null]);
    let n = 0;
    const blind = program(code, {check: async () => (n++, null), checkMs: 5});
    await blind.start(1);
    await until(() => blind.state === 'running');
    assert.equal(n, 6, 'used anyway after a while');
    await blind.stop();
});

test('tunnel: errors of cloudflared are logged without the address, and shown when it ends', async () => {
    const logs = [];
    const tun = program("console.log('https://a-b-c.trycloudflare.com');console.error('2026-12-29T23:29:34Z ERR lost https://a-b-c.trycloudflare.com\\n2026-12-29T23:29:34Z ERR lost https://a-b-c.trycloudflare.com\\n2026-12-29T23:29:35Z INF precheck failed');setTimeout(()=>process.exit(1),100)",
        {check: async () => false, log: (m) => logs.push(m)});
    await tun.start(1);
    await until(() => tun.state === 'error');
    assert.equal(tun.message, 'The tunnel stopped before its address worked: lost https://(address)');
    assert.deepEqual(logs, ['cloudflared: lost https://(address)', tun.message]);
});

test('tunnel: reachable asks for the name over HTTPS first, then for the page', async () => {
    const url = 'https://a-b-c.trycloudflare.com';
    const run = async (dns, page) => {
        const asked = [];
        const got = await reachable(url, async (u) => {
            asked.push(u);
            const a = u === url ? page : dns;
            if (a instanceof Error) throw a;
            return typeof a === 'number' ? {ok: a < 400, status: a} : {ok: true, status: 200, json: async () => a};
        });
        return [got, asked.length];
    };
    const found = {Status: 0, Answer: [{data: '104.16.230.132'}]};
    assert.deepEqual(await run({Status: 3}, 200), [false, 1], 'Windows is not asked for a name that is not there');
    assert.deepEqual(await run({Status: 0}, 200), [false, 1]);
    assert.deepEqual(await run(found, 421), [true, 2]);
    assert.deepEqual(await run(found, 530), [false, 2]);
    assert.deepEqual(await run(found, new Error('ENOTFOUND')), [null, 2]);
    assert.deepEqual(await run(new Error('blocked'), 200), [true, 2]);
});

test('source app: a changed file does not restart the companion while sharing is on', async () => {
    let on = true;
    let restarts = 0;
    const ask = restartWhenNotSharing({sharing: async () => on, restart: () => restarts++, everyMs: 5});
    ask();
    ask();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(restarts, 0);
    on = false;
    await until(() => restarts > 0);
    assert.equal(restarts, 1);
    await restartWhenNotSharing({sharing: async () => { throw new Error('no answer'); }, restart: () => restarts++})();
    assert.equal(restarts, 2);
});

test('share: switching sharing off stops the tunnel, so the next start gets a fresh address', async (t) => {
    const tun = program("console.log('https://a-b-c.trycloudflare.com');setInterval(()=>{},1000)");
    const {srv, gate} = await make({share: {tunnel: tun}});
    t.after(() => srv.close());
    await tun.start(gate.port);
    await until(() => tun.state === 'running');
    await gate.stop();
    assert.equal(tun.info().state, 'stopped');
    await gate.start();
    assert.equal(gate.info().address, ORIGIN, 'the address set by hand is back');
    await tun.start(gate.port);
    await until(() => tun.state === 'running');
    assert.equal(gate.info().address, 'https://a-b-c.trycloudflare.com');
});

test('share: the start route starts the tunnel too when asked, unless an address was set by hand', async (t) => {
    const tun = program("console.log('https://a-b-c.trycloudflare.com');setInterval(()=>{},1000)");
    const {srv, gate} = await make({share: {tunnel: tun}});
    t.after(() => srv.close());
    const start = (body) => gate.hostRoutes('/api/share/start', {method: 'POST'}, null, {allowed: () => true, body: async () => body, json: (_, d) => d});
    await gate.stop();
    assert.equal((await start({tunnel: true})).tunnel.state, 'stopped', 'your own address is used');
    await gate.stop();
    gate.clearAddress();
    assert.equal((await start({})).tunnel.state, 'stopped', 'only when asked');
    assert.equal((await start({tunnel: true})).tunnel.state, 'starting');
    await until(() => tun.state === 'running');
    assert.equal(gate.info().address, 'https://a-b-c.trycloudflare.com');
});

test('board: a friend cannot write an edit from another world over this one', async (t) => {
    const board = new BoardStore();
    const {srv, gate, friend} = await make({board});
    t.after(() => srv.close());
    const f = await friend({scope: 'board'});
    const post = (world) => rq(gate.port, {method: 'POST', path: '/api/board', headers: {...J, Origin: ORIGIN, Cookie: f.cookie}, body: {world, set: {'sc-work-user': {rev: 0, value: []}}}});
    assert.equal((await post('World B')).status, 409);
    assert.equal(board.read('World B').rev, 0);
    assert.equal((await post('World A')).status, 200);
});

test('share: plugin alerts and tips stay from guests, the dedicated server from everyone', async (t) => {
    const {srv, gate, friend} = await make();
    t.after(() => srv.close());
    srv.addAlerts([
        {key: 'fuse:1', kind: 'fuse', title: 'Fuse blew'},
        {key: 'plugin:x:1', kind: 'plugin:x', plugin: 'x', title: 'From a plugin'},
        {key: 'server-off', kind: 'serverOff', server: true, title: 'Server away'},
    ]);
    srv.addTips([{topic: 'fuse:1', text: 'Core tip'}, {topic: 'plugin:x:1', text: 'Plugin tip'}]);
    const titles = (r) => JSON.parse(r.body).map((a) => a.title ?? a.text);
    const f = await friend();
    const guest = (p) => rq(gate.port, {path: p});
    assert.deepEqual(titles(await guest('/api/alerts')), ['Fuse blew']);
    assert.deepEqual(titles(await guest('/api/tips')), ['Core tip']);
    assert.deepEqual(titles(await f.get('/api/alerts')), ['Fuse blew', 'From a plugin']);
    assert.deepEqual(titles(await f.get('/api/tips')), ['Core tip', 'Plugin tip']);
});

test('share: events are filtered the same way, and a reader that stops reading is cut off', async (t) => {
    const {srv, gate} = await make();
    t.after(() => srv.close());
    const sent = [];
    const stream = (guest, writableLength = 0) => {
        const s = {guest, only: new Set(['alerts']), sent: {}, res: {writableLength, write: (x) => sent.push([guest, x]), destroy: () => sent.push('destroyed'), end: () => {}}};
        gate.streams.add(s);
        return s;
    };
    stream(true);
    stream(false);
    srv.addAlerts([{key: 'plugin:x:1', kind: 'plugin:x', plugin: 'x', title: 'From a plugin'}]);
    srv.addAlerts([{key: 'server-off', kind: 'serverOff', server: true, title: 'Server away'}]);
    assert.deepEqual(sent.map((x) => x[0]), [false]);
    sent.length = 0;
    const slow = stream(true, 9 * 1024 * 1024);
    srv.addAlerts([{key: 'fuse:1', kind: 'fuse', title: 'Fuse blew'}]);
    assert.equal(sent.filter((x) => x === 'destroyed').length, 1);
    assert.equal(gate.streams.has(slow), false);
    gate.streams.clear();
});

test('share: the board of another world stays unmentioned', async (t) => {
    const board = new BoardStore();
    const srv = new CompanionServer({port: 0, fetchFn: async () => [], board, share: {opts: {port: 0}, board}});
    srv.port = (await srv.listen()).port;
    t.after(() => srv.close());
    srv.updateSnapshot(makeSnapshot(), 'text', {world: 'World A'});
    const seen = [];
    srv.share.streams.add({res: {writableLength: 0, write: (x) => seen.push(JSON.parse(x.split('data: ')[1]).world), end() {}}, only: new Set(['board']), sent: {}});
    const write = (world) => rq(srv.port, {method: 'POST', path: '/api/board', host: `127.0.0.1:${srv.port}`, headers: {Origin: `http://127.0.0.1:${srv.port}`, ...J}, body: {world, set: {'sc-work-user': {rev: 0, value: []}}}});
    assert.equal((await write('Private world')).status, 200);
    assert.equal((await write('World A')).status, 200);
    assert.deepEqual(seen, ['World A']);
});

test('share: an expired invite gets no new link', async (t) => {
    const {srv, gate, clock, friend} = await make();
    t.after(() => srv.close());
    const f = await friend();
    clock.t += 8 * 86400000;
    await assert.rejects(gate.rotate(f.inv.id), /expired/);
});

test('share: a stream that is open ends when its invite expires, a guest\'s goes on', async (t) => {
    t.mock.timers.enable({apis: ['setInterval']});
    const {srv, clock, friend, gate} = await make();
    t.after(() => srv.close());
    const f = await friend();
    const open = (headers) => new Promise((resolve) => http.get({host: '127.0.0.1', port: gate.port, path: '/api/events', headers: {Host: HOST, ...headers}}, (res) => {
        res.resume();
        res.on('error', () => {});
        resolve(res);
    }));
    const kim = await open({Cookie: f.cookie});
    const guest = await open({});
    let ended = false;
    guest.on('end', () => { ended = true; });
    clock.t += 8 * 86400000;
    const done = new Promise((resolve) => kim.on('end', resolve));
    t.mock.timers.tick(20000);
    await done;
    assert.equal(ended, false);
    guest.destroy();
});

test('share: only a new time restarts the auto-off timer', async (t) => {
    const {srv, gate, clock} = await make();
    t.after(() => srv.close());
    const at = gate.offAt;
    clock.t += 3 * 3600000;
    gate.setOptions({showInventory: true});
    assert.equal(gate.offAt, at);
    gate.setOptions({autoOffHours: 5});
    assert.equal(gate.offAt, clock.t + 5 * 3600000);
});

test('share: a tunnel does not erase the address set by hand', async (t) => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'share-')), 'share.json');
    const tun = program("console.log('https://a-b-c.trycloudflare.com');setInterval(()=>{},1000)");
    const {srv, gate} = await make({share: {tunnel: tun, file}});
    t.after(() => srv.close());
    const saved = () => JSON.parse(readFileSync(file, 'utf8')).address?.url;
    await tun.start(gate.port);
    await until(() => tun.state === 'running');
    assert.equal(gate.info().address, 'https://a-b-c.trycloudflare.com');
    await gate.createInvite({name: 'Kim'});
    assert.equal(saved(), ORIGIN);
    await tun.stop();
    assert.equal(gate.info().address, ORIGIN);
    gate.clearAddress();
    assert.equal(gate.info().address, null);
    assert.equal(saved(), undefined);
});

test('board: a request that is too large gets an answer on both ports', async (t) => {
    const {srv, gate, friend} = await make({board: new BoardStore()});
    t.after(() => srv.close());
    srv.board = gate.board;
    const f = await friend({scope: 'board'});
    const body = JSON.stringify({set: {'sc-work-user': {rev: 0, value: ['x'.repeat(800000)]}}});
    for (let i = 0; i < 5; i++) {
        const host = `127.0.0.1:${srv.port}`;
        assert.equal((await rq(srv.port, {method: 'POST', path: '/api/board', host, headers: {...J, Origin: `http://${host}`}, body})).status, 413);
        assert.equal((await rq(gate.port, {method: 'POST', path: '/api/board', headers: {...J, Origin: ORIGIN, Cookie: f.cookie}, body})).status, 400);
    }
});

test('share: friends get new map layers while no page of the host is open', async (t) => {
    const {srv} = await make();
    t.after(() => srv.close());
    let loads = 0;
    srv.fetchFn = async (e) => (e === 'getBelts' && loads++, []);
    srv.staticTtlMs = 0;
    srv.updateSnapshot(makeSnapshot(), '', {world: 'World A'});
    await srv.staticLoading;
    assert.equal(loads, 1);
    await srv.share.stop();
    srv.updateSnapshot(makeSnapshot(), '', {world: 'World A'});
    assert.equal(srv.staticLoading, null);
});

test('share: option ranges end where they say', () => {
    for (const [k, lo, hi] of [['expiryDays', 1, 30], ['autoOffHours', 0, 72], ['port', 0, 65535]]) {
        assert.equal(cleanShareSettings({[k]: lo})[k], lo);
        assert.equal(cleanShareSettings({[k]: hi})[k], hi);
        assert.throws(() => cleanShareSettings({[k]: lo - 1}), RangeError, `${k} under`);
        assert.throws(() => cleanShareSettings({[k]: hi + 1}), RangeError, `${k} over`);
    }
    assert.equal(cleanShareSettings({cloudflared: 'x'.repeat(400)}).cloudflared.length, 400);
    assert.throws(() => cleanShareSettings({cloudflared: 'x'.repeat(401)}), RangeError);
    assert.throws(() => cleanShareSettings({cloudflared: 'a\nb'}), RangeError);
});

test('share: a guest gets 3 event streams and no more; the open ones stay', async (t) => {
    const {srv, gate} = await make();
    t.after(() => srv.close());
    const open = () => new Promise((resolve, reject) => {
        const req = http.request({host: '127.0.0.1', port: gate.port, path: '/api/events', headers: {Host: HOST}}, (res) => resolve({req, res}));
        req.on('error', reject);
        req.end();
    });
    const streams = [];
    t.after(() => streams.forEach((s) => s.req.destroy()));
    for (let i = 0; i < 3; i++) streams.push(await open());
    assert.deepEqual(streams.map((s) => s.res.statusCode), [200, 200, 200]);
    const fourth = await open();
    streams.push(fourth);
    assert.equal(fourth.res.statusCode, 503);
    assert.equal(streams[0].res.complete, false, 'the first stream was not cut off');
});
