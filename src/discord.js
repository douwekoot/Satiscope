// Discord webhook for alert batches. Host side only: the companion posts the alerts it raises, the address is kept
// protected (DPAPI, same helpers as the updater token) in `file`, or in memory when no file is given. The address is
// never logged, never returned (info() has no URL) and never put in an error message.
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {dpapiProtect, dpapiUnprotect} from './updater.js';

const HOSTS = new Set(['discord.com', 'discordapp.com']);
const PATH_RE = /^\/api\/webhooks\/\d+\/[\w-]{20,200}$/;
const BAD_ADDRESS = 'That is not a Discord webhook address';
const FAILED = 'Discord did not accept the message';
const MAX_EMBEDS = 10;
const MAX_QUEUE = 50;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Returns the normalised webhook address (https, no query or hash) or throws RangeError. */
export function parseWebhook(url) {
    let u;
    try {
        u = new URL(String(url ?? ''));
    } catch {
        throw new RangeError(BAD_ADDRESS);
    }
    if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || u.username || u.password || u.port
        || !PATH_RE.test(u.pathname)) throw new RangeError(BAD_ADDRESS);
    return `https://${u.hostname}${u.pathname}`;
}

const embedOf = (a) => {
    const e = {title: (a.title || a.kind || 'Satiscope').slice(0, 200)};
    if (a.body) e.description = a.body.slice(0, 500);
    return e;
};

export class DiscordHook {
    constructor({file = null, fetchFn = fetch, protect = dpapiProtect, unprotect = dpapiUnprotect, minGapMs = 2000, now = Date.now} = {}) {
        this.file = file;
        this.fetchFn = fetchFn;
        this.protect = protect;
        this.unprotect = unprotect;
        this.minGapMs = minGapMs;
        this.now = now;
        this.memUrl = null;
        this.queue = [];
        this.running = false;
        this.lastTryAt = null;
        this.lastError = null;
        this.lastSentAt = null;
    }

    isSet() {
        return this.file ? existsSync(this.file) : !!this.memUrl;
    }

    #url() {
        if (!this.file) return this.memUrl;
        if (!existsSync(this.file)) return null;
        return this.unprotect(readFileSync(this.file, 'utf8').trim());
    }

    setUrl(url) {
        const clean = parseWebhook(url);
        if (this.file) {
            mkdirSync(path.dirname(this.file), {recursive: true});
            writeFileSync(this.file, this.protect(clean));
        } else {
            this.memUrl = clean;
        }
        this.lastError = null;
    }

    clear() {
        if (this.file) rmSync(this.file, {force: true});
        this.memUrl = null;
        this.queue = [];
        this.lastError = null;
    }

    /** Queues the alerts [{kind, title, body}] and posts them, at least minGapMs apart. Never throws. */
    async send(alerts) {
        if (!Array.isArray(alerts) || !alerts.length || !this.isSet()) return;
        this.queue.push(...alerts.map((a) => ({
            kind: String(a?.kind ?? ''), title: String(a?.title ?? ''), body: String(a?.body ?? ''),
        })));
        if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
        if (this.running) return; // the sender in progress posts these after its gap
        await this.#run();
    }

    async #run() {
        this.running = true;
        try {
            while (this.queue.length) {
                const wait = this.lastTryAt == null ? 0 : this.lastTryAt + this.minGapMs - this.now();
                if (wait > 0) await sleep(wait);
                const batch = this.queue.splice(0, this.queue.length);
                await this.#post(batch);
            }
        } finally {
            this.running = false;
        }
    }

    async #post(batch) {
        this.lastTryAt = this.now();
        try {
            const url = this.#url();
            if (!url) return;
            const shown = batch.length > MAX_EMBEDS ? MAX_EMBEDS - 1 : batch.length;
            const embeds = batch.slice(0, shown).map(embedOf);
            if (batch.length > shown) embeds.push({description: `and ${batch.length - shown} more`});
            const body = JSON.stringify({username: 'Satiscope', allowed_mentions: {parse: []}, embeds});
            const post = () => this.fetchFn(url, {
                method: 'POST',
                headers: {'content-type': 'application/json'},
                body,
                redirect: 'error',
                signal: AbortSignal.timeout(10000),
            });
            let res = await post();
            if (res.status === 429) {
                const j = await res.json().catch(() => ({}));
                const secs = Math.min(30, Math.max(0, Number(j?.retry_after) || 0));
                await sleep(secs * 1000);
                res = await post();
            }
            if (!res.ok) throw new Error('rejected');
            this.lastSentAt = this.now();
            this.lastError = null;
        } catch {
            this.lastError = FAILED;
        }
    }

    /** What the API may show. Never the address. */
    info() {
        return {set: this.isSet(), lastError: this.lastError, lastSentAt: this.lastSentAt};
    }
}
