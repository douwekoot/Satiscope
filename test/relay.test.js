// The relay's rules (services/relay/share.js) and the protocol (src/relayproto.js), with a made-up Durable Object.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
    CLOSE, b64u, importPrivate, newHostKey, openAnswer, openEdit, openKeys, openPart, random, sealAnswer, sealEdit, unframe,
    unpack, pack,
} from '../src/relayproto.js';
import {KEEP, PENDING_MS} from '../services/relay/share.js';
import {Registry} from '../services/relay/registry.js';
import {FakeSocket, fakeCtx, leave, makeHost, view, world} from './helpers/relayfake.js';

const DAY = 86400000;

async function setup(opts) {
    const w = world(opts);
    const host = await makeHost(w);
    await host.connect();
    return {w, host};
}

const partsOf = (ws) => ws.frames().map((f) => JSON.parse(unframe(f).meta.h).part);

test('nothing is stored or counted until the host signs with the key the share is named after', async () => {
    let admitted = 0;
    const w = world({registry: {admit: async () => ++admitted, release: async () => {}}});
    const host = await makeHost(w);
    const other = await newHostKey();
    const wrong = await host.connect({sign: await importPrivate(other.secret)});
    assert.equal(wrong.code, CLOSE.refused);
    const stranger = await host.connect({sign: await importPrivate(other.secret), pub: other.pub}); // its own key, this name
    assert.equal(stranger.code, CLOSE.refused);
    assert.equal(w.ctx.storage.writes, 0);
    assert.equal(admitted, 0);
    const ok = await host.connect();
    assert.equal(ok.last('ready').lv, 0);
    assert.equal(admitted, 1);
});

test('a second host socket takes over', async () => {
    const {host} = await setup();
    const first = host.ws;
    await host.connect();
    assert.equal(first.code, CLOSE.refresh);
    assert.equal(host.ws.code, null);
});

test('a friend gets the parts of their sets, and can read and check them', async () => {
    const {w, host} = await setup();
    const link = await host.addLink();
    await host.publish();
    await host.put('head', {a: 1});
    await host.put('live', {machines: [1, 2]}, {save: true});
    await host.put('extra', {plugins: []});
    await host.put('inv', {secret: true});
    const ws = await view(w, host, link);
    assert.deepEqual(partsOf(ws).sort(), ['extra', 'head', 'live']);
    const hello = ws.last('hello');
    assert.equal(hello.host, true);
    const keys = await openKeys(link.wrap, host.shareId, hello.link, hello.v);
    assert.deepEqual(Object.keys(keys).sort(), ['friend', 'guest']);
    const live = ws.frames().find((f) => JSON.parse(unframe(f).meta.h).part === 'live');
    const got = await openPart({pub: hello.pub, keys, shareId: host.shareId, data: live});
    assert.deepEqual(got.value, {machines: [1, 2]});

    await host.put('live', {machines: [3]});
    assert.deepEqual(partsOf(ws).at(-1), 'live');
    await host.put('inv', {secret: 2});
    assert.ok(!partsOf(ws).includes('inv'));
});

test('a changed message, a wrong key or a wrong host is refused by the viewer', async () => {
    const {host} = await setup();
    const data = await host.part('live', {x: 1});
    const keys = {guest: host.keys.guest};
    const open = (d, o = {}) => openPart({pub: host.pub, keys, shareId: host.shareId, data: d, ...o});
    assert.deepEqual((await open(data)).value, {x: 1});
    const flipped = new Uint8Array(data);
    flipped[flipped.length - 1] ^= 1;
    await assert.rejects(open(flipped), /signature/);
    await assert.rejects(open(data, {pub: (await newHostKey()).pub}), /signature/);
    await assert.rejects(open(data, {keys: {}}), /set/);
    await assert.rejects(open(data, {keys: {guest: host.keys.friend}}));
    await assert.rejects(unpack(await pack('x'.repeat(10000)), 100), /too big/);
});

test('saved parts are there with the host gone, unsaved ones only while the object lives', async () => {
    const {w, host} = await setup();
    const link = await host.addLink();
    await host.publish();
    await host.put('head', {n: 1}, {save: true});
    await host.put('live', {n: 1});
    await leave(w, host.ws);
    const ws = await view(w, host, link);
    assert.equal(ws.last('hello').host, false);
    assert.deepEqual(partsOf(ws), ['head', 'live']);
    w.share.mem.clear(); // hibernation
    const later = await view(w, host, link);
    assert.deepEqual(partsOf(later), ['head']);
});

