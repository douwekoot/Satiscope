// Starts an installed cloudflared as a quick tunnel to the share listener and reads the address it prints.
// Nothing is downloaded. Satiscope stops only the process it started (on Stop, and when the companion closes).
import {spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';

const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

export class Tunnel extends EventEmitter {
    /**
     * @param command program to run (default cloudflared, found on the PATH)
     * @param args (port) => argument list; the default is a quick tunnel to the share port
     */
    constructor({command = null, args = null, waitMs = 30000} = {}) {
        super();
        this.command = command || 'cloudflared';
        this.args = args ?? ((port) => ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate']);
        this.waitMs = waitMs;
        this.child = null;
        this.state = 'stopped'; // stopped, starting, running, notfound, error
        this.found = null; // null = not checked yet
        this.url = null;
        this.message = null;
        this.stopping = false;
    }

    info() {
        return {state: this.state, found: this.found, url: this.url, message: this.message};
    }

    /** Is the program installed? Runs `<program> --version`, no shell. */
    detect() {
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
                const c = spawn(this.command, ['--version'], {stdio: 'ignore', windowsHide: true});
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
        if (this.child) return this.info();
        this.stopping = false;
        this.url = null;
        this.message = null;
        this.state = 'starting';
        let child;
        try {
            child = spawn(this.command, this.args(port), {stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
        } catch {
            this.state = 'notfound';
            this.found = false;
            return this.info();
        }
        this.child = child;
        let seen = '';
        const read = (chunk) => {
            if (this.url) return;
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
            this.child = null;
            this.url = null;
            this.state = this.stopping || !this.message ? 'stopped' : 'error';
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
        if (!this.child) return Promise.resolve(this.info());
        this.stopping = true;
        const c = this.child;
        return new Promise((resolve) => {
            c.once('exit', () => resolve(this.info()));
            this.#kill();
            setTimeout(() => resolve(this.info()), 3000).unref();
        });
    }
}
