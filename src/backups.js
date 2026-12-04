// Local save backups: copies of the newest world saves in a folder of our own, before anything else touches them.
// Only reads the game's save folder; it writes and deletes in the backups folder alone. Restoring is by hand
// (copy a backup back into the save folder while the game is closed).
//
// Layout: <dir>/<save name>/<YYYYMMDD-HHMMSS>-<file>.sav, the time being the save's own (its mtime), and each
// copy keeps that mtime. A save is copied again only when its file, mtime or size changed since its newest copy,
// so restarts don't pile up duplicates and no state file is needed.
import {copyFile, mkdir, readdir, rename, rm, stat, utimes} from 'node:fs/promises';
import path from 'node:path';
import {USER_DIR} from './config.js';
import {defaultSaveDir, saveFiles} from './save.js';
import {readSaveHeader} from './saveheader.js';

export const BACKUP_DEFAULTS = {
    enabled: true,
    intervalMin: 30, // minutes between checks (one runs at startup too)
    keep: 20, // copies kept per save; older ones are deleted from the backups folder
    dir: null, // null = %APPDATA%\Satiscope\backups
};
const SESSIONS = 3; // the most recently played worlds that get copies
const COPY = /^\d{8}-\d{6}-.+\.sav$/; // our own copies; nothing else in the backups folder is ever deleted

/** Checks the backups block the settings panel posts. dir is not settable from the page. */
export function cleanBackupSettings(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected an object');
    const out = {};
    if ('enabled' in input) {
        if (typeof input.enabled !== 'boolean') throw new Error('enabled must be true or false');
        out.enabled = input.enabled;
    }
    const whole = (k, lo, hi) => {
        if (!(k in input)) return;
        const v = Number(input[k]);
        if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`${k} must be a whole number from ${lo} to ${hi}`);
        out[k] = v;
    };
    whole('intervalMin', 5, 1440);
    whole('keep', 1, 500);
    if ('dir' in input) throw new Error('The backups folder can only be set in the settings file');
    return out;
}

/** Folder name for a save: the file's base name without the autosave slot, safe on Windows. */
export function saveNameOf(file) {
    const base = path.basename(file, '.sav').replace(/_(autosave|continue)(_\d+)?$/i, '');
    const safe = base.replace(/[^\w .-]+/g, '_').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 80);
    return safe || 'save';
}

const pad = (n) => String(n).padStart(2, '0');
const stamp = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
};
const inside = (root, p) => {
    const rel = path.relative(root, p);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
};

export class SaveBackups {
    constructor({
                    saveDir = defaultSaveDir(), dir = null, log = () => {
        }, ...opts
                } = {}) {
        this.saveDir = saveDir ? path.resolve(saveDir) : null;
        this.log = log;
        this.opts = {...BACKUP_DEFAULTS, ...opts, dir}; // dir stays as configured, so saving the settings keeps it
        const root = dir || (USER_DIR ? path.join(USER_DIR, 'backups') : null);
        this.root = root ? path.resolve(root) : null; // off Windows without backups.dir: nowhere to put them
        this.lastRun = null; // { at, made, error }
        this.timer = null;
        this.running = null;
    }

    /** Why backups can't run, or null. */
    problem() {
        if (!this.root) return 'No backups folder (set backups.dir in the settings file)';
        if (!this.saveDir) return 'No save folder';
        // A folder inside the save folder would make the copies look like world saves to the map's save fallback.
        if (this.root === this.saveDir || inside(this.saveDir, this.root)) return 'The backups folder must be outside the save folder';
        return null;
    }

