// The dedicated server: polls its HTTPS API, keeps the history behind the Server page, copies its saves to this PC and
// carries out what you ask (save, load, upload, restart, a few server settings).
//
// Safety rules:
// - One changing operation at a time; the restart-when-empty wait and scheduled backups use the same lock.
// - Load, restart and upload-and-load need confirm: true and the player count you saw; any change refuses them.
// - Before a restart (or a load with "save first") a save is made and checked to be in the server's list.
// - Restart is Shutdown: the server has to start again by itself (Docker restart policy), which you state once.
// - A rejected token or another certificate stops all calls until you connect again.
import {readFileSync, writeFileSync, mkdirSync, renameSync, rmSync} from 'node:fs';
import {readdir} from 'node:fs/promises';
import path from 'node:path';
import {cleanAddress, cleanToken, field, normFingerprint} from './dedicated.js';
import {readSaveHeader} from './saveheader.js';
import {cleanStart} from './serverstart.js';
import {copyName, folderOf} from './servercopies.js';

export const SERVER_DEFAULTS = {
    host: null, // address of the dedicated server; null = not connected
    port: 7777,
    fingerprint: null, // SHA-256 of the certificate trusted at first connection
    live: false, // read the factory live from FRM on the server (src/serverfeed.js)
    start: null, // { kind, user, name, port } to start a stopped server over SSH (src/serverstart.js)
    autoRestart: false, // you said the server starts again by itself after Shutdown; Restart needs this
    backup: {enabled: true, intervalMin: 30, keep: 20},
    alerts: {off: true, slow: true, noAutosave: true, join: false, back: true, full: false},
};
export const AUTOSAVE_CHOICES = [300, 600, 900, 1800];
const SLOW_TICKS = 10;
const LISTS_MS = 60000; // sessions and options
const AWAY_MS = 5 * 60000; // a load or restart that takes longer is reported
const EMPTY_WAIT_MS = 24 * 3600000;
const DAY = 24 * 3600000;
const AUTOSAVE = /_autosave_\d+$/i;

export function mergeServer(v) {
    const raw = v && typeof v === 'object' ? v : {};
    return {...SERVER_DEFAULTS, ...raw, backup: {...SERVER_DEFAULTS.backup, ...raw.backup}, alerts: {...SERVER_DEFAULTS.alerts, ...raw.alerts}};
}

