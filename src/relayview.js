// The reading end of sharing through satiscope.app: the viewer in the browser and, with a saved link, the app. It holds
// the link's secrets, checks that every part was signed by the host the link names, and decrypts it.
//
// Rules, don't weaken:
//  - Nothing is used that does not open with the link's keys and carry the host's signature.
//  - A part older than one seen before is refused. After a reload the floor is the newest one the relay kept (`seen`):
//    with the host's PC off it has nothing later than that.
//  - What arrives is still somebody else's data: the caller cleans it (src/friendshape.js).
import {CLOSE, b64u, linkSecrets, older, openAnswer, openKeys, openPart, random, sealEdit, shareIdOf} from './relayproto.js';

const PING_MS = 30000;
const RETRY_MS = 30000; // while the host does not share, or there is no room
const EDIT_MS = 60000; // how long a change is good for
const ANSWER_MS = 15000;
const STATE = {[CLOSE.gone]: 'gone', [CLOSE.off]: 'off', [CLOSE.refused]: 'gone', [CLOSE.busy]: 'busy', [CLOSE.full]: 'full'};

/** The parts of a link: `#h=<share>&t=<token>`, or null. */
export function readRelayHash(hash) {
    const q = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
    const [h, t] = [q.get('h') ?? '', q.get('t') ?? ''];
    return /^[\w-]{22}$/.test(h) && /^[\w-]{43}$/.test(t) ? {h, t} : null;
}

export class RelayView {
    /**
     * @param relay the relay's address; h and t: the link; device: a random id this browser keeps
     * @param seen part -> {v, seq}, what `onSeen` got before: the newest kept parts
     * @param onPart (name, value) => void; onChange () => void when `state`, `host` or `link` changed
     */
    constructor({relay, h, t, device, seen = {}, onSeen = () => {}, onPart, onChange = () => {}, WebSocket = globalThis.WebSocket, now = Date.now}) {
        this.url = new URL(`/r/${h}/view`, relay);
        this.url.protocol = this.url.protocol === 'http:' ? 'ws:' : 'wss:';
        this.shareId = h;
        this.token = t;
        this.device = device;
        this.seen = {...seen};
        this.newest = {}; // part -> {v, seq} of this run
        this.onSeen = onSeen;
        this.onPart = onPart;
        this.onChange = onChange;
        this.WebSocket = WebSocket;
        this.now = now;
        this.state = 'connecting'; // then 'open', 'gone', 'off', 'full', 'busy'
        this.host = false; // is the host's PC connected
        this.link = null; // {id, rev, sets, scope}
        this.time = null; // when the host made the newest part
        this.at = 0; // when that arrived, by this clock
        this.ws = null;
        this.tries = 0;
        this.stopped = false;
        this.queue = Promise.resolve();
        this.edits = Promise.resolve();
        this.waiting = null;
    }

    async start() {
        this.secrets ??= await linkSecrets(this.token, this.shareId);
        this.#connect();
        this.pinger ??= setInterval(() => this.#ping(), PING_MS);
        this.pinger.unref?.();
    }

    close() {
        this.stopped = true;
        clearInterval(this.pinger);
        clearTimeout(this.retry);
        this.ws?.close(1000);
        this.ws = null;
    }

    #set(change) {
        Object.assign(this, change);
        this.onChange();
    }

    #connect() {
        if (this.ws || this.stopped) return;
        clearTimeout(this.retry);
        let ws;
        try {
            ws = new this.WebSocket(this.url);
        } catch {
            return void this.#again(1000);
        }
        ws.binaryType = 'arraybuffer';
        this.ws = ws;
        this.pinged = 0;
        ws.addEventListener('open', () => ws.send(JSON.stringify({type: 'open', auth: this.secrets.auth, device: this.device})));
        ws.addEventListener('message', (e) => {
            if (this.ws !== ws) return;
            if (e.data === 'pong') return void (this.pinged = 0);
            this.queue = this.queue.then(() => this.ws === ws && this.#received(e.data)).catch(() => {});
        });
        ws.addEventListener('close', (e) => this.#lost(ws, e.code));
        ws.addEventListener('error', () => {});
    }

    #lost(ws, code) {
        if (this.ws !== ws) return;
        this.ws = null;
        this.waiting?.({error: 'offline'});
        const state = STATE[code];
        if (code === CLOSE.refresh) return void this.#again(200);
        this.#set({state: state ?? (this.link ? 'open' : 'connecting'), host: false});
        if (state === 'gone') return undefined; // the link is over
        return void this.#again(state ? RETRY_MS : Math.min(RETRY_MS, 1000 * 2 ** this.tries++));
    }

