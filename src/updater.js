// Update check and install for the packaged Windows app (installed by the Inno Setup installer).
// The companion asks GitHub Releases for the newest release of `repo`, offers it, and on request downloads its
// Satiscope-Setup-<version>.exe, checks the SHA-256 from the release's Satiscope-Setup-<version>.exe.sha256 asset
// and, when the installed app is
// code-signed, that the download is validly signed by the same signer, then runs it silently (the installer keeps the tick boxes and settings from the last install, closes the running
// app and starts the new one).
// Private repo: a read-only GitHub token (fine-grained, Contents: read) is kept encrypted with Windows' own
// protection (DPAPI, current user only) in USER_DIR/update-token.dat, set through POST /api/update/token. A public
// repo needs no token. The token is never logged, never returned by the API (only `tokenSet`) and never sent
// anywhere but api.github.com and the asset download that GitHub redirects to (fetch drops it on the redirect).
// SATISCOPE_UPDATE_TOKEN in the environment overrides the stored token.
import {createHash} from 'node:crypto';
import {execFile, execFileSync, spawn} from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    readFileSync,
    writeFileSync,
    rmSync,
    createWriteStream,
    readdirSync,
    appendFileSync
} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {ROOT, USER_DIR} from './config.js';
import {signatureOf} from './cloudflared.js';

export const UPDATE_DEFAULTS = {
    enabled: true, // look for new versions now and then
    auto: false, // install a found update without asking (off: Settings and the app offer it, you approve)
    repo: 'douwekoot/Satiscope', // owner/name of the GitHub repo whose Releases hold the installers
    checkHours: 6,
    channel: null, // least steady stage to offer: 'stable', 'beta' or 'alpha'; null (never chosen) = the stage you run
};

// Least to most steady (docs/versioning.md). A channel offers its own stage and every steadier one.
const STAGES = ['alpha', 'beta', 'stable'];

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Validates a partial `updates` settings object (same shape as the other clean*Settings). Throws on bad input. */
export function cleanUpdateSettings(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('updates must be an object');
    const out = {};
    for (const k of ['enabled', 'auto']) {
        if (k in v) {
            if (typeof v[k] !== 'boolean') throw new Error(`updates.${k} must be true or false`);
            out[k] = v[k];
        }
    }
    if ('repo' in v) {
        if (typeof v.repo !== 'string' || !REPO_RE.test(v.repo)) throw new Error('updates.repo must look like owner/name');
        out.repo = v.repo;
    }
    if ('checkHours' in v) {
        const n = Number(v.checkHours);
        if (!Number.isFinite(n) || n < 1 || n > 168) throw new Error('updates.checkHours must be 1 to 168');
        out.checkHours = Math.round(n);
    }
    if ('channel' in v) {
        if (!STAGES.includes(v.channel)) throw new Error(`updates.channel must be one of ${STAGES.join(', ')}`);
        out.channel = v.channel;
    }
    return out;
}

// ---- versions ----
export function parseVersion(s) {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(String(s ?? '').trim());
    return m ? {core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : []} : null;
}

/** Semver order: negative when a < b. Null for an unparsable version. A prerelease sorts before its release. */
export function compareVersions(a, b) {
    const x = parseVersion(a);
    const y = parseVersion(b);
    if (!x || !y) return null;
    for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1;
    if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
    for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
        const p = x.pre[i];
        const q = y.pre[i];
        if (p === undefined) return -1;
        if (q === undefined) return 1;
        if (p === q) continue;
        const pn = /^\d+$/.test(p);
        const qn = /^\d+$/.test(q);
        if (pn && qn) return Number(p) < Number(q) ? -1 : 1;
        if (pn !== qn) return pn ? -1 : 1;
        return p < q ? -1 : 1;
    }
    return 0;
}

const stageOf = (v) => {
    const pre = parseVersion(v)?.pre[0];
    return pre === undefined ? 'stable' : pre === 'beta' || pre === 'rc' ? 'beta' : 'alpha';
};
/** The stage of a GitHub release. A plain version still marked pre-release on GitHub counts as a beta. */
const releaseStage = (r, version) => {
    const stage = stageOf(version);
    return stage === 'stable' && r.prerelease ? 'beta' : stage;
};

