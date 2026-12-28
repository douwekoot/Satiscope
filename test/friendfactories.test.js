import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {buildRecord, handleDirectory, hostKeys, keyOf, slotOf} from '../src/directory.js';
import {FriendFactories, parseLink} from '../src/friendfactories.js';

const {linkIn} = createRequire(import.meta.url)('../electron/friendlink.cjs');
const DIR = 'https://dir.example';
const T = 'a'.repeat(43);

/** A host with a directory record and a share port, as far as a friend's app talks to them. */
function world() {
    const keys = hostKeys();
    const records = new Map();
    const w = {keys, seq: 0, at: null, up: new Set(), asked: [], me: {shared: true, world: 'Kim\u202e  world'}};
    const store = {get: async (id) => records.get(id), put: async (id, r) => records.set(id, r)};
    w.publish = async (to, tokens = [T]) => handleDirectory('PUT', `/v1/${keys.id}`,
        JSON.stringify(buildRecord(keys, ++w.seq, tokens.map((t) => ({slot: slotOf(t), key: keyOf(t)})), to)), store);
    w.forget = () => records.clear();
    w.fetch = async (url) => {
        const u = new URL(url);
        if (u.origin === DIR) {
            const r = await handleDirectory('GET', u.pathname, undefined, store);
            if (w.hosting404) return new Response('<h1>Not Found</h1>', {status: 404});
            return r.body ? Response.json(r.body, {status: r.status}) : new Response(null, {status: r.status});
        }
        w.asked.push(u.host);
        if (!w.up.has(u.host)) throw new Error('no such host');
        return typeof w.me === 'string' ? new Response(w.me) : Response.json(w.me);
    };
    return w;
}
const xor = {protect: async (s) => Buffer.from(s).toString('base64'), unprotect: async (s) => Buffer.from(s, 'base64').toString()};

test('friend factories: only a friend link to a tunnel is accepted', () => {
    const h = 'b'.repeat(22);
    assert.deepEqual(parseLink(`satiscope://join#h=${h}&to=x-y.trycloudflare.com&t=${T}`), {h, to: 'x-y.trycloudflare.com', t: T});
    assert.ok(parseLink(`https://satiscope.app/join/#to=pc.tail1.ts.net:8443&t=${T}`));
    for (const bad of [null, '', `satiscope://join#to=evil.example&t=${T}`, `satiscope://run#to=x.trycloudflare.com&t=${T}`, 'satiscope://join#to=x.trycloudflare.com&t=short',
        `satiscope://join#to=x.trycloudflare.com&t=${T}" --inspect`, `https://satiscope.app.evil.example/join/#to=x.trycloudflare.com&t=${T}`,
        `satiscope://join#to=127.0.0.1:8080&t=${T}`]) assert.equal(parseLink(bad), null, bad);
});

test('friend factories: the app takes one well-formed link from its arguments', () => {
    const link = `satiscope://join#to=x.trycloudflare.com&t=${T}`;
    assert.equal(linkIn(['Satiscope.exe', '--', link]), link);
    assert.equal(linkIn(['Satiscope.exe', link, link]), null);
    assert.equal(linkIn(['Satiscope.exe', `${link} --no-sandbox`]), null);
    assert.equal(linkIn(['Satiscope.exe', '--attach']), null);
});

test('friend factories: a saved one is found at the next address, after a restart too', async () => {
    const w = world();
    let now = 1e12;
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ff-')), 'list.json');
    const make = () => new FriendFactories({file, directory: DIR, fetch: w.fetch, now: () => now, ...xor});
    const link = `satiscope://join#h=${w.keys.id}&to=one.trycloudflare.com&t=${T}`;
    await w.publish('one.trycloudflare.com');
    w.up.add('one.trycloudflare.com');
    let ff = make();
    assert.equal(ff.preview(link).known, false);
    const item = await ff.add(link);
    assert.deepEqual([item.name, item.state], ['Kim world', 'open']);
    assert.ok(!JSON.stringify(ff.list()).includes(T) && !readFileSync(file, 'utf8').includes(T), 'the token is not listed or kept in clear');

    w.up.clear();
    await w.publish('two.trycloudflare.com');
    w.up.add('two.trycloudflare.com');
    now += 60000;
    ff = make();
    assert.equal(ff.preview(link).known, true);
    const changes = [];
    ff.onChange = (id) => changes.push(id);
    assert.deepEqual((await ff.checked()).map((i) => [i.host, i.state]), [['two.trycloudflare.com', 'open']]);
    assert.deepEqual(changes, [item.id], 'told once');
    assert.equal(await ff.token(item.id), T);

    w.up.clear();
    now += 60000;
    assert.deepEqual((await ff.checked()).map((i) => [i.name, i.state]), [['Kim world', 'closed']]);
    await w.publish('two.trycloudflare.com', []); // revoked
    now += 60000;
    w.hosting404 = true; // the service itself is away
    assert.equal((await ff.checked())[0].state, 'closed');
    w.hosting404 = false;
    now += 60000;
    assert.equal((await ff.checked())[0].state, 'gone');
    w.forget(); // the host has not shared for 30 days
    w.asked.length = 0;
    now += 60000;
    assert.equal((await ff.checked())[0].state, 'closed');
    assert.deepEqual(w.asked, [], 'an address nobody vouches for is not asked');
    ff.remove(item.id);
    assert.deepEqual(make().list(), []);
});

test('friend factories: an odd or endless answer from a host counts as not shared', async () => {
    const w = world();
    w.up.add('one.trycloudflare.com');
    const link = `satiscope://join#to=one.trycloudflare.com&t=${T}`;
    for (const me of ['x'.repeat(100000), '<html>', '{"shared":"yes"}']) {
        w.me = me;
        assert.equal((await new FriendFactories({directory: null, fetch: w.fetch, protect: null}).add(link)).state, 'closed');
    }
});

test('friend factories: a link its host turned down stays gone, and no route gives the link back', async () => {
    const w = world();
    let now = 1e12;
    w.up.add('one.trycloudflare.com');
    const ff = new FriendFactories({directory: null, fetch: w.fetch, protect: null, now: () => now});
    const {id} = await ff.add(`satiscope://join#to=one.trycloudflare.com&t=${T}`);
    ff.note(id, 'gone', {refused: true});
    now += 60000;
    assert.equal((await ff.checked())[0].state, 'gone', 'the address alone still answers, but not to this link');
    const out = [];
    const json = (res, d, code = 200) => out.push([code, d]);
    await ff.routes('/api/friend-factories/open', {method: 'POST'}, {}, {allowed: () => true, body: async () => ({id}), json});
    await ff.routes('/api/friend-factories', {method: 'GET'}, {}, {json});
    assert.equal(out[0][0], 404);
    assert.ok(!JSON.stringify(out).includes(T));
});
