// Saved history: one compact sample of the Summary per minute in a small SQLite file (built-in node:sqlite,
// Node >= 22.13), so graphs can look back hours or days. Only counts and totals are kept, never positions, and a
// name only for the single biggest item. Two more tables hold what src/eventlog.js sees: events (with the names of
// factories, trains and storage) and train station visits. Retention is applied on every write: rows older than `retentionDays` are
// deleted. retentionDays 0 = off: nothing is recorded and nothing is kept.
import {existsSync, mkdirSync, renameSync, rmSync, statSync} from 'node:fs';
import path from 'node:path';

export const HISTORY_DEFAULTS = {enabled: true, retentionDays: 30, sampleSeconds: 60};
const DAY = 86400000;

// Metric -> how a bucket of samples is combined. 'max' for incident counters so a short blip is not averaged away.
export const METRICS = {
    powerUsedMW: 'avg',
    powerCapacityMW: 'avg',
    powerMaxMW: 'avg', // max consumption: what every machine would draw at full speed
    batteryPct: 'avg',
    fuseTripped: 'max',
    machinesTotal: 'avg',
    machinesProducing: 'avg',
    machinesPaused: 'avg',
    machinesBlocked: 'avg',
    machinesIdle: 'avg',
    machinesUnpowered: 'avg',
    storageFull: 'avg',
    storageTotal: 'avg',
    trainsMoving: 'avg',
    trainsTotal: 'avg',
    trainsDerailed: 'max',
    trainsStuck: 'max',
    topItem: 'top', // item with the largest net rate (either sign) in the bucket
    topItemNetPerMin: 'top',
};
const COLUMNS = Object.keys(METRICS);
const MAX_POINTS = 2000;
const EVENTS = ['fuseTripped', 'trainsDerailed', 'trainsStuck']; // counters whose times a session lists
const SESSION_GAP = 600; // seconds without a sample that end a play session (paused and offline time is not recorded)

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n) => Math.round(n * 100) / 100;

/** Validates a `history` settings change (known keys only, whole numbers in range). Throws with a short message. */
export function cleanHistorySettings(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected an object');
    const out = {};
    if ('enabled' in input) {
        if (typeof input.enabled !== 'boolean') throw new Error('enabled must be true or false');
        out.enabled = input.enabled;
    }
    const whole = (k, lo, hi) => {
        if (!(k in input)) return;
        const v = input[k];
        if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new Error(`${k} must be a whole number from ${lo} to ${hi}`);
        out[k] = v;
    };
    whole('retentionDays', 0, 3650);
    whole('sampleSeconds', 10, 3600);
    return out;
}

/** One Summary (analysis.analyze) to the compact metrics row. Null where the game gave nothing. */
export function metricsOf(summary) {
    const p = summary?.power;
    const hasPower = !!p?.circuits?.length;
    const bat = (p?.circuits || []).filter((c) => c.batteryCapacity > 0);
    const batCap = bat.reduce((a, c) => a + c.batteryCapacity, 0);
    const top = (summary?.items || []).reduce((best, i) => (!best || Math.abs(i.netPerMin) > Math.abs(best.netPerMin) ? i : best), null);
    const m = summary?.machines;
    const t = summary?.trains;
    return {
        powerUsedMW: hasPower ? r2(p.consumedMW) : null,
        powerCapacityMW: hasPower ? r2(p.capacityMW) : null,
        powerMaxMW: hasPower ? r2(p.maxConsumedMW) : null,
        batteryPct: batCap > 0 ? r2(bat.reduce((a, c) => a + c.batteryPct * c.batteryCapacity, 0) / batCap) : null,
        fuseTripped: hasPower ? (p.anyFuseTripped ? 1 : 0) : null,
        machinesTotal: m ? num(m.total) : null,
        machinesProducing: m ? num(m.producing) : null,
        machinesPaused: m ? num(m.paused) : null,
        machinesBlocked: m ? num(m.blocked) : null,
        machinesIdle: m ? m.idle.length : null,
        machinesUnpowered: m ? m.unpowered.length : null,
        storageFull: summary?.storage ? summary.storage.full.length : null,
        storageTotal: summary?.storage ? num(summary.storage.total) : null,
        trainsMoving: t ? num(t.moving) : null,
        trainsTotal: t ? num(t.total) : null,
        trainsDerailed: t ? t.derailed.length : null,
        trainsStuck: t ? t.stuck.length : null,
        topItem: top ? String(top.name ?? top.className ?? '') : null,
        topItemNetPerMin: top ? r2(top.netPerMin) : null,
    };
}

