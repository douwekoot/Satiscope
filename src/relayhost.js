// The companion's end of sharing through satiscope.app (docs/sharing.md): one connection to the relay for one world.
// It encrypts and signs the parts of the world on this PC and sends what changed. src/share.js says who has a link and
// what friends see; this file only knows parts, links and keys.
//
// Rules, don't weaken:
//  - New keys are written to disk before anything made with them is sent, so a crash cannot leave a revoked link working.
//  - Every upload gets a higher number than the last, also after a crash (numbers are reserved in blocks).
//  - A change from a friend is applied only when this PC can open it with that link's key, it is new and not old, and the
//    link may still edit.
//  - The host's key, the set keys and the link secrets never appear in a log or an answer.
import {createHash} from 'node:crypto';
import {
    CLOSE, MAX_FRAME, PARTS, SETS, authHash, hostProof, importPrivate, newHostKey, newKey, openEdit, pack, sealAnswer,
    sealKeys, sealPart, shareIdOf, sign,
} from './relayproto.js';

const TICK_MS = 3000; // while someone watches
const SAVE_MS = 5 * 60000; // a copy the relay keeps
const PING_MS = 30000;
const SEQ_BLOCK = 1000;
const EDIT_AHEAD_MS = 5 * 60000; // an edit that claims to be good for longer is refused
const RETRY_MAX_MS = 60000;
const LAYOUT_MS = 60000; // the layout is large: the same object is written out again only this often

export class RelayShare {
    /**
     * @param relay the relay's address, such as https://view.satiscope.app
     * @param state what `save` got last time, or null
     * @param save (state) => void. protect/unprotect (async, DPAPI on Windows) keep the keys; null = as they are
     * @param links async () => [{id, rev, scope, sets, general, expiresAt, openBy, openedAt, auth, wrap, edit}]
     * @param collect async () => {parts: {name: value}, online}; a part that is missing is not sent
     * @param onEdit async (linkId, change) => {status, body}; onOpened (id, rev, at); onChange () => the page's info;
     *   onGone () once the relay has deleted the copy
     */
    constructor({relay, state = null, save = () => {}, protect = null, unprotect = null, links, collect, onEdit, onOpened = () => {},
                    onChange = () => {}, onGone = () => {}, WebSocket = globalThis.WebSocket, now = Date.now, tickMs = TICK_MS, saveMs = SAVE_MS}) {
        this.relay = new URL(relay);
        this.state = state;
        this.persist = save;
        this.protect = protect;
        this.unprotect = unprotect;
        this.links = links;
        this.collect = collect;
        this.onEdit = onEdit;
        this.onOpened = onOpened;
        this.onChange = onChange;
        this.onGone = onGone;
        this.watching = new Set(); // ids of the links that are open now
        this.gone = true; // the relay holds nothing of this share
        this.WebSocket = WebSocket;
        this.now = now;
        this.tickMs = tickMs;
        this.saveMs = saveMs;
        this.ws = null;
        this.wanted = false; // keep a connection
        this.ready = false;
        this.watchers = 0;
        this.error = null;
        this.sentAt = null;
        this.savedAt = 0;
        this.sent = new Map(); // part -> {hash, seq}
        this.saved = new Map(); // part -> hash
        this.blobs = new Map(); // link -> its sealed keys, so that sending the list again disturbs nobody
        this.current = []; // the links as last sent
        this.nonces = new Map(); // edit nonce -> when it stops counting
        this.layout = null; // {value, hash, at}
        this.tries = 0;
        this.queue = Promise.resolve();
        this.opening = null;
    }