test('the host is asked to send everything when the memory is empty, not on every join', async () => {
    const {w, host} = await setup();
    const link = await host.addLink();
    await host.publish();
    await view(w, host, link);
    await view(w, host, link);
    assert.equal(host.ws.of('send').length, 1);
    w.clock.t += 20000;
    await host.put('head', {});
    await view(w, host, link);
    assert.equal(host.ws.of('send').length, 1);
    assert.equal(host.ws.last('watchers').n, 3);
});

test('a wrong or ended link, and a link never opened within a day', async () => {
    const {w, host} = await setup();
    const link = await host.addLink({expiresAt: w.clock.t + 2 * DAY});
    const late = await host.addLink();
    await host.publish();
    assert.equal((await view(w, host, {auth: b64u(random(32))})).code, CLOSE.gone);
    const ws = await view(w, host, link);
    assert.equal(ws.code, null);
    assert.equal(host.ws.last('opened').id, link.id);
    w.clock.t += DAY + 1;
    assert.equal((await view(w, host, late)).code, CLOSE.gone);
    assert.equal((await view(w, host, link)).code, null); // opened before: the day no longer counts
    w.clock.t += DAY;
    await w.share.alarm();
    assert.equal(ws.code, CLOSE.gone);
    assert.equal((await view(w, host, link)).code, CLOSE.gone);
});

test('three devices per friend; the one not used for a minute gives up its place; guests have no such limit', async () => {
    const {w, host} = await setup();
    const link = await host.addLink();
    const everyone = await host.addLink({id: 'everyone', general: true, sets: ['guest'], openBy: 0});
    await host.publish();
    const [a, b] = [await view(w, host, link), await view(w, host, link)];
    await view(w, host, link);
    assert.equal((await view(w, host, link)).code, CLOSE.full);
    assert.equal((await view(w, host, link, a.device)).code, null); // a known device
    await leave(w, b);
    assert.equal((await view(w, host, link)).code, CLOSE.full);
    w.clock.t += 60001;
    assert.equal((await view(w, host, link)).code, null);
    for (let i = 0; i < 5; i++) assert.equal((await view(w, host, everyone)).code, null);
});

test('at most 20 watch one share', async () => {
    const {w, host} = await setup();
    const everyone = await host.addLink({id: 'everyone', general: true, sets: ['guest']});
    await host.publish();
    for (let i = 0; i < 20; i++) assert.equal((await view(w, host, everyone)).code, null);
    assert.equal((await view(w, host, everyone)).code, CLOSE.busy);
});

test('revoking closes the friend, drops everything made with the old keys and cannot be undone by an older list', async () => {
    const {w, host} = await setup();
    const [a, b] = [await host.addLink(), await host.addLink()];
    await host.publish();
    await host.put('live', {n: 1}, {save: true});
    const wa = await view(w, host, a);
    const wb = await view(w, host, b);
    const before = await host.linkMessage();
    host.links = [b];
    host.lv++;
    host.v++;
    host.keys.guest = b64u(random(32));
    await host.publish();
    assert.equal(wa.code, CLOSE.gone);
    assert.equal(wb.code, CLOSE.refresh);
    assert.equal(w.ctx.storage.data.has('part:live'), false);
    assert.equal((await view(w, host, a)).code, CLOSE.gone);
    assert.deepEqual(partsOf(await view(w, host, b)), []);

    await w.share.message(host.ws, JSON.stringify(before)); // a state file restored from before
    assert.deepEqual(host.ws.last('stale'), {type: 'stale', lv: 2, v: 2});
    assert.equal((await view(w, host, a)).code, CLOSE.gone);
    await host.put('live', {n: 1}, {v: 1});
    assert.equal(host.ws.last('refused').part, 'live');
});

test('a list sent again keeps who opened a link and its devices, until the link is made new', async () => {
    const {w, host} = await setup();
    const link = await host.addLink();
    await host.publish();
    for (let i = 0; i < 3; i++) await view(w, host, link);
    await host.publish();
    assert.equal((await view(w, host, link)).code, CLOSE.full);
    assert.equal((await host.connect()).last('ready').links[0].openedAt, w.clock.t);
    link.rev = 2;
    await host.publish();
    assert.equal((await view(w, host, link)).code, null);
});

test('an older part is not taken back', async () => {
    const {w, host} = await setup();
    await host.publish();
    await host.put('live', {n: 2}, {seq: 10, save: true});
    await host.put('live', {n: 1}, {seq: 9, save: true});
    assert.deepEqual(host.ws.last('old'), {type: 'old', part: 'live', seq: 10});
    assert.equal(w.ctx.storage.data.get('part:live').seq, 10);
    assert.equal((await host.connect()).last('ready').parts.live.seq, 10);
});

