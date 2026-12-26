// The built-in "system plugin" for Cloudflare Tunnel: downloads the official cloudflared.exe from its GitHub release
// when the user confirms, checks it, keeps it in Satiscope's data folder and removes it again. See docs/sharing.md.
// Nothing downloaded here is run during install; src/tunnel.js runs it when the user starts a tunnel.
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {mkdir, open, readFile, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';

export const RELEASE_API = 'https://api.github.com/repos/cloudflare/cloudflared/releases/latest';
export const ASSET = 'cloudflared-windows-amd64.exe'; // also runs on Windows on Arm (x64 emulation)
const DOWNLOAD_PREFIX = 'https://github.com/cloudflare/cloudflared/releases/download/';
const MAX_BYTES = 150 * 1024 * 1024;
const SIGNER = /(^|, )O="?Cloudflare, Inc\.?"?(,|$)/i;
const NAME = 'Cloudflare Tunnel';
const DESCRIPTION = 'Gives friends an address for your shared game, using Cloudflare’s cloudflared program.';

/** Authenticode status and signer of a file, as Windows sees it. */
export function signatureOf(file) {
    // The path goes in through the environment, so it is never part of the script's text.
    const script = '$s = Get-AuthenticodeSignature -LiteralPath $env:SATISCOPE_SIGNED_FILE; "$($s.Status)|$($s.SignerCertificate.Subject)"';
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const env = {...process.env, SATISCOPE_SIGNED_FILE: file};
    delete env.PSModulePath; // a PowerShell 7 module path stops Windows PowerShell loading its own modules
    return new Promise((resolve, reject) => {
        execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', script],
            {env, windowsHide: true, timeout: 30000}, (err, out) => {
                if (err) return reject(new Error('Windows could not check the signature'));
                const [status, ...subject] = String(out).trim().split('|');
                resolve({status, subject: subject.join('|')});
            });
    });
}

// A download may be redirected, but only between GitHub's own hosts.
function fromGitHub(url) {
    try {
        const u = new URL(url);
        return u.protocol === 'https:' && (u.hostname === 'github.com' || u.hostname.endsWith('.githubusercontent.com'));
    } catch {
        return false;
    }
}

export class CloudflaredInstaller {
    /**
     * @param dir folder for the program (USER_DIR/system/cloudflared), null = not available
     * @param fetchFn, signature, platform: replaced in tests
     */
    constructor({dir, fetchFn = globalThis.fetch, signature = signatureOf, platform = process.platform, log = () => {}} = {}) {
        this.dir = dir;
        this.fetchFn = fetchFn;
        this.signature = signature;
        this.supported = platform === 'win32' && !!dir;
        this.log = log;
        this.busy = null; // 'checking' | 'downloading'
        this.progress = null; // 0 to 1 while downloading
        this.latest = null;
        this.error = null;
    }

    get file() {
        return this.dir && path.join(this.dir, 'cloudflared.exe');
    }