// One play session's rows as the sessions() entry.
function summarise(run, sample, gap, now) {
    const startT = run[0].t;
    const endT = run.at(-1).t;
    let activeMs = sample;
    for (let i = 1; i < run.length; i++) activeMs += Math.min(run[i].t - run[i - 1].t, sample * 1.5);
    const metrics = {};
    for (const [name, kind] of Object.entries(METRICS)) {
        if (kind === 'top') continue;
        const vals = run.map((row) => row[name]).filter((v) => v !== null);
        metrics[name] = vals.length ? {
            start: vals[0], end: vals.at(-1), min: Math.min(...vals), max: Math.max(...vals),
            avg: r2(vals.reduce((a, b) => a + b, 0) / vals.length),
        } : null;
    }
    let top = null;
    for (const row of run) {
        if (row.topItemNetPerMin !== null && (!top || Math.abs(row.topItemNetPerMin) > Math.abs(top.netPerMin))) top = {name: row.topItem, netPerMin: row.topItemNetPerMin};
    }
    const events = [];
    for (const kind of EVENTS) {
        let open = null;
        for (const row of run) {
            if (!(row[kind] > 0)) {
                open = null;
                continue;
            }
            if (!open) events.push(open = {kind, from: row.t, to: row.t, max: row[kind]});
            open.to = row.t;
            open.max = Math.max(open.max, row[kind]);
        }
    }
    events.sort((a, b) => a.from - b.from);
    return {id: startT, startT, endT, activeMs: Math.round(activeMs), sampleCount: run.length, ongoing: now - endT <= gap, metrics, topItem: top, events};
}

