import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import http from 'node:http';
import {DIRECTORY, MAX_ENTRIES, buildRecord, handleDirectory, hostKeys, keyOf, slotOf} from '../src/directory.js';
import {ShareGate} from '../src/share.js';
import {FriendFactories, parseLink} from '../src/friendfactories.js';

const page = readFileSync(new URL('../site/join/join.js', import.meta.url), 'utf8');
const URL_ = 'https://dir.example';

/** A directory in memory, reached the way the host and the page reach it. */
function service() {
    const records = new Map();
    const store = {get: async (id) => records.get(id), put: async (id, r) => records.set(id, r)};
    const s = {records, down: false, fetch: async (url, {method = 'GET', body} = {}) => {
        if (s.down) throw new Error('down');
        const r = await handleDirectory(method, new URL(url).pathname, body, store);
        return {status: r.status, ok: r.status < 300, json: async () => r.body};
    }};
    return s;
}

/** The address the join page's button gets for a link, with the directory switched on. */
async function open(link, dir, {agent = 'Linux', storage = new Map()} = {}) {
    const els = {to: {}, go: {addEventListener: (_, f) => (els.go.click = f)}, app: {hidden: true}, bad: {hidden: false}, ok: {hidden: true}};
    await vm.runInNewContext(page.replace(/var DIRECTORY = '[^']*';/, `var DIRECTORY = '${URL_}';`), {
        URLSearchParams, TextEncoder, TextDecoder, Uint8Array, crypto: globalThis.crypto, atob, btoa, AbortSignal, fetch: dir.fetch,
        location: {hash: new URL(link).hash, pathname: '/join/'},
        history: {replaceState() {}}, navigator: {userAgent: agent},
        localStorage: {getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v)},
        document: {getElementById: (id) => els[id]},
    });
    open.last = els;
    return els.ok.hidden ? null : new URL(els.go.href).host;
}

async function host(dir) {
    const gate = new ShareGate({host: {}, protect: null, joinPage: 'https://satiscope.app/join/', directory: URL_, fetch: dir.fetch});
    gate.setAddress('https://first-name.trycloudflare.com');
    const made = await gate.createInvite({name: 'Kim'});
    await gate.publish();
    return {gate, ...made};
}

test('directory: a link follows the host to a new address, until it is revoked or replaced', async () => {
    const dir = service();
    const {gate, id, link} = await host(dir);
    assert.equal(await open(link, dir), 'first-name.trycloudflare.com');
    gate.setAddress('https://second-name.trycloudflare.com');
    await gate.publish();
    assert.equal(await open(link, dir), 'second-name.trycloudflare.com');
    const next = (await gate.rotate(id)).link;
    await gate.publish();
    assert.equal(await open(link, dir), null, 'the replaced link');
    assert.equal(await open(next, dir), 'second-name.trycloudflare.com');
    gate.revoke(id);
    await gate.publish();
    assert.equal(await open(next, dir), null, 'the revoked link');
});

test('directory: when it is down the link uses the address it carries', async () => {
    const dir = service();
    const {link} = await host(dir);
    dir.down = true;
    assert.equal(await open(link, dir), 'first-name.trycloudflare.com');
});

test('join page: on Windows it offers the app, and the factory page asks only the first time', async () => {
    const dir = service();
    const {link} = await host(dir);
    await open(link, dir);
    assert.ok(open.last.app.hidden);
    const pc = {agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', storage: new Map()};
    await open(link, dir, pc);
    assert.match(open.last.go.href, /&app=1$/);
    const saved = parseLink(open.last.app.href);
    assert.equal(saved.to, 'first-name.trycloudflare.com');
    assert.ok(link.endsWith(saved.t));
    open.last.go.click();
    await open(link, dir, pc);
    assert.doesNotMatch(open.last.go.href, /app=1/);
    assert.equal(open.last.app.hidden, false);
});

test('directory: only the host can change its record, and never back to an older one', async () => {
    const dir = service();
    const keys = hostKeys();
    const invites = [{slot: slotOf('x'), key: keyOf('x')}];
    const put = (id, record) => dir.fetch(`${URL_}/v1/${id}`, {method: 'PUT', body: JSON.stringify(record)});
    assert.equal((await put(keys.id, buildRecord(keys, 5, invites, 'a.trycloudflare.com'))).status, 204);
    assert.equal((await put(keys.id, buildRecord(keys, 5, invites, 'b.trycloudflare.com'))).status, 409);
    assert.equal((await put(keys.id, buildRecord(hostKeys(), 6, invites, 'c.trycloudflare.com'))).status, 403);
    assert.equal((await put(keys.id, {...buildRecord(keys, 7, invites, 'd.trycloudflare.com'), entries: {}})).status, 403);
    assert.ok(!JSON.stringify([...dir.records.values()]).includes('trycloudflare'), 'addresses are stored encrypted');
});

test('directory: it and the join page hold the same address', () => {
    assert.equal(/var DIRECTORY = '([^']*)';/.exec(page)[1], DIRECTORY ?? '');
    if (DIRECTORY) assert.ok(readFileSync(new URL('../site/join/index.html', import.meta.url), 'utf8').includes(`connect-src ${DIRECTORY}`));
});

