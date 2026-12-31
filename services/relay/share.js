// One shared world on the relay (docs/relay-plan.md): who may send, who may read, what is passed on and what is kept.
// No Cloudflare imports, so test/relay.test.js runs it with a made-up `ctx`; worker.js gives it the real one.
// The relay cannot read the data, so these rules are all it enforces. Don't weaken:
//  - Nothing is stored and no share is counted before a host has signed with the key the share is named after.
//  - A viewer gets the parts of the sets its link lists, and only after proving the link.
//  - The link list only moves forward (`lv`, `v`), so a restored file on a PC cannot bring a revoked link back. A new
//    list removes every part made with older keys, in the same step.
//  - Link rules hold with the host's PC off: end date, the first opening within 24 hours, three devices.
//  - A socket's state lives in its attachment, never in fields: the object is dropped from memory between messages.
import {
    CLOSE, MAX_DEVICES, MAX_EDIT, MAX_FRAME, MAX_LINKS, MAX_SHARE_BYTES, MAX_WATCHERS, PARTS, SETS,
    authHash, b64u, hostProof, older, random, readHeader, shareIdOf, unframe, verify,
} from '../../src/relayproto.js';

const DAY = 86400000;
export const KEEP = 30 * DAY; // after the host last connected
const PENDING = 10; // sockets that have not proved anything yet
export const PENDING_MS = 10000;
const DEVICE_LIVE = 60000;
const ASK_MS = 10000; // the host is asked for everything again at most this often

const int = (n) => Number.isSafeInteger(n) && n >= 0;
const word = (v, re) => typeof v === 'string' && re.test(v);
const HASH = /^[\w-]{43}$/;

function cleanLink(l) {
    const ok = l && word(l.id, /^[\w-]{1,32}$/) && word(l.authHash, HASH) && int(l.rev) && (l.scope === 'read' || l.scope === 'board')
        && Array.isArray(l.sets) && l.sets.length && l.sets.length <= SETS.length && l.sets.every((s) => SETS.includes(s))
        && (l.expiresAt === null || int(l.expiresAt)) && int(l.openBy) && (l.openedAt == null || int(l.openedAt))
        && word(l.blob?.iv, /^[\w-]{16}$/) && word(l.blob?.ct, /^[\w-]{1,1024}$/);
    return ok ? {
        id: l.id, authHash: l.authHash, rev: l.rev, scope: l.scope, sets: [...l.sets], general: l.general === true,
        expiresAt: l.expiresAt, openBy: l.openBy, openedAt: l.openedAt ?? null, blob: {iv: l.blob.iv, ct: l.blob.ct}, devices: [],
    } : null;
}

const expired = (link, t) => link.expiresAt !== null && !(t <= link.expiresAt);

export class Share {
    /** ctx: {storage, getWebSockets()}. registry: {admit(id), release(id)}, the count of shares. */
    constructor(ctx, {registry = null, now = Date.now} = {}) {
        this.ctx = ctx;
        this.registry = registry;
        this.now = now;
        this.mem = new Map(); // part -> {v, seq, time, bytes}: the newest, saved or not
        this.sizes = null; // part -> bytes stored
        this.askedAt = 0;
        this.rates = new Map(); // key -> {n, at}; forgotten with the object, which only happens when it is idle
        this.queue = Promise.resolve();
    }

