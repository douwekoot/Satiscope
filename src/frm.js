// Minimal read-only client for Ficsit Remote Monitoring (FRM).
// Read endpoints need no auth token, so this client never touches the token.
// FRM crashes when requests overlap, so requests to one FRM run one at a time, whoever asks: the followed world
// (FrmSource), the dedicated server's live feed and its probe can all point at the same game.

import {hostname, networkInterfaces} from 'node:os';

export const DEFAULT_HOST = 'http://127.0.0.1:8080';

export class FrmError extends Error {
    constructor(message, {endpoint, kind, status, cause} = {}) {
        super(message, {cause});
        this.endpoint = endpoint;
        // 'offline' = connection refused/reset (game or FRM server not running)
        // 'timeout' | 'http' | 'parse'
        this.kind = kind;
        if (status !== undefined) this.status = status;
    }
}

/** True when an endpoint answered HTTP 503 or "not ready" (e.g. our mod while a world finishes loading). */
export function isNotReady(err) {
    if (!err) return false;
    if (err.status === 503) return true;
    const msg = String(err.message ?? err);
    return /\bHTTP 503\b|\bnot ready\b/i.test(msg);
}

const lanes = new Map(); // one per FRM: { tail, gate }

// The same FRM has many addresses on its own PC: localhost, 127.x, the PC's name and every network address.
function laneOf(host) {
    let key = String(host);
    try {
        const u = new URL(key);
        const name = u.hostname.replace(/^\[|\]$/g, '');
        const own = name === 'localhost' || name === '::1' || name === '::' || name === '0.0.0.0' || /^127\./.test(name) || name === hostname().toLowerCase()
            || Object.values(networkInterfaces()).some((list) => list.some((a) => a.address === name));
        key = `${own ? 'this PC' : name}:${u.port || (u.protocol === 'https:' ? 443 : 80)}`;
    } catch { /* not an address: the request itself reports it */
    }
    return lanes.get(key) ?? lanes.set(key, {tail: Promise.resolve(), gate: null}).get(key);
}

/** While FRM's WebSocket push is in use: every request to this FRM also waits for the FrmGate (src/frmgate.js). */
export function setGate(host, gate) {
    laneOf(host).gate = gate;
}

/** One read request. It waits for the ones before it; `timeoutMs` starts when it is sent, and a failure blocks nothing. */
export function fetchEndpoint(endpoint, opts = {}) {
    const lane = laneOf(opts.host ?? DEFAULT_HOST);
    const send = () => request(endpoint, opts);
    const result = lane.tail.then(() => (lane.gate ? lane.gate.run(send) : send()));
    lane.tail = result.catch(() => {});
    return result;
}

async function request(endpoint, {host = DEFAULT_HOST, timeoutMs = 15000} = {}) {
    const url = `${host}/${endpoint}`;
    let res;
    try {
        res = await fetch(url, {signal: AbortSignal.timeout(timeoutMs), redirect: 'error'});
    } catch (err) {
        const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
        throw new FrmError(
            timedOut ? `${endpoint}: timed out after ${timeoutMs} ms` : `${endpoint}: ${err.cause?.code || err.message}`,
            {endpoint, kind: timedOut ? 'timeout' : 'offline', cause: err},
        );
    }
    if (!res.ok) {
        throw new FrmError(`${endpoint}: HTTP ${res.status}`, {endpoint, kind: 'http', status: res.status});
    }
    try {
        return await res.json();
    } catch (err) {
        if (err.name === 'TimeoutError') throw new FrmError(`${endpoint}: timed out after ${timeoutMs} ms`, {endpoint, kind: 'timeout', cause: err});
        throw new FrmError(`${endpoint}: invalid JSON`, {endpoint, kind: 'parse', cause: err});
    }
}
