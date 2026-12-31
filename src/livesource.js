// Chooses one live data source per session: our own mod (127.0.0.1:8093), else FRM, else the save fallback ('save').
// Never mixes endpoints from two sources in one session, and drops late answers from an old source after a switch.
// Wraps two FrmSource instances so each source keeps its own queue, shape checks, per-endpoint health and quarantine.

import {EventEmitter} from 'node:events';
import {fetchEndpoint, FrmError} from './frm.js';
import {FrmSource, fromFrm, QUARANTINE_MS} from './source.js';
import {FAST_ENDPOINTS} from './poller.js';
import {STATIC_ENDPOINTS} from './server.js';

export const MOD_HOST = 'http://127.0.0.1:8093';
export const MOD_SCHEMAS = new Set([1]);
export const MOD_PROBE_TIMEOUT_MS = 1500;
export const REQUIRED_ENDPOINTS = [...FAST_ENDPOINTS, ...STATIC_ENDPOINTS];

/**
 * Ask the local mod (fixed loopback 127.0.0.1:8093, short timeout, no redirects via fetchEndpoint) for its schema and
 * supported endpoint list. Returns `{ ok: true, info }` only when the schema is known and every required endpoint is
 * covered; otherwise `{ ok: false }`. Never throws.
 */
export async function probeModInfo({
    fetchFn = fetchEndpoint,
    timeoutMs = MOD_PROBE_TIMEOUT_MS,
    required = REQUIRED_ENDPOINTS,
    host = MOD_HOST,
} = {}) {
    let info;
    try {
        info = await fetchFn('getSatiscopeInfo', {host, timeoutMs});
    } catch {
        return {ok: false};
    }
    if (!info || typeof info !== 'object' || Array.isArray(info)) return {ok: false};
    if (typeof info.schema !== 'number' || !MOD_SCHEMAS.has(info.schema)) return {ok: false};
    if (!Array.isArray(info.endpoints)) return {ok: false};
    const offered = new Set(info.endpoints.filter((e) => typeof e === 'string'));
    for (const e of required) {
        if (!offered.has(e)) return {ok: false};
    }
    return {ok: true, info};
}

export class LiveSource extends EventEmitter {
    #choosing = null;

    constructor({
        frmHost,
        fetchFn = fetchEndpoint,
        modFetchFn = fetchFn,
        enableMod = true,
        modHost = MOD_HOST, // tests point it at a stand-in mod; no flag or setting reaches it
        requiredEndpoints = REQUIRED_ENDPOINTS,
        probeTimeoutMs = MOD_PROBE_TIMEOUT_MS,
        quarantineMs = QUARANTINE_MS,
        now = Date.now,
    } = {}) {
        super();
        Object.assign(this, {frmHost, fetchFn, modFetchFn, enableMod, modHost, requiredEndpoints, probeTimeoutMs, quarantineMs, now});
        this.modInfo = null; // the last getSatiscopeInfo that was accepted
        this.modSource = new FrmSource({host: modHost, fetchFn: modFetchFn, quarantineMs, now});
        this.frmSource = new FrmSource({host: frmHost, fetchFn, quarantineMs, now, tidy: fromFrm});
        this.active = 'save'; // confirmed active source: 'mod' | 'frm' | 'save'
        this.chosen = null; // selected backend for the current session: 'mod' | 'frm' | null (needs probe)
        this.lastLive = null; // the source of what the poller and the map layers still hold: 'mod' | 'frm' | null
        this.generation = 0; // bumped on every source switch or offline reset; late answers with an old gen are ignored
    }

    /** Confirmed active source: 'mod', 'frm' or 'save'. */
    get current() {
        return this.active;
    }

    /** Selected backend for the current session, or null while awaiting the next choice. */
    get selected() {
        return this.chosen;
    }

    /** The mod is the source and can say what changed (src/modfeed.js). */
    get modPushes() {
        return this.active === 'mod' && !!this.modInfo?.endpoints.includes('getChanges');
    }