/** The parts of the server block the page may change. Throws on bad input. */
export function cleanServerSettings(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected an object');
    const out = {};
    const bool = (o, k, label) => {
        if (typeof o[k] !== 'boolean') throw new Error(`${label} must be true or false`);
        return o[k];
    };
    const whole = (v, lo, hi, label) => {
        const n = Number(v);
        if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${label} must be a whole number from ${lo} to ${hi}`);
        return n;
    };
    if ('autoRestart' in input) out.autoRestart = bool(input, 'autoRestart', 'autoRestart');
    if ('live' in input) out.live = bool(input, 'live', 'live');
    if ('start' in input) out.start = cleanStart(input.start);
    if (input.backup) {
        const b = {};
        if ('enabled' in input.backup) b.enabled = bool(input.backup, 'enabled', 'backup.enabled');
        if ('intervalMin' in input.backup) b.intervalMin = whole(input.backup.intervalMin, 15, 1440, 'backup.intervalMin');
        if ('keep' in input.backup) b.keep = whole(input.backup.keep, 1, 500, 'backup.keep');
        out.backup = b;
    }
    if (input.alerts) {
        out.alerts = {};
        for (const k of Object.keys(SERVER_DEFAULTS.alerts)) if (k in input.alerts) out.alerts[k] = bool(input.alerts, k, `alerts.${k}`);
    }
    return out;
}

export class OpError extends Error {
    constructor(message, status = 409) {
        super(message);
        this.status = status;
    }
}

/** What the Factory tab counts, from a save answering as FRM (src/savesource.js). */
export function factorySummary(data, storageFull) {
    const factories = data.getFactory ?? [];
    return {
        machines: factories.length,
        producing: factories.filter((m) => m.IsProducing).length,
        idle: factories.filter((m) => !m.IsProducing).length,
        generators: (data.getGenerators ?? []).length,
        fullStorage: storageFull,
        items: (data.getProdStats ?? []).map((i) => ({item: i.Name, made: i.CurrentProd, used: i.CurrentConsumed}))
            .filter((i) => i.made || i.used).sort((a, b) => Math.max(b.made, b.used) - Math.max(a.made, a.used)).slice(0, 8),
    };
}

/** "2024.09.28-04.00.32" (read as UTC; as local time when that would lie in the future) or anything Date understands. */
export function parseSaveTime(s, now = Date.now()) {
    const m = /^(\d{4})\.(\d\d)\.(\d\d)-(\d\d)\.(\d\d)\.(\d\d)$/.exec(String(s ?? ''));
    if (!m) return Date.parse(s) || 0;
    const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
    const utc = Date.UTC(y, mo - 1, d, h, mi, se);
    return utc > now + 5 * 60000 ? new Date(y, mo - 1, d, h, mi, se).getTime() : utc;
}

export function parseSessions(data, now = Date.now()) {
    const out = [];
    for (const s of field(data, 'sessions') ?? []) {
        for (const h of field(s, 'saveHeaders') ?? []) {
            const name = field(h, 'saveName');
            if (!name) continue;
            out.push({
                name, session: field(h, 'sessionName') || field(s, 'sessionName') || '',
                time: parseSaveTime(field(h, 'saveDateTime'), now),
                playSeconds: field(h, 'playDurationSeconds') ?? null,
                build: field(h, 'buildVersion') ?? null,
                modded: !!field(h, 'isModdedSave'),
            });
        }
    }
    return out.sort((a, b) => b.time - a.time);
}

export function parseState(data) {
    const s = field(data, 'serverGameState');
    if (!s) return null;
    const get = (k) => field(s, k);
    const phase = /Phase_(\d+)/i.exec(String(get('gamePhase') ?? ''));
    return {
        session: get('activeSessionName') || '', players: Number(get('numConnectedPlayers')) || 0, playerLimit: Number(get('playerLimit')) || 0,
        tier: get('techTier') ?? null, phase: phase ? Number(phase[1]) : null, running: !!get('isGameRunning'),
        paused: !!get('isGamePaused'), durationS: Number(get('totalGameDuration')) || 0,
        tickRate: Math.round((Number(get('averageTickRate')) || 0) * 10) / 10, autoLoad: get('autoLoadSessionName') || null,
    };
}

export function parseOptions(data) {
    const map = (k) => field(data, k) ?? {};
    const now = map('serverOptions');
    const pending = map('pendingServerOptions');
    const o = {...now, ...pending};
    const bool = (k) => (k in o ? String(o[k]).toLowerCase() === 'true' : null);
    return {
        autosaveSec: Number(o['FG.AutosaveInterval']) || null,
        autosaveOnLeave: bool('FG.DSAutoSaveOnDisconnect'),
        autoPause: bool('FG.DSAutoPause'),
        pending: Object.keys(pending).some((k) => pending[k] !== now[k]),
    };
}

const NO_WORLD = 'The server is on, but no world is loaded.';
const clock = (t) => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
const duration = (ms) => (ms < 3600000 ? `${Math.max(1, Math.round(ms / 60000))} min` : `${Math.floor(ms / 3600000)} h ${Math.round((ms % 3600000) / 60000)} min`);
const weekStart = (t) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getTime();
};
const manualName = (t) => `Satiscope ${copyName('x', t).slice(0, 15)}`;

export class ServerWatch {
    /**
     * deps: config (the `server` settings block), tokens (server token store), apiFor(connection), probe(address),
     * copies (DiskCopies | MemoryCopies), persist(block), stateFile, parseFactory(file, time) -> { save, factory },
     * factoryOf(entry) (instead of download + parse), localWorlds() -> [{ name, time, file, playSeconds }],
     * emit(info), alert(list), muted() -> bool, openFolder(dir), now(), pollMs, retryMs
     */
    constructor(deps) {
        this.d = deps;
        this.now = deps.now ?? Date.now;
        this.pollMs = deps.pollMs ?? 10000;
        this.retryMs = deps.retryMs ?? 1000;
        this.config = mergeServer(deps.config);
        this.timer = null;
        this.#reset();
        this.#load();
    }

    #reset() {
        this.api = null;
        this.problem = null; // why the stored connection cannot be used
        this.tokenInvalid = false;
        this.certChanged = false;
        this.state = null;
        this.sessions = [];
        this.options = null;
        this.listsAt = 0;
        this.frm = null;
        this.frmAt = 0;
        this.lastAnswer = null;
        this.updatedAt = null;
        this.failures = 0;
        this.op = null; // { kind, since }
        this.away = null; // { kind: 'load' | 'restart', since, gap }
        this.waiting = null; // restart when everyone has left: { since, until, empty }
        this.notice = null;
        this.backup = {at: null, error: null};
        this.slowSince = null;
        this.offSince = null;
        this.playingSince = null;
        this.fired = new Set();
        this.samples = []; // per minute: [minute ms, 'ok' | 'slow' | 'off', tick rate, players]
        this.activity = []; // newest first: [time, text]
        this.weeks = {};
        this.factory = {status: 'none'};
        this.factorySave = null;
        this.mods = null; // { key, list } from the header of the newest save read
        this.factoryJob = null;
        this.copyCache = [];
    }

    get id() {
        return this.config.host ? `${this.config.host}:${this.config.port}` : null;
    }

    // --- stored history ---
    #load() {
        const f = this.d.stateFile;
        if (!f || !this.id) return;
        try {
            const v = JSON.parse(readFileSync(f, 'utf8'));
            if (v.server !== this.id) return;
            this.samples = v.samples ?? [];
            this.activity = v.activity ?? [];
            this.weeks = v.weeks ?? {};
            this.backup.at = v.backupAt ?? null;
            this.lastAnswer = v.lastAnswer ?? null;
        } catch { /* none yet */
        }
    }

    store() {
        const f = this.d.stateFile;
        if (!f || !this.id) return;
        try {
            mkdirSync(path.dirname(f), {recursive: true});
            writeFileSync(`${f}.tmp`, JSON.stringify({server: this.id, samples: this.samples, activity: this.activity, weeks: this.weeks, backupAt: this.backup.at, lastAnswer: this.lastAnswer}));
            renameSync(`${f}.tmp`, f);
            this.storedAt = this.now();
        } catch { /* history is not worth stopping for */
        }
    }

    log(text) {
        this.activity.unshift([this.now(), text]);
        this.activity.length = Math.min(this.activity.length, 200);
    }

    // --- connection ---
    #connectStored() {
        if (this.api || !this.config.host) return;
        try {
            const c = this.d.tokens.get();
            if (!c || c.host !== this.config.host || c.port !== this.config.port || normFingerprint(c.fingerprint) !== normFingerprint(this.config.fingerprint)) {
                this.problem = 'No token is stored for this server. Connect again.';
                return;
            }
            this.api = this.d.apiFor(c);
            this.problem = null;
        } catch (e) {
            this.problem = e.message;
        }
    }

    start() {
        const loop = async () => {
            await this.tick().catch(() => {
            });
            if (this.timer !== false) {
                this.timer = setTimeout(loop, this.pollMs);
                this.timer.unref?.();
            }
        };
        this.timer = setTimeout(loop, 0);
        this.timer.unref?.();
    }

    stop() {
        clearTimeout(this.timer);
        this.timer = false;
        this.store();
    }

    async probe(input) {
        const address = cleanAddress(input);
        return {...address, fingerprint: await this.d.probe(address)};
    }

    async connect(input) {
        const address = cleanAddress(input);
        const token = cleanToken(input.token);
        const fingerprint = normFingerprint(input.fingerprint);
        if (fingerprint.length !== 64) throw new OpError('Trust the server certificate first', 400);
        const conn = {...address, fingerprint, token};
        const api = this.d.apiFor(conn);
        await api.call('QueryServerState');
        await api.call('EnumerateSessions'); // needs an admin token: better to hear it now than at the first save
        this.d.tokens.set(conn);
        const same = this.id === `${address.host}:${address.port}`;
        const keep = same ? {samples: this.samples, activity: this.activity, weeks: this.weeks} : null;
        // What you allowed for one server is not carried over to another.
        this.config = {...this.config, ...address, fingerprint, autoRestart: same && this.config.autoRestart, live: same && this.config.live, start: same ? this.config.start : null};
        this.#reset();
        if (keep) Object.assign(this, keep);
        else this.#load();
        this.api = api;
        this.d.persist(this.config);
        this.log('Connected');
        await this.tick();
    }

    remove() {
        this.d.tokens.set(null);
        if (this.d.stateFile) rmSync(this.d.stateFile, {force: true});
        this.config = {...this.config, host: null, fingerprint: null, autoRestart: false};
        this.#reset();
        this.d.persist(this.config);
        this.#emit();
    }

    settings(input) {
        const c = cleanServerSettings(input);
        this.config = {...this.config, ...c, backup: {...this.config.backup, ...c.backup}, alerts: {...this.config.alerts, ...c.alerts}};
        if (!this.config.autoRestart) this.waiting = null;
        this.d.persist(this.config);
        this.#emit();
    }

    // --- polling ---
    tick() {
        return (this.ticking ??= this.#tick().finally(() => (this.ticking = null)));
    }

    async #tick() {
        this.#connectStored();
        if (!this.api || this.tokenInvalid || this.certChanged) return this.#emit();
        const api = this.api;
        const before = this.state;
        try {
            const state = parseState(await api.call('QueryServerState'));
            if (!state) throw Object.assign(new Error('The answer is not from a Satisfactory server'), {code: 'bad_answer'});
            if (api !== this.api) return undefined;
            const t = this.now();
            this.state = state;
            this.updatedAt = this.lastAnswer = t;
            if (this.offSince) this.log(`Not reachable for ${duration(t - this.offSince)}`);
            this.offSince = null;
            this.failures = 0;
            this.#arrived(state, t);
            this.#players(before, state, t);
            if (t - this.listsAt >= LISTS_MS) await this.#lists();
            const fed = await this.#feed(state);
            if (api !== this.api) return undefined;
            if (fed) {
                this.frm = true;
                this.frmAt = this.now();
            } else if (this.d.probeFrm && !this.away && (this.frm === null || t - this.frmAt >= LISTS_MS)) {
                const ok = await this.d.probeFrm(this.config.host).catch(() => false);
                if (api !== this.api) return undefined;
                this.frm = !!ok;
                this.frmAt = this.now();
            }
        } catch (e) {
            if (api !== this.api) return undefined;
            this.#failed(e);
        }
        this.#sample();
        this.#alerts();
        await this.#emptyRestart();
        await this.#scheduledBackup();
        if (this.now() - (this.storedAt ?? 0) > 300000) this.store();
        return this.#emit();
    }

    #failed(e) {
        if (e.code === 'unauthorized') {
            this.tokenInvalid = true;
            this.waiting = null;
            this.log('The server rejected the token');
        } else if (e.code === 'cert_changed') {
            this.certChanged = true;
            this.waiting = null;
            this.log('The server showed another certificate');
        } else {
            this.failures++;
            if (this.waiting) this.waiting.empty = 0;
            if (this.away) this.away.gap = true;
            else if (this.failures >= 2) this.offSince ??= this.lastAnswer ?? this.now();
        }
        const a = this.away;
        if (a && this.now() - a.since > AWAY_MS) {
            this.notice = a.kind === 'restart' ? `The server has not come back since the restart at ${clock(a.since)}.`
                : a.kind === 'start' ? `The server has not answered since it was started at ${clock(a.since)}.` : `The server has not answered since the load at ${clock(a.since)}.`;
            this.log(this.notice.replace(/\.$/, ''));
            this.away = null;
            this.offSince = a.since;
        }
    }

    // It answers again after a load or restart (right after the request it may still answer as before).
    #arrived(state, t) {
        this.notice = state.running ? null : this.notice && NO_WORLD;
        const a = this.away;
        if (!a) return;
        const waited = t - a.since;
        if (!(a.gap || waited >= (a.kind === 'load' ? 20000 : 60000))) return;
        if (!state.running) {
            if (waited <= AWAY_MS) return; // it may still be loading its world
            this.notice = NO_WORLD;
            this.log(NO_WORLD.replace(/\.$/, ''));
            this.away = null;
            this.listsAt = 0;
            return;
        }
        this.log(a.kind === 'restart' ? 'Server restarted' : a.kind === 'start' ? 'Server started' : `Loaded ${a.save}`);
        this.away = null;
        this.listsAt = 0;
    }

    #players(before, state, t) {
        if (state.players > 0 && !state.paused) this.playingSince ??= t;
        else this.playingSince = null;
        if (!before || before.players === state.players) return;
        if (state.players === 0) this.log(state.paused ? 'Everyone left, world paused' : 'Everyone left');
        else this.log(`${state.players > before.players ? 'A player joined' : 'A player left'}, ${state.players} connected`);
        if (state.players > before.players && this.config.alerts.join) this.#raise('join', 'A player joined the server', `${state.players} of ${state.playerLimit} connected.`);
    }

    async #lists() {
        const last = this.lastAutosave();
        const [sessions, options] = [await this.api.call('EnumerateSessions'), await this.api.call('GetServerOptions')];
        this.sessions = parseSessions(sessions, this.now());
        this.options = parseOptions(options);
        this.listsAt = this.now();
        const next = this.lastAutosave();
        if (last && next && next > last) this.activity.unshift([next, 'Autosave']);
    }

    current() {
        return this.sessions.filter((s) => s.session === this.state?.session);
    }

    lastAutosave() {
        return this.current().find((s) => AUTOSAVE.test(s.name))?.time ?? null;
    }

    reach() {
        if (!this.config.host) return 'none';
        if (this.problem || this.tokenInvalid || this.certChanged) return 'blocked';
        if (this.away) return this.away.kind === 'load' ? 'loading' : this.away.kind === 'start' ? 'starting' : 'restarting';
        if (this.failures >= 2 || (this.failures && !this.state)) return 'off';
        if (!this.state) return 'checking';
        return this.state.running && !this.state.paused && this.state.tickRate <= SLOW_TICKS ? 'slow' : 'ok';
    }

    #sample() {
        const r = this.reach();
        if (r === 'blocked' || r === 'checking' || r === 'none') return;
        const t = this.now();
        if (r === 'slow') this.slowSince ??= t;
        else {
            if (this.slowSince && t - this.slowSince >= 60000) this.log(`Running slow for ${duration(t - this.slowSince)}`);
            this.slowSince = null;
        }
        const minute = Math.floor(t / 60000) * 60000;
        const kind = r === 'ok' || r === 'slow' ? r : 'off';
        const rate = kind === 'off' ? null : this.state.tickRate;
        const players = kind === 'off' ? null : this.state.players;
        let last = this.samples.at(-1);
        if (!last || last[0] !== minute) {
            if (last) this.#week(last);
            this.samples.push(last = [minute, kind, rate, players]);
            while (this.samples[0][0] < t - 7 * DAY) this.samples.shift();
        } else {
            const worse = ['ok', 'slow', 'off'];
            if (worse.indexOf(kind) > worse.indexOf(last[1])) last[1] = kind;
            if (rate !== null) last[2] = rate;
            if (players !== null) last[3] = Math.max(players, last[3] ?? 0);
        }
    }

    #weekOf(t) {
        const w = (this.weeks[weekStart(t)] ??= {tickSum: 0, tickN: 0, slowMin: 0, bytes: null, machines: null});
        const keys = Object.keys(this.weeks).map(Number).sort((a, b) => b - a);
        for (const k of keys.slice(8)) delete this.weeks[k];
        return w;
    }

    #week([t, kind, rate]) {
        const w = this.#weekOf(t);
        if (rate !== null) {
            w.tickSum += rate;
            w.tickN++;
        }
        if (kind === 'slow') w.slowMin++;
    }

    /** Graph points for a range (3h | 24h | 7d), the last 24 hours as 72 availability segments, and the weekly table. */
    history(range = '24h') {
        const span = {'3h': 3 * 3600000, '24h': DAY, '7d': 7 * DAY}[range] ?? DAY;
        const t = this.now();
        const buckets = (from, ms, n) => {
            const out = Array.from({length: n}, () => []);
            for (const s of this.samples) {
                const i = Math.floor((s[0] - from) / ms);
                if (i >= 0 && i < n) out[i].push(s);
            }
            return out;
        };
        const mean = (a) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
        const n = 96;
        const from = t - span;
        const points = buckets(from, span / n, n).map((b, i) => {
            const rates = b.map((s) => s[2]).filter((v) => v !== null);
            const players = b.map((s) => s[3]).filter((v) => v !== null);
            return {t: Math.round(from + (i + 0.5) * (span / n)), tick: mean(rates), players: players.length ? Math.max(...players) : null};
        });
        const day = this.samples.filter((s) => s[0] >= t - DAY);
        const segments = buckets(t - DAY, DAY / 72, 72).map((b) => (b.some((s) => s[1] === 'off') ? 'off' : b.some((s) => s[1] === 'slow') ? 'slow' : b.length ? 'ok' : null));
        const minutes = {ok: 0, slow: 0, off: 0};
        for (const s of day) minutes[s[1]]++;
        const weeks = Object.keys(this.weeks).map(Number).sort((a, b) => b - a).map((k) => {
            const w = this.weeks[k];
            return {start: k, bytes: w.bytes, machines: w.machines, tick: w.tickN ? Math.round((w.tickSum / w.tickN) * 10) / 10 : null, slowMin: w.slowMin};
        });
        return {range, from, to: t, slowAt: SLOW_TICKS, points, segments, minutes, weeks};
    }

    /** How much of the last 24 hours and 7 days the server answered, and the outages in them. Samples are one per minute. */
    uptime() {
        const t = this.now();
        const over = (span) => {
            const rows = this.samples.filter((x) => x[0] >= t - span);
            if (!rows.length) return {percent: null, minutes: 0, outages: 0, longestMin: 0};
            let outages = 0;
            let run = 0;
            let longest = 0;
            let off = 0;
            for (const x of rows) {
                if (x[1] === 'off') {
                    if (!run) outages++;
                    run++;
                    off++;
                    longest = Math.max(longest, run);
                } else run = 0;
            }
            return {percent: Math.round(((rows.length - off) / rows.length) * 1000) / 10, minutes: rows.length, outages, longestMin: longest};
        };
        const lastOff = [...this.samples].reverse().find((x) => x[1] === 'off');
        return {day: over(DAY), week: over(7 * DAY), lastOffAt: lastOff ? lastOff[0] : null};
    }

    /** The API gives no player names, only the count: this is the count now and how busy the server has been. */
    playersInfo() {
        const t = this.now();
        const over = (span) => {
            const counts = this.samples.filter((x) => x[0] >= t - span && x[3] !== null).map((x) => x[3]);
            return {peak: counts.length ? Math.max(...counts) : null, busyMin: counts.filter((n) => n > 0).length};
        };
        return {now: this.state?.players ?? null, limit: this.state?.playerLimit ?? null, day: over(DAY), week: over(7 * DAY)};
    }

    // --- alerts ---
    #raise(kind, title, body) {
        if (this.d.muted?.()) return false;
        this.d.alert?.([{server: true, key: `server-${kind}`, kind: `server${kind[0].toUpperCase()}${kind.slice(1)}`, time: this.now(), title, body}]);
        return true;
    }

    #alerts() {
        const t = this.now();
        const o = this.config.alerts;
        const once = (key, on, raise) => {
            if (!on) this.fired.delete(key);
            else if (!this.fired.has(key) && raise()) this.fired.add(key);
        };
        const r = this.reach();
        // Not while it is starting, restarting or blocked: that is not back yet.
        if (this.fired.has('off') && (r === 'ok' || r === 'slow') && o.back) this.#raise('back', 'Server is back', 'The server answers again.');
        const still = this.fired.has('off') && r !== 'ok' && r !== 'slow';
        once('off', o.off && (still || (r === 'off' && this.failures >= 3)), () => this.#raise('off', 'Server not reachable', 'Check that the server box is on and the Satisfactory container is running.'));
        once('slow', o.slow && this.slowSince !== null && t - this.slowSince >= 60000, () => this.#raise('slow', 'Server running slow', `${this.state.tickRate} ticks per second.`));
        const full = r !== 'off' && !!this.state && this.state.playerLimit > 0 && this.state.players >= this.state.playerLimit;
        once('full', o.full && full, () => this.#raise('full', 'Server is full', `${this.state.players} of ${this.state.playerLimit} players connected.`));
        const every = (this.options?.autosaveSec ?? 0) * 1000;
        const last = this.lastAutosave();
        const late = r === 'ok' && every > 0 && last && this.playingSince && t - Math.max(last, this.playingSince) > 2 * every + 120000;
        once('noAutosave', o.noAutosave && !!late, () => this.#raise('noAutosave', 'No autosave on the server', `The last one was at ${clock(last)}.`));
    }

    // --- operations ---
    #usable() {
        if (!this.api) throw new OpError(this.problem ?? 'Not connected to a server');
        if (this.tokenInvalid) throw new OpError('The server rejected the token. Connect again.');
        if (this.certChanged) throw new OpError('The server shows another certificate. Connect again.');
    }

    async #lock(kind, fn) {
        this.#usable();
        if (this.op) throw new OpError('Another server action is still running');
        if (this.away) throw new OpError(this.away.kind === 'load' ? 'The server is still loading' : 'The server is still restarting');
        this.op = {kind, since: this.now()};
        this.#emit();
        try {
            return await fn(this.api);
        } catch (e) {
            if (e.code === 'unauthorized' || e.code === 'cert_changed') this.#failed(e);
            throw e;
        } finally {
            this.op = null;
            this.#emit();
        }
    }

    // The player count right now must be the one the confirmation showed: someone who joined since has not been counted.
    async #confirmed(api, {confirm, players}) {
        if (confirm !== true) throw new OpError('This needs to be confirmed', 400);
        const state = parseState(await api.call('QueryServerState'));
        if (!state || state.players !== players) {
            if (state) this.state = state;
            throw new OpError(`The number of players changed to ${state?.players ?? 'unknown'}. Check and confirm again.`);
        }
    }

    async #listed(api, name) {
        for (let i = 0; ; i++) {
            this.sessions = parseSessions(await api.call('EnumerateSessions'), this.now());
            this.listsAt = this.now();
            const found = this.sessions.find((s) => s.name === name);
            if (found) return found;
            if (i >= 4) throw new OpError(`The server does not list the save ${name}, so nothing else was done`, 502);
            await new Promise((r) => setTimeout(r, this.retryMs));
        }
    }

    async #saveWorld(api) {
        const name = manualName(this.now());
        await api.call('SaveGame', {saveName: name}, {timeoutMs: 60000});
        await this.#listed(api, name);
        this.log(`Saved ${name}`);
        return name;
    }

    save() {
        return this.#lock('save', async (api) => ({name: await this.#saveWorld(api)}));
    }

    #serverSave(key) {
        const s = this.sessions.find((x) => `s:${x.session}|${x.name}` === key);
        if (!s) throw new OpError('That save is not on the server', 404);
        return s;
    }

    async #loadSave(api, save, {saveFirst, players}) {
        // Without a loaded world there is nothing to save, and loading one is the way out.
        if (saveFirst !== false && parseState(await api.call('QueryServerState'))?.running !== false) {
            await this.#saveWorld(api);
            await this.#confirmed(api, {confirm: true, players});
        }
        await api.call('LoadGame', {saveName: save.name, enableAdvancedGameSettings: false}, {timeoutMs: 30000});
        this.away = {kind: 'load', since: this.now(), save: save.name, gap: false};
        this.notice = null;
        this.waiting = null;
        this.log(`Loading ${save.name}`);
    }

    load({key, saveFirst, players, confirm} = {}) {
        return this.#lock('load', async (api) => {
            const save = this.#serverSave(key);
            await this.#confirmed(api, {confirm, players});
            await this.#loadSave(api, save, {saveFirst, players});
            return {name: save.name};
        });
    }

    /** Put a save from this PC on the server: { world } (newest local save) or { copy } (a backup). `load` loads it after. */
    upload({world, copy, load, saveFirst, players, confirm} = {}) {
        return this.#lock('upload', async (api) => {
            let file, base;
            if (copy) {
                const c = (await this.d.copies.list()).find((x) => x.id === copy);
                if (c) [file, base] = [await this.d.copies.fileOf(copy), c.name];
            } else {
                const w = (await this.d.localWorlds()).find((x) => x.name === world);
                if (w) [file, base] = [w.file, path.basename(w.file, '.sav')];
            }
            if (!file) throw new OpError('That save is not on this PC', 404);
            if (load) await this.#confirmed(api, {confirm, players});
            this.sessions = parseSessions(await api.call('EnumerateSessions'), this.now());
            const taken = new Set(this.sessions.map((s) => s.name.toLowerCase()));
            let name = base;
            for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} (${i})`;
            await api.upload(name, file);
            const uploaded = await this.#listed(api, name);
            this.log(`Uploaded ${name}`);
            if (load) await this.#loadSave(api, uploaded, {saveFirst, players});
            return {name};
        });
    }

    restart({when, players, confirm} = {}) {
        if (!this.config.autoRestart) throw new OpError('Confirm first that the server starts again by itself');
        if (confirm !== true) throw new OpError('This needs to be confirmed', 400);
        if (when === 'empty') {
            this.#usable();
            const t = this.now();
            this.waiting = {since: t, until: t + EMPTY_WAIT_MS, empty: 0};
            this.log('Restart planned for when everyone has left');
            this.#emit();
            return Promise.resolve({waiting: true});
        }
        if (when !== 'now') throw new OpError('when must be now or empty', 400);
        return this.#lock('restart', async (api) => {
            await this.#confirmed(api, {confirm, players});
            await this.#shutdown(api, players);
            return {restarting: true};
        });
    }

    async #shutdown(api, players, stillWanted = () => true) {
        await this.#saveWorld(api);
        await this.#confirmed(api, {confirm: true, players});
        if (!stillWanted()) throw new OpError('The restart was cancelled');
        await api.call('Shutdown');
        this.away = {kind: 'restart', since: this.now(), gap: false};
        this.waiting = null;
        this.log('Restarting the server');
    }

    cancelRestart() {
        if (this.waiting) this.log('Planned restart cancelled');
        this.waiting = null;
        this.#emit();
    }

    // Two polls in a row without players, and still none after the save.
    async #emptyRestart() {
        const w = this.waiting;
        if (!w) return;
        if (this.now() > w.until) {
            this.waiting = null;
            this.log('Planned restart dropped: someone was connected for 24 hours');
            return;
        }
        if (this.failures || !this.state) return;
        w.empty = this.state.players === 0 ? w.empty + 1 : 0;
        if (w.empty < 2 || this.op || this.away) return;
        await this.#lock('restart', (api) => this.#shutdown(api, 0, () => this.waiting === w)).catch((e) => {
            w.empty = 0;
            if (this.waiting === w) this.log(`Restart put off: ${e.message}`);
        });
    }

    autoload({key} = {}) {
        return this.#lock('settings', async (api) => {
            const {session} = this.#serverSave(key);
            await api.call('SetAutoLoadSessionName', {sessionName: session});
            if (this.state) this.state.autoLoad = session;
            this.log(`${session} loads when the server starts`);
            return {session};
        });
    }

    applyOptions(input = {}) {
        const updated = {};
        if ('autosaveSec' in input) {
            if (!AUTOSAVE_CHOICES.includes(input.autosaveSec)) throw new OpError('Unknown autosave interval', 400);
            updated['FG.AutosaveInterval'] = `${input.autosaveSec}.0`;
        }
        for (const [k, key] of [['autosaveOnLeave', 'FG.DSAutoSaveOnDisconnect'], ['autoPause', 'FG.DSAutoPause']]) {
            if (!(k in input)) continue;
            if (typeof input[k] !== 'boolean') throw new OpError(`${k} must be true or false`, 400);
            updated[key] = input[k] ? 'True' : 'False';
        }
        if (!Object.keys(updated).length) return Promise.resolve({});
        return this.#lock('settings', async (api) => {
            await api.call('ApplyServerOptions', {updatedServerOptions: updated});
            this.options = parseOptions(await api.call('GetServerOptions'));
            this.log('Server settings changed');
            return {options: this.options};
        });
    }

    // --- admin ---
    rename({name} = {}) {
        const n = typeof name === 'string' ? name.trim() : '';
        if (!n || n.length > 64 || /[\u0000-\u001f]/.test(n)) throw new OpError('The server name must be 1 to 64 characters', 400);
        return this.#lock('rename', async (api) => {
            await api.call('RenameServer', {ServerName: n});
            this.log(`Server renamed to ${n}`);
            return {name: n};
        });
    }

    async advanced() {
        this.#usable();
        const data = await this.api.call('GetAdvancedGameSettings');
        return {enabled: !!field(data, 'creativeModeEnabled'), settings: {...(field(data, 'advancedGameSettings') ?? {})}};
    }

    /** Advanced Game Settings (the game's own creative options). Turning them on disables achievements in that save. */
    applyAdvanced({settings, enable, confirm} = {}) {
        if (confirm !== true) throw new OpError('This needs to be confirmed', 400);
        if (!settings || typeof settings !== 'object' || Array.isArray(settings) || !Object.keys(settings).length) throw new OpError('No settings given', 400);
        const applied = {};
        for (const [k, v] of Object.entries(settings)) {
            if (!/^FG\.[A-Za-z0-9_.]{1,80}$/.test(k)) throw new OpError(`Unknown setting ${k}`, 400);
            if (!['string', 'number', 'boolean'].includes(typeof v)) throw new OpError(`${k} must be text, a number or true or false`, 400);
            applied[k] = typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v);
        }
        return this.#lock('advanced', async (api) => {
            const now = await this.advanced();
            if (!now.enabled && enable !== true) throw new OpError('Advanced Game Settings are off for this world. Turning them on disables achievements, so confirm that first.');
            await api.call('ApplyAdvancedGameSettings', {AppliedAdvancedGameSettings: applied});
            this.log(`Advanced game settings changed (${Object.keys(applied).length})`);
            return {applied: Object.keys(applied).length};
        });
    }

    /** Deletes one save on the server, after a copy of it is on this PC. Never the newest save of the loaded world. */
    deleteSave({key, time, confirm} = {}) {
        if (confirm !== true) throw new OpError('This needs to be confirmed', 400);
        return this.#lock('delete', async (api) => {
            // The server reuses autosave names: the save there now must be the one you saw.
            const seen = time ?? this.#serverSave(key).time;
            this.sessions = parseSessions(await api.call('EnumerateSessions'), this.now());
            const save = this.#serverSave(key);
            if (save.time !== seen) throw new OpError('The server has overwritten that save since. Check and confirm again.');
            if (this.newest()?.name === save.name && save.session === this.state?.session) throw new OpError('That is the newest save of the loaded world. Save again first or delete an older one.');
            await this.#copy(api, save, {keep: true});
            // Looked up after rotation: only a copy that is still there allows the delete.
            const have = (await this.d.copies.list()).some((c) => c.id === `${folderOf(save.session)}/${copyName(save.name, save.time)}`);
            if (!have) throw new OpError('The save could not be copied to this PC, so nothing was deleted', 502);
            await api.call('DeleteSaveFile', {SaveName: save.name});
            this.sessions = parseSessions(await api.call('EnumerateSessions'), this.now());
            this.log(`Deleted ${save.name} on the server (copy kept on this PC)`);
            return {name: save.name};
        });
    }

    // FRM on the server is only asked while you look at the server's world.
    async #feed(state) {
        const feed = this.d.feed;
        if (!feed || !this.config.live || this.away || !state.running || !this.d.viewed?.(state.session)) return false;
        const got = await feed.poll(this.config.host).catch(() => false);
        if (got) await this.d.fed?.(state.session)?.catch?.(() => {
        });
        return got;
    }

    /** Start the stopped server over SSH (src/serverstart.js). Only when it really does not answer. */
    async startServer({confirm} = {}) {
        if (confirm !== true) throw new OpError('This needs to be confirmed', 400);
        if (!this.api || this.tokenInvalid || this.certChanged) this.#usable();
        if (!this.config.start) throw new OpError('Set up starting the server in the settings first');
        if (this.op || this.away) throw new OpError('Another server action is still running');
        if (this.reach() === 'ok' || this.reach() === 'slow') throw new OpError('The server is already running');
        this.op = {kind: 'start', since: this.now()};
        this.#emit();
        try {
            try {
                await this.api.call('QueryServerState');
                throw new OpError('The server is already running');
            } catch (e) {
                if (e instanceof OpError || e.code === 'unauthorized' || e.code === 'cert_changed') throw e;
            }
            await this.d.runStart(this.config.host, this.config.start);
            this.waiting = null;
            this.offSince = null;
            this.away = {kind: 'start', since: this.now(), gap: true};
            this.log('Starting the server');
        } finally {
            this.op = null;
            this.#emit();
        }
    }

    // --- backups ---
    async #copy(api, save, {keep = false} = {}) {
        const made = await this.d.copies.add(save, (file) => api.download(save.name, file));
        if (keep) await this.d.copies.mark(save); // before the rotation, which would take an old save's copy first
        if (made) {
            await this.d.copies.rotate(save.session, this.config.backup.keep);
            const c = (await this.d.copies.list()).find((x) => x.session === save.session);
            if (c) this.#weekOf(this.now()).bytes = c.size;
        }
        return made;
    }

    keep({key} = {}) {
        return this.#lock('backup', async (api) => ({made: await this.#copy(api, this.#serverSave(key), {keep: true})}));
    }

    backupNow() {
        return this.#lock('backup', async (api) => {
            await this.#lists();
            const save = this.current()[0];
            if (!save) throw new OpError('The server has no save for this world yet');
            const made = await this.#copy(api, save);
            this.backup = {at: this.now(), error: null};
            if (made) this.log('Backed up to this PC');
            return {made, name: save.name};
        });
    }

    nextBackup() {
        const b = this.config.backup;
        return b.enabled ? (this.backup.at ?? 0) + b.intervalMin * 60000 : null;
    }

    // Skipped, not queued, while something else runs or the server is away.
    async #scheduledBackup() {
        const next = this.nextBackup();
        const r = this.reach();
        if (next === null || this.now() < next || (r !== 'ok' && r !== 'slow') || this.op || !this.current().length) return;
        try {
            await this.backupNow();
        } catch (e) {
            this.backup = {at: this.now(), error: e.message};
            this.log(`Backup to this PC failed: ${e.message}`);
        }
    }

    async openFolder() {
        if (!this.d.copies.folder || !this.d.openFolder) throw new OpError('There is no folder to open');
        await this.d.openFolder(this.d.copies.folder);
        return {opened: true};
    }

    async installFrm() {
        if (!this.d.installFrm) throw new OpError('Satisfactory Mod Manager cannot be opened here');
        return this.d.installFrm();
    }

    // --- the server world's factory, from its newest save ---
    newest() {
        return this.current()[0] ?? this.sessions[0] ?? null;
    }

    /** Download and read the newest server save, unless that one is read already. */
    readFactory() {
        return (this.factoryJob ??= this.#readFactory().finally(() => (this.factoryJob = null)));
    }

    async #readFactory() {
        const entry = this.newest();
        if (!entry || !this.api || this.tokenInvalid || this.certChanged) return this.factory;
        const key = `${entry.session}|${entry.name}|${entry.time}`;
        if (this.factory.key === key) return this.factory;
        if (this.away || this.failures) return this.factory;
        this.factory = {...this.factory, status: 'reading'};
        this.#emit();
        try {
            let got;
            if (this.d.factoryOf) got = await this.d.factoryOf(entry);
            else {
                if (!this.d.copies.folder) throw new Error('No per-user folder (APPDATA is not set)');
                const dir = path.join(this.d.copies.folder, '.factory');
                const file = path.join(dir, `${folderOf(entry.session)}-${Math.round(entry.time / 1000)}.sav`);
                await this.api.download(entry.name, file);
                got = await this.d.parseFactory(file, entry.time);
                got.mods ??= (await readSaveHeader(file))?.mods;
                for (const f of await readdir(dir)) if (path.join(dir, f) !== file) rmSync(path.join(dir, f), {force: true});
            }
            this.factorySave = {key, session: entry.session, save: got.save};
            if (got.mods) this.mods = {key, list: got.mods};
            this.factory = {status: 'ready', key, session: entry.session, name: entry.name, time: entry.time, ...got.factory};
            this.#weekOf(this.now()).machines = got.factory.machines;
        } catch (e) {
            this.factory = {status: 'error', error: e.message};
        }
        this.#emit();
        return this.factory;
    }

    /** For the world switcher (src/worldviews.js): the server's current world, from its newest save. */
    get worlds() {
        return {
            list: () => {
                const s = this.config.host ? this.current()[0] : null;
                return s ? [{name: s.session, time: s.time, playSeconds: s.playSeconds, modded: s.modded}] : [];
            },
            data: (name) => this.d.feed?.get(name) ?? null,
            save: async (name) => {
                if (name !== this.state?.session) return null;
                await this.readFactory();
                return this.factorySave?.session === name ? this.factorySave.save : null;
            },
        };
    }

    // --- for the page ---
    async refresh() {
        this.listsAt = 0;
        this.frmAt = 0;
        await this.tick();
        this.copyCache = await this.d.copies.list();
        return this.info();
    }

    #saves(copies) {
        const rows = this.sessions.map((s) => ({...s, key: `s:${s.session}|${s.name}`, server: true, pc: false, copy: null}));
        for (const c of copies) {
            const row = rows.find((r) => r.server && r.session === c.session && copyName(r.name, r.time) === c.id.split('/')[1]);
            if (row) Object.assign(row, {pc: true, copy: c.id});
            else rows.push({key: `c:${c.id}`, name: c.name, session: c.session, time: c.time, playSeconds: c.playSeconds, server: false, pc: true, copy: c.id});
        }
        return rows.sort((a, b) => b.time - a.time).slice(0, 200).map((r) => ({...r, auto: AUTOSAVE.test(r.name)}));
    }

    info() {
        const copies = this.copyCache;
        const newest = this.newest();
        const last = this.lastAutosave();
        const every = this.options?.autosaveSec;
        const mine = copies.filter((c) => c.session === this.state?.session);
        return {
            configured: !!this.config.host,
            address: this.config.host ? {host: this.config.host, port: this.config.port} : null,
            problem: this.problem ?? (this.tokenInvalid ? 'The server does not accept the token any more.' : this.certChanged ? 'The server shows another certificate than the one you trusted.' : null),
            reach: this.reach(),
            updatedAt: this.updatedAt,
            lastAnswer: this.lastAnswer,
            state: this.state,
            build: newest?.build ?? null,
            modded: newest ? newest.modded : null,
            mods: this.mods?.list ?? null,
            players: this.playersInfo(),
            uptime: this.uptime(),
            options: this.options,
            lastAutosave: last,
            nextAutosave: last && every && this.state?.players ? last + every * 1000 : null,
            saves: this.#saves(copies),
            backup: {
                ...this.config.backup, nextAt: this.nextBackup(), error: this.backup.error,
                count: mine.length, bytes: copies.reduce((n, c) => n + c.size, 0), canOpen: !!(this.d.copies.folder && this.d.openFolder),
            },
            alerts: {...this.config.alerts},
            autoRestart: this.config.autoRestart,
            live: this.config.live,
            liveNow: !!this.d.feed?.get(this.state?.session),
            start: this.config.start,
            canStart: !!this.config.start && this.reach() === 'off',
            waiting: this.waiting ? {since: this.waiting.since} : null,
            op: this.op ? {...this.op} : null,
            away: this.away ? {kind: this.away.kind, since: this.away.since} : null,
            notice: this.notice,
            segments: this.history('24h').segments,
            spark: this.samples.slice(-30).map((s) => s[2]),
            activity: this.activity.slice(0, 50),
            factory: {...this.factory, key: undefined},
            frm: this.frm,
            canInstallFrm: !!this.d.installFrm,
        };
    }

    #emit() {
        const send = () => this.d.emit?.(this.info());
        this.d.copies.list().then((c) => {
            this.copyCache = c;
            send();
        }, send);
    }
}

