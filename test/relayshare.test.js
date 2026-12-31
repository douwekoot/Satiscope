// Sharing through satiscope.app from end to end: the companion's gate (src/share.js, src/relayhost.js), the relay's rules
// (services/relay) and a viewer that opens what it gets. No network: the sockets are made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {CompanionServer} from '../src/server.js';
import {BoardStore} from '../src/board.js';
import {RelayView, readRelayHash} from '../src/relayview.js';
import {FriendFactories, parseLink} from '../src/friendfactories.js';
import {FriendRelay} from '../src/friendrelay.js';
import {CLOSE, b64u, linkSecrets, openAnswer, openKeys, openPart, random, sealEdit, unframe} from '../src/relayproto.js';
import {FakeSocket, until, webSocketTo, world} from './helpers/relayfake.js';
import {makeSnapshot} from './fixtures/load.js';

const RELAY = 'https://view.satiscope.app';

async function companion(t, w, {file = null, board = new BoardStore()} = {}) {
    const srv = new CompanionServer({
        port: 0, fetchFn: async () => [],
        share: {opts: {port: 0}, board, file, joinPage: null, relay: RELAY, relayOpts: {WebSocket: webSocketTo(w), tickMs: 20}},
    });
    srv.port = (await srv.listen()).port;
    srv.updateSnapshot(makeSnapshot(), 'summary text', {world: 'World A'});
    srv.static = {belts: [{id: 'b1', path: [0, 0, 100, 0]}], pipes: [], rails: []};
    t.after(() => srv.close());
    return {srv, gate: srv.share};
}

const connected = (gate) => until(() => gate.info().relay.state === 'on', 'the relay');

/** A friend's browser: what the viewer will do. */
async function open(w, link, device = b64u(random(16))) {
    const q = new URLSearchParams(new URL(link).hash.slice(1));
    const shareId = q.get('h');
    const secrets = await linkSecrets(q.get('t'), shareId);
    const ws = new FakeSocket(w.ctx);
    await w.share.connect(ws, {role: 'view', shareId, relayHost: new URL(RELAY).host});
    await w.share.message(ws, JSON.stringify({type: 'open', auth: secrets.auth, device}));
    const hello = ws.last('hello');
    const keys = hello && await openKeys(secrets.wrap, shareId, hello.link, hello.v);
    ws.parts = async () => {
        const out = {};
        for (const data of ws.frames()) {
            const {header, value} = await openPart({pub: hello.pub, keys, shareId, data});
            out[header.part] = value;
        }
        return out;
    };
    ws.has = (name) => ws.frames().some((f) => JSON.parse(unframe(f).meta.h).part === name);
    return Object.assign(ws, {hello, keys, secrets, shareId});
}

