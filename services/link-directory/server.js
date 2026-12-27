// The link directory as a web service, for Cloud Run with Firestore (docs/sharing.md). directory.js is a copy of
// src/directory.js, so this folder deploys on its own; test/linkservice.test.js fails when they differ.
// One instance serves it. The limits per visitor are counted in memory. The daily limit is counted in the database
// itself, so a restart or a second instance cannot reset it, and without that count nothing is read or written.
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {handleDirectory, MAX_RECORD_BYTES} from './directory.js';

const DAY = 86400000;
const KEEP = 30 * DAY; // a record nobody renews is gone after this
const CACHE_MS = 10 * 60000;
const CACHE_MAX = 5000;
const SITE = 'https://satiscope.app';
// A flood costs money per request, and Google's spend cap takes a few minutes to act. So a refused request waits before
// its answer, and so does every request above BUSY a second: the 80 the instance takes at a time then make at most
// about BUSY + 80 a second. The rest is refused by Google, which costs nothing.
const HOLD_MS = 1000;
const BUSY = 100;

// Database use per day. Together these stay below Firestore's free 50,000 reads and 20,000 writes. A 'read' is one
// document read, a 'write' at most one read and one write. Each has its own share, so a flood of one leaves the others.
// `lease` is how many the service takes at a time; taking them costs one read and one write as well.
export const DAILY = {read: {max: 20000, lease: 10}, write: {max: 8000, lease: 5}, fresh: {max: 500, lease: 1}};
const PACIFIC = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'});

class LimitError extends Error {}

/** `take(kind)` is true while today's share of `kind` lasts. It throws when the count cannot be kept. */
export function dailyBudget(db, now = Date.now, limits = DAILY) {
    const held = {};
    const today = () => PACIFIC.format(now()); // Firestore's free quota starts again at midnight Pacific time
    async function lease(kind, day, h) {
        const {max, lease: size} = limits[kind];
        const ref = db.collection('limits').doc(kind);
        const got = await db.runTransaction(async (tx) => {
            const d = (await tx.get(ref)).data();
            const used = d?.day === day ? d.used : 0;
            if (used + size > max) return 0;
            tx.set(ref, {day, used: used + size});
            return size;
        }, {maxAttempts: 2});
        if (h.day !== day) return;
        h.left = got;
        h.out = !got;
    }
    return async (kind) => {
        const h = (held[kind] ??= {day: '', left: 0, out: false, asking: null});
        for (;;) {
            const day = today();
            if (h.day !== day) Object.assign(h, {day, left: 0, out: false});
            if (h.left > 0) return h.left-- > 0;
            if (h.out) return false;
            await (h.asking ??= lease(kind, day, h).finally(() => (h.asking = null)));
        }
    };
}

/** Records in Firestore, behind a cache: opening a link usually costs no database read. */
export function firestoreStore(db, now = Date.now, take = dailyBudget(db, now)) {
    const cache = new Map(); // id -> {record, at}
    const remember = (id, record) => {
        cache.delete(id);
        cache.set(id, {record, at: now()});
        if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        return record;
    };
    const doc = (id) => db.collection('links').doc(id);
    const live = (snap) => (snap.exists && +snap.data().expireAt.toDate() > now() ? snap.data() : undefined);
    const spend = async (kind) => {
        if (!await take(kind)) throw new LimitError();
    };
    return {
        spend,
        /** `before` runs only when this needs the database. */
        async get(id, kind = 'read', before = () => {}) {
            const hit = cache.get(id);
            if (hit && now() - hit.at < CACHE_MS) return hit.record;
            before();
            await spend(kind);
            return remember(id, live(await doc(id).get()));
        },
        async put(id, record) {
            await spend('write');
            remember(id, await db.runTransaction(async (tx) => {
                const old = live(await tx.get(doc(id)));
                if (old && old.seq >= record.seq) return old; // another write got there first
                tx.set(doc(id), {...record, expireAt: new Date(now() + KEEP)}); // a date: Firestore's own clean-up reads only those
                return record;
            }, {maxAttempts: 1}));
        },
    };
}

/** `count(key, max, ms)` is true while the key has been counted at most `max` times in the current window. */
function limiter(now) {
    const windows = new Map();
    return (key, max, ms) => {
        const t = now();
        let w = windows.get(key);
        if (!w || t >= w.until) {
            windows.delete(key);
            windows.set(key, (w = {n: 0, until: t + ms}));
            if (windows.size > 50000) windows.delete(windows.keys().next().value);
        }
        return ++w.n <= max;
    };
}

/** Who a request counts for: the IPv4 address, or the /48 an IPv6 address is in, since one customer can hold that much. */
export function visitorOf(address) {
    const a = address.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');
    return a.includes(':') ? [...a.split('::')[0].split(':'), '0', '0', '0'].slice(0, 3).join(':') : a;
}

export function createService(store, {now = Date.now, holdMs = HOLD_MS} = {}) {
    const count = limiter(now);
    const hold = () => new Promise((r) => setTimeout(r, holdMs));
    return async (req, res) => {
        const reply = (status, body) => {
            res.writeHead(status, {'Access-Control-Allow-Origin': SITE, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
                ...(body ? {'Content-Type': 'application/json'} : null)});
            res.end(body ? JSON.stringify(body) : undefined);
        };
        try {
            if (!count('all', BUSY, 1000)) await hold();
            const path = req.url.split('?')[0];
            // Google's front end adds the last address of x-forwarded-for; a caller can only make up the ones before.
            const ip = visitorOf(String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop());
            const put = req.method === 'PUT';
            const limit = (key, max, ms) => {
                if (!count(`${key}:${ip}`, max, ms)) throw new LimitError();
            };
            const r = await (async () => {
                limit(put ? 'put' : 'get', 30, put ? 3600000 : 60000);
                let body;
                if (put) {
                    limit('puts', 100, DAY);
                    const chunks = [];
                    let size = 0;
                    for await (const c of req) {
                        size += c.length;
                        if (size > MAX_RECORD_BYTES) return {status: 413};
                        chunks.push(c);
                    }
                    body = Buffer.concat(chunks).toString('utf8');
                }
                return handleDirectory(req.method, path, body, {
                    // Only what misses the memory counts here, so one visitor cannot use up the day for everyone.
                    get: (key) => (put ? store.get(key, 'write') : store.get(key, 'read', () => limit('miss', 100, DAY))),
                    put: async (key, record) => {
                        if (!(await store.get(key, 'write'))) {
                            limit('new', 5, DAY); // a new host takes storage
                            await store.spend('fresh');
                        }
                        return store.put(key, record);
                    },
                });
            })();
            reply(r.status, r.body);
        } catch (e) {
            if (e instanceof LimitError) {
                await hold();
                return reply(429);
            }
            console.error(e.code ?? e.name, e.message); // Firestore's own message: no addresses, no link parts
            if (!res.headersSent) reply(500);
        }
    };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const {Firestore} = await import('@google-cloud/firestore');
    // FIRESTORE_DATABASE: only when the project's database is not the default one.
    const db = new Firestore({preferRest: true, ...(process.env.FIRESTORE_DATABASE ? {databaseId: process.env.FIRESTORE_DATABASE} : null)});
    http.createServer({requestTimeout: 5000, headersTimeout: 5000, connectionsCheckingInterval: 1000}, createService(firestoreStore(db))).listen(process.env.PORT || 8080, '0.0.0.0');
}
