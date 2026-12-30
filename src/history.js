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
    generatorsTotal: 'avg',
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
const MAX_VISITS = 20000;
const EVENTS = ['fuseTripped', 'trainsDerailed', 'trainsStuck']; // counters whose times a session lists
const SESSION_GAP = 600; // seconds without a sample that end a play session (paused and offline time is not recorded)
// Per item: made and used per minute, averaged over the polls of each stretch (table item_samples). Coarser than the
// summary samples, since a factory has over a hundred items.
export const ITEM_SECONDS = 300;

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
        generatorsTotal: summary?.generators ?? null,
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
        let prev = null;
        for (const row of run) {
            if (prev !== null && row.t - prev > gap) open = null;
            prev = row.t;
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
        this.db.exec(`CREATE TABLE IF NOT EXISTS item_samples
                      (
                          item TEXT NOT NULL,
                          t INTEGER NOT NULL,
                          world TEXT NOT NULL DEFAULT '',
                          made REAL NOT NULL,
                          used REAL NOT NULL,
                          PRIMARY KEY (item, t, world)
                      ) WITHOUT ROWID`);
        this.db.exec('CREATE INDEX IF NOT EXISTS item_samples_t ON item_samples (t)');
        this.itemSql = this.db.prepare('INSERT OR REPLACE INTO item_samples (item, t, world, made, used) VALUES (?, ?, ?, ?, ?)');
        this.pending = null; // item sums since the last item sample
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

    // The same for item_samples, where '' is the owner world.
    #whereItems(world) {
        if (!this.worlds || !world) return ['', []];
        return world === this.owner ? [" AND world IN (?, '')", [world]] : [' AND world = ?', [world]];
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
        for (const e of ended) if (e.row !== undefined) this.db.prepare('UPDATE events SET end = ? WHERE rowid = ? AND t = ?').run(e.end, e.row, e.t);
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
        const rows = this.db.prepare(`SELECT t, end, kind, name, delta, ids FROM events WHERE t >= ? AND t <= ?${sql} ORDER BY t DESC LIMIT 10000`).all(a, b, ...values);
        return {from: a, to: b, events: rows.map((r) => ({...r, ids: JSON.parse(r.ids ?? '[]')}))};
    }

    /** Train station visits from..to, oldest first. Times in seconds. `truncated`: only the newest 20,000 of them. */
    visits({from, to, world} = {}) {
        const [a, b] = this.#range(from, to, 7);
        const [sql, values] = this.#logWhere(world);
        const rows = this.db.prepare(`SELECT t, train, name, route, stop, travel, wait, load FROM visits WHERE t >= ? AND t <= ?${sql} ORDER BY t DESC LIMIT ${MAX_VISITS + 1}`).all(a, b, ...values);
        const truncated = rows.length > MAX_VISITS;
        if (truncated) rows.length = MAX_VISITS;
        return {from: a, to: b, truncated, visits: rows.reverse().map((r) => ({...r}))};
    }

    /** Delete one world's rows (the owner's include those without a world). */
    deleteWorld(world) {
        if (!world) return 0;
        const [logSql, logValues] = this.#logWhere(world);
        for (const table of ['events', 'visits']) this.db.prepare(`DELETE FROM ${table} WHERE 1${logSql}`).run(...logValues);
        if (!this.worlds) return 0; // the other tables have no world yet, so this would delete every world's rows
        const [itemSql, itemValues] = this.#whereItems(world);
        this.db.prepare(`DELETE FROM item_samples WHERE 1${itemSql}`).run(...itemValues);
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
        this.db.prepare('DELETE FROM item_samples WHERE t < ?').run(cutoff);
        for (const table of ['events', 'visits']) this.db.prepare(`DELETE FROM ${table} WHERE t < ?`).run(cutoff);
        if (this.opts.retentionDays === 0) this.lastT = 0;
        return Number(r.changes);
    }

    /** Delete everything recorded, of every world. The options stay. */
    clear() {
        for (const table of ['samples', 'item_samples', 'events', 'visits']) this.db.exec(`DELETE FROM ${table}`);
        this.lastT = 0;
        this.pending = null;
    }

    /** Store one sample of the Summary, at most once per sampleSeconds. Returns true when a row was written. */
    record(summary, time = this.now(), world = null) {
        if (!this.active || !summary) return false;
        if (time < this.lastT) this.lastT = time; // the clock was ahead and has been set right: go on from now
        this.#recordItems(summary, time, world);
        if (time - this.lastT < this.opts.sampleSeconds * 1000) return false;
        this.insertRow(time, metricsOf(summary), world);
        this.prune(time);
        return true;
    }

    // Called on every poll: sums each item and writes the averages every ITEM_SECONDS (at once after a break).
    #recordItems(summary, time, world) {
        let p = this.pending;
        if (!p || p.world !== world || time < p.seen || time - p.seen > SESSION_GAP * 1000) {
            p = this.pending = {world, since: time - ITEM_SECONDS * 1000, seen: time, polls: 0, sums: new Map()};
        }
        p.seen = time;
        p.polls++;
        for (const i of summary.items || []) {
            const name = String(i.name ?? i.className ?? '');
            if (!name) continue;
            const sum = p.sums.get(name) || [0, 0];
            sum[0] += num(i.prodPerMin);
            sum[1] += num(i.consPerMin);
            p.sums.set(name, sum);
        }
        if (time - p.since < ITEM_SECONDS * 1000) return;
        this.db.exec('BEGIN'); // one write to disk instead of one per item
        try {
            this.insertItems(time, [...p.sums].map(([name, [made, used]]) => ({name, made: made / p.polls, used: used / p.polls})), world);
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        this.pending = {world, since: time, seen: time, polls: 0, sums: new Map()};
    }

    /** Write one item sample as is (recording, demo seeding, tests). */
    insertItems(time, items, world = null) {
        for (const i of items) this.itemSql.run(i.name, time, (this.worlds && world) || '', r2(i.made), r2(i.used));
    }

    /** Write a row as is (demo seeding, tests); no throttle, no prune. */
    insertRow(time, metrics, world = null) {
        this.insertSql.run(time, ...COLUMNS.map((c) => metrics[c] ?? null), ...(this.worlds ? [world] : []));
        if (time > this.lastT) this.lastT = time;
    }

    /** With `world` only its own samples are counted, and nothing is said about the file. */
    info(world) {
        const [sql, values] = this.#where(world);
        const r = this.db.prepare(`SELECT COUNT(*) AS n, MIN(t) AS a, MAX(t) AS b FROM samples WHERE 1=1${sql}`).get(...values);
        let sizeBytes = null;
        if (!world && this.file !== ':memory:') {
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
     * One item's made and used per minute from..to, in buckets of `stepSeconds` (at least ITEM_SECONDS). A sample
     * without the item counts as 0. Columnar: t[i] goes with made[i] and used[i]. Throws RangeError on bad input.
     */
    itemSeries({item, from, to = this.now(), stepSeconds, world} = {}) {
        if (!item) throw new RangeError('item is required');
        to = Number(to);
        from = Number(from ?? to - DAY);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) throw new RangeError('from and to must be times with from <= to');
        let step = stepSeconds === undefined ? 0 : Number(stepSeconds);
        if (!Number.isFinite(step) || step < 0) throw new RangeError('step must be a number of seconds');
        step = Math.max(Math.round(step), ITEM_SECONDS, Math.ceil((to - from) / 1000 / MAX_POINTS));
        const [sql, values] = this.#whereItems(world);
        const times = this.db.prepare(`SELECT DISTINCT t FROM item_samples WHERE t >= ? AND t <= ?${sql} ORDER BY t`).all(from, to, ...values);
        const own = new Map(this.db.prepare(`SELECT t, made, used FROM item_samples WHERE item = ? AND t >= ? AND t <= ?${sql}`)
            .all(String(item), from, to, ...values).map((r) => [r.t, r]));
        const buckets = new Map();
        for (const {t} of times) {
            const k = Math.floor(t / (step * 1000));
            const b = buckets.get(k) || {n: 0, made: 0, used: 0};
            b.n++;
            b.made += own.get(t)?.made ?? 0;
            b.used += own.get(t)?.used ?? 0;
            buckets.set(k, b);
        }
        const list = [...buckets];
        return {
            item: String(item), from, to, stepSeconds: step,
            t: list.map(([k]) => k * step * 1000),
            made: list.map(([, b]) => r2(b.made / b.n)),
            used: list.map(([, b]) => r2(b.used / b.n)),
        };
    }

    // Average made and used per item over from..to, or null without item samples.
    #itemAverages(from, to, world) {
        const [sql, values] = this.#whereItems(world);
        const n = Number(this.db.prepare(`SELECT COUNT(DISTINCT t) AS n FROM item_samples WHERE t >= ? AND t <= ?${sql}`).get(from, to, ...values).n);
        if (!n) return null;
        const rows = this.db.prepare(`SELECT item, SUM(made) AS made, SUM(used) AS used FROM item_samples WHERE t >= ? AND t <= ?${sql} GROUP BY item`).all(from, to, ...values);
        return new Map(rows.map((r) => [r.item, {made: r.made / n, used: r.used / n}]));
    }

    /**
     * What changed: the stretch from..to beside what came before it. `compare` 'window' takes the same length of time
     * before `from` (week against week); 'session' takes the last play session that ended by `from` (while you were
     * away). `current` and `previous` are summaries as in sessions() or null, `days` the played time per local day in
     * from..to, `items` made and used per minute in both (null without item samples). Throws RangeError on bad input.
     */
    recap({world, from, to = this.now(), compare = 'window'} = {}) {
        from = Number(from);
        to = Number(to);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) throw new RangeError('from and to must be times with from < to');
        if (compare !== 'window' && compare !== 'session') throw new RangeError('compare must be window or session');
        const sample = this.opts.sampleSeconds * 1000;
        const gap = Math.max(SESSION_GAP * 1000, sample * 2.5);
        const [sql, values] = this.#where(world);
        const between = (a, b) => this.db.prepare(`SELECT * FROM samples WHERE t > ? AND t <= ?${sql} ORDER BY t`).all(a, b, ...values);
        const rows = between(from, to);
        let before;
        if (compare === 'window') before = between(from - (to - from), from);
        else {
            const last = this.db.prepare(`SELECT MAX(t) AS t FROM samples WHERE t <= ?${sql}`).get(from, ...values).t;
            const all = last === null ? [] : between(last - DAY, last);
            let start = all.length - 1;
            while (start > 0 && all[start].t - all[start - 1].t <= gap) start--;
            before = all.slice(Math.max(0, start));
        }
        const days = new Map();
        let sessions = 0;
        for (let i = 0; i < rows.length; i++) {
            const joined = i > 0 && rows[i].t - rows[i - 1].t <= gap;
            if (!joined) sessions++;
            const day = new Date(rows[i].t).setHours(0, 0, 0, 0);
            days.set(day, (days.get(day) || 0) + (joined ? Math.min(rows[i].t - rows[i - 1].t, sample * 1.5) : sample));
        }
        const whole = (run) => (run.length ? summarise(run, sample, gap, to) : null);
        const now = this.#itemAverages(from, to, world);
        const then = before.length ? this.#itemAverages(before[0].t - 1, before.at(-1).t, world) : null;
        const names = new Set([...(now?.keys() || []), ...(then?.keys() || [])]);
        const items = [...names].map((name) => ({
            name,
            made: now ? r2(now.get(name)?.made ?? 0) : null,
            used: now ? r2(now.get(name)?.used ?? 0) : null,
            prevMade: then ? r2(then.get(name)?.made ?? 0) : null,
            prevUsed: then ? r2(then.get(name)?.used ?? 0) : null,
        }));
        return {
            from, to, compare, sessions,
            current: whole(rows), previous: whole(before),
            days: [...days].map(([t, activeMs]) => ({t, activeMs: Math.round(activeMs)})),
            items,
        };
    }

    /**
     * Play sessions, newest first: runs of samples with no gap longer than `gapSeconds` (at least 2.5 sample intervals).
     * Each has start/end/min/max/avg per numeric metric, the largest net item rate, and the stretches in which a fuse
     * was tripped or a train derailed or stuck. `activeMs` counts sampled time only. `from`: only sessions that ended at
     * or after it. Throws RangeError on bad input.
     */
    sessions({world, limit = 10, gapSeconds = SESSION_GAP, from = 0, now = this.now()} = {}) {
        limit = Number(limit);
        from = Number(from);
        if (!Number.isFinite(from)) throw new RangeError('from must be a time');
        gapSeconds = Number(gapSeconds);
        if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('limit must be 1 to 1000');
        if (!Number.isFinite(gapSeconds) || gapSeconds < 60) throw new RangeError('gap must be at least 60 seconds');
        const sample = this.opts.sampleSeconds * 1000;
        const gap = Math.max(gapSeconds * 1000, sample * 2.5);
        const [sql, values] = this.#where(world);
        const runs = []; // newest first, each oldest row last until it is turned below
        // Newest row first, so a short list does not read the whole table.
        for (const row of this.db.prepare(`SELECT * FROM samples WHERE 1${sql} ORDER BY t DESC`).iterate(...values)) {
            const run = runs.at(-1);
            if (run && run.at(-1).t - row.t <= gap) run.push(row);
            else if (runs.length === limit || row.t < from) break;
            else runs.push([row]);
        }
        const sessions = runs.map((run) => summarise(run.reverse(), sample, gap, now));
        return {gapSeconds: gap / 1000, sessions};
    }

    close() {
        try {
            this.db.close();
        } catch { /* already closed */
        }
    }
}