const ACTIONS = {
    connect: (w, b) => w.connect(b),
    remove: (w) => w.remove(),
    settings: (w, b) => w.settings(b),
    refresh: (w) => w.refresh(),
    save: (w) => w.save(),
    start: (w, b) => w.startServer(b),
    load: (w, b) => w.load(b),
    upload: (w, b) => w.upload(b),
    restart: (w, b) => w.restart(b),
    'cancel-restart': (w) => w.cancelRestart(),
    autoload: (w, b) => w.autoload(b),
    options: (w, b) => w.applyOptions(b),
    rename: (w, b) => w.rename(b),
    'advanced-apply': (w, b) => w.applyAdvanced(b),
    'delete-save': (w, b) => w.deleteSave(b),
    keep: (w, b) => w.keep(b),
    backup: (w) => w.backupNow(),
    folder: (w) => w.openFolder(),
    'frm-install': (w) => w.installFrm(),
};

/** GET /api/server[/history|/factory|/local], POST /api/server/<action> (same guard as the settings). */
export async function serverRoutes(watch, p, req, res, {url, allowed, body, json}) {
    const what = p.slice('/api/server'.length).replace(/^\//, '');
    if (req.method === 'GET') {
        if (!what) {
            watch.copyCache = await watch.d.copies.list();
            return json(res, watch.info());
        }
        if (what === 'history') return json(res, watch.history(url.searchParams.get('range') ?? '24h'));
        if (what === 'factory') {
            watch.readFactory().catch(() => {
            });
            return json(res, {...watch.factory, key: undefined});
        }
        if (what === 'advanced') {
            try {
                return json(res, await watch.advanced());
            } catch (e) {
                return json(res, {error: e.message, code: e.code}, e.status && e instanceof OpError ? e.status : 502);
            }
        }
        if (what === 'local') return json(res, (await watch.d.localWorlds()).map(({name, time, playSeconds}) => ({name, time, playSeconds})));
        return json(res, {error: 'Not found'}, 404);
    }
    if (req.method !== 'POST') return json(res, {error: 'Not found'}, 404);
    if (!allowed()) return json(res, {error: 'Not allowed'}, 403);
    const b = await body();
    if (!b) return undefined;
    try {
        if (what === 'probe') return json(res, await watch.probe(b));
        if (!Object.hasOwn(ACTIONS, what)) return json(res, {error: 'Not found'}, 404);
        const result = await ACTIONS[what](watch, b);
        watch.copyCache = await watch.d.copies.list();
        return json(res, {result: what === 'refresh' ? null : result ?? null, server: watch.info()});
    } catch (e) {
        const status = e.status && e instanceof OpError ? e.status : e.code ? 502 : 400;
        return json(res, {error: e.message, code: e.code}, status);
    }
}
