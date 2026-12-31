// Reads FRM's fast endpoints and keeps a short in-memory history of snapshots.
// - Live: with a `socket` (src/frmsocket.js) FRM pushes every cycle and each push becomes a snapshot. HTTP polling only
//   runs while the socket delivers nothing (not connected, an older FRM, or quiet for `staleMs`).
// - With `changes` (src/modfeed.js, our mod) the endpoints that changed are read at once and merged into the last
//   snapshot, at most every `liveGapMs` (longer on a large factory, whose processing takes longer). What moves (trains,
//   players, vehicles, drones) is also read on its own, faster, and emitted as 'move'. The full poll keeps running.
// - Polled cycles never overlap (the next one is scheduled after the current one finishes).
// - When the game/FRM is unreachable it backs off exponentially and keeps retrying.
// - History keeps about `intervalMs` between snapshots whatever the feed's rate (the newest one is replaced until the
//   gap is reached; polls always append), so streak counts in analysis.js and the tips' poll thresholds keep their meaning in time.

import {EventEmitter} from 'node:events';
import {fetchEndpoint, isNotReady} from './frm.js';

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
    'getVehicles', // trucks, tractors, explorers (src/vehicles.js)
    'getDrone',
    'getDroneStation', // drone port fuel and rates, truck station fuel (src/vehicles.js)
    'getTruckStation',
    'getResourceSink', // AWESOME Sink points and coupons (src/sink.js)
];

// Without one of these the factory looks empty, so a failed request keeps the last answer for a while.
const KEEP = ['getFactory', 'getStorageInv', 'getTrains'];
const KEEP_MS = 60000;
const MAX_SILENT = 2; // requests in a row without an answer: FRM is gone or hangs, so the rest is not asked

export const MOVING_ENDPOINTS = ['getTrains', 'getPlayer', 'getVehicles', 'getDrone'];