    start() {
        this.stop();
        if (!this.opts.enabled) return;
        this.run().catch(() => {
        });
        this.timer = setInterval(() => this.run().catch(() => {
        }), this.opts.intervalMin * 60 * 1000);
        this.timer.unref?.();
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    setOptions(next) {
        const timing = next.enabled !== this.opts.enabled || next.intervalMin !== this.opts.intervalMin;
        this.opts = {...this.opts, ...next};
        if (timing) this.start();
    }

    /** Copy the saves that changed since their newest copy, then trim each folder to `keep`. One run at a time. */
    run() {
        this.running ??= this.#run().finally(() => {
            this.running = null;
        });
        return this.running;
    }

    async #run() {
        const why = this.problem();
        if (why) return {made: [], unchanged: 0, skipped: why};
        let files;
        try {
            files = await saveFiles(this.saveDir);
        } catch {
            return {made: [], unchanged: 0, skipped: 'No world saves found'}; // no save folder (Linux, CI) or no saves yet
        }
        const newest = new Map(); // save name -> its newest file (files come newest first)
        for (const f of files) {
            // One folder per world (the session name in the header): a world's named saves and autosaves share it.
            const session = (await readSaveHeader(f.file))?.sessionName?.trim();
            const name = saveNameOf(session ? `${session}.sav` : f.file);
            if (!newest.has(name)) newest.set(name, f.file);
            if (newest.size >= SESSIONS) break;
        }
        const made = [];
        let unchanged = 0;
        try {
            for (const [name, file] of [...newest].slice(0, SESSIONS)) {
                const s = await stat(file);
                const folder = path.join(this.root, name);
                const copies = await this.#copies(folder);
                const last = copies[0];
                const base = path.basename(file);
                if (last && last.file.endsWith(`-${base}`) && last.size === s.size && Math.abs(last.mtimeMs - s.mtimeMs) < 1000) {
                    unchanged++;
                } else {
                    await mkdir(folder, {recursive: true});
                    const out = path.join(folder, `${stamp(s.mtimeMs)}-${base}`);
                    const tmp = `${out}.tmp`;
                    await copyFile(file, tmp);
                    await utimes(tmp, s.atime, s.mtime);
                    await rename(tmp, out);
                    made.push({save: name, time: s.mtimeMs, size: s.size, file: path.basename(out)});
                    this.log(`Backed up ${base}`);
                }
                await this.#trim(folder);
            }
            this.lastRun = {at: Date.now(), made: made.length, error: null};
        } catch (e) {
            this.lastRun = {at: Date.now(), made: made.length, error: e.message};
            this.log(`Backup failed: ${e.message}`);
            throw e;
        }
        return {made, unchanged};
    }

    // Our copies in one folder, newest first (the name starts with the time).
    async #copies(folder) {
        const out = [];
        for (const e of await readdir(folder, {withFileTypes: true}).catch(() => [])) {
            if (!e.isFile() || !COPY.test(e.name)) continue;
            const s = await stat(path.join(folder, e.name));
            out.push({file: e.name, size: s.size, mtimeMs: s.mtimeMs});
        }
        return out.sort((a, b) => (a.file < b.file ? 1 : a.file > b.file ? -1 : 0));
    }

    async #trim(folder) {
        const extra = (await this.#copies(folder)).slice(this.opts.keep);
        for (const c of extra) {
            const p = path.join(folder, c.file);
            if (inside(this.root, p)) await rm(p);
        }
    }

    /** Every copy in the backups folder, newest first: { save, time, size, file }. */
    async list() {
        if (!this.root) return [];
        const out = [];
        for (const d of await readdir(this.root, {withFileTypes: true}).catch(() => [])) {
            if (!d.isDirectory()) continue;
            for (const c of await this.#copies(path.join(this.root, d.name))) out.push({
                save: d.name,
                time: c.mtimeMs,
                size: c.size,
                file: c.file
            });
        }
        return out.sort((a, b) => b.time - a.time);
    }

    async info() {
        return {...this.opts, dir: this.root, problem: this.problem(), lastRun: this.lastRun, items: await this.list()};
    }
}

/** --demo: the same face with a small made-up list in memory. Never touches the disk. */
export class DemoBackups {
    constructor(opts = {}) {
        this.opts = {...BACKUP_DEFAULTS, ...opts};
        const t = Date.now();
        this.items = [0, 1, 2].map((i) => ({
            save: 'Demo world', time: t - (i + 1) * 30 * 60 * 1000, size: 41_200_000 - i * 180_000,
            file: `${stamp(t - (i + 1) * 30 * 60 * 1000)}-Demo world_autosave_${i}.sav`,
        }));
        this.lastRun = null;
    }

    start() {
    }

    stop() {
    }

    setOptions(next) {
        this.opts = {...this.opts, ...next};
    }

    problem() {
        return null;
    }

    async run() {
        const t = Date.now();
        const item = {save: 'Demo world', time: t, size: 41_300_000, file: `${stamp(t)}-Demo world_autosave_0.sav`};
        this.items = [item, ...this.items].slice(0, this.opts.keep);
        this.lastRun = {at: t, made: 1, error: null};
        return {made: [item], unchanged: 0};
    }

    async list() {
        return this.items;
    }

    async info() {
        return {
            ...this.opts,
            dir: '(demo: nothing is written)',
            problem: null,
            lastRun: this.lastRun,
            items: await this.list()
        };
    }
}
