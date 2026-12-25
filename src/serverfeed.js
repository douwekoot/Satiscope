// Live factory data from FRM running on the dedicated server, for the server's world in the world switcher. It is a
// second, read-only feed: the followed world on this PC, its history, alerts and saves are never touched.
// FRM can crash its game on overlapping requests, so everything goes through one FrmSource queue, one at a time.
import {FrmSource} from './source.js';
import {fetchEndpoint} from './frm.js';
import {FAST_ENDPOINTS} from './poller.js';
import {staticLayers} from './geometry.js';

const STATIC = ['getBelts', 'getPipes', 'getTrainRails', 'getHypertube', 'getCables', 'getPowerPoles', 'getResourceNode', 'getHyperEntrance', 'getPowerSlug', 'getArtifacts', 'getDropPod'];
const STATIC_MS = 60000;
const FRESH_MS = 60000;
const HISTORY = 10;
const MAX_SILENT = 2;

export class ServerFeed {
    constructor({fetchFn = fetchEndpoint, now = Date.now} = {}) {
        Object.assign(this, {fetchFn, now});
        this.reset();
    }

    reset() {
        this.host = null;
        this.source = null;
        this.history = [];
        this.static = null;
        this.staticAt = 0;
        this.latest = null;
    }

    /** One round of requests. Resolves true when it brought new data. */
    async poll(address, {timeoutMs = 8000} = {}) {
        const host = `http://${address.includes(':') ? `[${address}]` : address}:8080`;
        if (host !== this.host) {
            this.reset();
            this.host = host;
            this.source = new FrmSource({host, fetchFn: this.fetchFn});
        }
        const source = this.source;
        const started = this.now();
        const data = {};
        const errors = {};
        let silent = 0; // requests in a row without an answer
        const get = async (e, into = data) => {
            try {
                into[e] = await source.fetch(e, {timeoutMs});
                silent = 0;
            } catch (err) {
                if (into === data) errors[e] = err.message;
                silent = err.kind === 'timeout' || err.kind === 'offline' ? silent + 1 : 0;
            }
        };
        // Ask one thing first: a server that does not answer is not asked seventeen more times.
        await get('getSessionInfo');
        const session = [].concat(data.getSessionInfo ?? [])[0]?.SessionName?.trim();
        if (!session) {
            this.latest = null;
            return false;
        }
        for (const e of FAST_ENDPOINTS) {
            if (e !== 'getSessionInfo') await get(e);
            if (source !== this.source || silent >= MAX_SILENT) return false; // it hangs: waiting out every request would hold up the server watch
        }
        if (!data.getFactory) return false;
        const time = this.now();
        this.history = [...this.history, {time, durationMs: time - started, data, errors}].slice(-HISTORY);
        let changed = false;
        if (!this.static || time - this.staticAt >= STATIC_MS) {
            const layers = {};
            for (const e of STATIC) {
                await get(e, layers); // a layer without an answer stays empty
                if (silent >= MAX_SILENT) break;
            }
            if (source !== this.source) return false;
            if (silent < MAX_SILENT || !this.static) { // cut short: the layers from before are better than half of them
                const next = staticLayers(layers);
                changed = JSON.stringify(next) !== JSON.stringify(this.static);
                this.static = next;
            }
            this.staticAt = time;
        }
        this.latest = {live: true, session, time, data, history: this.history, static: this.static, staticChanged: changed};
        return true;
    }

    /** The newest answers for this world, or null when there are none recent enough (the save is shown then). */
    get(session) {
        const l = this.latest;
        return l && l.session === session && this.now() - l.time < FRESH_MS ? l : null;
    }
}
