// Runs the factory simulator for the Map's Predicted speed layer (GET /api/flow) and the Doctor's Improvements
// (GET /api/suggest): on request only, one save at a time, on a
// worker thread (src/flowworker.js). A result is kept until a newer save of that world exists. Never talks to the game.
import {Worker} from 'node:worker_threads';

const TIMEOUT_MS = 180000;
const KEEP = 2; // results kept: the world being played and one other
const TRIES = 3; // a save the game is still writing does not parse: take the one before it

export class FlowRunner {
    constructor({timeoutMs = TIMEOUT_MS, worker = new URL('./flowworker.js', import.meta.url), task = 'view'} = {}) {
        this.task = task;
        this.failed = null; // { key, error } of the last save that could not be worked out
        this.timeoutMs = timeoutMs;
        this.workerUrl = worker;
        this.done = new Map(); // `file|time` -> { json, saved }
        this.running = null; // { key, promise, thread }
        this.queue = Promise.resolve();
    }

    /**
     * The prediction for the newest readable save in `files` ([{ file, time }], newest first): { json, saved }.
     * book: RecipeBook. Throws when none can be read.
     */
    get(files, {world = null, book = null, areas = []} = {}) {
        const key = files[0] && `${files[0].file}|${files[0].time}`;
        if (!key) return Promise.reject(new Error('No save of this world on this PC'));
        if (this.done.has(key)) return Promise.resolve(this.done.get(key));
        if (this.running?.key === key) return this.running.promise;
        const promise = this.queue.then(() => this.#first(key, files.slice(0, TRIES), world, book, areas));
        this.queue = promise.catch(() => {
        });
        this.running = {key, promise};
        promise.finally(() => {
            if (this.running?.promise === promise) this.running = null;
        }).catch(() => {
        });
        return promise;
    }

    /**
     * As get, without waiting: { running: true } while it works (starting it if needed), else the result. A save that
     * failed is not tried again: it throws the same error until there is a newer one.
     */
    poll(files, opts) {
        const key = files[0] && `${files[0].file}|${files[0].time}`;
        if (!key) return this.get(files, opts);
        if (this.done.has(key)) return Promise.resolve(this.done.get(key));
        if (this.failed?.key === key) return Promise.reject(this.failed.error);
        if (this.running?.key !== key) this.get(files, opts).catch((error) => {
            this.failed = {key, error};
        });
        return Promise.resolve({running: true});
    }

    async #first(key, files, world, book, areas) {
        if (this.closed) throw new Error('Satiscope is closing');
        let last;
        for (const f of files) {
            try {
                const r = this.done.get(`${f.file}|${f.time}`) ?? {json: await this.#run({...f, world, book: book && {...book}, task: this.task, areas}), saved: f.time};
                this.done.delete(key);
                this.done.set(key, r);
                while (this.done.size > KEEP) this.done.delete(this.done.keys().next().value);
                return r;
            } catch (e) {
                if (this.closed) throw e;
                last = e;
            }
        }
        throw last;
    }

    #run(data) {
        return new Promise((resolve, reject) => {
            const thread = new Worker(this.workerUrl, {workerData: data});
            this.thread = thread;
            const end = (fn, v) => {
                clearTimeout(timer);
                if (this.thread === thread) this.thread = null;
                fn(v);
                thread.terminate();
            };
            const timer = setTimeout(() => end(reject, new Error('The simulation took too long')), this.timeoutMs);
            timer.unref?.();
            thread.once('message', (m) => (m.json ? end(resolve, m.json) : end(reject, new Error(m.error || 'The save could not be read'))));
            thread.once('error', (e) => end(reject, e));
            thread.once('exit', () => end(reject, new Error('The simulation stopped')));
        });
    }

    close() {
        this.closed = true;
        this.thread?.terminate();
    }
}