    #again(ms) {
        if (this.stopped) return;
        clearTimeout(this.retry);
        this.retry = setTimeout(() => this.#connect(), ms);
        this.retry.unref?.();
    }

    #ping() {
        if (this.ws?.readyState !== 1) return;
        if (this.pinged >= 2) return void this.ws.close(4000);
        this.pinged++;
        this.ws.send('ping');
    }

    async #received(data) {
        if (typeof data !== 'string') return this.#part(data);
        const msg = JSON.parse(data);
        if (msg.type === 'hello') {
            // The share is named after the host's key, so the relay cannot put another one in its place.
            if (await shareIdOf(msg.pub) !== this.shareId) return void this.ws.close(1000);
            this.pub = msg.pub;
            this.keys = await openKeys(this.secrets.wrap, this.shareId, msg.link, msg.v);
            this.v = msg.v;
            this.tries = 0;
            const {id, rev, sets, scope} = msg.link;
            return this.#set({state: 'open', host: msg.host === true, link: {id, rev, sets, scope}});
        }
        if (msg.type === 'host') return this.#set({host: msg.on === true});
        if (msg.type === 'result') return void this.waiting?.(msg);
        return undefined;
    }

    async #part(data) {
        const {header, value} = await openPart({pub: this.pub, keys: this.keys, shareId: this.shareId, data});
        const before = this.newest[header.part] ?? this.seen[header.part];
        if (header.v !== this.v || (before && older(header, before))) return;
        this.newest[header.part] = {v: header.v, seq: header.seq};
        if (header.kept) {
            this.seen[header.part] = this.newest[header.part];
            this.onSeen(this.seen);
        }
        if (!this.time || header.time > this.time) {
            this.time = header.time;
            this.at = this.now();
        }
        this.onPart(header.part, value);
    }

    /** Send a change to the Work list. Answers {status, body}. One at a time. */
    edit(board) {
        const next = this.edits.then(() => this.#edit(board));
        this.edits = next.catch(() => {});
        return next;
    }

    async #edit(board) {
        const no = (status, error) => ({status, body: {error}});
        const offline = () => no(503, 'The host is not connected. The Work list can be changed when their PC is on.');
        if (this.state !== 'open' || !this.host || this.ws?.readyState !== 1) return offline();
        if (this.link.scope !== 'board') return no(403, 'Your link is read-only');
        const nonce = b64u(random(12));
        // The host's clock, not this one: a phone may be minutes off.
        const exp = (this.time ?? this.now()) + (this.now() - (this.at || this.now())) + EDIT_MS;
        const msg = await sealEdit(this.secrets.edit, this.shareId, this.link, {nonce, exp, board});
        const answered = new Promise((resolve) => {
            const timer = setTimeout(() => resolve({error: 'offline'}), ANSWER_MS);
            timer.unref?.();
            this.waiting = (m) => {
                clearTimeout(timer);
                resolve(m);
            };
        });
        this.ws.send(JSON.stringify({type: 'edit', ...msg}));
        const result = await answered;
        this.waiting = null;
        if (result.error === 'readonly') return no(403, 'Your link is read-only');
        if (result.error === 'busy') return no(429, 'Too many changes. Wait a moment.');
        if (result.error) return offline();
        return openAnswer(this.secrets.edit, this.shareId, this.link, nonce, result).catch(offline);
    }
}

