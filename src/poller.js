// Polls FRM endpoints on an interval and keeps a short in-memory history of snapshots.
// - Cycles never overlap (the next one is scheduled after the current one finishes).
// - When the game/FRM is unreachable it backs off exponentially and keeps retrying.

import {EventEmitter} from 'node:events';
import {fetchEndpoint} from './frm.js';

export const FAST_ENDPOINTS = [
    'getPower',
    'getProdStats',
    'getFactory',
    'getGenerators',
    'getStorageInv',
    'getTrains',
    'getTrainStation',
    'getPlayer',
    'getExtractor',
    'getElevators', // floor stop names and heights: the Work layer names floors after them
    'getSwitches', // power switches: tells the rebuild plan which areas already have switched sections
    'getSessionInfo',
];

export class Poller extends EventEmitter {
    constructor({
                    host,
                    endpoints = FAST_ENDPOINTS,
                    intervalMs = 30000,
                    timeoutMs = 15000,
                    historySize = 10,
                    backoffStartMs = 2000, // FRM is on localhost: probing is cheap, and a world that finishes loading should show up within seconds
                    backoffMaxMs = 10000,
                    fetchFn = fetchEndpoint,
                } = {}) {
        super();
        Object.assign(this, {
            host,
            endpoints,
            intervalMs,
            timeoutMs,
            historySize,
            backoffStartMs,
            backoffMaxMs,
            fetchFn
        });
        this.history = []; // oldest first; each: { time, durationMs, data: {endpoint: json}, errors: {endpoint: msg} }
        this.online = null; // unknown until the first cycle
        this.backoffMs = backoffStartMs;
        this.timer = null;
        this.running = false;
    }

    get latest() {
        return this.history.at(-1);
    }

    start() {
        if (this.running) return;
        this.running = true;
        this.#loop();
    }

    stop() {
        this.running = false;
        clearTimeout(this.timer);
    }

    async #loop() {
        if (!this.running) return;
        const delay = await this.pollOnce();
        if (this.running) this.timer = setTimeout(() => this.#loop(), delay);
    }

    /** Runs one cycle. Returns the delay before the next cycle. */
    async pollOnce() {
        const started = Date.now();
        const results = await Promise.allSettled(
            this.endpoints.map((e) => this.fetchFn(e, {host: this.host, timeoutMs: this.timeoutMs})),
        );

        const data = {};
        const errors = {};
        results.forEach((r, i) => {
            const e = this.endpoints[i];
            if (r.status === 'fulfilled') data[e] = r.value;
            else errors[e] = r.reason;
        });

        const allFailed = Object.keys(data).length === 0;
        if (allFailed) {
            const reason = Object.values(errors)[0];
            if (this.online !== false) this.emit('offline', reason);
            this.online = false;
            const delay = this.backoffMs;
            this.emit('retry', {delayMs: delay, reason});
            this.backoffMs = Math.min(this.backoffMs * 2, this.backoffMaxMs);
            return delay;
        }

        if (this.online !== true) this.emit('online');
        this.online = true;
        this.backoffMs = this.backoffStartMs;

        const snapshot = {
            time: started,
            durationMs: Date.now() - started,
            data,
            errors: Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, v.message])),
        };
        this.history.push(snapshot);
        if (this.history.length > this.historySize) this.history.shift();
        try {
            this.emit('snapshot', snapshot, this.history);
        } catch (err) {
            // Processing broke on this poll's data: keep polling (core.js quarantines the endpoint to blame).
            this.emit('process-error', err, snapshot);
        }
        return this.intervalMs;
    }
}