// ---- token, encrypted for the current Windows user ----
const PS = (script, input) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    {input, encoding: 'utf8', windowsHide: true, timeout: 20000}).trim();
const PROTECT = "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser'))";
const UNPROTECT = "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))";

/** Text protected for the current Windows user (also used for the dedicated server token, src/dedicated.js). */
export const dpapiProtect = (text) => PS(PROTECT, Buffer.from(text, 'utf8').toString('base64'));
export const dpapiUnprotect = (blob) => Buffer.from(PS(UNPROTECT, blob), 'base64').toString('utf8');

const psAsync = (script, input) => new Promise((resolve, reject) => {
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
        {encoding: 'utf8', windowsHide: true, timeout: 20000}, (err, out) => (err ? reject(new Error('Could not protect or read the data')) : resolve(out.trim())));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
});
/** The same, without blocking the companion (invite links, src/share.js). */
export const dpapiProtectAsync = (text) => psAsync(PROTECT, Buffer.from(text, 'utf8').toString('base64'));
export const dpapiUnprotectAsync = async (blob) => Buffer.from(await psAsync(UNPROTECT, blob), 'base64').toString('utf8');

/** Default token store: DPAPI-protected file. Methods: get() -> string|null, set(token|null), has(). */
export function dpapiTokenStore(file = USER_DIR && path.join(USER_DIR, 'update-token.dat')) {
    return {
        has: () => !!process.env.SATISCOPE_UPDATE_TOKEN || (!!file && existsSync(file)),
        get() {
            if (process.env.SATISCOPE_UPDATE_TOKEN) return process.env.SATISCOPE_UPDATE_TOKEN.trim();
            if (!file || !existsSync(file) || process.platform !== 'win32') return null;
            return Buffer.from(PS(UNPROTECT, readFileSync(file, 'utf8')), 'base64').toString('utf8');
        },
        set(token) {
            if (!file) throw new Error('No per-user folder (APPDATA is not set)');
            if (!token) {
                rmSync(file, {force: true});
                return;
            }
            if (process.platform !== 'win32') throw new Error('Storing the token needs Windows');
            mkdirSync(path.dirname(file), {recursive: true});
            writeFileSync(file, PS(PROTECT, Buffer.from(token, 'utf8').toString('base64')));
        },
    };
}

export class Updater {
    /**
     * opts: enabled, auto, repo, checkHours, channel (UPDATE_DEFAULTS)
     * deps: version (default: package.json), tokenStore, fetchFn, dir (download folder), launch(file, args), log(line),
     *       signature, exe (the installed Satiscope.exe, whose signer an update must match)
     *       packaged (false: check and download only; installing needs the installed app)
     */
    constructor(opts = {}, deps = {}) {
        this.opts = {...UPDATE_DEFAULTS, ...opts};
        this.version = deps.version ?? JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
        this.tokens = deps.tokenStore ?? dpapiTokenStore();
        this.fetchFn = deps.fetchFn ?? globalThis.fetch;
        this.dir = deps.dir ?? (USER_DIR && path.join(USER_DIR, 'updates'));
        // The setup must not inherit ELECTRON_RUN_AS_NODE (this process runs as Node): it would start Satiscope.exe as Node too.
        this.launch = deps.launch ?? ((file, args) => {
            const env = {...process.env};
            delete env.ELECTRON_RUN_AS_NODE;
            const child = spawn(file, args, {detached: true, stdio: 'ignore', env});
            child.unref();
            return child;
        });
        this.logFile = deps.logFile === undefined ? USER_DIR && path.join(USER_DIR, 'logs', 'update.log') : deps.logFile;
        this.installTimeoutMs = deps.installTimeoutMs ?? 5 * 60 * 1000;
        const out = deps.log ?? (() => {
        });
        this.log = (m) => {
            out(m);
            if (!this.logFile) return;
            try {
                mkdirSync(path.dirname(this.logFile), {recursive: true});
                appendFileSync(this.logFile, `[${new Date().toISOString()}] ${m}
`);
            } catch { /* the log is a help, not a need */
            }
        };
        // Installed app: Satiscope.exe sits two folders above the app files (resources/app).
        this.canInstall = deps.canInstall ?? (process.platform === 'win32' && existsSync(path.join(ROOT, '..', '..', 'Satiscope.exe')));
        this.exe = deps.exe ?? path.join(ROOT, '..', '..', 'Satiscope.exe');
        this.signature = deps.signature ?? (async (file) => (process.platform === 'win32' && existsSync(file)
            ? signatureOf(file) : {status: 'NotSigned', subject: ''}));
        this.state = {checkedAt: null, error: null, latest: null, busy: null};
        this.timer = null;
        this.emit = () => this.onChange();
        this.onChange = deps.onChange ?? (() => {
        });
    }