export class HistoryStore {
    /** file: path of the database, or ':memory:'. */
    constructor({file = ':memory:', enabled, retentionDays, sampleSeconds, now = Date.now} = {}) {
        this.file = file;
        this.now = now;
        this.opts = {...HISTORY_DEFAULTS};
        this.setOptions({enabled, retentionDays, sampleSeconds}, {prune: false});
        if (file !== ':memory:') mkdirSync(path.dirname(file), {recursive: true});
        // Loaded here, not at import: the rest of the companion must run on a Node without node:sqlite.
        const sqlite = process.getBuiltinModule?.('node:sqlite');
        if (!sqlite) throw new Error('node:sqlite is not available (needs Node 22.13 or later)');
        this.db = new sqlite.DatabaseSync(file);
        this.owner = null; // the world that rows without one belong to (src/worlds.js)
        if (file !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL');
        const cols = COLUMNS.map((c) => `${c} ${c === 'topItem' ? 'TEXT' : 'REAL'}`).join(', ');
        this.db.exec(`CREATE TABLE IF NOT EXISTS samples
                      (
                          t
                          INTEGER
                          PRIMARY
                          KEY,
                          ${cols}
                      )`);
        // A database from an older version lacks the newer metrics: add the columns, old rows stay null there.
        this.worlds = this.#addWorldColumn(sqlite);
        const have = new Set(this.db.prepare('PRAGMA table_info(samples)').all().map((c) => c.name));
        for (const c of COLUMNS) if (!have.has(c)) this.db.exec(`ALTER TABLE samples
            ADD COLUMN ${c} ${c === 'topItem' ? 'TEXT' : 'REAL'}`);
        const names = [...COLUMNS, ...(this.worlds ? ['world'] : [])];
        this.insertSql = this.db.prepare(
            `INSERT OR REPLACE INTO samples (t, ${names.join(', ')}) VALUES (?, ${names.map(() => '?').join(', ')})`);
        this.db.exec(`CREATE TABLE IF NOT EXISTS events (t INTEGER, end INTEGER, world TEXT, kind TEXT, name TEXT, delta REAL, ids TEXT);
            CREATE INDEX IF NOT EXISTS events_at ON events (world, t);
            CREATE TABLE IF NOT EXISTS visits (t INTEGER, world TEXT, train TEXT, name TEXT, route TEXT, stop TEXT, travel REAL, wait REAL, load REAL);
            CREATE INDEX IF NOT EXISTS visits_at ON visits (world, t)`);
        // An event that was going on when Satiscope closed has no known end.
        this.db.exec('UPDATE events SET end = t WHERE end IS NULL');
        this.lastT = this.db.prepare('SELECT MAX(t) AS t FROM samples').get().t ?? 0;
        this.prune();
    }

    /**
     * History is kept per world (column `world`; NULL = the owner world, which is every row from before). A database
     * file from before gets a checked copy beside it first; without that copy it is left as it is.
     */
    #addWorldColumn(sqlite) {
        if (this.db.prepare('PRAGMA table_info(samples)').all().some((c) => c.name === 'world')) return true;
        const rows = (db) => Number(db.prepare('SELECT COUNT(*) AS n FROM samples').get().n);
        if (this.file !== ':memory:' && rows(this.db)) {
            const copy = this.file.replace(/(\.sqlite)?$/, '.pre-worlds.sqlite');
            if (!existsSync(copy)) {
                const tmp = `${copy}.tmp`;
                try {
                    rmSync(tmp, {force: true});
                    this.db.prepare('VACUUM INTO ?').run(tmp);
                    const check = new sqlite.DatabaseSync(tmp, {readOnly: true});
                    const ok = check.prepare('PRAGMA quick_check').get().quick_check === 'ok' && rows(check) === rows(this.db);
                    check.close();
                    if (!ok) return false;
                    renameSync(tmp, copy);
                } catch {
                    return false;
                }
            }
        }
        this.db.exec('ALTER TABLE samples ADD COLUMN world TEXT');
        return true;
    }