test('directory: a link opened once still opens after a day, a never opened one does not', async () => {
    let t = Date.now();
    const dir = service();
    const gate = new ShareGate({host: {}, protect: null, opts: {port: 0}, now: () => t, joinPage: 'https://satiscope.app/join/', directory: URL_, fetch: dir.fetch});
    await gate.start();
    gate.setAddress('http://127.0.0.1:1');
    const tokenOf = async (name) => (await gate.createInvite({name})).link.split('t=').pop();
    const [used, unused] = [await tokenOf('Kim'), await tokenOf('Mara')];
    const redeem = (tok) => fetchShare(gate.port, tok);
    assert.equal(await redeem(used), 200);
    t += 2 * 86400000;
    assert.equal(await redeem(used), 200);
    assert.equal(await redeem(unused), 403);
    await gate.stop();
});

test('directory: a link without an end date works again after a long break, on a new address and after a restart', async (c) => {
    let t = Date.now();
    const dir = service();
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'share-')), 'share.json');
    const xor = {protect: async (s) => Buffer.from(s).toString('base64'), unprotect: async (s) => Buffer.from(s, 'base64').toString()};
    const make = () => new ShareGate({host: {}, file, ...xor, opts: {port: 0}, now: () => t, joinPage: 'https://satiscope.app/join/', directory: URL_, fetch: dir.fetch});
    let gate = make();
    c.after(() => gate.stop());
    await gate.start();
    gate.setAddress('https://first-name.trycloudflare.com');
    const {id, link} = await gate.createInvite({name: 'Kim', days: 0});
    await gate.publish();
    gate.setAddress('http://127.0.0.1:1');
    assert.equal(await fetchShare(gate.port, link.split('t=').pop()), 200);
    await gate.stop();

    t += 200 * 86400000;
    dir.records.clear(); // not renewed for 30 days
    assert.equal(await open(link, dir), null);
    assert.match(open.last.bad.textContent, /not sharing right now/);

    gate = make();
    await gate.start();
    gate.setAddress('https://later-name.trycloudflare.com');
    await gate.publish();
    assert.equal(await open(link, dir), 'later-name.trycloudflare.com');
    gate.setAddress('http://127.0.0.1:1');
    assert.equal(await fetchShare(gate.port, link.split('t=').pop()), 200);
    gate.revoke(id);
    await gate.publish();
    assert.equal(await open(link, dir), null);
    assert.match(open.last.bad.textContent, /no longer works/);
    await gate.stop();
});

test('directory: a fourth device waits while three are in use, and an address change frees them', async () => {
    let t = Date.now();
    const gate = new ShareGate({host: {}, protect: null, opts: {port: 0}, now: () => t, joinPage: 'https://satiscope.app/join/', directory: URL_, fetch: service().fetch});
    await gate.start();
    gate.setAddress('http://127.0.0.1:1');
    const tok = (await gate.createInvite({name: 'Kim'})).link.split('t=').pop();
    for (let i = 0; i < 3; i++) assert.equal(await fetchShare(gate.port, tok), 200);
    assert.equal(await fetchShare(gate.port, tok), 409);
    t += 61000;
    assert.equal(await fetchShare(gate.port, tok), 200, 'one was not used for a minute');
    for (const s of gate.sessions.values()) Object.assign(s, {host: 'old.trycloudflare.com', lastSeen: t});
    assert.equal(await fetchShare(gate.port, tok), 200, 'cookies of an earlier address are of no use');
    await gate.stop();
});

test('directory: an unchanged address is written again after a day, and a failed write is tried again', async () => {
    let t = Date.now();
    const dir = service();
    let puts = 0;
    const fetch = (u, o) => (puts++, dir.fetch(u, o));
    const gate = new ShareGate({host: {}, protect: null, now: () => t, joinPage: 'https://satiscope.app/join/', directory: URL_, fetch});
    gate.setAddress('https://first-name.trycloudflare.com');
    await gate.createInvite({name: 'Kim'});
    await gate.publish();
    await gate.publish();
    assert.equal(puts, 1);
    t += 25 * 3600000;
    await gate.publish();
    assert.equal(puts, 2);
    dir.down = true;
    gate.setAddress('https://second-name.trycloudflare.com');
    await gate.publish();
    assert.match(gate.info().directoryError, /satiscope\.app links/);
    dir.down = false;
    await gate.publish();
    assert.equal(gate.info().directoryError, null);
    await gate.close();
});