    // One thing at a time: keys must not change in the middle of a send.
    #run(fn) {
        const next = this.queue.then(fn);
        this.queue = next.catch(() => {
            this.error = 'Something went wrong';
        });
        return next;
    }

    /** The share's keys, made the first time. */
    open() {
        return (this.opening ??= (async () => {
            const kept = this.state;
            if (kept?.pub && kept.keys) {
                const text = kept.encrypted ? await this.unprotect(kept.keys) : kept.keys;
                const {secret, keys} = JSON.parse(text);
                this.pub = kept.pub;
                this.secret = secret;
                this.keys = keys;
                this.lv = kept.lv;
                this.v = kept.v;
                this.seq = this.ceil = kept.ceil;
                this.off = kept.off === true;
                this.gone = kept.gone === true;
                this.holders = kept.holders ?? [];
            } else {
                const made = await newHostKey();
                this.pub = made.pub;
                this.secret = made.secret;
                this.keys = Object.fromEntries(SETS.map((s) => [s, newKey()]));
                this.lv = 0;
                this.v = 1;
                this.seq = this.ceil = 0;
                this.off = false;
                this.holders = [];
                await this.#keep();
            }
            this.privateKey = await importPrivate(this.secret);
            this.shareId = await shareIdOf(this.pub);
        })().catch((e) => {
            this.opening = null; // a failed read is tried again, never replaced by new keys
            throw e;
        }));
    }

    async #keep() {
        const text = JSON.stringify({secret: this.secret, keys: this.keys});
        const keys = this.protect ? await this.protect(text) : text;
        this.state = {pub: this.pub, keys, encrypted: !!this.protect, lv: this.lv, v: this.v, ceil: this.ceil, off: this.off, gone: this.gone, holders: this.holders};
        this.persist(this.state);
    }

    async #next() {
        if (this.seq >= this.ceil) {
            this.ceil = this.seq + SEQ_BLOCK;
            await this.#keep();
        }
        return ++this.seq;
    }

    info() {
        return {
            state: !this.wanted || this.off ? 'off' : this.ready ? 'on' : 'connecting',
            watchers: this.ready && !this.off ? this.watchers : 0, sentAt: this.sentAt, error: this.error,
        };
    }

    // --- the switch ---
    async start() {
        this.wanted = true;
        await this.#run(async () => {
            await this.open();
            if (this.off || this.gone) {
                this.off = this.gone = false;
                await this.#keep();
            }
        });
        if (this.ws && !this.ready) this.#drop(); // it was on its way to delete the copy
        this.#connect();
        if (this.ready) await this.publish();
        if (!this.timer) {
            this.timer = setInterval(() => this.tick().catch(() => {}), this.tickMs);
            this.timer.unref?.();
            this.pinger = setInterval(() => this.#ping(), PING_MS);
            this.pinger.unref?.();
        }
    }

    /** The companion stops: keep the latest data on the relay, then leave. Sharing stays on. */
    async close() {
        if (this.ready) await this.tick({save: true}).catch(() => {});
        this.#leave();
    }

    /** Sharing was switched off: the copy on the relay is deleted, now or as soon as the relay can be reached. */
    async stop() {
        if (!this.wanted && !this.state) return;
        await this.#run(async () => {
            await this.open();
            this.off = true;
            this.sent.clear(); // the copy goes, so everything is sent again if sharing is switched on
            this.saved.clear();
            await this.#keep();
        });
        clearInterval(this.timer);
        clearInterval(this.pinger);
        this.timer = null;
        this.#delete();
        this.onChange();
    }

    /** At the start of the companion: a copy that could not be deleted earlier. */
    async resume() {
        if (!this.state?.off || this.state.gone) return;
        await this.open();
        this.#delete();
    }

    #delete() {
        if (this.gone) return void this.#leave();
        this.wanted = true; // until the relay has said it is gone
        if (this.ready) this.#say({type: 'off'});
        else this.#connect();
    }

    #drop() {
        const ws = this.ws;
        this.ws = null;
        this.ready = false;
        ws?.close(1000);
    }

    #leave() {
        this.wanted = false;
        this.ready = false;
        clearInterval(this.timer);
        clearInterval(this.pinger);
        clearTimeout(this.retry);
        this.timer = null;
        this.watchers = 0;
        this.watching.clear();
        this.#drop();
        this.onChange();
    }

    // --- the connection ---
    #connect() {
        if (this.ws || !this.wanted) return;
        clearTimeout(this.retry);
        const url = new URL(`/r/${this.shareId}/host`, this.relay);
        url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
        let ws;
        try {
            ws = new this.WebSocket(url);
        } catch {
            return void this.#again();
        }
        ws.binaryType = 'arraybuffer';
        this.ws = ws;
        this.pinged = 0;
        ws.addEventListener('message', (e) => {
            if (this.ws !== ws) return;
            if (e.data === 'pong') return void (this.pinged = 0);
            this.#run(() => this.#received(ws, e.data)).catch(() => {});
        });
        ws.addEventListener('close', (e) => this.#lost(ws, e.code));
        ws.addEventListener('error', () => {}); // close follows
    }

    #lost(ws, code) {
        if (this.ws !== ws) return;
        this.ws = null;
        this.ready = false;
        this.watchers = 0;
        this.watching.clear();
        if (code === CLOSE.busy) this.error = 'satiscope.app is busy. Satiscope tries again.';
        this.#again(code === CLOSE.busy || code === CLOSE.refused ? RETRY_MAX_MS : 0);
        this.onChange();
    }

    #again(atLeast = 0) {
        if (!this.wanted) return;
        const ms = Math.max(atLeast, Math.min(RETRY_MAX_MS, 1000 * 2 ** this.tries++));
        clearTimeout(this.retry);
        this.retry = setTimeout(() => this.#connect(), ms);
        this.retry.unref?.();
    }

    #ping() {
        if (!this.ready) return;
        if (this.pinged >= 2) return void this.ws.close(4000); // the line is dead: connect again
        this.pinged++;
        this.ws.send('ping');
    }

    #say(msg) {
        if (this.ws?.readyState === 1) this.ws.send(msg instanceof Uint8Array ? msg : JSON.stringify(msg));
    }

    async #received(ws, data) {
        const msg = JSON.parse(data);
        if (msg.type === 'challenge') {
            return this.#say({type: 'hello', pub: this.pub, sig: await sign(this.privateKey, hostProof(this.relay.host, this.shareId, msg.nonce))});
        }
        if (msg.type === 'ready') return this.#readyNow(msg);
        if (msg.type === 'ok' && msg.off) {
            if (!this.off) return undefined;
            this.gone = true;
            await this.#keep();
            this.#leave();
            return void this.onGone();
        }
        if (this.off) return undefined;
        if (msg.type === 'watchers') {
            const before = this.watchers;
            this.watchers = msg.n;
            this.watching = new Set(msg.links ?? []);
            this.onChange();
            if (msg.n > before) queueMicrotask(() => this.tick().catch(() => {}));
            return undefined;
        }
        if (msg.type === 'send') {
            this.sent.clear();
            queueMicrotask(() => this.tick().catch(() => {}));
            return undefined;
        }
        if (msg.type === 'opened') return void this.onOpened(msg.id, msg.rev, msg.at);
        if (msg.type === 'edit') return this.#edit(msg);
        if (msg.type === 'stale') { // the file on this PC is older than what the relay saw
            this.lv = msg.lv;
            this.v = msg.v;
            return this.#publish({rotate: true});
        }
        if (msg.type === 'old') {
            this.seq = this.ceil = Math.max(this.seq, msg.seq);
            this.sent.delete(msg.part);
            this.saved.delete(msg.part);
            return undefined;
        }
        if (msg.type === 'refused') {
            if (msg.v !== this.v) return this.#publish();
            return undefined;
        }
        if (msg.type === 'full') this.error = 'This factory is too big for satiscope.app. Use a tunnel.';
        return undefined;
    }

    async #readyNow(msg) {
        this.tries = 0;
        this.error = null;
        if (this.off) return this.#say({type: 'off'});
        this.ready = true;
        this.watchers = msg.watchers;
        this.watching = new Set(msg.watching ?? []);
        for (const l of msg.links) if (l.openedAt) this.onOpened(l.id, l.rev, l.openedAt);
        const restored = msg.lv > this.lv || msg.v > this.v;
        this.lv = Math.max(this.lv, msg.lv);
        this.v = Math.max(this.v, msg.v);
        for (const p of Object.values(msg.parts)) if (p.seq > this.seq) this.seq = this.ceil = p.seq;
        this.sent.clear();
        this.saved.clear();
        await this.#publish({rotate: restored});
        this.onChange();
        return undefined;
    }

    /**
     * Send the link list. `rotate`: with new keys, for a link that was revoked, replaced or ran out, so that it can read
     * nothing that comes after. The data follows.
     */
    publish(opts) {
        return this.#run(() => this.#publish(opts));
    }

    async #publish({rotate = false} = {}) {
        await this.open();
        const list = this.ready && !this.off ? await this.links() : null;
        // A link that had these keys is gone, replaced or may see less: also when that happened while nothing was
        // connected (sharing off, the companion closed).
        if (list && this.holders.some(([id, rev, sets]) => !list.some((l) => l.id === id && l.rev === rev
            && sets.every((s) => l.sets.includes(s))))) rotate = true;
        if (rotate) {
            this.v++;
            this.keys = Object.fromEntries(SETS.map((s) => [s, newKey()]));
            this.holders = [];
            this.blobs.clear();
            this.sent.clear();
            this.saved.clear();
        }
        if (list) this.holders = list.map((l) => [l.id, l.rev, l.sets]);
        this.lv++;
        await this.#keep(); // before anything leaves this PC
        if (!list || !this.ready || this.off) return;
        this.current = list;
        const links = [];
        for (const l of this.current) {
            const key = `${l.id}|${l.rev}|${this.v}|${l.sets.join(',')}`;
            if (!this.blobs.has(key)) this.blobs.set(key, await sealKeys(l.wrap, this.shareId, l, this.v, this.keys));
            links.push({
                id: l.id, rev: l.rev, scope: l.scope, sets: l.sets, general: l.general, expiresAt: l.expiresAt, openBy: l.openBy,
                openedAt: l.openedAt ?? null, authHash: await authHash(l.auth), blob: this.blobs.get(key),
            });
        }
        this.#say({type: 'links', lv: this.lv, v: this.v, links});
        await this.#send({save: true});
    }

    /** Send what changed. A copy is kept every five minutes, and when the game closes. */
    tick(opts) {
        return this.#run(() => this.#send(opts));
    }

    async #send({save = false} = {}) {
        if (!this.ready || this.off) return;
        const due = save || this.now() - this.savedAt >= this.saveMs;
        if (!due && !this.watchers && !this.online) return;
        const {parts, online} = await this.collect();
        const closing = this.online && !online; // the game just closed
        this.online = online;
        const keep = due || closing;
        if (!keep && !this.watchers) return;
        for (const [name, value] of Object.entries(parts)) {
            if (value === undefined || value === null) continue;
            const hash = this.#hash(name, value);
            const sent = this.sent.get(name);
            if (keep ? this.saved.get(name) === hash : sent?.hash === hash) continue;
            const seq = sent?.hash === hash ? sent.seq : await this.#next();
            const message = await sealPart({
                privateKey: this.privateKey, key: this.keys[PARTS[name]], shareId: this.shareId, part: name, v: this.v, seq,
                time: this.now(), packed: await pack(value), save: keep,
            });
            if (message.byteLength > MAX_FRAME) {
                this.error = 'This factory is too big for satiscope.app. Use a tunnel.';
                continue;
            }
            this.#say(message);
            this.sent.set(name, {hash, seq});
            if (keep) this.saved.set(name, hash);
            this.sentAt = this.now();
        }
        if (keep) this.savedAt = this.now();
    }

    #hash(name, value) {
        const kept = this.layout;
        if (name === 'static' && kept?.value === value && this.now() - kept.at < LAYOUT_MS) return kept.hash;
        const hash = createHash('sha256').update(JSON.stringify(value)).digest('base64');
        if (name === 'static') this.layout = {value, hash, at: this.now()};
        return hash;
    }

    async #edit(msg) {
        const link = this.current.find((l) => l.id === msg.link && l.rev === msg.rev);
        if (!link) return;
        let change;
        try {
            change = await openEdit(link.edit, this.shareId, link, msg);
        } catch {
            return; // not from this link
        }
        const t = this.now();
        for (const [n, until] of this.nonces) if (until < t) this.nonces.delete(n);
        if (typeof change?.nonce !== 'string' || change.nonce.length > 64 || this.nonces.has(change.nonce)) return;
        let answer;
        if (!(change.exp > t && change.exp <= t + EDIT_AHEAD_MS)) answer = {status: 408, body: {error: 'This change took too long to arrive. Try again.'}};
        else {
            this.nonces.set(change.nonce, change.exp);
            answer = await this.onEdit(link.id, change.board);
        }
        this.#say({type: 'result', to: msg.from, ...await sealAnswer(link.edit, this.shareId, link, change.nonce, answer)});
        queueMicrotask(() => this.tick().catch(() => {}));
    }
}