    // SQL condition and values for one world's rows.
    #where(world) {
        if (!this.worlds || !world) return ['', []];
        return world === this.owner ? [' AND (world = ? OR world IS NULL)', [world]] : [' AND world = ?', [world]];
    }

    // The same for events and visits, which always have the column.
    #logWhere(world) {
        if (!world) return ['', []];
        return !this.owner || world === this.owner ? [' AND (world = ? OR world IS NULL)', [world]] : [' AND world = ?', [world]];
    }

    /** Store what EventWatch.update returned. */
    log({events = [], ended = [], visits = []}, world = null) {
        if (!this.active) return;
        for (const e of events) {
            e.row = this.db.prepare('INSERT INTO events (t, end, world, kind, name, delta, ids) VALUES (?, ?, ?, ?, ?, ?, ?)')
                .run(e.t, e.end ?? null, world, e.kind, e.name, e.delta ?? null, JSON.stringify((e.ids ?? []).slice(0, 500))).lastInsertRowid;
        }
        for (const e of ended) if (e.row !== undefined) this.db.prepare('UPDATE events SET end = ? WHERE rowid = ?').run(e.end, e.row);
        for (const v of visits) {
            this.db.prepare('INSERT INTO visits (t, world, train, name, route, stop, travel, wait, load) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
                .run(v.t, world, v.train, v.name, v.route, v.stop, v.travel, v.wait, v.load);
        }
    }

    #range(from, to, days) {
        to = Number(to ?? this.now());
        from = Number(from ?? to - days * DAY);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) throw new RangeError('from and to must be times with from <= to');
        return [from, to];
    }

    /** Events from..to, newest first; `end` is null while one goes on. */
    events({from, to, world} = {}) {
        const [a, b] = this.#range(from, to, 7);
        const [sql, values] = this.#logWhere(world);
        const rows = this.db.prepare(`SELECT t, end, kind, name, delta, ids FROM events WHERE t >= ? AND t <= ?${sql} ORDER BY t DESC LIMIT 1000`).all(a, b, ...values);
        return {from: a, to: b, events: rows.map((r) => ({...r, ids: JSON.parse(r.ids ?? '[]')}))};
    }

    /** Train station visits from..to, oldest first (the newest 20,000). Times in seconds. */
    visits({from, to, world} = {}) {
        const [a, b] = this.#range(from, to, 7);
        const [sql, values] = this.#logWhere(world);
        const rows = this.db.prepare(`SELECT t, train, name, route, stop, travel, wait, load FROM visits WHERE t >= ? AND t <= ?${sql} ORDER BY t DESC LIMIT 20000`).all(a, b, ...values);
        return {from: a, to: b, visits: rows.reverse().map((r) => ({...r}))};
    }

    /** Delete one world's rows (the owner's include those without a world). */
    deleteWorld(world) {
        if (!world) return 0;
        const [logSql, logValues] = this.#logWhere(world);
        for (const table of ['events', 'visits']) this.db.prepare(`DELETE FROM ${table} WHERE 1${logSql}`).run(...logValues);
        if (!this.worlds) return 0;
        const [sql, values] = this.#where(world);
        return Number(this.db.prepare(`DELETE FROM samples WHERE 1${sql}`).run(...values).changes);
    }

    /** Whole days between one world's oldest and newest sample, or 0 without samples. */
    daysOf(world) {
        const [sql, values] = this.#where(world);
        const r = this.db.prepare(`SELECT MIN(t) AS a, MAX(t) AS b FROM samples WHERE 1${sql}`).get(...values);
        return r.a === null ? 0 : Math.max(1, Math.round((r.b - r.a) / DAY));
    }

    setOptions(change, {prune = true} = {}) {
        const next = {...this.opts};
        for (const k of Object.keys(HISTORY_DEFAULTS)) if (change?.[k] !== undefined) next[k] = change[k];
        this.opts = next;
        if (prune && this.db) this.prune();
    }

    /** Recording needs the switch on and at least one day of retention. */
    get active() {
        return this.opts.enabled && this.opts.retentionDays > 0;
    }

    /** Delete rows older than the retention (everything when it is 0). Returns the number removed. */
    prune(at = this.now()) {
        const cutoff = this.opts.retentionDays > 0 ? at - this.opts.retentionDays * DAY : Number.MAX_SAFE_INTEGER;
        const r = this.db.prepare('DELETE FROM samples WHERE t < ?').run(cutoff);
        for (const table of ['events', 'visits']) this.db.prepare(`DELETE FROM ${table} WHERE t < ?`).run(cutoff);
        if (this.opts.retentionDays === 0) this.lastT = 0;
        return Number(r.changes);
    }

    /** Store one sample of the Summary, at most once per sampleSeconds. Returns true when a row was written. */
    record(summary, time = this.now(), world = null) {
        if (!this.active || !summary) return false;
        if (time - this.lastT < this.opts.sampleSeconds * 1000) return false;
        this.insertRow(time, metricsOf(summary), world);
        this.prune(time);
        return true;
    }

    /** Write a row as is (demo seeding, tests); no throttle, no prune. */
    insertRow(time, metrics, world = null) {
        this.insertSql.run(time, ...COLUMNS.map((c) => metrics[c] ?? null), ...(this.worlds ? [world] : []));
        if (time > this.lastT) this.lastT = time;
    }

    info() {
        const r = this.db.prepare('SELECT COUNT(*) AS n, MIN(t) AS a, MAX(t) AS b FROM samples').get();
        let sizeBytes = null;
        if (this.file !== ':memory:') {
            try {
                sizeBytes = statSync(this.file).size;
            } catch { /* file gone */
            }
        }
        return {
            ...this.opts,
            active: this.active,
            samples: Number(r.n),
            oldest: r.a ?? null,
            newest: r.b ?? null,
            sizeBytes,
            storage: this.file === ':memory:' ? 'memory' : 'file',
            metrics: COLUMNS,
        };
    }

    /**
     * Samples from..to (ms since epoch), combined into buckets of `stepSeconds` (average; incident counters take the
     * maximum). The step is at least the sample interval, and large enough for at most 2000 points. Columnar:
     * t[i] goes with series[name][i] (null where the bucket had no value). Throws RangeError on bad input.
     */
    query({from, to = this.now(), stepSeconds, metrics, world} = {}) {
        to = Number(to);
        from = Number(from ?? to - DAY);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) throw new RangeError('from and to must be times with from <= to');
        const names = metrics?.length ? metrics : COLUMNS;
        for (const n of names) if (!(n in METRICS)) throw new RangeError(`unknown metric: ${n}`);
        let step = stepSeconds === undefined ? 0 : Number(stepSeconds);
        if (!Number.isFinite(step) || step < 0) throw new RangeError('step must be a number of seconds');
        const [sql, values] = this.#where(world);
        const rows = this.db.prepare(`SELECT * FROM samples WHERE t >= ? AND t <= ?${sql} ORDER BY t`).all(from, to, ...values);
        step = Math.max(Math.round(step) || this.opts.sampleSeconds, Math.ceil((to - from) / 1000 / MAX_POINTS), 1);
        const size = step * 1000;
        const buckets = new Map();
        for (const row of rows) {
            const k = Math.floor(row.t / size);
            if (!buckets.has(k)) buckets.set(k, []);
            buckets.get(k).push(row);
        }
        const t = [];
        const series = Object.fromEntries(names.map((n) => [n, []]));
        for (const [k, list] of buckets) {
            t.push(k * size);
            let top = null;
            for (const r of list) {
                if (r.topItemNetPerMin !== null && (!top || Math.abs(r.topItemNetPerMin) > Math.abs(top.topItemNetPerMin))) top = r;
            }
            for (const n of names) {
                if (METRICS[n] === 'top') {
                    series[n].push(top ? top[n] : null);
                    continue;
                }
                const vals = list.map((r) => r[n]).filter((v) => v !== null);
                series[n].push(!vals.length ? null : METRICS[n] === 'max' ? Math.max(...vals) : r2(vals.reduce((a, b) => a + b, 0) / vals.length));
            }
        }
        return {from, to, stepSeconds: step, t, series};
    }

    /**
     * Play sessions, newest first: runs of samples with no gap longer than `gapSeconds` (at least 2.5 sample intervals).
     * Each has start/end/min/max/avg per numeric metric, the largest net item rate, and the stretches in which a fuse
     * was tripped or a train derailed or stuck. `activeMs` counts sampled time only. Throws RangeError on bad input.
     */
    sessions({world, limit = 10, gapSeconds = SESSION_GAP, now = this.now()} = {}) {
        limit = Number(limit);
        gapSeconds = Number(gapSeconds);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('limit must be 1 to 100');
        if (!Number.isFinite(gapSeconds) || gapSeconds < 60) throw new RangeError('gap must be at least 60 seconds');
        const sample = this.opts.sampleSeconds * 1000;
        const gap = Math.max(gapSeconds * 1000, sample * 2.5);
        const [sql, values] = this.#where(world);
        const rows = this.db.prepare(`SELECT * FROM samples WHERE 1${sql} ORDER BY t`).all(...values);
        const runs = [];
        for (const row of rows) {
            const run = runs.at(-1);
            if (run && row.t - run.at(-1).t <= gap) run.push(row);
            else runs.push([row]);
        }
        const sessions = runs.slice(-limit).reverse().map((run) => summarise(run, sample, gap, now));
        return {gapSeconds: gap / 1000, sessions};
    }

    close() {
        try {
            this.db.close();
        } catch { /* already closed */
        }
    }
}
