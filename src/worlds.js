// Worlds: which save sessions exist, which one is being played, and what Satiscope remembers about them.
// A world is a save's session name: FRM reports it live, and the per-world stores have always been keyed by it.
// The save folder is only read. %APPDATA%\Satiscope\worlds.json holds your choices and `owner`, the world that all data
// from before worlds existed belongs to. The owner is chosen once and never again.
import {copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {saveFiles} from './save.js';
import {readSaveHeader} from './saveheader.js';

export const worldName = (n) => (typeof n === 'string' ? n.trim() : '') || null;

const headers = new Map(); // file|mtime -> header

/** Worlds in the save folder, most recently saved first: [{ name, time, files: [{file, time}], playSeconds, modded }]. */
export async function listSaveWorlds(dir) {
    let files;
    try {
        files = await saveFiles(dir || undefined);
    } catch {
        return []; // no save folder or no saves yet
    }
    const worlds = new Map();
    for (const f of files) { // newest first
        const key = `${f.file}|${f.time}`;
        let h = headers.get(key);
        if (h === undefined) {
            h = await readSaveHeader(f.file);
            if (h) headers.set(key, h); // a save being written is read again next time
        }
        const name = worldName(h?.sessionName);
        if (!name) continue;
        let w = worlds.get(name);
        if (!w) worlds.set(name, w = {name, time: f.time, files: [], playSeconds: h.playSeconds, modded: h.modded});
        w.files.push(f);
    }
    return [...worlds.values()];
}

// Without live data, a save this fresh counts as the loaded world when the companion started after the game did.
export const FRESH_SAVE_MS = 15 * 60000;

/**
 * The world being played. online + liveName: FRM says so. Game running without FRM: the world of a save written since
 * the game started (since = null: the companion did not see it start), else 'wait'. Game closed: nothing.
 */
export function detectPlaying({online, liveName, running, since, worlds, now = Date.now()}) {
    if (online) return worldName(liveName) ? {playing: worldName(liveName), source: 'live'} : {playing: null, source: null};
    if (!running) return {playing: null, source: null};
    const w = worlds?.[0];
    const fresh = w && (since ? w.time >= since : now - w.time <= FRESH_SAVE_MS);
    return fresh ? {playing: w.name, source: 'save'} : {playing: null, source: 'wait'};
}

/** Who owns the data from before worlds: the world last seen live, else the longest played one, else none yet. */
export function chooseOwner({lastWorld, worlds = []}) {
    if (worldName(lastWorld)) return worldName(lastWorld);
    return [...worlds].sort((a, b) => b.playSeconds - a.playSeconds)[0]?.name ?? null;
}

const EMPTY = () => ({v: 1, owner: null, migratedAt: null, pick: null, hidden: [], names: {}});

export class WorldStore {
    /** file: worlds.json, or null to keep it in memory (demo, tests). */
    constructor(file = null) {
        this.file = file;
        this.data = EMPTY();
        this.broken = false; // both copies unreadable: never choose an owner again
        if (!file) return;
        let found = false;
        for (const f of [file, `${file}.bak`]) {
            if (!existsSync(f)) continue;
            found = true;
            try {
                const d = JSON.parse(readFileSync(f, 'utf8'));
                if (d?.v !== 1) continue;
                this.data = {...EMPTY(), ...d};
                return;
            } catch { /* try the backup */
            }
        }
        this.broken = found;
    }

    save() {
        if (!this.file || this.broken) return;
        mkdirSync(path.dirname(this.file), {recursive: true});
        const tmp = `${this.file}.tmp`;
        writeFileSync(tmp, `${JSON.stringify(this.data, null, 2)}\n`);
        for (let i = 0; ; i++) {
            try {
                renameSync(tmp, this.file);
                break;
            } catch (e) {
                if (i >= 4) throw e; // Windows: another process may hold the file for a moment
            }
        }
        copyFileSync(this.file, `${this.file}.bak`);
    }

    set(change) {
        this.data = {...this.data, ...change};
        try {
            this.save();
        } catch { /* kept in memory until the next change */
        }
    }

    get owner() {
        return this.data.owner;
    }

    ensureOwner(candidate) {
        if (this.data.owner || this.broken || !candidate) return this.data.owner;
        this.set({owner: candidate, migratedAt: Date.now()});
        return candidate;
    }

    edit(name, {label, hidden}) {
        const d = this.data;
        const change = {};
        if (label !== undefined) {
            const names = {...d.names};
            if (label && label !== name) names[name] = label;
            else delete names[name];
            change.names = names;
        }
        if (hidden !== undefined) change.hidden = [...d.hidden.filter((n) => n !== name), ...(hidden ? [name] : [])];
        this.set(change);
    }

    forget(name) {
        const names = {...this.data.names};
        delete names[name];
        this.set({
            names,
            hidden: this.data.hidden.filter((n) => n !== name),
            pick: this.data.pick === name ? null : this.data.pick
        });
    }
}