    get #record() {
        return path.join(this.dir, 'installed.json');
    }

    #installed() {
        if (!this.supported || !existsSync(this.file)) return null;
        try {
            const r = JSON.parse(readFileSync(this.#record, 'utf8'));
            return /^[0-9a-f]{64}$/.test(r.sha256) ? r : null;
        } catch {
            return null;
        }
    }

    info() {
        const i = this.#installed();
        return {
            id: 'cloudflared',
            name: NAME,
            description: DESCRIPTION,
            supported: this.supported,
            installed: i ? {version: i.version, size: i.size} : null,
            latest: this.latest ? {version: this.latest.version, size: this.latest.size} : null,
            busy: this.busy,
            progress: this.progress,
            error: this.error,
            source: 'https://github.com/cloudflare/cloudflared',
        };
    }

    /** The installed program, only when it is still the file that was installed. */
    async verifiedPath() {
        const i = this.#installed();
        if (!i) return null;
        const got = createHash('sha256').update(await readFile(this.file)).digest('hex');
        if (got !== i.sha256) throw new Error('The installed cloudflared has changed, remove it and install it again');
        return this.file;
    }

    async #release() {
        const res = await this.fetchFn(RELEASE_API, {
            headers: {accept: 'application/vnd.github+json', 'user-agent': 'Satiscope'},
            signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
        const rel = await res.json();
        const a = (rel.assets ?? []).find((x) => x?.name === ASSET);
        const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(String(a?.digest ?? ''))?.[1]?.toLowerCase();
        const version = String(rel.tag_name ?? '');
        if (!a || !sha256 || !/^\d+\.\d+\.\d+$/.test(version) || !String(a.browser_download_url).startsWith(DOWNLOAD_PREFIX)
            || !Number.isInteger(a.size) || a.size <= 0 || a.size > MAX_BYTES) {
            throw new Error('The latest release has no program with a checksum');
        }
        return {version, size: a.size, sha256, url: a.browser_download_url};
    }

    #begin(what) {
        if (!this.supported) throw new RangeError('Installing is only possible on Windows');
        if (this.busy) throw new RangeError('Already busy');
        this.busy = what;
        this.error = null;
    }

    /** Ask GitHub what the newest version is, so the user can be shown it before anything is downloaded. */
    async check() {
        this.#begin('checking');
        try {
            this.latest = await this.#release();
        } catch (e) {
            this.error = e.message;
        } finally {
            this.busy = null;
        }
        return this.info();
    }

    /**
     * Download the version the user confirmed. Resolves once the download has started; info() follows it.
     * The returned `done` promise is for tests.
     */
    install(version) {
        if (!this.latest || version !== this.latest.version) throw new RangeError('Check for the version first');
        this.#begin('downloading');
        this.progress = 0;
        this.done = this.#download(this.latest).catch((e) => {
            this.error = e.message;
            this.log(`cloudflared install: ${e.message}`);
        }).finally(() => {
            this.busy = null;
            this.progress = null;
        });
        return this.info();
    }

    async #download({version, size, sha256, url}) {
        await mkdir(this.dir, {recursive: true});
        const tmp = path.join(this.dir, 'download.part.exe'); // Authenticode needs the .exe ending
        try {
            const res = await this.fetchFn(url, {headers: {'user-agent': 'Satiscope'}, signal: AbortSignal.timeout(15 * 60 * 1000)});
            if (!res.ok || !res.body) throw new Error(`The download failed (${res.status})`);
            if (!fromGitHub(res.url)) throw new Error('The download was redirected away from GitHub');
            const hash = createHash('sha256');
            const out = await open(tmp, 'w');
            let got = 0;
            try {
                for await (const chunk of res.body) {
                    got += chunk.length;
                    if (got > size) throw new Error('The download is larger than the release says');
                    hash.update(chunk);
                    await out.write(chunk);
                    this.progress = got / size;
                }
            } finally {
                await out.close();
            }
            if (got !== size) throw new Error('The download is incomplete');
            if (hash.digest('hex') !== sha256) throw new Error('The download does not match the release checksum');
            const sig = await this.signature(tmp);
            if (sig.status !== 'Valid' || !SIGNER.test(sig.subject)) throw new Error(`The download is not signed by Cloudflare (${sig.status})`);
            await rm(this.file, {force: true});
            await rename(tmp, this.file);
            await writeFile(this.#record, JSON.stringify({version, sha256, size}));
        } finally {
            await rm(tmp, {force: true});
        }
    }

    /** Delete only what install() wrote. */
    async remove() {
        this.#begin('removing');
        try {
            for (const f of [this.file, this.#record, path.join(this.dir, 'download.part.exe')]) await rm(f, {force: true});
        } catch {
            this.error = 'The program is in use and could not be removed';
        } finally {
            this.busy = null;
        }
        return this.info();
    }
}

// GET /api/system/cloudflared, POST .../check, .../install {version}, .../remove. Host only, never on the share port.
export async function cloudflaredRoutes(installer, tunnel, p, req, res, {allowed, body, json}) {
    if (req.method === 'GET' && p === '/api/system/cloudflared') return json(res, installer.info());
    if (req.method !== 'POST') return json(res, {error: 'Not found'}, 404);
    if (!allowed()) return json(res, {error: 'Forbidden'}, 403);
    const b = await body();
    if (!b) return;
    try {
        switch (p) {
            case '/api/system/cloudflared/check':
                return json(res, await installer.check());
            case '/api/system/cloudflared/install':
                return json(res, installer.install(b.version));
            case '/api/system/cloudflared/remove': {
                await tunnel?.stop(); // Windows cannot delete a running program
                const info = await installer.remove();
                await tunnel?.detect();
                return json(res, info);
            }
            default:
                return json(res, {error: 'Not found'}, 404);
        }
    } catch (e) {
        if (e instanceof RangeError) return json(res, {error: e.message}, 409);
        return json(res, {error: 'Something went wrong'}, 500);
    }
}

/** --demo: the same states with no network and no disk. */
export class DemoCloudflared {
    constructor() {
        this.installed = null;
        this.latest = null;
    }

    info() {
        return {
            id: 'cloudflared', name: NAME, description: DESCRIPTION, supported: true, installed: this.installed,
            latest: this.latest, busy: null, progress: null, error: null, source: 'https://github.com/cloudflare/cloudflared',
        };
    }

    async verifiedPath() {
        return null;
    }

    async check() {
        this.latest = {version: '2026.1.0', size: 55000000};
        return this.info();
    }

    install(version) {
        if (!this.latest || version !== this.latest.version) throw new RangeError('Check for the version first');
        this.installed = {...this.latest};
        return this.info();
    }

    async remove() {
        this.installed = null;
        return this.info();
    }
}