    // One at a time: a check and the write after it must not be split by another message.
    #run(fn) {
        const next = this.queue.then(fn);
        this.queue = next.catch(() => {});
        return next;
    }

    #take(key, perSec, burst) {
        const t = this.now();
        let b = this.rates.get(key);
        if (!b) {
            if (this.rates.size > 200) this.rates.clear();
            this.rates.set(key, (b = {n: burst, at: t}));
        }
        b.n = Math.min(burst, b.n + ((t - b.at) / 1000) * perSec);
        b.at = t;
        if (b.n < 1) return false;
        b.n -= 1;
        return true;
    }

    // --- sockets ---
    #sockets(role) {
        return this.ctx.getWebSockets().map((ws) => [ws, ws.deserializeAttachment()]).filter(([, a]) => a && !a.closed && a.role === role);
    }

    get #host() {
        return this.#sockets('host').find(([, a]) => a.ready)?.[0] ?? null;
    }

    #viewers() {
        return this.#sockets('view').filter(([, a]) => a.ready);
    }

    #send(ws, msg) {
        try {
            ws.send(msg instanceof Uint8Array ? msg : JSON.stringify(msg));
        } catch { /* it just closed */
        }
    }

    #close(ws, code) {
        const a = ws.deserializeAttachment();
        if (a) ws.serializeAttachment({...a, closed: true});
        try {
            ws.close(code, '');
        } catch { /* already closed */
        }
    }

    #toHost(msg) {
        const host = this.#host;
        if (host) this.#send(host, msg);
    }

    /** A new socket, already accepted. role: 'host' or 'view'. */
    connect(ws, {role, shareId, relayHost}) {
        return this.#run(() => {
            const t = this.now();
            const pending = [];
            for (const [other, a] of [...this.#sockets('host'), ...this.#sockets('view')]) {
                if (other === ws || a.ready) continue;
                if (t - a.at > PENDING_MS) this.#close(other, CLOSE.refused);
                else pending.push([other, a]);
            }
            // Full: the oldest makes room. Turning the newcomer away would let anyone who knows the share keep all out.
            pending.sort(([, x], [, y]) => x.at - y.at);
            for (const [other] of pending.splice(0, Math.max(0, pending.length - PENDING + 1))) this.#close(other, CLOSE.busy);
            const a = {role, shareId, relayHost, id: b64u(random(9)), at: t, ready: false};
            if (role === 'host') a.nonce = b64u(random(24));
            ws.serializeAttachment(a);
            if (role === 'host') this.#send(ws, {type: 'challenge', nonce: a.nonce});
            return undefined;
        });
    }

    message(ws, data) {
        return this.#run(async () => {
            const a = ws.deserializeAttachment();
            if (!a || a.closed) return undefined;
            const text = typeof data === 'string';
            if ((text ? data.length : data.byteLength) > MAX_FRAME) return this.#close(ws, CLOSE.refused);
            let msg = null;
            try {
                if (text) msg = JSON.parse(data);
            } catch {
                return this.#close(ws, CLOSE.refused);
            }
            if (a.role === 'host') {
                if (!a.ready) return this.#hello(ws, a, msg);
                if (!this.#take('host', 20, 200)) return this.#close(ws, CLOSE.busy);
                if (!text) return this.#put(ws, a, data);
                if (msg?.type === 'links') return this.#links(ws, a, msg);
                if (msg?.type === 'off') return this.#off(ws);
                if (msg?.type === 'result') return this.#result(msg);
                return undefined;
            }
            if (!a.ready) return msg?.type === 'open' ? this.#open(ws, a, msg) : this.#close(ws, CLOSE.refused);
            // Before anything is read: a refused edit costs storage too, and only closing ends a flood.
            if (!this.#take(`v:${a.id}`, 1, 20)) return this.#close(ws, CLOSE.busy);
            if (msg?.type === 'edit') return this.#edit(ws, a, msg);
            return undefined;
        });
    }

    closed(ws) {
        return this.#run(async () => {
            const a = ws.deserializeAttachment();
            if (!a) return;
            ws.serializeAttachment({...a, closed: true});
            if (a.role === 'host' && a.ready && !this.#host) for (const [viewer] of this.#viewers()) this.#send(viewer, {type: 'host', on: false});
            if (a.role !== 'view' || !a.ready) return;
            const links = await this.#linkList();
            const device = links.find((l) => l.id === a.linkId)?.devices.find((d) => d.id === a.device);
            if (device) {
                device.seen = this.now();
                await this.ctx.storage.put('links', links);
            }
            this.#count();
        });
    }

    // Tells the host how many watch, and through which links.
    #count() {
        const viewers = this.#viewers();
        this.#toHost({type: 'watchers', n: viewers.length, links: [...new Set(viewers.map(([, a]) => a.linkId))]});
    }

    // --- storage ---
    #meta() {
        return this.ctx.storage.get('meta');
    }

    async #linkList() {
        return (await this.ctx.storage.get('links')) ?? [];
    }

    async #sizeList() {
        this.sizes ??= new Map([...await this.ctx.storage.list({prefix: 'part:'})].map(([k, e]) => [k.slice(5), e.bytes.byteLength]));
        return this.sizes;
    }

    async #part(name) {
        return this.mem.get(name) ?? await this.ctx.storage.get(`part:${name}`) ?? null;
    }

    async #drop(names) {
        for (const name of names) this.mem.delete(name);
        const sizes = await this.#sizeList();
        for (const name of names) sizes.delete(name);
        if (names.length) await this.ctx.storage.delete(names.map((n) => `part:${n}`));
    }

    // --- the host ---
    async #hello(ws, a, msg) {
        const ok = msg?.type === 'hello' && typeof msg.pub === 'string' && msg.pub.length < 200 && typeof msg.sig === 'string'
            && await shareIdOf(msg.pub).catch(() => null) === a.shareId
            && await verify(msg.pub, msg.sig, hostProof(a.relayHost, a.shareId, a.nonce));
        if (!ok) return this.#close(ws, CLOSE.refused);
        let meta = await this.#meta();
        if (!meta) {
            if (this.registry && !await this.registry.admit(a.shareId)) return this.#close(ws, CLOSE.busy);
            meta = {id: a.shareId, pub: msg.pub, lv: 0, v: 0, off: true};
        }
        meta.hostAt = this.now();
        await this.ctx.storage.put('meta', meta);
        for (const [other] of this.#sockets('host')) if (other !== ws) this.#close(other, CLOSE.refresh); // the newest wins
        ws.serializeAttachment({...a, ready: true, nonce: null});
        const parts = {};
        for (const name of Object.keys(PARTS)) {
            const e = await this.#part(name);
            if (e) parts[name] = {v: e.v, seq: e.seq};
        }
        for (const [viewer] of this.#viewers()) this.#send(viewer, {type: 'host', on: true});
        this.#send(ws, {
            type: 'ready', lv: meta.lv, v: meta.v, off: meta.off, parts, watchers: this.#viewers().length,
            watching: [...new Set(this.#viewers().map(([, v]) => v.linkId))],
            links: (await this.#linkList()).map((l) => ({id: l.id, rev: l.rev, openedAt: l.openedAt})),
        });
        return this.#arm();
    }

    async #links(ws, a, msg) {
        const meta = await this.#meta();
        const list = Array.isArray(msg.links) && msg.links.length <= MAX_LINKS ? msg.links.map(cleanLink) : [null];
        if (!int(msg.lv) || !int(msg.v) || list.some((l) => !l) || new Set(list.map((l) => l.id)).size !== list.length) {
            return this.#close(ws, CLOSE.refused);
        }
        if (msg.lv < meta.lv || msg.v < meta.v) return this.#send(ws, {type: 'stale', lv: meta.lv, v: meta.v});
        const before = new Map((await this.#linkList()).map((l) => [l.id, l]));
        for (const link of list) {
            const old = before.get(link.id);
            if (old?.rev !== link.rev) continue;
            link.openedAt = old.openedAt ?? link.openedAt;
            link.devices = old.devices;
        }
        const old = [];
        for (const name of Object.keys(PARTS)) {
            const e = await this.#part(name);
            if (e && e.v < msg.v) old.push(name);
        }
        // No await between the writes and the first of them, so they happen together.
        const dropping = this.#drop(old);
        await Promise.all([dropping, this.ctx.storage.put({meta: {...meta, lv: msg.lv, v: msg.v, off: false, hostAt: this.now()}, links: list})]);
        const now = new Map(list.map((l) => [l.id, l]));
        for (const [other, v] of this.#viewers()) {
            const link = now.get(v.linkId);
            if (!link || link.rev !== v.rev || expired(link, this.now())) this.#close(other, CLOSE.gone);
            else if (link.blob.ct !== v.blob || link.scope !== v.scope) this.#close(other, CLOSE.refresh); // connects again
        }
        this.#send(ws, {type: 'ok', lv: msg.lv});
        return this.#arm();
    }

    async #put(ws, a, data) {
        let msg;
        try {
            msg = unframe(data);
        } catch {
            return this.#close(ws, CLOSE.refused);
        }
        const h = msg.meta.type === 'put' ? readHeader(msg.meta.h, a.shareId) : null;
        if (!h) return this.#close(ws, CLOSE.refused);
        const meta = await this.#meta();
        if (meta.off || h.v !== meta.v) return this.#send(ws, {type: 'refused', part: h.part, v: meta.v});
        const current = await this.#part(h.part);
        if (current && older(h, current)) return this.#send(ws, {type: 'old', part: h.part, seq: current.seq});
        const bytes = new Uint8Array(data).slice();
        const sizes = await this.#sizeList();
        const total = [...sizes].reduce((n, [name, size]) => n + (name === h.part ? 0 : size), bytes.byteLength);
        if (total > MAX_SHARE_BYTES) return this.#send(ws, {type: 'full', part: h.part});
        const entry = {v: h.v, seq: h.seq, time: h.time, bytes};
        this.mem.set(h.part, entry);
        for (const [viewer, v] of this.#viewers()) if (v.sets.includes(h.set)) this.#send(viewer, bytes);
        if (msg.meta.save !== true) return undefined;
        sizes.set(h.part, bytes.byteLength);
        await this.ctx.storage.put(`part:${h.part}`, entry);
        if (this.now() - meta.hostAt > DAY) await this.ctx.storage.put('meta', {...meta, hostAt: this.now()});
        return undefined;
    }

    /** Sharing was switched off: the data and the links go now. */
    async #off(ws) {
        const meta = await this.#meta();
        await Promise.all([
            this.#drop(Object.keys(PARTS)),
            this.ctx.storage.delete(['links']),
            this.ctx.storage.put('meta', {...meta, off: true, hostAt: this.now()}),
        ]);
        for (const [viewer] of this.#viewers()) this.#close(viewer, CLOSE.off);
        this.#send(ws, {type: 'ok', off: true});
    }

    #result(msg) {
        const to = this.#viewers().find(([, a]) => a.id === msg.to);
        if (to) this.#send(to[0], {type: 'result', iv: msg.iv, ct: msg.ct});
    }

    // --- viewers ---
    async #open(ws, a, msg) {
        if (!word(msg.auth, HASH) || !word(msg.device, /^[\w-]{16,32}$/)) return this.#close(ws, CLOSE.refused);
        const meta = await this.#meta();
        if (!meta || meta.off) return this.#close(ws, CLOSE.off);
        const links = await this.#linkList();
        const hash = await authHash(msg.auth);
        const link = links.find((l) => l.authHash === hash);
        const t = this.now();
        if (!link || expired(link, t)) return this.#close(ws, CLOSE.gone);
        const viewers = this.#viewers();
        if (viewers.length >= MAX_WATCHERS) return this.#close(ws, CLOSE.busy);
        let changed = false;
        if (!link.general) {
            if (link.openedAt === null && t > link.openBy) return this.#close(ws, CLOSE.gone);
            const known = link.devices.find((d) => d.id === msg.device);
            if (!known) {
                if (link.devices.length >= MAX_DEVICES) {
                    const inUse = (d) => t - d.seen < DEVICE_LIVE || viewers.some(([, v]) => v.linkId === link.id && v.device === d.id);
                    const free = link.devices.filter((d) => !inUse(d)).sort((x, y) => x.seen - y.seen)[0];
                    if (!free) return this.#close(ws, CLOSE.full);
                    link.devices.splice(link.devices.indexOf(free), 1);
                }
                link.devices.push({id: msg.device, seen: t});
                changed = true;
            }
        }
        const opened = link.openedAt === null;
        if (opened) link.openedAt = t;
        if (opened || changed) await this.ctx.storage.put('links', links);
        ws.serializeAttachment({
            ...a, ready: true, linkId: link.id, rev: link.rev, device: msg.device, sets: link.sets, scope: link.scope, blob: link.blob.ct,
        });
        const parts = [];
        for (const [name, set] of Object.entries(PARTS)) {
            if (!link.sets.includes(set)) continue;
            const e = await this.#part(name);
            if (e && e.v === meta.v) parts.push(e);
        }
        this.#send(ws, {
            type: 'hello', pub: meta.pub, v: meta.v, host: !!this.#host, time: Math.max(0, ...parts.map((e) => e.time)),
            link: {id: link.id, rev: link.rev, sets: link.sets, scope: link.scope, blob: link.blob},
        });
        for (const e of parts) this.#send(ws, e.bytes);
        if (opened) this.#toHost({type: 'opened', id: link.id, rev: link.rev, at: link.openedAt});
        this.#count();
        // Unsaved parts are gone when the object was dropped from memory: then the host sends everything again.
        if (!this.mem.has('head') && t - this.askedAt >= ASK_MS && this.#host) {
            this.askedAt = t;
            this.#toHost({type: 'send'});
        }
        return this.#arm();
    }

    async #edit(ws, a, msg) {
        const refuse = (error) => this.#send(ws, {type: 'result', error});
        if (!word(msg.iv, /^[\w-]{16}$/) || !word(msg.ct, /^[\w-]+$/) || msg.ct.length > MAX_EDIT) return this.#close(ws, CLOSE.refused);
        const link = (await this.#linkList()).find((l) => l.id === a.linkId);
        if (!link || expired(link, this.now())) return this.#close(ws, CLOSE.gone);
        if (link.scope !== 'board') return refuse('readonly');
        if (!this.#host) return refuse('offline');
        if (!this.#take(`e:${a.id}`, 0.5, 10) || !this.#take('edits', 1, 30)) return refuse('busy');
        return this.#toHost({type: 'edit', from: a.id, link: link.id, rev: link.rev, iv: msg.iv, ct: msg.ct});
    }

    // --- time ---
    async #arm() {
        const meta = await this.#meta();
        if (!meta) return;
        const t = this.now();
        const ends = (await this.#linkList()).map((l) => l.expiresAt).filter((e) => e !== null && e >= t).map((e) => e + 1);
        await this.ctx.storage.setAlarm(Math.min(meta.hostAt + KEEP, ...ends));
    }

    alarm() {
        return this.#run(async () => {
            const meta = await this.#meta();
            if (!meta) return undefined;
            const t = this.now();
            if (this.#host) await this.ctx.storage.put('meta', {...meta, hostAt: t});
            else if (t - meta.hostAt >= KEEP) {
                for (const [ws] of this.#viewers()) this.#close(ws, CLOSE.off);
                this.mem.clear();
                this.sizes = null;
                await this.ctx.storage.deleteAll();
                await this.registry?.release(meta.id);
                return undefined;
            }
            const links = new Map((await this.#linkList()).map((l) => [l.id, l]));
            for (const [ws, a] of this.#viewers()) {
                const link = links.get(a.linkId);
                if (!link || expired(link, t)) this.#close(ws, CLOSE.gone);
            }
            return this.#arm();
        });
    }
}
