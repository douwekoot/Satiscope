// Starts an installed cloudflared as a quick tunnel to the share listener and reads the address it prints.
// Nothing is downloaded here (src/cloudflared.js installs it when the user asks). Satiscope stops only the process it started (on Stop, and when the companion closes).
import {spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {existsSync} from 'node:fs';
import path from 'node:path';

// Not api.trycloudflare.com: cloudflared names that one when it could not get a tunnel.
const URL_RE = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/i;

/** cloudflared on the PATH as a full path. Windows would otherwise look in the current folder first. */
export function findOnPath(env = process.env, platform = process.platform) {
    const name = platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
    for (const dir of String(env.PATH ?? env.Path ?? '').split(path.delimiter)) {
        if (dir && path.isAbsolute(dir) && existsSync(path.join(dir, name))) return path.join(dir, name);
    }
    return null;
}

const tidy = (line) => line.replace(/^\S*\d{4}-\d\d-\d\dT\S+\s+/, '').replace(/^ERR\s+/, '').trim().slice(0, 200);

/** The last error cloudflared printed, short enough for the Sharing card. */
function reasonIn(text) {
    const lines = text.split(/\r?\n/);
    const line = lines.filter((l) => /\bERR\b/.test(l)).at(-1) ?? lines.filter((l) => /error|failed/i.test(l)).at(-1);
    return line ? tidy(line) : '';
}

const DOH = 'https://cloudflare-dns.com/dns-query';
const WAITING = 'Waiting for Cloudflare to publish the address. This can take 20 minutes.';
const OVERDUE = 'Cloudflare has not published the address in 30 minutes. Stop the tunnel and start it again to get another one.';
const OVERDUE_MS = 30 * 60000;
const UNKNOWN_MAX = 6; // checks in a row without an answer before the address is used anyway
const MAX_LOGGED = 20; // errors per run

/**
 * Does the address work for friends? true, false (not yet), or null when this PC cannot tell.
 * Cloudflare can publish the name of a new quick tunnel many minutes late (cloudflared issue 1835). The name is looked up
 * over HTTPS first: asking Windows too early makes it remember that the name does not exist.
 */
export async function reachable(url, fetchFn = globalThis.fetch) {
    try {
        const r = await fetchFn(`${DOH}?name=${new URL(url).hostname}&type=A`, {headers: {accept: 'application/dns-json'}, signal: AbortSignal.timeout(10000)});
        if (r.ok) {
            const d = await r.json();
            if (d.Status === 3 || (d.Status === 0 && !d.Answer?.length)) return false;
        }
    } catch { /* no answer over HTTPS: the request below decides */
    }
    try {
        const r = await fetchFn(url, {redirect: 'manual', signal: AbortSignal.timeout(10000)});
        await r.body?.cancel();
        return r.status < 500; // the share port refuses a host it does not know yet (421), Cloudflare's own errors are 5xx
    } catch {
        return null;
    }
}

export class Tunnel extends EventEmitter {
    /**
     * @param command program to run; wins over resolve
     * @param resolve async () => path of the program Satiscope installed, or null for cloudflared on the PATH
     * @param args (port) => argument list; the default is a quick tunnel to the share port
     * @param check async (url) => true, false or null (see reachable); the address is used once it is true
     * @param checkMs time between two checks
     */
    constructor({command = null, resolve = null, args = null, waitMs = 30000, check = reachable, checkMs = 10000, log = () => {}} = {}) {
        super();
        this.command = command;
        this.resolve = resolve;
        this.starting = false;
        this.args = args ?? ((port) => ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate']);
        this.waitMs = waitMs;
        this.check = check;
        this.checkMs = checkMs;
        this.log = log;
        this.child = null;
        this.state = 'stopped'; // stopped, starting, waiting (for the address to work), running, notfound, error
        this.found = null; // null = not checked yet
        this.url = null;
        this.message = null;
        this.stopping = false;
        this.failed = false; // the last run ended by itself: its message stays until the next start or stop
    }

    info() {
        return {state: this.state, found: this.found, url: this.url, message: this.message};
    }

    async #program() {
        const program = this.command || await this.resolve?.() || findOnPath();
        if (!program) throw Object.assign(new Error('cloudflared was not found'), {code: 'ENOENT'});
        return program;
    }

    /** Is the program installed? Runs `<program> --version`, no shell. */
    async detect() {
        let program;
        try {
            program = await this.#program();
        } catch (e) {
            this.found = false;
            if (!this.child) {
                this.state = e.code === 'ENOENT' ? 'notfound' : 'error';
                this.message = e.code === 'ENOENT' ? null : e.message;
            }
            return false;
        }
        if (this.state === 'error' && !this.child && !this.failed) {
            this.state = 'stopped';
            this.message = null;
        }
        return new Promise((resolve) => {
            let done = false;
            const end = (ok) => {
                if (done) return;
                done = true;
                this.found = ok;
                if (!ok && this.state === 'stopped') this.state = 'notfound';
                if (ok && this.state === 'notfound') this.state = 'stopped';
                resolve(ok);
            };
            try {
                const c = spawn(program, ['--version'], {stdio: 'ignore', windowsHide: true});
                c.once('error', () => end(false));
                c.once('exit', (code) => end(code === 0));
                setTimeout(() => {
                    c.kill();
                    end(false);
                }, 5000).unref();
            } catch {
                end(false);
            }
        });
    }

    async start(port) {
        if (this.child || this.starting) return this.info();
        this.stopping = false;
        this.failed = false;
        this.url = null;
        this.message = null;
        this.state = 'starting';
        this.starting = true;
        let program;
        try {
            program = await this.#program();
        } catch (e) {
            this.found = false;
            this.state = e.code === 'ENOENT' ? 'notfound' : 'error';
            this.message = e.code === 'ENOENT' ? null : e.message;
            return this.info();
        } finally {
            this.starting = false;
        }
        if (this.stopping) {
            this.state = 'stopped';
            return this.info();
        }
        let child;
        try {
            child = spawn(program, this.args(port), {stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
        } catch {
            this.state = 'notfound';
            this.found = false;
            return this.info();
        }
        this.child = child;
        let seen = '';
        let given = null; // the address cloudflared printed
        let lastErr = '';
        let logged = 0;
        const read = (chunk) => {
            if (given || this.stopping) return;
            seen = (seen + chunk).slice(-4000);
            const m = URL_RE.exec(seen);
            if (!m) return;
            given = m[0].toLowerCase();
            clearTimeout(timer);
            this.#untilReachable(child, given);
        };
        for (const out of [child.stdout, child.stderr]) {
            let rest = '';
            out.on('data', (chunk) => {
                read(chunk);
                const lines = (rest + chunk).split(/\r?\n/);
                rest = lines.pop().slice(-4000);
                for (const l of lines) {
                    if (!/\bERR\b/.test(l)) continue;
                    const e = tidy(l).replace(/[a-z0-9-]+\.trycloudflare\.com/gi, '(address)');
                    if (e !== lastErr && !this.stopping && logged++ < MAX_LOGGED) this.log(`cloudflared: ${e}`);
                    lastErr = e;
                }
            });
        }
        const timer = setTimeout(() => {
            if (!given) {
                this.message = 'The tunnel gave no address within 30 seconds';
                this.#kill();
            }
        }, this.waitMs);
        timer.unref?.();
        child.once('error', () => {
            clearTimeout(timer);
            this.child = null;
            this.state = 'notfound';
            this.found = false;
            this.emit('stop');
        });
        child.once('exit', (code) => {
            clearTimeout(timer);
            clearTimeout(this.checkTimer);
            if (this.child !== child) return;
            const hadUrl = !!this.url;
            this.child = null;
            this.url = null;
            this.failed = !this.stopping;
            const why = lastErr || reasonIn(seen);
            if (this.stopping) this.message = null;
            else if (hadUrl) this.message = `The tunnel stopped${code && lastErr ? ` (${lastErr})` : ''}. Start it again and send friends a new link.`;
            else if (given) this.message = `The tunnel stopped before its address worked${why ? `: ${why}` : ''}`;
            else if (!this.message) this.message = `The tunnel stopped before it gave an address${why ? `: ${why}` : ''}`;
            if (this.message) this.log(this.message);
            this.state = this.failed ? 'error' : 'stopped';
            this.emit('stop');
        });
        return this.info();
    }

    // Friends get the address only once it works. Never restarts the tunnel: a new address starts the wait over.
    async #untilReachable(child, url) {
        const since = Date.now();
        let unknown = 0;
        const mine = () => this.child === child && !this.stopping;
        this.state = 'waiting';
        this.message = WAITING;
        while (mine()) {
            const ok = await this.check(url).catch(() => null);
            if (!mine()) return;
            unknown = ok === null ? unknown + 1 : 0;
            if (ok || unknown >= UNKNOWN_MAX) {
                this.url = url;
                this.state = 'running';
                this.message = null;
                this.log(`The tunnel's address works after ${Math.round((Date.now() - since) / 1000)} s`);
                this.emit('url', url);
                return;
            }
            if (Date.now() - since > OVERDUE_MS) this.message = OVERDUE;
            await new Promise((resolve) => {
                this.checkTimer = setTimeout(resolve, this.checkMs);
                this.checkTimer.unref?.();
            });
        }
    }

    #kill() {
        try {
            this.child?.kill();
        } catch { /* already gone */
        }
    }

    stop() {
        this.stopping = true;
        if (this.failed) {
            this.failed = false;
            this.state = 'stopped';
            this.message = null;
        }
        if (!this.child) return Promise.resolve(this.info());
        const c = this.child;
        return new Promise((resolve) => {
            c.once('exit', () => resolve(this.info()));
            this.#kill();
            setTimeout(() => resolve(this.info()), 3000).unref();
        });
    }
}