/** POST /share/redeem with the Host and Origin of the set address. */
const fetchShare = (port, tok) => new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port, path: '/share/redeem', method: 'POST', headers: {Host: '127.0.0.1:1', Origin: 'http://127.0.0.1:1', 'Content-Type': 'application/json'}},
        (res) => res.resume().on('end', () => resolve(res.statusCode)));
    req.on('error', reject);
    req.end(JSON.stringify({t: tok}));
});

// --- the link for everyone ---
const xor = {protect: async (s) => Buffer.from(s).toString('base64'), unprotect: async (s) => Buffer.from(s, 'base64').toString()};
const gateOn = (dir, more = {}) => new ShareGate({host: {health: {world: 'Kim world'}}, protect: null, opts: {port: 0}, joinPage: 'https://satiscope.app/join/', directory: URL_, fetch: dir.fetch, ...more});
const tokenIn = (link) => link.split('t=').pop();

/** Any request to a share port, with the Host and Origin a browser would send for `address`. */
const ask = (gate, method, p, {body, headers = {}, address = gate.address.host} = {}) => new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port: gate.port, path: p, method, headers: {Host: address, Origin: `https://${address}`, 'Content-Type': 'application/json', ...headers}}, (res) => {
        let text = '';
        res.on('data', (c) => (text += c)).on('end', () => resolve({status: res.statusCode, headers: res.headers, json: JSON.parse(text)}));
    });
    req.on('error', reject);
    req.end(body && JSON.stringify(body));
});

test('link for everyone: it follows the tunnel and opens the factory as a guest', async (c) => {
    const dir = service();
    const gate = gateOn(dir);
    c.after(() => gate.close());
    await gate.start();
    gate.setAddress('https://first-name.trycloudflare.com');
    await gate.publish();
    assert.equal(dir.records.size, 0, 'nothing is published before the host copies it');
    assert.equal(gate.info().lastingGuestLink, true);

    const {link, renewed} = await gate.link('everyone');
    assert.equal(renewed, undefined);
    assert.ok(!JSON.stringify(gate.info()).includes(tokenIn(link)));
    await gate.publish();
    assert.equal(await open(link, dir), 'first-name.trycloudflare.com');
    gate.setAddress('https://second-name.trycloudflare.com');
    await gate.publish();
    assert.equal(await open(link, dir), 'second-name.trycloudflare.com');
    assert.equal(tokenIn((await gate.link('everyone')).link), tokenIn(link), 'copied again, it is the same link');

    const redeem = (t, headers) => ask(gate, 'POST', '/share/redeem', {body: {t}, headers});
    const r = await redeem(tokenIn(link));
    assert.deepEqual([r.status, r.json, r.headers['set-cookie']], [200, {ok: true}, undefined]);
    assert.equal(gate.sessions.size, 0);
    assert.equal((await redeem(tokenIn(link), {Origin: 'https://evil.example'})).status, 403);
    const me = async (headers) => (await ask(gate, 'GET', '/share/me', {headers})).json;
    assert.deepEqual([(await me()).general, (await me()).scope], [true, 'read']);
    gate.setGuestAccess('board');
    assert.equal((await me()).scope, 'board');
    gate.setGuestAccess('read');

    const kim = await redeem(tokenIn((await gate.createInvite({name: 'Kim'})).link));
    const cookie = {Cookie: kim.headers['set-cookie'][0].split(';')[0]};
    assert.equal((await redeem(tokenIn(link), cookie)).headers['set-cookie'], undefined);
    assert.equal((await me(cookie)).name, 'Kim', 'a friend who opens it stays that friend');

    const next = (await gate.rotate('everyone')).link;
    await gate.publish();
    assert.equal(await open(link, dir), null);
    assert.match(open.last.bad.textContent, /no longer works/);
    assert.equal((await redeem(tokenIn(link))).status, 403);
    assert.equal(await open(next, dir), 'second-name.trycloudflare.com');
    assert.equal((await me(cookie)).name, 'Kim');
    assert.throws(() => gate.revoke('everyone'), RangeError);
});

