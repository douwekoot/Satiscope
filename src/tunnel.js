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

/** The last error cloudflared printed, short enough for the Sharing card. */
function reasonIn(text) {
    const line = text.split(/\r?\n/).filter((l) => /\bERR\b|error|failed/i.test(l)).at(-1);
    return line ? line.replace(/^\S*\d{4}-\d\d-\d\dT\S+\s+/, '').replace(/^ERR\s+/, '').trim().slice(0, 200) : '';
}

export class Tunnel extends EventEmitter {
    /**
     * @param command program to run; wins over resolve
     * @param resolve async () => path of the program Satiscope installed, or null for cloudflared on the PATH
     * @param args (port) => argument list; the default is a quick tunnel to the share port
     */
    constructor({command = null, resolve = null, args = null, waitMs = 30000} = {}) {
        super();
        this.command = command;
        this.resolve = resolve;
        this.starting = false;
        this.args = args ?? ((port) => ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate']);
        this.waitMs = waitMs;
        this.child = null;
        this.state = 'stopped'; // stopped, starting, running, notfound, error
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
        const read = (chunk) => {
            if (this.url || this.stopping) return;
            seen = (seen + chunk).slice(-4000);
            const m = URL_RE.exec(seen);
            if (!m) return;
            this.url = m[0].toLowerCase();
            this.state = 'running';
            clearTimeout(timer);
            this.emit('url', this.url);
        };
        child.stdout.on('data', read);
        child.stderr.on('data', read);
        const timer = setTimeout(() => {
            if (!this.url) {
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
        child.once('exit', () => {
            clearTimeout(timer);
            if (this.child !== child) return;
            const hadUrl = !!this.url;
            this.child = null;
            this.url = null;
            this.failed = !this.stopping;
            if (this.stopping) this.message = null;
            else if (hadUrl) this.message = 'The tunnel stopped. Start it again and send friends a new link.';
            else if (!this.message) {
                const why = reasonIn(seen);
                this.message = `The tunnel stopped before it gave an address${why ? `: ${why}` : ''}`;
            }
            this.state = this.failed ? 'error' : 'stopped';
            this.emit('stop');
        });
        return this.info();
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