test('satiscope.app sharing: a friend reads the factory and edits Work, without a tunnel or an open port', async (t) => {
    const w = world({now: Date.now()});
    const {gate} = await companion(t, w);
    await gate.start();
    await connected(gate);
    assert.equal(gate.http, null);
    assert.equal(gate.info().via, 'relay');
    assert.equal(gate.info().offAt, null);

    const {id, link} = await gate.createInvite({name: 'Kim', scope: 'board'});
    assert.match(link, /^https:\/\/view\.satiscope\.app\/#h=[\w-]{22}&t=[\w-]{43}$/);
    const kim = await open(w, link);
    await until(() => kim.has('live') && kim.has('head') && kim.has('static'), 'the parts');
    const parts = await kim.parts();
    assert.equal(parts.head.status.shared, true);
    assert.deepEqual(parts.static.belts.map((b) => b.id), ['b1']);
    assert.ok(parts.live.factories);
    assert.equal(parts.live.plugins, undefined);
    assert.equal(parts.inv, undefined);
    assert.ok(parts.extra);
    assert.ok(!JSON.stringify([...w.ctx.storage.data]).includes('Kim'), 'no names on the relay');
    await until(() => gate.info().invites[0].online, 'online');

    const nonce = b64u(random(12));
    const msg = await sealEdit(kim.secrets.edit, kim.shareId, kim.hello.link, {
        nonce, exp: Date.now() + 60000, board: {set: {'sc-work-user': {rev: 0, value: [{key: 'k', text: 'from Kim'}]}}},
    });
    await w.share.message(kim, JSON.stringify({type: 'edit', ...msg}));
    const result = await until(() => kim.last('result'), 'the answer');
    const answer = await openAnswer(kim.secrets.edit, kim.shareId, kim.hello.link, nonce, result);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.equal(gate.board.read('World A').keys['sc-work-user'].value[0].text, 'from Kim');

    gate.revoke(id);
    await until(() => kim.code === CLOSE.gone, 'the revoke');
    assert.equal((await open(w, link)).code, CLOSE.gone);
});

test('satiscope.app sharing: the link for everyone, inventories and switching off', async (t) => {
    const w = world({now: Date.now()});
    const {gate} = await companion(t, w);
    await gate.start();
    await connected(gate);
    const everyone = (await gate.link('everyone', {show: true})).link;
    const friend = (await gate.createInvite({name: 'Kim'})).link;
    const guest = await open(w, everyone);
    assert.deepEqual(guest.hello.link.sets, ['guest']);
    assert.equal(guest.hello.link.scope, 'read');
    await until(() => guest.has('live'), 'the data');
    assert.ok(!guest.has('extra'));

    gate.setGuestAccess('board');
    await until(() => guest.code === CLOSE.refresh, 'the new right');
    assert.equal((await open(w, everyone)).hello.link.scope, 'board');

    gate.setOptions({showInventory: true});
    const phone = b64u(random(16)); // one device for every try: a link takes three, and a slow PC needs more tries
    const kim = await until(async () => {
        const ws = await open(w, friend, phone);
        return ws.hello?.link.sets.includes('inv') ? ws : null;
    }, 'inventories');
    await until(() => kim.has('inv'), 'the inventories');
    const v = kim.hello.v;
    gate.setOptions({showInventory: false});
    await until(() => kim.code !== null, 'the keys to change');
    const again = await open(w, friend, phone);
    assert.ok(again.hello.v > v);
    assert.equal(w.ctx.storage.data.has('part:inv'), false);

    assert.throws(() => gate.setOptions({via: 'tunnel'}), /off first/);
    await gate.stop();
    await until(() => !w.ctx.storage.data.has('links'), 'the copy to be deleted');
    assert.equal((await open(w, friend)).code, CLOSE.off);
});

test('satiscope.app sharing stays on over a restart and keeps serving while the PC is off', async (t) => {
    const w = world({now: Date.now()});
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'relay-')), 'share.json');
    const first = await companion(t, w, {file});
    await first.gate.start();
    await connected(first.gate);
    const {link} = await first.gate.createInvite({name: 'Kim'});
    await until(() => w.ctx.storage.data.has('part:live'), 'the saved copy');
    await first.srv.close();

    const off = await open(w, link);
    assert.equal(off.hello.host, false);
    assert.ok((await off.parts()).live);

    const second = await companion(t, w, {file});
    assert.equal(second.gate.on, true);
    await second.gate.resume();
    await connected(second.gate);
    const kim = await open(w, link);
    assert.equal(kim.hello.host, true);
    await until(() => kim.has('live'), 'the data');
    await second.gate.stop();

    // Switched off with no connection: the copy goes at the next chance.
    await second.gate.start();
    await connected(second.gate);
    await until(() => w.ctx.storage.data.has('part:live'), 'the saved copy');
    w.down = true;
    for (const ws of w.ctx.getWebSockets()) ws.close(1012);
    await until(() => second.gate.info().relay.state !== 'on', 'the line to drop');
    await second.gate.stop();
    assert.ok(w.ctx.storage.data.has('part:live'));
    await second.srv.close();
    assert.match(readFileSync(file, 'utf8'), /"off":true,"gone":false/);
    w.down = false;
    const third = await companion(t, w, {file});
    await third.gate.resume();
    await until(() => !w.ctx.storage.data.has('part:live'), 'the copy to be deleted');
    assert.equal(third.gate.on, false);
});

test('satiscope.app sharing: the reader the viewer uses follows the host, edits and notices a revoke', async (t) => {
    const w = world({now: Date.now()});
    const {gate} = await companion(t, w);
    await gate.start();
    await connected(gate);
    const {id, link} = await gate.createInvite({name: 'Kim', scope: 'board'});
    const {h, t: token} = readRelayHash(new URL(link).hash);
    assert.equal(readRelayHash('#h=short&t=x'), null);
    const got = {};
    let seen = {};
    const reader = () => new RelayView({
        relay: RELAY, h, t: token, device: b64u(random(16)), seen, onSeen: (s) => (seen = structuredClone(s)),
        onPart: (name, value) => (got[name] = value), WebSocket: webSocketTo(w),
    });
    const view = reader();
    t.after(() => view.close());
    await view.start();
    await until(() => got.live && got.head && got.static, 'the parts');
    assert.equal(view.state, 'open');
    assert.equal(view.host, true);
    assert.equal(view.link.scope, 'board');
    const r = await view.edit({set: {'sc-work-user': {rev: 0, value: [{key: 'a'}]}}});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await until(() => got.board?.keys['sc-work-user']?.value.length === 1, 'the new list');
    assert.ok(seen.live.seq > 0);

    gate.revoke(id);
    await until(() => view.state === 'gone', 'the revoke');
    assert.equal((await view.edit({})).status, 503);
});