const worldOf = (session) => [].concat(session ?? [])[0]?.SessionName?.trim() || null;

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
                    beforePoll = null, // optional async hook run before each cycle (e.g. LiveSource.choose)
                    socket = null,
                    autoStartSocket = true,
                    staleMs = 15000,
                    compact = null, // (snapshot) -> drops what nothing reads once a newer one exists
                    changes = null, // ModFeed: started and stopped by the caller
                    liveGapMs = 1000,
                    liveCostFactor = 30, // processing may take 1/30 of the time between two live snapshots
                    moveGapMs = 500,
                    notReadyStartMs = backoffStartMs,
                    notReadyMaxMs = backoffMaxMs,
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
            fetchFn,
            beforePoll,
            socket,
            autoStartSocket,
            staleMs,
            compact,
            changes,
            liveGapMs,
            liveCostFactor,
            moveGapMs,
            notReadyStartMs,
            notReadyMaxMs
        });
        this.pending = new Set(); // endpoints the mod says changed, not read yet
        this.pendingMoves = new Set();
        this.notReady = new Set(); // endpoints that answered HTTP 503 / "not ready" after loading a world
        this.notReadyTimer = null;
        this.notReadyBackoffMs = notReadyStartMs;
        this.fullTimer = null;
        this.moveTimer = null;
        this.tookAt = 0; // when the last snapshot was processed
        this.costMs = 0; // and how long that took
        this.movedAt = 0;
        this.needsFull = false; // another world: only a whole cycle counts
        this.busy = Promise.resolve(); // a polled cycle and a live merge never run side by side
        this.looping = false;
        this.again = false;
        this.feed = 'poll'; // 'push' while the socket delivers
        this.pushedAt = {}; // endpoint -> last time the socket delivered it
        this.pulled = {}; // endpoint -> {data, time}: fetched over HTTP because the socket does not deliver it
        this.unpushed = '';
        this.connection = 0; // counts lost connections: answers from before the last one are not used
        this.lostAt = 0;
        this.asked = false; // the top-up has run on this connection
        this.kept = {}; // endpoint of KEEP -> {data, time, world}: its last answer
        this.asks = 0;
        this.newest = {}; // moving endpoint -> {seq, data}: the answer to the latest request, whichever cycle made it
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
        if (this.socket?.available) {
            this.socket.on('cycle', this.#onPush);
            this.socket.on('close', this.#onClose);
            if (this.autoStartSocket) this.socket.start();
        }
        this.changes?.on('changed', this.#onChanged);
        this.changes?.on('world', this.#onNewWorld);
        this.changes?.on('up', this.#onUp);
        this.changes?.on('down', this.#onDown);
        this.#loop();
    }

    /** Drop snapshots and kept answers when switching live data sources so two sources are never mixed. */
    resetSource() {
        this.connection++;
        this.lostAt = Date.now();
        this.history = [];
        this.kept = {};
        this.newest = {};
        this.pulled = {};
        this.pushedAt = {};
        this.asked = false;
        this.#dropPending();
        this.needsFull = false;
    }

    stop() {
        this.running = false;
        clearTimeout(this.timer);
        this.socket?.off('cycle', this.#onPush);
        this.socket?.off('close', this.#onClose);
        this.socket?.stop();
        this.changes?.off('changed', this.#onChanged);
        this.changes?.off('world', this.#onNewWorld);
        this.changes?.off('up', this.#onUp);
        this.changes?.off('down', this.#onDown);
        this.#dropPending();
    }

    /** True while FRM's pushes arrive: polling waits. */
    get pushing() {
        return !!this.socket?.connected && Date.now() - this.socket.lastCycle < this.staleMs;
    }

    /** True while our mod says what changes. */
    get live() {
        return !!this.changes?.connected;
    }

    async #loop() {
        if (!this.running) return;
        clearTimeout(this.timer);
        this.looping = true;
        let delay = this.intervalMs;
        try {
            if (this.pushing) {
                this.#setFeed('push');
                await this.#topUp();
            } else {
                this.#setFeed(this.live ? 'push' : 'poll');
                delay = await (this.changes ? this.#exclusive(() => this.pollOnce()) : this.pollOnce());
            }
        } finally {
            this.looping = false;
        }
        if (this.again) {
            this.again = false;
            delay = 0;
        }
        // While pushes arrive, look again soon so a stalled socket falls back to polling within staleMs.
        if (this.running) this.timer = setTimeout(() => this.#loop(), this.pushing ? Math.min(delay, this.staleMs / 3) : delay);
    }

    /** Poll now instead of at the next turn (after the running cycle, if one is). */
    #wake() {
        if (!this.running) return;
        if (this.looping) this.again = true;
        else this.#loop();
    }

    #exclusive(fn) {
        const result = this.busy.then(fn);
        this.busy = result.catch(() => {});
        return result;
    }

    #dropPending() {
        this.pending.clear();
        this.pendingMoves.clear();
        this.notReady.clear();
        clearTimeout(this.fullTimer);
        clearTimeout(this.moveTimer);
        clearTimeout(this.notReadyTimer);
        this.fullTimer = this.moveTimer = this.notReadyTimer = null;
        this.notReadyBackoffMs = this.notReadyStartMs;
    }

    // Endpoints that answered HTTP 503 or "not ready" (e.g. while a world finishes loading) are retried with backoff
    // so they recover promptly without flooding the mod.
    #trackNotReady(data, errors) {
        let progress = false;
        for (const e of Object.keys(data)) if (this.notReady.delete(e)) progress = true;
        for (const [e, err] of Object.entries(errors)) {
            if (isNotReady(err)) this.notReady.add(e);
            else this.notReady.delete(e);
        }
        if (!this.notReady.size) {
            clearTimeout(this.notReadyTimer);
            this.notReadyTimer = null;
            this.notReadyBackoffMs = this.notReadyStartMs;
            return;
        }
        if (progress) this.notReadyBackoffMs = this.notReadyStartMs;
        if (this.changes && this.running && !this.notReadyTimer) {
            const delay = this.notReadyBackoffMs;
            this.notReadyBackoffMs = Math.min(this.notReadyBackoffMs * 2, this.notReadyMaxMs);
            this.notReadyTimer = setTimeout(() => {
                this.notReadyTimer = null;
                if (!this.running || this.needsFull || this.online !== true || !this.notReady.size) return;
                for (const e of this.notReady) this.pending.add(e);
                this.#schedule();
            }, delay);
            this.notReadyTimer.unref?.();
        }
    }

    #onUp = () => {
        this.#setFeed('push');
    };

    // The mod stopped answering: find out now whether the game is gone.
    #onDown = () => {
        this.#setFeed('poll');
        this.#wake();
    };

    #onNewWorld = () => {
        this.connection++; // answers on their way are from the world before
        this.#dropPending();
        this.kept = {};
        this.newest = {};
        this.needsFull = true;
        this.#wake();
    };

    #onChanged = (changed) => {
        for (const e of changed) {
            if (!this.endpoints.includes(e)) continue;
            this.pending.add(e);
            if (MOVING_ENDPOINTS.includes(e)) this.pendingMoves.add(e);
        }
        this.#schedule();
    };

    /** The shortest time between two live snapshots. */
    get gapMs() {
        return Math.max(this.liveGapMs, this.costMs * this.liveCostFactor);
    }

    #schedule() {
        if (!this.running) return;
        const wait = (at, gap) => Math.max(0, at + gap - Date.now());
        // What moves first: it is small, and its answer should not wait behind the whole factory's.
        if (this.pendingMoves.size && !this.moveTimer) {
            this.moveTimer = setTimeout(() => this.#move().catch(() => {}).finally(() => {
                this.moveTimer = null;
                if (!this.needsFull && this.online === true) this.#schedule();
            }), wait(this.movedAt, this.moveGapMs));
        }
        if (this.pending.size && !this.fullTimer) {
            this.fullTimer = setTimeout(() => this.#exclusive(() => this.#merge()).catch(() => {}).finally(() => {
                this.fullTimer = null;
                if (!this.needsFull && this.online === true) this.#schedule();
            }), wait(this.tookAt, this.gapMs));
        }
    }

    // What moves, on its own: a few small answers, no history and no analysis.
    async #move() {
        const due = [...this.pendingMoves];
        this.pendingMoves.clear();
        this.movedAt = Date.now();
        if (!due.length || !this.latest || this.needsFull || this.online !== true) return;
        const connection = this.connection;
        const {data, stale} = await this.#ask(due);
        if (stale || connection !== this.connection || !Object.keys(data).length) return;
        const laid = {...this.latest.data, ...data};
        this.#latestMoving(laid);
        this.emit('move', laid, Date.now());
    }

    // The changed endpoints, read now and laid over the last snapshot.
    async #merge() {
        // Without a full snapshot of this world there is nothing to lay them over: the polled cycle reads everything.
        if (!this.running || !this.pending.size || this.needsFull || !this.latest || this.online !== true) return;
        const due = this.endpoints.filter((e) => this.pending.has(e));
        this.pending.clear();
        const connection = this.connection;
        const time = Date.now();
        const {data, errors: failed, away, stale} = await this.#ask(due);
        if (stale || connection !== this.connection || !this.latest) return;
        if (away) {
            this.#wake();
            return;
        }
        const base = this.latest;
        const merged = {...base.data, ...data};
        this.#latestMoving(merged);
        // Machines are marked again from the new power figures, and lists are cached by identity: a new list each time.
        for (const e of ['getFactory', 'getExtractor']) if (!(e in data) && Array.isArray(merged[e])) merged[e] = merged[e].slice();
        const errors = {...base.errors};
        for (const e of Object.keys(data)) delete errors[e];
        for (const [e, err] of Object.entries(failed)) if (!(e in merged)) errors[e] = err.message;
        const world = worldOf(merged.getSessionInfo);
        for (const e of KEEP) if (e in data) this.kept[e] = {data: data[e], time, world};
        this.#took({time, durationMs: Date.now() - time, data: merged, errors, via: 'push'});
        this.#trackNotReady(data, failed);
    }

    #setFeed(feed) {
        if (this.feed === feed) return;
        this.feed = feed;
        this.emit('feed', feed);
    }

    // FRM goes away when a world is left, and the next one may be another world: nothing kept from before may be mixed
    // into its pushes (the world's name is one of the endpoints FRM does not push).
    #onClose = () => {
        this.connection++;
        this.lostAt = Date.now();
        this.newest = {};
        this.pulled = {};
        this.pushedAt = {};
        this.asked = false;
        this.#setFeed('poll');
    };

    // Endpoints the socket does not deliver (FRM may not push every endpoint) are fetched over HTTP at the poll interval.
    async #topUp() {
        const now = Date.now();
        const missing = this.endpoints.filter((e) => !(now - (this.pushedAt[e] ?? 0) < this.staleMs));
        const names = missing.join(', ');
        if (names !== this.unpushed) {
            this.unpushed = names;
            if (names) this.emit('unpushed', missing);
        }
        const due = missing.filter((e) => !(now - (this.pulled[e]?.time ?? 0) < this.intervalMs - 50));
        if (!due.length) return;
        const connection = this.connection;
        const {data} = await this.#ask(due);
        if (connection !== this.connection) return;
        for (const e of Object.keys(data)) this.pulled[e] = {data: data[e], time: now};
    }

    #onPush = (b) => {
        if (!this.running) return;
        const errors = Object.fromEntries(Object.entries(b.errors).map(([k, v]) => [k, v?.message ?? String(v)]));
        if (!Object.keys(b.data).length) return;
        this.newest = {}; // the push is newer than anything asked for
        for (const e of [...Object.keys(b.data), ...Object.keys(b.errors)]) this.pushedAt[e] = b.time;
        // The first pushes after a lost connection lack what FRM does not push. Wait for the answer instead of guessing.
        if (this.connection && !this.asked) {
            this.#setFeed('push');
            this.#askFirst();
            return;
        }
        // What this push lacks: the HTTP top-up, else the last snapshot's copy.
        const data = {...b.data};
        for (const e of this.endpoints) {
            if (e in data || e in errors) continue;
            if (this.pulled[e]) data[e] = this.pulled[e].data;
            else if (this.latest?.time > this.lostAt && e in this.latest.data) data[e] = this.latest.data[e];
        }
        this.#setFeed('push');
        this.#took({time: b.time, durationMs: 0, data, errors, via: 'push'});
    };

    async #askFirst() {
        if (this.asking) return;
        this.asking = true;
        const connection = this.connection;
        try {
            await this.#topUp();
        } finally {
            this.asking = false;
            if (connection === this.connection) this.asked = true; // also when FRM gave no answer: go on without it
        }
    }

    // Asks the endpoints one by one. `away`: the error that ended it early, because FRM did not answer MAX_SILENT times in a row.
    async #ask(endpoints) {
        const data = {};
        const errors = {};
        let silent = 0;
        for (const e of endpoints) {
            try {
                const seq = ++this.asks;
                const connection = this.connection;
                data[e] = await this.fetchFn(e, {host: this.host, timeoutMs: this.timeoutMs});
                silent = 0;
                if (MOVING_ENDPOINTS.includes(e) && connection === this.connection && !(this.newest[e]?.seq > seq)) this.newest[e] = {seq, data: data[e]};
            } catch (err) {
                if (err?.kind === 'stale') return {data: {}, errors: {}, away: null, stale: true};
                errors[e] = err;
                silent = err?.kind === 'timeout' || err?.kind === 'offline' ? silent + 1 : 0;
                if (silent >= MAX_SILENT) return {data, errors, away: err, stale: false};
            }
        }
        return {data, errors, away: null, stale: false};
    }

    // What moves is also read between cycles: a slow cycle must not put it back where it was.
    #latestMoving(data) {
        for (const [e, n] of Object.entries(this.newest)) if (e in data) data[e] = n.data;
    }

    // One request failed: use its last answer, if that is recent and from the same world.
    #fillIn(data, errors, now) {
        const world = worldOf(data.getSessionInfo);
        for (const e of KEEP) {
            const k = this.kept[e];
            if (e in data) this.kept[e] = {data: data[e], time: now, world};
            else if (k && world && k.world === world && errors[e]?.kind !== 'quarantined' && now - k.time <= Math.max(KEEP_MS, 2.5 * this.intervalMs)) data[e] = k.data;
        }
    }

    /** Runs one cycle. Returns the delay before the next cycle. */
    async pollOnce() {
        if (this.changes) {
            // This cycle reads everything the mod has reported up to now.
            this.pending.clear();
            this.needsFull = false;
        }
        if (this.beforePoll) await this.beforePoll();
        const started = Date.now();
        const conn = this.connection;
        const {data, errors, away, stale} = await this.#ask(this.endpoints);
        if (stale || conn !== this.connection) return this.intervalMs;

        // Answers from before FRM went away are half a factory: they are not used.
        if (away || Object.keys(data).length === 0) {
            const reason = away ?? Object.values(errors)[0];
            this.kept = {};
            this.notReady.clear();
            clearTimeout(this.notReadyTimer);
            this.notReadyTimer = null;
            this.notReadyBackoffMs = this.notReadyStartMs;
            if (this.online !== false) this.emit('offline', reason);
            this.online = false;
            const delay = this.backoffMs;
            this.emit('retry', {delayMs: delay, reason});
            this.backoffMs = Math.min(this.backoffMs * 2, this.backoffMaxMs);
            return delay;
        }
        this.#fillIn(data, errors, started);
        this.#latestMoving(data);

        this.#took({
            time: started,
            durationMs: Date.now() - started,
            data,
            errors: Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, v.message])),
            // While live, polled and merged snapshots share one spacing in the history.
            ...(this.live ? {via: 'push'} : {}),
        });
        this.#trackNotReady(data, errors);
        if (!this.changes && this.notReady.size) {
            const delay = Math.min(this.intervalMs, this.notReadyBackoffMs);
            this.notReadyBackoffMs = Math.min(this.notReadyBackoffMs * 2, this.notReadyMaxMs);
            return delay;
        }
        return this.intervalMs;
    }

    #took(snapshot) {
        if (this.online !== true) this.emit('online');
        this.online = true;
        this.backoffMs = this.backoffStartMs;
        const h = this.history;
        const tooClose = snapshot.via === 'push' && h.at(-1)?.via === 'push' && h.length >= 2 && snapshot.time - h.at(-2).time < this.intervalMs;
        if (tooClose) h[h.length - 1] = snapshot;
        else h.push(snapshot);
        if (h.length > this.historySize) h.shift();
        if (h.length > 1) this.compact?.(h.at(-2));
        const before = performance.now();
        try {
            this.emit('snapshot', snapshot, this.history);
        } catch (err) {
            // Processing broke on this poll's data: keep polling (core.js quarantines the endpoint to blame).
            this.emit('process-error', err, snapshot);
        }
        this.costMs = performance.now() - before;
        this.tookAt = Date.now();
    }
}
