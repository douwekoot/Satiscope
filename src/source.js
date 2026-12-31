// The one place the companion reads FRM through. Every FRM request (the poller's fast endpoints, the server's map layers)
// goes through `FrmSource.fetch`, so one endpoint that answers rubbish, or whose data breaks the analysis, cannot take
// the rest of the app down:
// - Shape check: FRM endpoints answer a JSON array of objects (getSessionInfo may be one object). Anything else is a
//   `shape` error for that endpoint only; null and non-object items are dropped.
// - Health: the last outcome per endpoint (`info()`, shown as `status.sources`).
// - Quarantine: an endpoint whose data broke processing (see `blameEndpoint` in core.js) is skipped for `quarantineMs`
//   or until FRM comes back after being away (a restarted game may have fixed it), whichever is first.
// Read-only, like frm.js: it never reads, logs or sends the FRM auth token.

import {fetchEndpoint, FrmError} from './frm.js';

export const QUARANTINE_MS = 10 * 60 * 1000;

/** FRM data in the shape the rest of the companion expects: an array of plain objects. Throws FrmError(kind 'shape'). */
export function sanitize(endpoint, json) {
    if (json && typeof json === 'object' && !Array.isArray(json)) {
        // getSessionInfo answers one object; a JSON error object ({ error: ... }) is not data.
        if ('error' in json && Object.keys(json).length <= 2) {
            throw new FrmError(`${endpoint}: FRM error (${String(json.error).slice(0, 120)})`, {endpoint, kind: 'shape'});
        }
        return [json];
    }
    if (!Array.isArray(json)) {
        throw new FrmError(`${endpoint}: expected a list, got ${json === null ? 'null' : typeof json}`, {endpoint, kind: 'shape'});
    }
    return json.some((x) => !x || typeof x !== 'object' || Array.isArray(x))
        ? json.filter((x) => x && typeof x === 'object' && !Array.isArray(x))
        : json;
}

// FRM gives the sink's way to the next coupon as a fraction (0.996). The contract, and our mod, count 0-100.
export function fromFrm(endpoint, data) {
    if (endpoint !== 'getResourceSink') return data;
    return data.map((x) => (typeof x.Percent === 'number' && x.Percent <= 1 ? {...x, Percent: x.Percent * 100} : x));
}

export class FrmSource {
    constructor({host, fetchFn = fetchEndpoint, quarantineMs = QUARANTINE_MS, now = Date.now, tidy = (endpoint, data) => data} = {}) {
        Object.assign(this, {host, fetchFn, quarantineMs, now, tidy});
        this.health = new Map(); // endpoint -> { ok, kind, message, at, since, quarantinedUntil, reason }
    }

    // FRM crashes when requests overlap, so every request waits for the one before it. A request is never cancelled
    // while it waits: its own timeout starts when it is sent. A failed request does not block the next.
    #inTurn(fn) {
        const result = this.#tail.then(fn);
        this.#tail = result.catch(() => {});
        return result;
    }

    #tail = Promise.resolve();

    /** Same signature as frm.js fetchEndpoint, so Poller and CompanionServer take `source.fetch` as their fetchFn. */
    fetch = async (endpoint, {host = this.host, timeoutMs} = {}) => {
        const h = this.health.get(endpoint);
        if (h?.quarantinedUntil) {
            if (this.now() < h.quarantinedUntil) {
                throw new FrmError(`${endpoint}: skipped (${h.reason})`, {endpoint, kind: 'quarantined'});
            }
            this.release(endpoint);
        }
        try {
            const data = this.tidy(endpoint, sanitize(endpoint, await this.#inTurn(() => this.fetchFn(endpoint, {host, timeoutMs}))));
            this.#mark(endpoint, {ok: true});
            return data;
        } catch (e) {
            // Offline (game closed) is not an endpoint problem: every endpoint fails at once and the poller backs off.
            if (e?.kind !== 'offline') this.#mark(endpoint, {ok: false, kind: e?.kind ?? 'error', message: e?.message ?? String(e)});
            throw e;
        }
    };

    /** Data FRM pushed (WebSocket) for one endpoint: the same quarantine, shape check and health as `fetch`. */
    accept(endpoint, json) {
        const h = this.health.get(endpoint);
        if (h?.quarantinedUntil) {
            if (this.now() < h.quarantinedUntil) throw new FrmError(`${endpoint}: skipped (${h.reason})`, {endpoint, kind: 'quarantined'});
            this.release(endpoint);
        }
        try {
            const data = this.tidy(endpoint, sanitize(endpoint, json));
            this.#mark(endpoint, {ok: true});
            return data;
        } catch (e) {
            this.#mark(endpoint, {ok: false, kind: e?.kind ?? 'error', message: e?.message ?? String(e)});
            throw e;
        }
    }

    #mark(endpoint, {ok, kind = null, message = null}) {
        const prev = this.health.get(endpoint);
        const at = this.now();
        const since = prev && prev.ok === ok && prev.kind === kind ? prev.since : at;
        this.health.set(endpoint, {
            ok, kind, message, at, since,
            quarantinedUntil: prev?.quarantinedUntil ?? null,
            reason: prev?.reason ?? null,
        });
    }

    /** Skip an endpoint for a while: its data broke processing. */
    quarantine(endpoint, reason) {
        const at = this.now();
        const prev = this.health.get(endpoint);
        this.health.set(endpoint, {
            ...(prev ?? {}),
            ok: false, kind: 'quarantined', message: reason, at, since: at,
            quarantinedUntil: at + this.quarantineMs,
            reason,
        });
    }

    release(endpoint) {
        const h = this.health.get(endpoint);
        if (h) this.health.set(endpoint, {...h, quarantinedUntil: null, reason: null});
    }

    /** FRM came back after being away: give every quarantined endpoint a new chance. */
    releaseAll() {
        for (const e of this.health.keys()) this.release(e);
    }

    isQuarantined(endpoint) {
        const until = this.health.get(endpoint)?.quarantinedUntil;
        return !!until && this.now() < until;
    }

    /** Endpoints with a problem, for /api/status: [{ endpoint, kind, message, since, until }]. Empty when all is well. */
    info() {
        const out = [];
        for (const [endpoint, h] of this.health) {
            if (h.ok) continue;
            out.push({endpoint, kind: h.kind, message: h.message, since: h.since, until: h.quarantinedUntil ?? null});
        }
        return out.sort((a, b) => a.endpoint.localeCompare(b.endpoint));
    }
}