test('satiscope.app sharing: the app keeps a link and shows the factory, also with the PC off', async (t) => {
    const w = world({now: Date.now()});
    const {srv, gate} = await companion(t, w);
    await gate.start();
    await connected(gate);
    const {link} = await gate.createInvite({name: 'Kim', scope: 'board'});

    assert.equal(parseLink(link, undefined, null), null, 'no link of this kind without a relay');
    const {h, t: token} = readRelayHash(new URL(link).hash);
    assert.deepEqual(parseLink(`satiscope://join#h=${h}&t=${token}`, undefined, RELAY), {h, to: null, t: token, relay: true});
    assert.equal(parseLink(`https://evil.example/#h=${h}&t=${token}`, undefined, RELAY), null);

    const friends = new FriendFactories({directory: null, relay: RELAY, WebSocket: webSocketTo(w), protect: null});
    const added = await friends.add(link);
    assert.equal(added.host, 'satiscope.app');
    assert.equal(added.state, 'open');
    assert.equal(added.name, 'World A');

    const changes = [];
    const factory = new FriendRelay(friends, added.id, {onChange: (what) => changes.push(what)});
    t.after(() => factory.close());
    await factory.open();
    const view = factory.view();
    assert.equal(view.friend.scope, 'board');
    assert.equal(view.health.world, `shared:${added.id}`);
    assert.ok(view.live.factories.length);
    await until(() => factory.view().static.belts.length, 'the map');

    const read = await factory.getBoard();
    assert.equal(read.status, 200);
    const posted = await factory.postBoard({set: {'sc-work-user': {rev: 0, value: [{key: 'k', text: 'from the app'}]}}});
    assert.equal(posted.status, 200, JSON.stringify(posted.body));
    assert.equal(gate.board.read('World A').keys['sc-work-user'].value[0].text, 'from the app');
    assert.equal(factory.history(new URLSearchParams()) instanceof Promise, true);

    await srv.close();
    await until(async () => (await factory.tick(true), factory.view().from === 'last'), 'the last data');
    assert.equal(factory.state, 'open');
    assert.ok(factory.view().live.factories.length);

    // A later start of the app: only what the relay kept is left, and that is taken.
    const again = new FriendRelay(friends, added.id);
    t.after(() => again.close());
    await again.open();
    assert.equal(again.view().from, 'last');
});

test('satiscope.app sharing: a reader takes the kept copy after the newer unkept one', async (t) => {
    const w = world({now: Date.now()});
    const {gate} = await companion(t, w);
    await gate.start();
    await connected(gate);
    const {link} = await gate.createInvite({name: 'Kim'});
    const {h, t: token} = readRelayHash(new URL(link).hash);
    let seen = {};
    const got = {};
    const view = new RelayView({relay: RELAY, h, t: token, device: b64u(random(16)), onSeen: (s) => (seen = structuredClone(s)),
        onPart: (name, value) => (got[name] = value), WebSocket: webSocketTo(w)});
    t.after(() => view.close());
    await view.start();
    await until(() => got.live, 'the parts');
    view.close();
    const kept = w.ctx.storage.data.get('part:live');
    assert.ok(seen.live.seq <= kept.seq, 'the floor is what the relay holds');
});

test('satiscope.app sharing: a link removed while sharing was off cannot read with its old keys', async (t) => {
    const w = world({now: Date.now()});
    const {gate} = await companion(t, w);
    await gate.start();
    await connected(gate);
    const kim = await gate.createInvite({name: 'Kim'});
    const sam = (await gate.createInvite({name: 'Sam'})).link;
    const before = await open(w, sam);

    // Off and on with the same links: the keys stay.
    await gate.stop();
    await gate.start();
    await connected(gate);
    const same = await until(async () => {
        const ws = await open(w, sam);
        return ws.hello ? ws : null;
    }, 'the link again');
    assert.deepEqual(same.keys, before.keys);

    await gate.stop();
    gate.revoke(kim.id);
    await gate.start();
    await connected(gate);
    const after = await until(async () => {
        const ws = await open(w, sam);
        return ws.hello ? ws : null;
    }, 'the link after the revoke');
    assert.ok(after.hello.v > before.hello.v);
    assert.notEqual(after.keys.guest, before.keys.guest);
});