    #backend() {
        return this.chosen === 'mod' || (this.chosen === null && this.active === 'mod') ? this.modSource : this.frmSource;
    }

    #setActive(next) {
        if (this.active === next) return;
        this.active = next;
        if (next !== 'save') this.lastLive = next;
        this.emit('change', next);
    }

    /**
     * Pick a backend for this session ('mod' or 'frm'). Deduplicated when Poller and CompanionServer ask at once.
     * Never sends an extra request to FRM: if the mod is absent, incomplete or invalid, FRM is simply selected for the
     * regular poll cycle.
     */
    async choose() {
        if (this.chosen !== null) return this.chosen;
        if (this.#choosing) return this.#choosing;
        const startGen = this.generation;
        const run = (async () => {
            let next = 'frm';
            if (this.enableMod) {
                const probe = await probeModInfo({
                    fetchFn: this.modFetchFn,
                    timeoutMs: this.probeTimeoutMs,
                    required: this.requiredEndpoints,
                    host: this.modHost,
                });
                if (probe.ok) {
                    next = 'mod';
                    this.modInfo = probe.info;
                }
            }
            if (this.generation !== startGen) return this.chosen;
            this.chosen = next;
            const from = this.lastLive;
            if (from && from !== next) {
                this.lastLive = null;
                this.generation++;
                this.emit('switch', {from, to: next, generation: this.generation});
            }
            if (next === 'mod') this.#setActive('mod');
            return next;
        })();
        this.#choosing = run;
        try {
            return await run;
        } finally {
            if (this.#choosing === run) this.#choosing = null;
        }
    }

    /**
     * Fetch one endpoint through the single chosen source. Never falls back to the other source on a single endpoint
     * failure, and rejects late answers if the source switched while the request was in flight.
     */
    fetch = async (endpoint, {timeoutMs} = {}) => {
        const target = this.chosen ?? (await this.choose());
        if (!target) throw new FrmError(`${endpoint}: no live source selected`, {endpoint, kind: 'offline'});
        const gen = this.generation;
        const backend = target === 'mod' ? this.modSource : this.frmSource;
        const host = target === 'mod' ? this.modHost : this.frmHost;
        const data = await backend.fetch(endpoint, {host, timeoutMs});
        if (gen !== this.generation) {
            throw new FrmError(`${endpoint}: ignored late answer after source switch`, {endpoint, kind: 'stale'});
        }
        this.#setActive(target);
        return data;
    };

    /** Accept FRM WebSocket push data only while FRM is the source (after a world change: until the next choice). */
    accept(endpoint, json) {
        if ((this.chosen ?? this.active) !== 'frm') {
            throw new FrmError(`${endpoint}: ignored FRM push while ${this.active} is active`, {endpoint, kind: 'stale'});
        }
        const data = this.frmSource.accept(endpoint, json);
        this.#setActive('frm');
        return data;
    }

    /**
     * The live source went away: show the save and choose again on the next retry. What was built up stays until another
     * source is chosen ('switch'), so a short outage of the same source costs no history and no map layers.
     */
    onOffline() {
        this.generation++;
        this.chosen = null;
        this.#setActive('save');
    }

    /** Choose again before the next request: after every retry without an answer, so a game started later is found. */
    chooseAgain() {
        this.chosen = null;
    }

    /** Called when the loaded world changes: choose again on the next cycle. */
    onWorldChange() {
        this.chooseAgain();
    }

    quarantine(endpoint, reason) {
        this.#backend().quarantine(endpoint, reason);
    }

    release(endpoint) {
        this.#backend().release(endpoint);
    }

    releaseAll() {
        this.modSource.releaseAll();
        this.frmSource.releaseAll();
    }

    isQuarantined(endpoint) {
        return this.#backend().isQuarantined(endpoint);
    }

    info() {
        return this.chosen ? this.#backend().info() : [];
    }
}