test('sharing off removes the data and the links', async () => {
    const {w, host} = await setup();
    const link = await host.addLink();
    await host.publish();
    await host.put('live', {n: 1}, {save: true});
    const ws = await view(w, host, link);
    await w.share.message(host.ws, JSON.stringify({type: 'off'}));
    assert.equal(ws.code, CLOSE.off);
    assert.deepEqual([...w.ctx.storage.data.keys()], ['meta']);
    assert.equal((await view(w, host, link)).code, CLOSE.off);
});

test('a change to the Work list needs the right and the host, and only the two ends can read it', async () => {
    const {w, host} = await setup();
    const viewer = await host.addLink();
    const editor = await host.addLink({scope: 'board'});
    await host.publish();
    const wv = await view(w, host, viewer);
    const we = await view(w, host, editor);
    const change = {nonce: 'n1', key: 'sc-work-user'};
    const msg = await sealEdit(editor.edit, host.shareId, editor, change);
    await w.share.message(wv, JSON.stringify({type: 'edit', ...msg}));
    assert.equal(wv.last('result').error, 'readonly');
    await w.share.message(we, JSON.stringify({type: 'edit', ...msg}));
    const got = host.ws.last('edit');
    assert.equal(got.link, editor.id);
    assert.deepEqual(await openEdit(editor.edit, host.shareId, editor, got), change);
    await assert.rejects(openEdit(editor.edit, host.shareId, {...editor, id: viewer.id}, got)); // not for another link
    await w.share.message(host.ws, JSON.stringify({type: 'result', to: got.from, ...await sealAnswer(editor.edit, host.shareId, editor, 'n1', {status: 200})}));
    assert.deepEqual(await openAnswer(editor.edit, host.shareId, editor, 'n1', we.last('result')), {status: 200});
    await assert.rejects(openAnswer(editor.edit, host.shareId, editor, 'n2', we.last('result'))); // nor for another request
    await leave(w, host.ws);
    await w.share.message(we, JSON.stringify({type: 'edit', ...msg}));
    assert.equal(we.last('result').error, 'offline');
});

test('sockets that prove nothing are limited and dropped', async () => {
    const {w, host} = await setup();
    const idle = [];
    for (let i = 0; i < 11; i++) {
        idle.push(new FakeSocket(w.ctx));
        await w.share.connect(idle[i], {role: 'view', shareId: host.shareId});
    }
    assert.equal(idle[0].code, CLOSE.busy); // the oldest made room, so nobody can hold the others off
    assert.equal(idle[1].code, null);
    assert.equal(idle[10].code, null);
    w.clock.t += PENDING_MS + 1;
    const next = new FakeSocket(w.ctx);
    await w.share.connect(next, {role: 'view', shareId: host.shareId});
    assert.equal(next.code, null);
    assert.equal(idle[1].code, CLOSE.refused);
    await w.share.message(next, JSON.stringify({type: 'edit'}));
    assert.equal(next.code, CLOSE.refused);
});

test('the copy is deleted 30 days after the PC last connected', async () => {
    const released = [];
    const w = world({registry: {admit: async () => true, release: async (id) => released.push(id)}});
    const host = await makeHost(w);
    await host.connect();
    await host.publish();
    await host.put('live', {n: 1}, {save: true});
    await leave(w, host.ws);
    w.clock.t += KEEP - 1000;
    await w.share.alarm();
    assert.ok(w.ctx.storage.data.has('part:live'));
    w.clock.t += 1001;
    await w.share.alarm();
    assert.equal(w.ctx.storage.data.size, 0);
    assert.deepEqual(released, [host.shareId]);
});

test('the registry caps how many shares there are and how many are new a day', async () => {
    const clock = {t: 0};
    const reg = new Registry(fakeCtx().storage, {now: () => clock.t, maxShares: 3, maxNew: 2});
    assert.equal(await reg.admit('a'), true);
    assert.equal(await reg.admit('b'), true);
    assert.equal(await reg.admit('c'), false);
    assert.equal(await reg.admit('a'), true);
    clock.t += DAY;
    assert.equal(await reg.admit('c'), true);
    assert.equal(await reg.admit('d'), false);
    await reg.release('a');
    assert.equal(await reg.admit('d'), true);
});

test('a friend who floods changes is closed, also on a link that may not change anything', async () => {
    const {w, host} = await setup();
    const link = await host.addLink();
    await host.publish();
    const ws = await view(w, host, link);
    const edit = JSON.stringify({type: 'edit', iv: 'a'.repeat(16), ct: 'a'});
    for (let i = 0; i < 25 && !ws.code; i++) await w.share.message(ws, edit);
    assert.equal(ws.code, CLOSE.busy);
});