    setOnChange(fn) {
        this.onChange = fn;
    }

    /** The least steady stage offered. Without a choice (or with a wrong one in the config file): the stage you run. */
    get channel() {
        return STAGES.includes(this.opts.channel) ? this.opts.channel : stageOf(this.version);
    }

    #offers(stage) {
        return STAGES.indexOf(stage) >= STAGES.indexOf(this.channel);
    }

    setOptions(o) {
        const before = this.channel;
        this.opts = {...this.opts, ...o};
        this.#schedule();
        if (this.channel === before) return;
        // A found version that is no longer wanted goes at once, also when it is being downloaded (see install()).
        if (this.state.latest && !this.#offers(this.state.latest.stage)) this.state.latest = null;
        this.emit();
        // Only look: with `auto` on, the next regular check installs, so a click in Settings never restarts the app.
        if (this.opts.enabled) this.check({install: false}).catch(() => {
        });
    }

    /** What the API shows. No secrets: only whether a token is stored. */
    info() {
        const s = this.state;
        return {
            current: this.version,
            stage: stageOf(this.version),
            channel: this.channel,
            available: !!s.latest,
            latest: s.latest && {
                version: s.latest.version,
                notes: s.latest.notes,
                url: s.latest.page,
                size: s.latest.size,
                published: s.latest.published
            },
            checkedAt: s.checkedAt,
            error: s.error,
            busy: s.busy,
            tokenSet: this.tokens.has(),
            canInstall: this.canInstall,
        };
    }

    start() {
        this.#schedule();
        if (this.opts.enabled) setTimeout(() => this.check().catch(() => {
        }), 15000).unref?.();
    }

    stop() {
        clearInterval(this.timer);
        this.timer = null;
    }

    #schedule() {
        clearInterval(this.timer);
        this.timer = null;
        if (!this.opts.enabled) return;
        this.timer = setInterval(() => this.check().catch(() => {
        }), this.opts.checkHours * 3600 * 1000);
        this.timer.unref?.();
    }

    #headers(accept) {
        const h = {'User-Agent': 'satiscope-updater', Accept: accept, 'X-GitHub-Api-Version': '2022-11-28'};
        const t = this.tokens.get();
        if (t) h.Authorization = `Bearer ${t}`;
        return h;
    }

    /** Looks for a release newer than the running version. Resolves with info(); sets state.error instead of throwing. */
    async check({install = this.opts.auto} = {}) {
        if (this.state.busy) return this.info(); // checking, downloading or installing: leave it alone
        this.state.busy = 'checking';
        this.emit();
        try {
            const res = await this.fetchFn(`https://api.github.com/repos/${this.opts.repo}/releases?per_page=100`, {
                headers: this.#headers('application/vnd.github+json'), signal: AbortSignal.timeout(20000),
            });
            if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) {
                throw new Error('GitHub is busy. Try again in an hour.');
            }
            if (res.status === 404 || res.status === 401 || res.status === 403) {
                const hint = this.tokens.has() ? 'The stored token cannot read this repo' : 'The repo is private: add a read-only token';
                throw new Error(`GitHub answered ${res.status}. ${hint}.`);
            }
            if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
            const releases = await res.json();
            let best = null;
            for (const r of releases) {
                if (r.draft) continue;
                const version = String(r.tag_name ?? '').replace(/^v/, '');
                const exe = (r.assets ?? []).find((a) => a.name === `Satiscope-Setup-${version}.exe`);
                if (!exe || compareVersions(version, this.version) !== 1) continue;
                const stage = releaseStage(r, version);
                if (!this.#offers(stage)) continue;
                if (best && compareVersions(version, best.version) !== 1) continue;
                const sum = (r.assets ?? []).find((a) => a.name === `${exe.name}.sha256`);
                best = {
                    version,
                    stage,
                    notes: String(r.body ?? '').slice(0, 2000),
                    page: r.html_url,
                    size: exe.size,
                    published: r.published_at,
                    exe: exe.url,
                    sum: sum?.url ?? null
                };
            }
            this.state.latest = best;
            this.state.error = null;
            this.state.checkedAt = Date.now();
            if (best) this.log(`Update available: ${best.version} (running ${this.version})`);
        } catch (e) {
            this.state.error = e.name === 'TimeoutError' ? 'GitHub did not answer in time' : e.message;
            this.state.checkedAt = Date.now();
        } finally {
            this.state.busy = null;
            this.emit();
        }
        if (this.state.latest && install && this.canInstall) this.install().catch(() => {
        });
        return this.info();
    }

    async #download(url, accept) {
        const res = await this.fetchFn(url, {
            headers: this.#headers(accept),
            redirect: 'follow',
            signal: AbortSignal.timeout(10 * 60 * 1000)
        });
        if (!res.ok) throw new Error(`Download failed: GitHub answered ${res.status}`);
        return res;
    }

    /** Downloads the newest installer, checks its SHA-256, runs it silently. The app and companion are closed by the installer. */
    async install() {
        const rel = this.state.latest;
        if (!rel) throw new Error('No update found yet');
        if (!this.canInstall) throw new Error('Installing updates only works in the installed app');
        if (this.state.busy) throw new Error(`Busy: ${this.state.busy}`);
        if (!this.dir) throw new Error('No per-user folder (APPDATA is not set)');
        if (!rel.sum) throw new Error('This release has no .sha256 file next to the installer; not installing it');
        this.state.busy = 'downloading';
        this.emit();
        const file = path.join(this.dir, `Satiscope-Setup-${rel.version}.exe`);
        try {
            mkdirSync(this.dir, {recursive: true});
            for (const f of readdirSync(this.dir)) if (f !== path.basename(file)) rmSync(path.join(this.dir, f), {force: true});
            const sumRes = await this.#download(rel.sum, 'application/octet-stream');
            const want = /\b([0-9a-f]{64})\b/i.exec(await sumRes.text())?.[1]?.toLowerCase();
            if (!want) throw new Error('The .sha256 file has no SHA-256 in it');
            const res = await this.#download(rel.exe, 'application/octet-stream');
            await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
            const got = createHash('sha256').update(readFileSync(file)).digest('hex');
            if (got !== want) {
                rmSync(file, {force: true});
                throw new Error('The downloaded installer does not match its SHA-256; deleted it');
            }
            await this.#checkSigner(file);
            if (this.state.latest !== rel) {
                rmSync(file, {force: true});
                throw new Error(`Stopped: Settings no longer allows ${rel.version}`);
            }
            this.log(`Update ${rel.version} downloaded and verified; installing`);
            this.state.busy = 'installing';
            this.emit();
            // /relaunch=1: the installer starts the app again when it is done (see build/satiscope.iss).
            const setupLog = this.logFile && path.join(path.dirname(this.logFile), 'update-setup.log');
            const args = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/relaunch=1'];
            if (setupLog) args.push(`/LOG=${setupLog}`);
            const child = this.launch(file, args);
            this.log(`Started the installer${child?.pid ? ` (pid ${child.pid})` : ''}${setupLog ? `, its log: ${setupLog}` : ''}`);
            this.#watchInstall(child, setupLog);
        } catch (e) {
            this.state.busy = null;
            this.state.error = e.message;
            this.emit();
            throw e;
        }
    }

    // The .sha256 comes from the same release as the installer, so it only catches a damaged download. A signed app
    // also wants the same signer, which someone who can only edit releases cannot fake. Unsigned builds skip this.
    async #checkSigner(file) {
        const mine = await this.signature(this.exe);
        if (mine.status === 'NotSigned') return;
        const theirs = await this.signature(file);
        if (theirs.status === 'Valid' && theirs.subject === mine.subject) return;
        rmSync(file, {force: true});
        throw new Error('The downloaded installer is not signed like this app; deleted it. Get it from the releases page.');
    }

    // The installer closes this app when it works. Anything else (it could not start, it exited with an error, it exited
    // and we are still here, or it hangs) is reported instead of showing "installing" forever.
    #watchInstall(child, setupLog) {
        let settled = false;
        const fail = (msg) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            this.log(`Update failed: ${msg}`);
            this.state.busy = null;
            this.state.error = `${msg}${setupLog ? ` Details: ${setupLog}` : ''}`;
            this.emit();
        };
        const timer = setTimeout(() => fail(`The installer did not finish within ${Math.round(this.installTimeoutMs / 60000)} minutes.`), this.installTimeoutMs);
        timer.unref?.();
        child?.once?.('error', (e) => fail(`The installer could not start (${e.message}).`));
        child?.once?.('exit', (code, signal) => {
            this.log(`The installer exited (${signal ?? `code ${code}`})`);
            if (code !== 0) return fail(`The installer stopped with ${signal ?? `code ${code}`}.`);
            // Success: the installer replaces this app and restarts it, so we should be closed within seconds.
            setTimeout(() => fail('The installer finished, but this app is still the old version. Close Satiscope and open it again.'), 30000).unref?.();
        });
    }

    setToken(token) {
        const t = token == null ? null : String(token).trim();
        if (t && (t.length < 20 || t.length > 255 || /\s/.test(t))) throw new Error('That does not look like a GitHub token');
        this.tokens.set(t || null);
        this.state.error = null;
        this.emit();
    }
}

