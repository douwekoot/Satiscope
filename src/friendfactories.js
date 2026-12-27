// Factories friends share with you, saved from their link so you can open them again (docs/sharing.md). The link's
// token is encrypted for this Windows user; without that it lasts until the companion stops. Every request to a host
// goes to a tunnel address only, asks nothing but /share/me, and reads a few kilobytes at most.
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {DIRECTORY, TUNNEL_HOST, readEntry, slotOf} from './directory.js';
import {dpapiProtectAsync, dpapiUnprotectAsync} from './updater.js';

const MAX = 30;
const FRESH_MS = 10000; // a second look within this time gets the last answer
const LINK = /^(?:satiscope:\/\/join\/?|https:\/\/satiscope\.app\/join\/?)#([\w=&.:-]{20,300})$/;

/** The parts of a friend link, or null. It may come from any website (satiscope://), so nothing else is accepted. */
export function parseLink(link) {
    const m = LINK.exec(String(link ?? ''));
    if (!m) return null;
    const q = new URLSearchParams(m[1]);
    const [h, to, t] = ['h', 'to', 't'].map((k) => q.get(k) ?? '');
    if (!TUNNEL_HOST.test(to) || !/^[\w-]{20,64}$/.test(t) || (h && !/^[\w-]{22}$/.test(h))) return null;
    return {h: h || null, to, t};
}

/** At most `max` bytes of a reply as JSON: the other end is somebody else's computer. */
async function smallJson(r, max = 4096) {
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
    constructor({file = null, directory = DIRECTORY, fetch = globalThis.fetch, now = Date.now,
                    protect = process.platform === 'win32' ? dpapiProtectAsync : null, unprotect = dpapiUnprotectAsync} = {}) {
        this.file = file;
        this.directory = directory;
        this.fetch = fetch;
        this.now = now;
        this.protect = protect;
        this.unprotect = unprotect;
        this.items = new Map(); // id -> {id, h, to, seq, name, addedAt, tokenEnc}
        this.tokens = new Map(); // id -> token, this run only
        this.states = new Map(); // id -> {state: 'open' | 'closed' | 'gone', at}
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
        return [...this.items.values()].map((i) => ({id: i.id, name: i.name, host: i.to, addedAt: i.addedAt, state: this.states.get(i.id)?.state ?? null}));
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
        const before = JSON.stringify(i);
        let state = await this.#resolve(i);
        if (!state) {
            state = 'closed';
            try {
                const r = await this.fetch(`https://${i.to}/share/me`, {redirect: 'error', signal: AbortSignal.timeout(6000)});
                const me = r.ok ? await smallJson(r) : null;
                if (me?.shared === true) {
                    state = 'open';
                    i.name = cleanName(me.world) || i.name;
                }
            } catch { /* no answer: not shared now */
            }
        }
        if (!this.items.has(id)) return null; // removed meanwhile
        this.states.set(id, {state, at: this.now()});
        if (JSON.stringify(i) !== before) this.#save();
        return state;
    }

    async checked() {
        await Promise.all([...this.items.keys()].map((id) => this.check(id)));
        return this.list();
    }

    /** What a link holds, before anything is saved. */
    preview(link) {
        const l = parseLink(link);
        if (!l) throw new RangeError('This link is incomplete. Ask the host for a new one.');
        const id = slotOf(l.t);
        return {id, host: l.to, known: this.items.has(id), name: this.items.get(id)?.name ?? null};
    }

    async add(link) {
        const {id, known} = this.preview(link);
        if (!known) {
            if (this.items.size >= MAX) throw new RangeError('Remove a shared factory first');
            const {h, to, t} = parseLink(link);
            this.tokens.set(id, t);
            const tokenEnc = this.protect ? await this.protect(t).catch(() => null) : null;
            this.items.set(id, {id, h, to, seq: 0, name: 'Shared factory', addedAt: this.now(), ...(tokenEnc ? {tokenEnc} : null)});
            this.#save();
        }
        await this.check(id);
        return this.list().find((i) => i.id === id);
    }

    /** The address that opens it, with the token in the fragment. Only while the host shares. */
    async open(id) {
        const i = this.items.get(id);
        if (!i) throw new RangeError('Unknown shared factory');
        this.states.delete(id);
        const state = await this.check(id);
        if (state !== 'open') return {id, name: i.name, state};
        return {id, name: i.name, state, host: i.to, url: `https://${i.to}/join#t=${await this.#token(i)}`};
    }

    remove(id) {
        if (!this.items.delete(id)) throw new RangeError('Unknown shared factory');
        this.tokens.delete(id);
        this.states.delete(id);
        this.#save();
    }

    // GET /api/friend-factories and /status, POST /api/friend-factories/{preview,add,open,remove}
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
                case '/api/friend-factories/open':
                    return json(res, await this.open(b.id));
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
