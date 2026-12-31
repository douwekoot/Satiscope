// Factories friends share with you, saved from their link so you can open them again (docs/sharing.md). The link's
// token is encrypted for this Windows user; without that it lasts until the companion stops, and no endpoint gives it
// back. Every request to a host goes to a tunnel address only. This file asks nothing but /share/me and reads a few
// kilobytes at most; src/friendworld.js reads the factory of the one on show. A link through satiscope.app has no host
// address: the relay is asked instead (src/friendrelay.js).
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {DIRECTORY, TUNNEL_HOST, readEntry, slotOf} from './directory.js';
import {dpapiProtectAsync, dpapiUnprotectAsync} from './updater.js';
import {RELAY, b64u, random} from './relayproto.js';
import {probeRelay} from './relayreader.js';

const MAX = 30;
const FRESH_MS = 10000; // a second look within this time gets the last answer
const SEEN_SAVE_MS = 60000;
const LINK = /^(?:satiscope:\/\/join\/?|https:\/\/satiscope\.app\/join\/?)#([\w=&.:-]{20,300})$/;

/**
 * The parts of a friend link, or null. It may come from any website (satiscope://), so nothing else is accepted.
 * `relay`: the address of sharing through satiscope.app; its links name no tunnel.
 */
export function parseLink(link, hostOk = (h) => TUNNEL_HOST.test(h), relay = RELAY) {
    const s = String(link ?? '');
    const viewer = relay && s.startsWith(`${relay}/#`) ? s.slice(relay.length + 2) : null;
    const m = viewer === null ? LINK.exec(s) : /^([\w=&-]{20,300})$/.exec(viewer);
    if (!m) return null;
    const q = new URLSearchParams(m[1]);
    if (relay && !q.has('to') && (viewer !== null || s.startsWith('satiscope:'))) {
        const [h, t] = [q.get('h') ?? '', q.get('t') ?? ''];
        return /^[\w-]{22}$/.test(h) && /^[\w-]{43}$/.test(t) ? {h, to: null, t, relay: true} : null;
    }
    if (viewer !== null) return null;
    const [h, to, t] = ['h', 'to', 't'].map((k) => q.get(k) ?? '');
    if (!hostOk(to) || !/^[\w-]{20,64}$/.test(t) || (h && !/^[\w-]{22}$/.test(h))) return null;
    return {h: h || null, to, t};
}