/** The next alpha after a running version: 0.1.0-alpha.1 -> 0.1.0-alpha.2. Other versions go to the next patch. Fixed, no clock. */
export function nextAlpha(v) {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-alpha\.(\d+))?$/i.exec(String(v));
    if (!m) return v;
    if (m[4] !== undefined) return `${m[1]}.${m[2]}.${m[3]}-alpha.${Number(m[4]) + 1}`;
    return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

/** --demo-update: an update that is always available, with no network, token or installer. Installing only plays the progress. */
export class DemoUpdater extends Updater {
    constructor(opts = {}, deps = {}) {
        let token = null;
        super(opts, {
            logFile: null, canInstall: true, tokenStore: {
                has: () => !!token, set: (t) => {
                    token = t;
                }
            }, ...deps
        });
        this.state.latest = {
            version: nextAlpha(this.version),
            stage: stageOf(nextAlpha(this.version)),
            page: 'https://github.com/douwekoot/Satiscope/releases',
            size: 96 * 1024 * 1024,
            published: new Date().toISOString(),
            notes: ['Demo release notes.', '- Doctor follow-ups', '- Settings in sections', '- Update button in the rail'].join('\n'),
        };
        this.stepMs = deps.stepMs ?? 3000;
        this.state.checkedAt = Date.now();
    }

    start() {
    }

    async check() {
        this.state.checkedAt = Date.now();
        this.emit();
        return this.info();
    }

    async install() {
        if (this.state.busy) throw new Error(`Busy: ${this.state.busy}`);
        const {version} = this.state.latest;
        const step = (busy, ms) => new Promise((r) => {
            this.state.busy = busy;
            this.emit();
            setTimeout(r, ms);
        });
        // Plays a successful install: progress, a short restart, then this "app" is the new version and no update is left.
        step('downloading', this.stepMs).then(() => step('installing', this.stepMs)).then(() => step('restarting', this.stepMs * 0.8)).then(() => {
            this.version = version;
            this.state.latest = null;
            this.state.busy = null;
            this.emit();
        });
    }
}
