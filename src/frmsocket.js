// FRM's WebSocket push: one connection to ws://<FRM host>/, one subscribe message, then FRM sends every subscribed
// endpoint once per push cycle (GameUserSettings.ini FicsitRemoteMonitoring.uWS.PushCycle, seconds; FRM's default 5,
// setup sets 1). Each endpoint arrives as its own message, {"endpoint": "getPower", "data": [...]}; the messages of one
// cycle come in a burst, so a cycle is complete when every endpoint has arrived or the burst goes quiet for `burstMs`.
// FRM pushes on its timer whether anything changed or not, and has no token check on the socket.
// Read-only like frm.js: only the subscribe message is ever sent. Never the single-string "unsubscribe" form: FRM
// indexes its subscriber map without a check there. Closing the socket is how the companion stops.

import {EventEmitter} from 'node:events';
import {sanitize} from './source.js';

/** ws:// address of the FRM host (http://127.0.0.1:8080 -> ws://127.0.0.1:8080/). */
export const wsUrlOf = (host) => `${String(host).replace(/^http(s?):/i, 'ws$1:').replace(/\/+$/, '')}/`;

/** One pushed message, or null. FRM's own docs show a trailing comma, so that is forgiven. */
export function parsePush(raw) {
    const text = typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8');
    for (const t of [text, text.replace(/,\s*([}\]])/g, '$1')]) {
        try {
            const msg = JSON.parse(t);
            return msg && typeof msg === 'object' && typeof msg.endpoint === 'string' ? msg : null;
        } catch { /* try the forgiving form */
        }
    }
    return null;
}

export class FrmSocket extends EventEmitter {
    constructor({
                    host,
                    endpoints,
                    accept = sanitize, // (endpoint, json) -> data; throws to report the endpoint as failed
                    burstMs = 1500, // a big factory can pause within a push, and a request must not start in that pause (src/frmgate.js)
                    backoffStartMs = 2000,
                    backoffMaxMs = 10000,
                    WebSocketImpl = globalThis.WebSocket,
                    now = Date.now,
                } = {}) {
        super();
        Object.assign(this, {host, endpoints, accept, burstMs, backoffStartMs, backoffMaxMs, WebSocketImpl, now});
        this.url = wsUrlOf(host);
        this.ws = null;
        this.connected = false;
        this.lastCycle = 0; // time of the last complete cycle
        this.connectedAt = 0; // time the current connection opened
        this.backoffMs = backoffStartMs;
        this.burst = null;
        this.timers = {burst: null, retry: null};
    }

    /** False when this Node has no WebSocket client: the poller just keeps polling. */
    get available() {
        return typeof this.WebSocketImpl === 'function';
    }

    /** A push is coming in. */
    get receiving() {
        return !!this.burst;
    }

    start() {
        if (this.running || !this.available) return;
        this.running = true;
        this.#connect();
    }

    stop() {
        this.running = false;
        clearTimeout(this.timers.burst);
        clearTimeout(this.timers.retry);
        const ws = this.ws;
        this.ws = null;
        this.connected = false;
        try {
            ws?.close();
        } catch { /* already closed */
        }
    }

    #connect() {
        if (!this.running) return;
        let ws;
        try {
            ws = new this.WebSocketImpl(this.url);
        } catch (e) {
            this.#retry(e);
            return;
        }
        this.ws = ws;
        ws.onopen = () => {
            if (this.ws !== ws) return;
            this.connected = true;
            this.connectedAt = this.now();
            this.backoffMs = this.backoffStartMs;
            ws.send(JSON.stringify({action: 'subscribe', endpoints: this.endpoints}));
            this.emit('open');
        };
        ws.onmessage = (ev) => {
            if (this.ws === ws) this.#message(ev.data);
        };
        ws.onerror = () => { /* a close follows */
        };
        ws.onclose = () => {
            if (this.ws !== ws) return;
            this.ws = null;
            const was = this.connected;
            this.connected = false;
            this.#flush();
            if (was) this.emit('close');
            this.#retry();
        };
    }

    #retry() {
        if (!this.running) return;
        clearTimeout(this.timers.retry);
        this.timers.retry = setTimeout(() => this.#connect(), this.backoffMs);
        this.backoffMs = Math.min(this.backoffMs * 2, this.backoffMaxMs);
    }

    #message(raw) {
        const msg = parsePush(raw);
        if (!msg || !this.endpoints.includes(msg.endpoint)) return;
        this.burst ??= {time: this.now(), data: {}, errors: {}};
        const e = msg.endpoint;
        if (e in this.burst.data || e in this.burst.errors) this.#flush(); // a new cycle began before the last went quiet
        this.burst ??= {time: this.now(), data: {}, errors: {}};
        try {
            this.burst.data[e] = this.accept(e, msg.data);
        } catch (err) {
            this.burst.errors[e] = err;
        }
        clearTimeout(this.timers.burst);
        // Complete once every endpoint FRM pushed in the last cycle is here (it does not push all of them), so a cycle
        // does not wait burstMs for one that never comes.
        const has = (x) => x in this.burst.data || x in this.burst.errors;
        const expect = this.pushed?.size ? [...this.pushed] : this.endpoints;
        if (expect.every(has)) this.#flush();
        else this.timers.burst = setTimeout(() => this.#flush(), this.burstMs);
    }

    #flush() {
        clearTimeout(this.timers.burst);
        const b = this.burst;
        this.burst = null;
        if (!b) return;
        this.pushed = new Set([...Object.keys(b.data), ...Object.keys(b.errors)]);
        this.lastCycle = this.now();
        this.emit('cycle', b);
    }
}
