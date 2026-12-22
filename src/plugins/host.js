// Plugin host: finds plugin folders, keeps one child process per enabled plugin with a core module, checks every request
// the plugin makes against its approved permissions, and collects the problems, alerts and tips plugins raise. See docs/plugins.md.
import {fork} from 'node:child_process';
import {existsSync, readFileSync, realpathSync, statSync} from 'node:fs';
import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises';
import http from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {folderChecksum, pathPermission, settingValues, validateManifest, validPermission} from './manifest.js';

const CHILD = fileURLToPath(new URL('./child.js', import.meta.url));
export const CURATED_URL = 'https://raw.githubusercontent.com/douwekoot/Satiscope/dev/plugins/curated.json';
export const PLUGIN_DEFAULTS = {checkList: false, items: {}};
const DAY = 24 * 3600 * 1000;
const MAX_ASKS = 16; // requests one plugin may have open at once
const LOG_LINES = 60; // per plugin and minute
const MAX_PROBLEMS = 5; // per plugin, so one plugin cannot bury the factory's own problems
const MAX_ANSWER = 1e6; // bytes of a web answer a plugin gets
const str = (v, max) => String(v ?? '').slice(0, max);

/** The stored `plugins` block, cleaned: only booleans, known permissions and plain option values survive. */
export function cleanPluginsBlock(raw) {
    const items = {};
    for (const [id, v] of Object.entries(raw?.items && typeof raw.items === 'object' ? raw.items : {})) {
        if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) || !v || typeof v !== 'object') continue;
        const settings = {};
        for (const [k, x] of Object.entries(v.settings && typeof v.settings === 'object' ? v.settings : {})) {
            if (/^[a-z][A-Za-z0-9]{0,30}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof x)) settings[k] = x;
        }
        items[id] = {enabled: !!v.enabled, granted: (Array.isArray(v.granted) ? v.granted : []).filter(validPermission), settings};
    }
    return {checkList: !!raw?.checkList, items};
}

/** GET a path of this companion over loopback, answered as parsed JSON. The plugin host's default way to read the API. */
export function localGet(port, p) {
    return new Promise((resolve, reject) => {
        const req = http.get({host: '127.0.0.1', port, path: p, timeout: 10000, headers: {Accept: 'application/json'}}, (res) => {
            let size = 0;
            const chunks = [];
            res.on('data', (c) => {
                size += c.length;
                if (size > 20e6) req.destroy(new Error('Answer too large'));
                else chunks.push(c);
            });
            res.on('end', () => {
                if (res.statusCode !== 200) return reject(new Error(`${p} answered ${res.statusCode}`));
                try {
                    resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
                } catch {
                    reject(new Error(`${p} did not answer JSON`));
                }
            });
        });
        req.on('timeout', () => req.destroy(new Error('Timed out')));
        req.on('error', reject);
    });
}

/** The text of a web answer, read no further than `max` bytes. */
async function readUpTo(res, max) {
    const parts = [];
    let left = max;
    for await (const chunk of res.body ?? []) {
        parts.push(chunk.subarray(0, left));
        left -= chunk.length;
        if (left <= 0) break; // leaving the loop cancels the rest
    }
    return Buffer.concat(parts).toString('utf8');
}

const fail = (status, message) => Object.assign(new Error(message), {status});

export class PluginHost {
    /**
     * dir      folder that holds the plugin folders (null = none)
     * block    the stored `plugins` settings block; persist(block) saves it
     * readApi  (path) => Promise<json>, the plugin's read-only view of this companion's API
     */
    constructor({
                    dir, block, persist = () => {
        }, log = () => {
        }, onChange = () => {
        },
                    readApi = async () => {
                        throw new Error('No API');
                    },
                    fetchFn = (...a) => globalThis.fetch(...a), curatedUrl = CURATED_URL, curatedFile = null,
                    execPath = process.execPath, now = Date.now,
                    callMs = 5000, deliverMs = 15000, loadMs = 10000, retryMs = 10 * 60000, gapMs = 5000, memoryMb = 128,
                } = {}) {
        Object.assign(this, {dir, persist, log, onChange, readApi, fetchFn, curatedUrl, curatedFile, execPath, now, callMs, deliverMs, loadMs, retryMs, gapMs, memoryMb});
        this.block = cleanPluginsBlock(block);
        this.entries = new Map();
        this.curated = {list: [], at: null, error: null};
        this.timers = [];
        this.stopped = false;
        this.epoch = 0;
        this.listReady = Promise.resolve();
    }