test('link for everyone: two copies at once give one link, and it survives a restart', async () => {
    const dir = service();
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'share-')), 'share.json');
    let gate = gateOn(dir, {file, ...xor});
    gate.setAddress('https://first-name.trycloudflare.com');
    const [a, b] = await Promise.all([gate.link('everyone'), gate.link('everyone')]);
    assert.equal(tokenIn(a.link), tokenIn(b.link));
    await gate.publish();
    assert.ok(!readFileSync(file, 'utf8').includes(tokenIn(a.link)), 'not on disk in clear');

    gate = gateOn(dir, {file, ...xor});
    gate.setAddress('https://later-name.trycloudflare.com');
    await gate.publish();
    assert.equal(await open(a.link, dir), 'later-name.trycloudflare.com', 'before the host copies it again');
    const again = await gate.link('everyone');
    assert.deepEqual([tokenIn(again.link), again.renewed], [tokenIn(a.link), undefined]);

    delete gate.general.tokenEnc; // kept without encryption, so it cannot be read back
    gate.tokens.clear();
    assert.equal((await gate.link('everyone', {show: true})).link, null, 'the page never replaces a link in use');
    const fresh = await gate.link('everyone');
    assert.equal(fresh.renewed, true);
    assert.notEqual(tokenIn(fresh.link), tokenIn(a.link));
    await gate.publish();
    await gate.close();
});

test('link for everyone: it fits beside the friends, and never pushes one out', async () => {
    const dir = service();
    let gate = gateOn(dir);
    gate.setAddress('https://first-name.trycloudflare.com');
    for (let i = 1; i < MAX_ENTRIES; i++) await gate.createInvite({name: `Friend ${i}`});
    await assert.rejects(gate.createInvite({name: 'One more'}), /Revoke an invite first/);
    const {link} = await gate.link('everyone');
    await gate.publish();
    assert.equal(gate.info().directoryError, null);
    assert.equal(Object.keys([...dir.records.values()][0].entries).length, MAX_ENTRIES);
    assert.equal(await open(link, dir), 'first-name.trycloudflare.com');
    await gate.close();

    // 20 friends were allowed before
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'share-')), 'share.json');
    const invites = Array.from({length: MAX_ENTRIES}, (_, i) => ({id: `f${i}`, name: `F${i}`, scope: 'read', tokenHash: `${i}`, slot: slotOf(`${i}`), linkKey: keyOf(`${i}`), expiresAt: null}));
    writeFileSync(file, JSON.stringify({version: 1, invites}));
    dir.records.clear();
    gate = gateOn(dir, {file});
    gate.setAddress('https://first-name.trycloudflare.com');
    await assert.rejects(gate.link('everyone'), /Revoke a friend link first/);
    assert.equal(gate.general, null);
    await gate.publish();
    assert.equal(Object.keys([...dir.records.values()][0].entries).length, MAX_ENTRIES);
    gate.revoke('f0');
    assert.match((await gate.link('everyone')).link, /^https:\/\/satiscope\.app\/join\/#h=/);
    await gate.publish();
    await gate.close();
});

test('link for everyone: an address no link can follow is given as it is', async () => {
    const dir = service();
    const plain = async (gate, url) => {
        await assert.rejects(gate.link('everyone'), /Start a tunnel or set an address first/);
        gate.setAddress(url);
        assert.equal(gate.info().lastingGuestLink, false);
        assert.deepEqual(await gate.link('everyone'), {id: 'everyone', link: url});
        await assert.rejects(gate.rotate('everyone'), RangeError);
        assert.equal(gate.general, null);
        await gate.close();
    };
    await plain(gateOn(dir), 'https://friends.example');
    await plain(gateOn(dir, {directory: null}), 'https://two-words.trycloudflare.com');
    assert.equal(dir.records.size, 0);
});

test('link for everyone: the app keeps it in its list like a friend link', async (c) => {
    const dir = service();
    const gate = gateOn(dir);
    c.after(() => gate.close());
    await gate.start();
    gate.setAddress('https://first-name.trycloudflare.com');
    const {link} = await gate.link('everyone');
    await gate.publish();
    let now = Date.now();
    const fetch = async (url, o) => {
        if (url.startsWith(URL_)) {
            const r = await dir.fetch(url, o);
            return Response.json(await r.json(), {status: r.status});
        }
        const u = new URL(url);
        const r = await ask(gate, 'GET', u.pathname, {address: u.host});
        return Response.json(r.json, {status: r.status});
    };
    const list = new FriendFactories({directory: URL_, fetch, now: () => now, protect: null});
    const item = await list.add(link);
    assert.deepEqual([item.name, item.state], ['Kim world', 'open']);
    gate.setAddress('https://second-name.trycloudflare.com');
    await gate.publish();
    now += 60000;
    assert.deepEqual((await list.checked()).map((i) => [i.host, i.state]), [['second-name.trycloudflare.com', 'open']]);
    assert.equal(await list.token(item.id), tokenIn(link));
    await gate.rotate('everyone');
    await gate.publish();
    now += 60000;
    assert.equal(await list.check(item.id), 'gone');
});
