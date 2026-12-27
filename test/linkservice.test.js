import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import {buildRecord, hostKeys, keyOf, slotOf} from '../src/directory.js';
import {createService, firestoreStore} from '../services/link-directory/server.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('link service: it runs the same directory code as the app', () => {
    assert.equal(read('../services/link-directory/directory.js'), read('../src/directory.js'));
});

/** Firestore as far as the service uses it. */
function fakeDb() {
    const docs = new Map();
    const reads = {n: 0};
    const ref = (id) => ({id, get: async () => (reads.n++, {exists: docs.has(id), data: () => docs.get(id)})});
    return {docs, reads, collection: () => ({doc: ref}),
        runTransaction: (f) => f({get: (r) => r.get(), set: (r, v) => docs.set(r.id, v)})};
}

async function serve(t, db, now) {
    const srv = http.createServer(createService(firestoreStore(db, now), {now}));
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    t.after(() => srv.close());
    const base = `http://127.0.0.1:${srv.address().port}`;
    return {
        put: (keys, seq, ip = '1.1.1.1') => fetch(`${base}/v1/${keys.id}`, {method: 'PUT', headers: {'x-forwarded-for': `9.9.9.9, ${ip}`},
            body: JSON.stringify(buildRecord(keys, seq, [{slot: slotOf('x'), key: keyOf('x')}], 'a.trycloudflare.com'))}),
        get: (keys) => fetch(`${base}/v1/${keys.id}/${slotOf('x')}`),
    };
}

test('link service: stores, serves from memory, and forgets a record after 30 days', async (t) => {
    let time = 1000;
    const db = fakeDb();
    const s = await serve(t, db, () => time);
    const keys = hostKeys();
    assert.equal((await s.put(keys, 5)).status, 204);
    const before = db.reads.n;
    const got = await s.get(keys);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('access-control-allow-origin'), 'https://satiscope.app');
    assert.equal(db.reads.n, before, 'no database read');
    assert.equal((await s.put(keys, 5)).status, 409);
    time += 31 * 86400000;
    assert.equal((await s.get(keys)).status, 404);
});

test('link service: one address makes only a few new hosts a day', async (t) => {
    const s = await serve(t, fakeDb(), Date.now);
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await s.put(hostKeys(), 1)).status);
    assert.deepEqual(codes, [204, 204, 204, 204, 204, 429]);
    assert.equal((await s.put(hostKeys(), 1, '2.2.2.2')).status, 204);
});
