// The link directory as a web service, for Cloud Run with Firestore (docs/sharing.md). directory.js is a copy of
// src/directory.js, so this folder deploys on its own; test/linkservice.test.js fails when they differ.
// One instance serves it (the free tier allows no more), so reads are cached and limits are counted in memory.
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {handleDirectory, MAX_RECORD_BYTES} from './directory.js';

const DAY = 86400000;
const KEEP = 30 * DAY; // a record nobody renews is gone after this
const CACHE_MS = 10 * 60000;
const CACHE_MAX = 5000;
const SITE = 'https://satiscope.app';

/** Records in Firestore, behind a cache: opening a link usually costs no database read. */
export function firestoreStore(db, now = Date.now) {
    const cache = new Map(); // id -> {record, at}
    const remember = (id, record) => {
        cache.delete(id);
        cache.set(id, {record, at: now()});
        if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        return record;
    };
    const doc = (id) => db.collection('links').doc(id);
    const live = (snap) => (snap.exists && snap.data().expireAt > now() ? snap.data() : undefined);
    return {
        async get(id) {
            const hit = cache.get(id);
            if (hit && now() - hit.at < CACHE_MS) return hit.record;
            return remember(id, live(await doc(id).get()));
        },
        async put(id, record) {
            const next = {...record, expireAt: now() + KEEP};
            remember(id, await db.runTransaction(async (tx) => {
                const old = live(await tx.get(doc(id)));
                if (old && old.seq >= record.seq) return old; // another write got there first
                tx.set(doc(id), next);
                return next;
            }));
        },
    };
}

/** `count(key, max, ms)` is true while the key has been counted at most `max` times in the current window. */
function limiter(now) {
    const windows = new Map();
    return (key, max, ms) => {
        const t = now();
        if (windows.size > 20000) for (const [k, w] of windows) if (t >= w.until) windows.delete(k);
        let w = windows.get(key);
        if (!w || t >= w.until) windows.set(key, (w = {n: 0, until: t + ms}));
        return ++w.n <= max;
    };
}

export function createService(store, {now = Date.now} = {}) {
    const count = limiter(now);
    return async (req, res) => {
        const reply = (status, body) => {
            res.writeHead(status, {'Access-Control-Allow-Origin': SITE, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
                ...(body ? {'Content-Type': 'application/json'} : null)});
            res.end(body ? JSON.stringify(body) : undefined);
        };
        try {
            const path = new URL(req.url, 'http://x').pathname;
            // Google's front end adds the last address of x-forwarded-for; a caller can only make up the ones before.
            const from = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim();
            const ip = from.includes(':') ? from.split(':').slice(0, 4).join(':') : from; // one IPv6 home has a whole /64
            const put = req.method === 'PUT';
            if (!count(`${req.method}:${ip}`, put ? 60 : 30, put ? 3600000 : 60000)) return reply(429);
            let body;
            if (put) {
                const chunks = [];
                let size = 0;
                for await (const c of req) {
                    size += c.length;
                    if (size > MAX_RECORD_BYTES) return reply(413);
                    chunks.push(c);
                }
                body = Buffer.concat(chunks).toString('utf8');
            }
            // A new host takes storage, so there are few of them per address and per day.
            const guarded = {
                get: (key) => store.get(key),
                put: async (key, record) => {
                    if (!(await store.get(key)) && !(count(`new:${ip}`, 5, DAY) && count('new:all', 500, DAY))) throw new RangeError('limit');
                    return store.put(key, record);
                },
            };
            const r = await handleDirectory(req.method, path, body, guarded).catch((e) => {
                if (e instanceof RangeError) return {status: 429};
                throw e;
            });
            reply(r.status, r.body);
        } catch (e) {
            console.error(e.code ?? e.name, e.message); // Firestore's own message: no addresses, no link parts
            if (!res.headersSent) reply(500);
        }
    };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const {Firestore} = await import('@google-cloud/firestore');
    // FIRESTORE_DATABASE: only when the project's database is not the default one.
    const db = new Firestore({preferRest: true, ...(process.env.FIRESTORE_DATABASE ? {databaseId: process.env.FIRESTORE_DATABASE} : null)});
    http.createServer({requestTimeout: 15000}, createService(firestoreStore(db))).listen(process.env.PORT || 8080, '0.0.0.0');
}
