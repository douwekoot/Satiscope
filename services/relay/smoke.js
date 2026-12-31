// The relay under `wrangler dev`: real sockets, the Durable Object's storage, and how much processor time a message
// costs. Start the relay first (`npm run dev`), then `node smoke.js [http://127.0.0.1:8787] [messages]`.
import {execSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {
    authHash, b64u, hostProof, importPrivate, linkSecrets, newHostKey, newKey, openKeys, openPart, pack, random, sealKeys,
    sealPart, shareIdOf, sign,
} from '../../src/relayproto.js';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:8787');
const rounds = Number(process.argv[3] ?? 500);
const ws = (path) => {
    const s = new WebSocket(`ws://${base.host}${path}`);
    s.binaryType = 'arraybuffer';
    const inbox = [];
    const waiting = [];
    s.onmessage = (e) => (waiting.length ? waiting.shift()(e.data) : inbox.push(e.data));
    s.next = () => (inbox.length ? Promise.resolve(inbox.shift()) : new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('no answer')), 10000);
        waiting.push((d) => (clearTimeout(t), resolve(d)));
    }));
    s.json = async (type) => {
        for (;;) {
            const d = await s.next();
            if (typeof d === 'string' && (!type || JSON.parse(d).type === type)) return JSON.parse(d);
        }
    };
    s.closed = new Promise((resolve) => (s.onclose = (e) => resolve(e.code)));
    s.opened = new Promise((resolve, reject) => {
        s.onopen = resolve;
        s.onerror = () => reject(new Error('could not connect'));
    });
    return s;
};

// Processor time of the workerd processes, in ms (Linux).
function cpu() {
    const pids = execSync('pgrep -x workerd || true').toString().split('\n').filter(Boolean);
    return pids.reduce((n, pid) => {
        const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
        return n + (Number(f[11]) + Number(f[12])) * 10;
    }, 0);
}

const key = await newHostKey();
const privateKey = await importPrivate(key.secret);
const shareId = await shareIdOf(key.pub);
const keys = {guest: newKey(), friend: newKey(), inv: newKey()};
const token = b64u(random(32));
const link = {id: 'friend1', rev: 1, scope: 'read', sets: ['guest', 'friend'], ...await linkSecrets(token, shareId)};

const host = ws(`/r/${shareId}/host`);
await host.opened;
const {nonce} = await host.json('challenge');
host.send(JSON.stringify({type: 'hello', pub: key.pub, sig: await sign(privateKey, hostProof(base.host, shareId, nonce))}));
const ready = await host.json('ready');
host.send(JSON.stringify({
    type: 'links', lv: ready.lv + 1, v: 1,
    links: [{
        id: link.id, rev: 1, scope: link.scope, sets: link.sets, general: false, expiresAt: Date.now() + 3600000, openBy: Date.now() + 3600000,
        openedAt: null, authHash: await authHash(link.auth), blob: await sealKeys(link.wrap, shareId, link, 1, keys),
    }],
}));
await host.json('ok');

// About a 500-machine factory's update once compressed (docs/relay-plan.md).
const packed = random(45000);
let seq = 0;
const part = (name, value, save) => sealPart({privateKey, key: keys.guest, shareId, part: name, v: 1, seq: ++seq, time: Date.now(), packed: value, save});
host.send(await part('head', await pack({online: true}), true));
host.send(await part('static', await pack({big: 'x'.repeat(100000)}), true));

const viewer = ws(`/r/${shareId}/view`);
await viewer.opened;
viewer.send(JSON.stringify({type: 'open', auth: link.auth, device: b64u(random(16))}));
const hello = await viewer.json('hello');
const myKeys = await openKeys(link.wrap, shareId, hello.link, hello.v);
const first = await openPart({pub: hello.pub, keys: myKeys, shareId, data: await viewer.next()});
assert.equal(first.header.part, 'head');
await viewer.next(); // the layout
viewer.send('ping');
assert.equal(await viewer.next(), 'pong');

const messages = [];
for (let i = 0; i < rounds; i++) messages.push(await part('live', packed, false));
const before = cpu();
const start = Date.now();
for (const m of messages) {
    host.send(m);
    await viewer.next();
    await new Promise((r) => setTimeout(r, 60)); // the host's rate limit is 20 a second
}
const spent = cpu() - before;
console.log(`${rounds} updates of ${packed.length} bytes: ${spent} ms processor time, ${(spent / rounds).toFixed(2)} ms each, ${Date.now() - start} ms passed`);

host.send(await part('live', packed, true));
await viewer.next();
host.close();
const again = ws(`/r/${shareId}/view`);
await again.opened;
again.send(JSON.stringify({type: 'open', auth: link.auth, device: b64u(random(16))}));
assert.equal((await again.json('hello')).host, false);
const stored = [await again.next(), await again.next(), await again.next()];
assert.equal(stored.length, 3);
const wrong = ws(`/r/${shareId}/view`);
await wrong.opened;
wrong.send(JSON.stringify({type: 'open', auth: b64u(random(32)), device: b64u(random(16))}));
assert.equal(await wrong.closed, 4001);
console.log('ok');
process.exit(0);