    // ---- folders -----------------------------------------------------------------------------------------------

    async scan() {
        this.entries.clear();
        let names = [];
        try {
            names = (await readdir(this.dir, {withFileTypes: true})).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name);
        } catch { /* no plugin folder: no plugins */
        }
        for (const name of names.sort()) {
            const dir = path.join(this.dir, name);
            const e = {id: name, dir, manifest: null, errors: [], checksum: null, proc: null, error: null, failedAt: null, exports: [], problems: null, alerts: [], tips: [], last: {}};
            try {
                const file = path.join(dir, 'plugin.json');
                if (statSync(file).size > 64 * 1024) throw new Error('plugin.json is larger than 64 KB');
                const v = validateManifest(JSON.parse((await readFile(file, 'utf8')).replace(/^﻿/, '')), name);
                e.manifest = v.manifest;
                e.errors = v.errors;
            } catch (err) {
                e.errors = [err.code === 'ENOENT' ? 'plugin.json is missing' : `plugin.json: ${err.message}`];
            }
            if (e.manifest) {
                try {
                    e.checksum = folderChecksum(dir);
                } catch { /* unreadable: stays unverified */
                }
            }
            this.entries.set(name, e);
        }
    }

    async start() {
        this.stopped = false;
        await this.scan();
        for (const e of this.entries.values()) if (this.#active(e)) this.#startProc(e);
        this.#changed();
        this.listReady = this.loadCurated(); // not awaited: a slow or missing connection must not hold up the companion
        const sweep = setInterval(() => this.#sweep(), 30000);
        const daily = setInterval(() => this.loadCurated(), DAY);
        sweep.unref?.();
        daily.unref?.();
        this.timers.push(sweep, daily);
    }

    async stop() {
        this.stopped = true;
        for (const t of this.timers) clearInterval(t);
        this.timers = [];
        for (const e of this.entries.values()) this.#stopProc(e);
    }

    // ---- state -------------------------------------------------------------------------------------------------

    #cfg(id) {
        return (Object.hasOwn(this.block.items, id) ? this.block.items[id] : null) ?? {enabled: false, granted: [], settings: {}};
    }

    #covered(e) {
        const g = this.#cfg(e.id).granted;
        return !!e.manifest && e.manifest.permissions.every((p) => g.includes(p));
    }

    #active(e) {
        return !!e.manifest && this.#cfg(e.id).enabled && this.#covered(e);
    }

    #state(e) {
        if (!e.manifest) return 'broken';
        if (!this.#cfg(e.id).enabled) return 'off';
        if (!this.#covered(e)) return 'needs-approval';
        if (e.error) return 'failed';
        if (e.manifest.core && !e.proc?.ready) return 'starting';
        return 'running';
    }

    #verified(e) {
        return !!e.checksum && this.curated.list.some((c) => c.id === e.id && c.version === e.manifest?.version && c.checksum === e.checksum);
    }

    /** What /api/plugins answers and the `plugins` event carries. */
    info() {
        const plugins = [...this.entries.values()].map((e) => {
            const m = e.manifest;
            const c = this.#cfg(e.id);
            return {
                id: e.id, name: m?.name ?? e.id, version: m?.version ?? null, description: m?.description ?? null,
                author: m?.author ?? null, license: m?.license ?? null, homepage: m?.homepage ?? null,
                state: this.#state(e), error: e.error, errors: e.errors,
                permissions: m?.permissions ?? [], granted: c.granted.filter((p) => m?.permissions.includes(p)),
                page: m?.page ? {title: m.page.title, icon: m.page.icon, file: m.page.entry.split('/').slice(1).join('/')} : null, core: !!m?.core,
                settings: (m?.settings ?? []).map((s) => ({...s, value: settingValues(m, c.settings)[s.key]})),
                badge: m && this.#verified(e) ? 'verified' : 'uncurated',
            };
        });
        return {dir: this.dir, checkList: this.block.checkList, listCheckedAt: this.curated.at, listError: this.curated.error, plugins};
    }

    #changed() {
        if (!this.stopped) this.onChange(this.info());
    }

    // ---- changing a plugin -------------------------------------------------------------------------------------

    /** Turn a plugin on or off, approve permissions, change its options. Throws an error with `status` when refused. */
    async update(id, {enabled, granted, settings} = {}) {
        const e = this.entries.get(id);
        if (!e) throw fail(404, 'No such plugin');
        if (!e.manifest) throw fail(409, 'This plugin has a problem in its plugin.json');
        const cur = this.#cfg(id);
        const next = {enabled: cur.enabled, granted: [...cur.granted], settings: {...cur.settings}};
        if (granted !== undefined) {
            if (!Array.isArray(granted) || granted.some((p) => !e.manifest.permissions.includes(p))) throw fail(400, 'Granted permissions must come from the plugin\'s own list');
            next.granted = [...new Set(granted)];
        }
        if (settings !== undefined) {
            if (!settings || typeof settings !== 'object') throw fail(400, 'Options must be an object');
            for (const [k, v] of Object.entries(settings)) {
                const def = e.manifest.settings.find((s) => s.key === k);
                if (!def || typeof v !== def.type) throw fail(400, `Option ${k} does not fit this plugin`);
                next.settings[k] = v;
            }
        }
        if (enabled !== undefined) next.enabled = !!enabled;
        if (next.enabled && !e.manifest.permissions.every((p) => next.granted.includes(p))) {
            throw fail(409, 'Approve every permission before turning the plugin on');
        }
        this.block.items[id] = next;
        const saved = this.#save(); // applied even when saving fails: a plugin turned off must stop
        this.#stopProc(e);
        e.error = null;
        if (this.#active(e)) this.#startProc(e);
        this.#changed();
        await saved;
        return this.info();
    }

    async setCheckList(on) {
        this.block.checkList = !!on;
        const saved = this.#save();
        saved.catch(() => { /* reported below, after the list */ });
        if (on) await this.loadCurated();
        else this.curated = {list: [], at: null, error: null};
        this.#changed();
        await saved;
        return this.info();
    }

    /** Start a failed plugin again now. */
    restart(id) {
        const e = this.entries.get(id);
        if (!e || !this.#active(e)) throw fail(409, 'The plugin is not on');
        this.#stopProc(e);
        e.error = null;
        this.#startProc(e);
        this.#changed();
        return this.info();
    }

    async #save() {
        try {
            await this.persist(this.block);
        } catch (err) {
            this.log(`Could not save plugin settings: ${err.message}`);
            throw fail(500, `Applied, but not saved: ${err.message}`);
        }
    }

    // ---- the curated list --------------------------------------------------------------------------------------

    /** Fetch the curated list when the user turned it on: one HTTPS request, at most once a day, nothing about the user sent. */
    async loadCurated() {
        if (!this.block.checkList) return;
        const parse = (j) => (Array.isArray(j?.plugins) ? j.plugins.filter((c) => c && typeof c.id === 'string' && typeof c.version === 'string' && typeof c.checksum === 'string') : null);
        try {
            if (this.curatedFile && existsSync(this.curatedFile)) {
                const cached = JSON.parse(readFileSync(this.curatedFile, 'utf8'));
                const list = parse(cached);
                if (list && this.now() - (cached.fetchedAt ?? 0) < DAY) {
                    this.curated = {list, at: cached.fetchedAt, error: null};
                    return;
                }
                if (list) this.curated = {list, at: cached.fetchedAt, error: null}; // stale copy until a fresh one arrives
            }
        } catch { /* unreadable cache: fetch */
        }
        try {
            const res = await this.fetchFn(this.curatedUrl, {signal: AbortSignal.timeout(10000), headers: {'user-agent': 'Satiscope'}});
            if (!res.ok) throw new Error(`answered ${res.status}`);
            const json = await res.json();
            const list = parse(json);
            if (!list) throw new Error('is not a plugin list');
            const at = this.now();
            this.curated = {list, at, error: null};
            if (this.curatedFile) {
                await mkdir(path.dirname(this.curatedFile), {recursive: true});
                await writeFile(this.curatedFile, JSON.stringify({fetchedAt: at, plugins: list}));
            }
        } catch (err) {
            this.curated = {...this.curated, error: `Could not load the curated list: ${err.message}`};
        }
        this.#changed();
    }

    // ---- plugin processes --------------------------------------------------------------------------------------

    #startProc(e) {
        const m = e.manifest;
        try {
            e.checksum = folderChecksum(e.dir); // what runs now, which may differ from what the scan saw
        } catch {
            e.checksum = null;
        }
        if (!m.core) return;
        const entry = path.join(e.dir, ...m.core.entry.split('/'));
        if (!existsSync(entry)) return this.#fail(e, `${m.core.entry} is missing`);
        const env = {ELECTRON_RUN_AS_NODE: '1'}; // nothing else: the companion's environment may hold tokens
        for (const k of ['SystemRoot', 'windir', 'TEMP', 'TMP']) if (process.env[k]) env[k] = process.env[k];
        let root;
        try {
            root = realpathSync(e.dir);
        } catch (err) {
            return this.#fail(e, `Could not start: ${err.message}`);
        }
        // Node's permission model: read only the plugin's folder, write nowhere, no other processes, threads or native code.
        // child.js closes what it leaves open (network modules).
        const execArgv = ['--permission', `--allow-fs-read=${root}${path.sep}*`, `--allow-fs-read=${CHILD}`, `--max-old-space-size=${this.memoryMb}`];
        const child = fork(CHILD, [], {cwd: tmpdir(), env, // not the plugin's folder: a running plugin must not lock it on Windows
             execPath: this.execPath, execArgv, stdio: ['ignore', 'ignore', 'pipe', 'ipc']});
        const proc = {child, ready: false, seq: 0, pending: new Map(), stderr: '', loadTimer: null, asks: 0, logs: {from: 0, n: 0}};
        e.last = {};
        e.proc = proc;
        e.exports = [];
        child.stderr?.on('data', (d) => {
            proc.stderr = (proc.stderr + d).slice(-1000);
        });
        child.on('message', (msg) => this.#onMessage(e, proc, msg));
        child.on('error', (err) => e.proc === proc && this.#fail(e, `Could not start: ${err.message}`));
        child.on('exit', (code) => {
            if (e.proc !== proc) return;
            this.#fail(e, `Stopped (exit ${code})${proc.stderr.trim() ? `: ${proc.stderr.trim().split('\n').pop().slice(0, 200)}` : ''}`);
        });
        proc.loadTimer = setTimeout(() => e.proc === proc && !proc.ready && this.#fail(e, 'Did not load within 10 s'), this.loadMs);
        proc.loadTimer.unref?.();
        child.send({t: 'init', root, entry: path.join(root, ...m.core.entry.split('/')), settings: settingValues(m, this.#cfg(e.id).settings), permissions: this.#cfg(e.id).granted});
    }

    #stopProc(e) {
        const proc = e.proc;
        e.problems = null;
        e.alerts = [];
        e.tips = [];
        if (!proc) return;
        e.proc = null;
        clearTimeout(proc.loadTimer);
        for (const p of proc.pending.values()) {
            clearTimeout(p.timer);
            p.reject(new Error('Stopped'));
        }
        proc.pending.clear();
        try {
            proc.child.kill('SIGKILL'); // a busy or stubborn plugin cannot hold it off
        } catch { /* already gone */
        }
    }

    #fail(e, message) {
        this.#stopProc(e);
        e.error = message;
        e.failedAt = this.now();
        this.log(`Plugin ${e.id}: ${message}`);
        this.#changed();
    }

    #sweep() {
        for (const e of this.entries.values()) {
            if (e.error && this.#active(e) && this.now() - e.failedAt >= this.retryMs) {
                e.error = null;
                this.#startProc(e);
                this.#changed();
            }
        }
    }

    #onMessage(e, proc, m) {
        if (e.proc !== proc || !m) return;
        if (m.t === 'ready') {
            proc.ready = true;
            clearTimeout(proc.loadTimer);
            e.exports = Array.isArray(m.exports) ? m.exports : [];
            this.#changed();
        } else if (m.t === 'fatal') this.#fail(e, str(m.error, 300));
        else if (m.t === 'log') this.#pluginLog(e, proc, m.text);
        else if (m.t === 'result') {
            const p = proc.pending.get(m.id);
            if (!p) return;
            proc.pending.delete(m.id);
            clearTimeout(p.timer);
            if (m.error) p.reject(new Error(m.error));
            else p.resolve(m.result);
        } else if (m.t === 'ask') {
            const answer = (a) => proc.child.connected && proc.child.send({t: 'answer', id: m.id, ...a}, () => { /* gone meanwhile */ });
            if (proc.asks >= MAX_ASKS) return answer({error: `More than ${MAX_ASKS} requests at once`});
            proc.asks++;
            this.#answer(e, m).then((result) => answer({result})).catch((err) => answer({error: str(err.message, 300)}))
                .finally(() => {
                    proc.asks--;
                });
        }
    }

    // A plugin's log lines, at most LOG_LINES a minute so one plugin cannot fill the companion's log.
    #pluginLog(e, proc, text) {
        const t = this.now();
        if (t - proc.logs.from >= 60000) proc.logs = {from: t, n: 0};
        proc.logs.n++;
        if (proc.logs.n <= LOG_LINES) this.log(`Plugin ${e.id}: ${str(text, 500).replace(/[\r\n]+/g, ' ')}`);
        else if (proc.logs.n === LOG_LINES + 1) this.log(`Plugin ${e.id}: more than ${LOG_LINES} log lines this minute, the rest is dropped`);
    }

    #call(e, fn, arg, ms = this.callMs) {
        const proc = e.proc;
        if (!proc?.ready) return Promise.reject(new Error('Not running'));
        return new Promise((resolve, reject) => {
            const id = ++proc.seq;
            const timer = setTimeout(() => {
                proc.pending.delete(id);
                reject(new Error(`${fn} took longer than ${Math.round(ms / 1000)} s`));
            }, ms);
            timer.unref?.();
            proc.pending.set(id, {resolve, reject, timer});
            try {
                proc.child.send({t: 'call', id, fn, arg});
            } catch (err) {
                proc.pending.delete(id);
                clearTimeout(timer);
                reject(err);
            }
        });
    }

    // ---- what a plugin may ask the core for --------------------------------------------------------------------

    async #answer(e, {op, args = {}}) {
        const granted = this.#cfg(e.id).granted;
        if (op === 'get') {
            const need = pathPermission(args.path);
            if (!need) throw new Error('That path is not available to plugins');
            if (!granted.includes(need)) throw new Error(`Needs the ${need} permission`);
            return this.readApi(args.path);
        }
        if (op === 'fetch') return this.#fetch(granted, args);
        if (op === 'read' || op === 'write') {
            if (!granted.includes('storage')) throw new Error('Needs the storage permission');
            if (typeof args.name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(args.name)) throw new Error('Use a simple file name');
            const file = path.join(e.dir, 'data', args.name);
            if (op === 'read') {
                try {
                    return await readFile(file, 'utf8');
                } catch (err) {
                    if (err.code === 'ENOENT') return null;
                    throw err;
                }
            }
            if (typeof args.text !== 'string' || args.text.length > 1e6) throw new Error('Text up to 1 MB');
            await mkdir(path.dirname(file), {recursive: true});
            await writeFile(file, args.text);
            return true;
        }
        throw new Error('Unknown request');
    }

    async #fetch(granted, {url, init = {}}) {
        let u;
        try {
            u = new URL(url);
        } catch {
            throw new Error('Not a valid URL');
        }
        if (u.protocol !== 'https:') throw new Error('Only https is allowed');
        if (u.username || u.password) throw new Error('No credentials in the URL');
        if (!granted.includes(`net:${u.hostname}`)) throw new Error(`No permission for ${u.hostname}`);
        const method = String(init?.method ?? 'GET').toUpperCase();
        if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new Error('Method not allowed');
        const headers = {};
        for (const [k, v] of Object.entries(init?.headers && typeof init.headers === 'object' ? init.headers : {})) {
            if (typeof v === 'string' && !/^(host|content-length|connection|transfer-encoding)$/i.test(k)) headers[k.toLowerCase()] = v;
        }
        if (init?.body != null && (typeof init.body !== 'string' || init.body.length > 256 * 1024)) throw new Error('Body must be text up to 256 KB');
        const res = await this.fetchFn(u.href, {
            method, headers, body: method === 'GET' ? undefined : init?.body ?? undefined,
            redirect: 'manual', signal: AbortSignal.timeout(10000),
        });
        return {status: res.status, statusText: res.statusText, headers: Object.fromEntries(res.headers), body: await readUpTo(res, MAX_ANSWER)};
    }

    // ---- problems, alerts and tips ---------------------------------------------------------------------------------------

    /** Call the rule functions of running plugins with this poll's summary. Results arrive later and are read by problems/extraAlerts/extraTips. */
    tick(summary, {paused = false} = {}) {
        if (paused) return;
        const t = this.now();
        for (const e of this.entries.values()) {
            const proc = e.proc;
            if (!proc?.ready) continue;
            const g = this.#cfg(e.id).granted;
            const arg = g.includes('read:status') ? summary : null;
            for (const [fn, perm, field, norm] of [['problems', 'problems:raise', 'problems', normProblems], ['rules', 'alerts:raise', 'alerts', normAlerts], ['tips', 'tips:raise', 'tips', normTips]]) {
                if (!e.exports.includes(fn) || !g.includes(perm) || e.last[fn]?.busy || t - (e.last[fn]?.at ?? 0) < this.gapMs) continue;
                const st = (e.last[fn] = {busy: true, at: t});
                const {epoch} = this;
                this.#call(e, fn, arg)
                    .then((res) => { // not from a process stopped meanwhile, nor about the previous world
                        if (e.proc === proc && epoch === this.epoch) e[field] = norm(e, res);
                    })
                    .catch((err) => e.proc === proc && this.#fail(e, `${fn}: ${err.message}`))
                    .finally(() => {
                        st.busy = false;
                    });
            }
        }
    }

    /** Another world: what plugins said about the previous one is dropped. */
    reset() {
        this.epoch++;
        for (const e of this.entries.values()) {
            e.problems = null;
            e.alerts = [];
            e.tips = [];
        }
    }

    /** What plugins add to the problem list. `heard`: the plugins that have answered, so a problem that is missing is really gone. */
    problems() {
        const from = [...this.entries.values()].filter((e) => e.proc?.ready && e.problems);
        return {heard: from.map((e) => e.id), problems: from.flatMap((e) => e.problems)};
    }

    extraAlerts() {
        return [...this.entries.values()].flatMap((e) => (e.proc?.ready ? e.alerts : []));
    }

    extraTips() {
        return [...this.entries.values()].flatMap((e) => (e.proc?.ready ? e.tips : []));
    }

    /** Hand an alert batch to every running plugin that asked for them. Each plugin gets them one batch at a time. */
    deliver(list) {
        if (!list?.length) return;
        const batch = list.map(({key, kind, title, body, reminder, time, test, world}) => ({key, kind, title, body, reminder: !!reminder, time, test: !!test, world}));
        for (const e of this.entries.values()) {
            if (!e.proc?.ready || !e.exports.includes('deliver') || !this.#cfg(e.id).granted.includes('alerts:deliver')) continue;
            const {proc} = e;
            proc.chain = (proc.chain ?? Promise.resolve())
                .then(() => e.proc === proc && this.#call(e, 'deliver', batch, this.deliverMs))
                .catch((err) => e.proc === proc && this.#fail(e, `deliver: ${err.message}`));
        }
    }

    // ---- pages -------------------------------------------------------------------------------------------------

    /** The absolute path of a file of an active plugin's page folder, or null (off, not approved, outside the folder, missing). */
    pageFile(id, rel) {
        const e = this.entries.get(id);
        if (!e?.manifest?.page || !this.#active(e)) return null;
        try {
            const root = realpathSync(path.join(e.dir, e.manifest.page.entry.split('/')[0]));
            const file = realpathSync(path.join(root, ...String(rel || '').split('/').filter(Boolean)));
            return (file === root || !file.startsWith(root + path.sep) || !statSync(file).isFile()) ? null : file;
        } catch {
            return null;
        }
    }

    /** The page's main file name inside its folder, for the link the app opens. */
    pageEntry(id) {
        const e = this.entries.get(id);
        return e?.manifest?.page && this.#active(e) ? e.manifest.page.entry.split('/').slice(1).join('/') : null;
    }
}

// A key for a problem, alert or tip that names none: its text with the numbers left out, so "at 96%" and "at 97%" are one problem.
const textKey = (text) => str(text, 200).replace(/\d+(?:[.,]\d+)?/g, '#');

function normProblems(e, res) {
    if (res == null) return [];
    if (!Array.isArray(res)) throw new Error('returned the wrong shape');
    const byKey = new Map();
    for (const p of res) {
        if (byKey.size >= MAX_PROBLEMS) break;
        if (!p || typeof p.title !== 'string' || !p.title.trim()) throw new Error('returned a problem without a title');
        const key = `plugin:${e.id}:${str(p.key ?? textKey(p.title), 80)}`;
        if (byKey.has(key)) continue;
        byKey.set(key, {
            key, plugin: e.id, name: e.manifest.name,
            title: str(p.title, 80), where: str(p.where, 80), loss: str(p.loss, 40), body: str(p.body, 300),
            machines: (Array.isArray(p.machines) ? p.machines : []).slice(0, 500).filter((id) => typeof id === 'string').map((id) => str(id, 200)),
        });
    }
    return [...byKey.values()];
}

function normAlerts(e, res) {
    if (res == null) return [];
    if (!Array.isArray(res)) throw new Error('returned the wrong shape');
    return res.slice(0, 20).map((a) => {
        if (!a || typeof a.title !== 'string' || !a.title.trim()) throw new Error('returned an alert without a title');
        return {
            key: `plugin:${e.id}:${str(a.key ?? textKey(a.title), 80)}`, kind: `plugin:${e.id}`,
            title: str(a.title, 120), body: str(a.body, 300), plugin: e.id,
        };
    });
}

function normTips(e, res) {
    if (res == null) return [];
    if (!Array.isArray(res)) throw new Error('returned the wrong shape');
    return res.slice(0, 10).map((t) => {
        if (!t || typeof t.text !== 'string' || !t.text.trim()) throw new Error('returned a tip without text');
        const sev = Number(t.severity);
        return {topic: `plugin:${e.id}:${str(t.topic ?? textKey(t.text), 80)}`, text: str(t.text, 200), severity: sev >= 1 && sev <= 3 ? Math.round(sev) : 1, plugin: e.id};
    });
}