/** At most `max` bytes of a reply as JSON: the other end is somebody else's computer. */
export async function smallJson(r, max = 4096) {
    let size = 0;
    const chunks = [];
    for await (const c of r.body) {
        size += c.length;
        if (size > max) throw new Error('too long');
        chunks.push(c);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const cleanName = (s) => (typeof s === 'string' ? s.replace(/[\p{C}\p{Z}]+/gu, ' ').trim().slice(0, 40) : '');

export class FriendFactories {
    /** origin and hostOk are for tests only: they let a share port on this PC stand in for a tunnel. No setting reaches them. */
    constructor({file = null, directory = DIRECTORY, fetch = globalThis.fetch, now = Date.now,
                    protect = process.platform === 'win32' ? dpapiProtectAsync : null, unprotect = dpapiUnprotectAsync,
                    origin = (to) => `https://${to}`, hostOk = (h) => TUNNEL_HOST.test(h),
                    relay = RELAY, WebSocket = globalThis.WebSocket} = {}) {
        this.file = file;
        this.directory = directory;
        this.fetch = fetch;
        this.now = now;
        this.protect = protect;
        this.unprotect = unprotect;
        this.origin = origin;
        this.hostOk = hostOk;
        this.relay = relay;
        this.WebSocket = WebSocket;
        this.savedSeen = new Map(); // id -> when what was seen of a relay share was last written
        this.onChange = null; // a name, a state or the list itself changed (src/worldviews.js tells the pages)
        this.items = new Map(); // id -> {id, h, to, seq, name, addedAt, tokenEnc}
        this.tokens = new Map(); // id -> token, this run only
        this.sessions = new Map(); // id -> {host, cookie}: this device's place on a host's share port, this run only
        this.states = new Map(); // id -> {state: 'open' | 'closed' | 'gone', at, refused}
        if (file && existsSync(file)) {
            try {
                for (const i of JSON.parse(readFileSync(file, 'utf8')).items ?? []) if (i.tokenEnc) this.items.set(i.id, i);
            } catch { /* unreadable: start empty */
            }
        }
    }

    #save() {
        if (!this.file) return;
        try {
            mkdirSync(path.dirname(this.file), {recursive: true});
            writeFileSync(`${this.file}.tmp`, JSON.stringify({version: 1, items: [...this.items.values()]}), {mode: 0o600});
            renameSync(`${this.file}.tmp`, this.file);
        } catch { /* the list then lasts until the companion stops */
        }
    }

    list() {
        const host = (i) => (i.relay ? 'satiscope.app' : i.to);
        return [...this.items.values()].map((i) => ({id: i.id, name: i.name, host: host(i), addedAt: i.addedAt, state: this.states.get(i.id)?.state ?? null}));
    }

    #changed(id) {
        this.onChange?.(id);
    }

    /** What was just seen of one factory. refused: its host no longer takes the link, which /share/me cannot tell. */
    note(id, state, {name, refused = false} = {}) {
        const i = this.items.get(id);
        if (!i) return;
        const before = this.states.get(id)?.state;
        this.states.set(id, {state, at: this.now(), refused});
        const named = cleanName(name) || i.name;
        const renamed = named !== i.name;
        if (renamed) {
            i.name = named;
            this.#save();
        }
        if (renamed || before !== state) this.#changed(id);
    }

    token(id) {
        return this.#token(this.items.get(id));
    }

    /** What was last kept of a relay share, so an older copy is not taken. Written now and then; `now` at once. */
    saveSeen(id, seen, {now = false} = {}) {
        const i = this.items.get(id);
        if (!i) return;
        i.seen = seen;
        if (!now && this.now() - (this.savedSeen.get(id) ?? 0) < SEEN_SAVE_MS) return;
        this.savedSeen.set(id, this.now());
        this.#save();
    }

    /** Look the host's address up. Answers 'gone', 'closed' or null as #resolve. */
    async locate(id) {
        const i = this.items.get(id);
        if (i.relay) return null; // the link itself says where it is
        const to = i.to;
        const state = await this.#resolve(i);
        if (i.to !== to) this.#save();
        return state;
    }

    async #token(i) {
        if (!this.tokens.has(i.id)) this.tokens.set(i.id, await this.unprotect(i.tokenEnc));
        return this.tokens.get(i.id);
    }

    // Where the host is now. 'gone': the host removed this link. 'closed': no address is known, because the host has not
    // shared for 30 days. A directory that is down leaves the last address, and null.
    async #resolve(i) {
        if (!this.directory || !i.h) return null;
        try {
            const r = await this.fetch(`${this.directory}/v1/${i.h}/${i.id}`, {redirect: 'error', signal: AbortSignal.timeout(10000)});
            if (r.status === 404) return {true: 'gone', false: 'closed'}[(await smallJson(r))?.gone] ?? null; // any other 404 is the hosting
            if (!r.ok) return null;
            const e = readEntry(i.h, await this.#token(i), await smallJson(r));
            if (e.seq > (i.seq ?? 0)) Object.assign(i, e); // never back to an earlier address
        } catch { /* down, or not the host's own record */
        }
        return null;
    }

    /** Look where one factory is and whether its host shares right now. */
    async check(id) {
        const i = this.items.get(id);
        const last = this.states.get(id);
        if (!i || (last && this.now() - last.at < FRESH_MS)) return last?.state ?? null;
        let state = await this.locate(id);
        let name = null;
        if (i.relay) {
            ({state, name} = await probeRelay(this, id).catch(() => ({state: 'closed', name: null})));
        } else if (!state) {
            state = 'closed';
            try {
                if (!this.hostOk(i.to)) throw new Error('address');
                const r = await this.fetch(`${this.origin(i.to)}/share/me`, {redirect: 'error', signal: AbortSignal.timeout(6000)});
                const me = r.ok ? await smallJson(r) : null;
                if (me?.shared === true) {
                    state = last?.refused ? 'gone' : 'open';
                    name = me.world;
                }
            } catch { /* no answer: not shared now */
            }
        }
        if (!this.items.has(id)) return null; // removed meanwhile
        const seen = this.states.get(id);
        if (seen && seen !== last) return seen.state; // the factory on show was read meanwhile, which says more
        this.note(id, state, {name, refused: !!last?.refused && state !== 'closed'});
        return state;
    }

    async checked() {
        await Promise.all([...this.items.keys()].map((id) => this.check(id)));
        return this.list();
    }

    /** What a link holds, before anything is saved. */
    preview(link) {
        const l = parseLink(link, this.hostOk, this.relay);
        if (!l) throw new RangeError('This link is incomplete. Ask the host for a new one.');
        const id = slotOf(l.t);
        return {id, host: l.relay ? 'satiscope.app' : l.to, known: this.items.has(id), name: this.items.get(id)?.name ?? null};
    }

    async add(link) {
        const {id, known} = this.preview(link);
        if (!known) {
            if (this.items.size >= MAX) throw new RangeError('Remove a shared factory first');
            const {h, to, t, relay} = parseLink(link, this.hostOk, this.relay);
            this.tokens.set(id, t);
            const tokenEnc = this.protect ? await this.protect(t).catch(() => null) : null;
            const where = relay ? {relay: true, h, device: b64u(random(16)), seen: {}} : {h, to, seq: 0};
            this.items.set(id, {id, ...where, name: 'Shared factory', addedAt: this.now(), ...(tokenEnc ? {tokenEnc} : null)});
            this.#save();
            this.#changed(id);
        }
        await this.check(id);
        return this.list().find((i) => i.id === id);
    }

    remove(id) {
        if (!this.items.delete(id)) throw new RangeError('Unknown shared factory');
        this.tokens.delete(id);
        this.sessions.delete(id);
        this.states.delete(id);
        this.#save();
        this.#changed(id);
    }

    // GET /api/friend-factories and /status, POST /api/friend-factories/{preview,add,remove}
    async routes(p, req, res, {allowed, body, json}) {
        if (req.method === 'GET' && p === '/api/friend-factories') return json(res, {items: this.list()});
        if (req.method === 'GET' && p === '/api/friend-factories/status') return json(res, {items: await this.checked()}); // asks every host
        if (req.method !== 'POST') return json(res, {error: 'Not found'}, 404);
        if (!allowed()) return json(res, {error: 'Forbidden'}, 403);
        const b = await body();
        if (!b) return;
        try {
            switch (p) {
                case '/api/friend-factories/preview':
                    return json(res, this.preview(b.link));
                case '/api/friend-factories/add':
                    return json(res, await this.add(b.link));
                case '/api/friend-factories/remove':
                    this.remove(b.id);
                    return json(res, {items: this.list()});
                default:
                    return json(res, {error: 'Not found'}, 404);
            }
        } catch (e) {
            return json(res, {error: e instanceof RangeError ? e.message : 'Something went wrong'}, e instanceof RangeError ? 400 : 500);
        }
    }
}
