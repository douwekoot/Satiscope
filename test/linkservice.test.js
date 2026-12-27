import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import {buildRecord, hostKeys, keyOf, slotOf} from '../src/directory.js';
import {DAILY, createService, dailyBudget, firestoreStore, visitorOf} from '../services/link-directory/server.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('link service: it runs the same directory code as the app', () => {
    assert.equal(read('../services/link-directory/directory.js'), read('../src/directory.js'));
});

/** Firestore as far as the service uses it. Dates come back as timestamps. */
function fakeDb() {
    const docs = new Map(); // 'collection/id' -> data
    const used = {reads: 0, writes: 0, down: false};
    const ref = (path) => ({path, get: async () => {
        if (used.down) throw new Error('unavailable');
        used.reads++;
        const d = docs.get(path);
        return {exists: !!d, data: () => d && {...d, ...(d.expireAt && {expireAt: {toDate: () => d.expireAt}})}};
    }});
    let last = Promise.resolve(); // one transaction at a time
    return {docs, used, collection: (c) => ({doc: (id) => ref(`${c}/${id}`)}),
        runTransaction: (f) => (last = last.catch(() => {}).then(() => f({get: (r) => r.get(), set: (r, v) => {
            used.writes++;
            docs.set(r.path, v);
        }})))};
}

async function serve(t, db, now) {
    const srv = http.createServer(createService(firestoreStore(db, now), {now, holdMs: 1}));
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    t.after(() => srv.close());
    const base = `http://127.0.0.1:${srv.address().port}`;
    return {
        put: (keys, seq, ip = '1.1.1.1') => fetch(`${base}/v1/${keys.id}`, {method: 'PUT', headers: {'x-forwarded-for': `9.9.9.9, ${ip}`},
            body: JSON.stringify(buildRecord(keys, seq, [{slot: slotOf('x'), key: keyOf('x')}], 'a.trycloudflare.com'))}),
        get: (keys, ip = '1.1.1.1') => fetch(`${base}/v1/${keys.id}/${slotOf('x')}`, {headers: {'x-forwarded-for': ip}}),
    };
}

test('link service: stores, serves from memory, and forgets a record after 30 days', async (t) => {
    let time = 1000;
    const db = fakeDb();
    const s = await serve(t, db, () => time);
    const keys = hostKeys();
    assert.equal((await s.put(keys, 5)).status, 204);
    const before = db.used.reads;
    const got = await s.get(keys);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('access-control-allow-origin'), 'https://satiscope.app');
    assert.equal(db.used.reads, before, 'no database read');
    assert.equal((await s.put(keys, 5)).status, 409);
    assert.ok(db.docs.get(`links/${keys.id}`).expireAt instanceof Date, 'the clean-up of the database reads only dates');
    time += 31 * 86400000;
    const gone = await s.get(keys);
    assert.equal(gone.status, 404);
    assert.deepEqual(await gone.json(), {gone: false}, 'not removed by the host, only not renewed');
});

test('link service: one address makes only a few new hosts a day', async (t) => {
    const s = await serve(t, fakeDb(), Date.now);
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await s.put(hostKeys(), 1)).status);
    assert.deepEqual(codes, [204, 204, 204, 204, 204, 429]);
    assert.equal((await s.put(hostKeys(), 1, '2.2.2.2')).status, 204);
});

test('link service: the daily limits fit in the free quota of Firestore', () => {
    const leases = Object.values(DAILY).reduce((n, {max, lease}) => n + max / lease, 0);
    assert.ok(DAILY.read.max + DAILY.write.max + leases < 50000 * 0.8, 'reads');
    assert.ok(DAILY.write.max + leases < 20000 * 0.8, 'writes');
});

test('link service: the daily limit survives a restart, holds across instances and starts again the next day', async () => {
    let time = Date.UTC(2027, 0, 2, 12);
    const db = fakeDb();
    const limits = {read: {max: 30, lease: 10}};
    const spend = async (take, n) => (await Promise.all(Array.from({length: n}, () => take('read')))).filter(Boolean).length;
    assert.equal(await spend(dailyBudget(db, () => time, limits), 5), 5); // took 10, used 5
    const [a, b] = [dailyBudget(db, () => time, limits), dailyBudget(db, () => time, limits)];
    assert.equal(await spend(a, 50) + await spend(b, 50), 20);
    const before = {...db.used};
    assert.equal(await spend(a, 50), 0);
    assert.deepEqual(db.used, before, 'a used-up day costs nothing more');
    time += 86400000;
    assert.equal(await spend(a, 50), 30);
});

test('link service: a used-up day answers 429, never "gone"', async (t) => {
    const db = fakeDb();
    const srv = http.createServer(createService(firestoreStore(db, Date.now, async () => false), {holdMs: 1}));
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    t.after(() => srv.close());
    assert.equal((await fetch(`http://127.0.0.1:${srv.address().port}/v1/${hostKeys().id}/${slotOf('x')}`)).status, 429);
    assert.equal(db.used.reads, 0);
});

test('link service: without its daily count it reads and writes nothing', async (t) => {
    const db = fakeDb();
    const s = await serve(t, db, Date.now);
    t.mock.method(console, 'error', () => {});
    db.used.down = true;
    assert.equal((await s.get(hostKeys())).status, 500);
    assert.equal((await s.put(hostKeys(), 1)).status, 500);
    assert.deepEqual([db.used.reads, db.used.writes, db.docs.size], [0, 0, 0]);
});

test('link service: one visitor cannot use up the day for everyone', async (t) => {
    let time = Date.now();
    const db = fakeDb();
    const s = await serve(t, db, () => time);
    let ok = 0;
    for (let i = 0; i < 150; i++) {
        time += 2500; // under the limit per minute
        if ((await s.get(hostKeys())).status === 404) ok++;
    }
    assert.equal(ok, 100);
    assert.equal((await s.get(hostKeys(), '2.2.2.2')).status, 404);
});

test('link service: who a request counts for', () => {
    assert.equal(visitorOf(' 1.2.3.4'), '1.2.3.4');
    assert.equal(visitorOf('::ffff:1.2.3.4'), '1.2.3.4');
    assert.equal(visitorOf('2001:db8:5:1::9'), visitorOf('2001:db8:5:ffff:1:2:3:4'));
    assert.notEqual(visitorOf('2001:db8:5::1'), visitorOf('2001:db8:6::1'));
    assert.equal(visitorOf('2001:db8::1'), visitorOf('2001:db8:0:7::1'));
});

test('link service: a flood is slowed down, whoever sends it', async (t) => {
    const srv = http.createServer(createService({get: async () => undefined}, {holdMs: 300}));
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    t.after(() => srv.close());
    const slow = async (ip) => {
        const at = performance.now();
        await (await fetch(`http://127.0.0.1:${srv.address().port}/v1/${'a'.repeat(22)}/${'a'.repeat(16)}`, {headers: {'x-forwarded-for': ip}})).text();
        return performance.now() - at > 250;
    };
    const one = await Promise.all(Array.from({length: 40}, () => slow('1.1.1.1')));
    assert.equal(one.filter(Boolean).length, 10, 'above 30 a minute from one visitor');
    const many = await Promise.all(Array.from({length: 200}, (_, i) => slow(`3.3.3.${i}`)));
    assert.ok(many.filter(Boolean).length >= 100, 'above 100 a second from everyone');
});
