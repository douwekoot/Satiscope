// Waits on our mod's /getChanges (long polling, mod/SatiscopeLink) and says which endpoints changed, so the companion
// reads them at once instead of at the next poll. The mod only: FRM is never asked here.
// Deliberately not through frm.js, whose requests wait for each other: a request that waits 20 seconds would hold up
// every other read. The mod answers requests side by side.
// Events: 'changed' (endpoint names), 'world' (another world was loaded: nothing read before counts), 'up', 'down'.

import {EventEmitter} from 'node:events';

export class ModFeed extends EventEmitter {
    #run = 0;
    #abort = null;
    #wake = null;

    constructor({host, waitS = 20, minGapMs = 250, backoffStartMs = 1000, backoffMaxMs = 10000, fetchFn = fetch} = {}) {
        super();
        Object.assign(this, {host, waitS, minGapMs, backoffStartMs, backoffMaxMs, fetchFn});
        this.connected = false;
        this.running = false;
    }

    start() {
        if (this.running) return;
        this.running = true;
        this.#abort = new AbortController();
        this.#loop(++this.#run, this.#abort.signal);
    }

    stop() {
        if (!this.running) return;
        this.running = false;
        this.#run++;
        this.#abort.abort();
        this.#wake?.();
        this.#setConnected(false);
    }

    #setConnected(connected) {
        if (this.connected === connected) return;
        this.connected = connected;
        this.emit(connected ? 'up' : 'down');
    }

    #pause(ms) {
        return new Promise((resolve) => {
            const timer = setTimeout(done, ms);
            timer.unref?.();
            const wake = () => done();
            this.#wake = wake;

            function done() {
                clearTimeout(timer);
                resolve();
            }
        });
    }

    async #ask(since, signal) {
        const res = await this.fetchFn(`${this.host}/getChanges?since=${since}&wait=${this.waitS}`, {
            redirect: 'error',
            signal: AbortSignal.any([signal, AbortSignal.timeout((this.waitS + 10) * 1000)]),
        });
        if (!res.ok) throw new Error(`getChanges: HTTP ${res.status}`);
        const body = await res.json();
        if (typeof body?.World !== 'string' || !Number.isSafeInteger(body.Seq) || !Array.isArray(body.Changed)) {
            throw new Error('getChanges: unexpected answer');
        }
        return body;
    }

    async #loop(run, signal) {
        let since = 0;
        let world = null;
        let backoff = this.backoffStartMs;
        while (run === this.#run) {
            const sent = Date.now();
            try {
                const body = await this.#ask(since, signal);
                if (run !== this.#run) return;
                backoff = this.backoffStartMs;
                this.#setConnected(true);
                if (world !== null && body.World !== world) {
                    // Another world: its sequence starts over, so ask for everything again.
                    world = body.World;
                    since = 0;
                    this.emit('world');
                } else {
                    world = body.World;
                    since = body.Seq;
                    const changed = body.Changed.filter((e) => typeof e === 'string');
                    if (changed.length) this.emit('changed', changed);
                }
                // Something changes all the time in a running factory: without a floor this would ask without a rest.
                const rest = this.minGapMs - (Date.now() - sent);
                if (rest > 0) await this.#pause(rest);
            } catch {
                if (run !== this.#run) return;
                this.#setConnected(false);
                await this.#pause(backoff);
                backoff = Math.min(backoff * 2, this.backoffMaxMs);
            }
        }
    }
}
