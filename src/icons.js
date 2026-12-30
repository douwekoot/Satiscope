// Item icons, cached locally. Order: local cache (USER_DIR/assets/icons/<ItemClass>.png) -> FRM's Icons folder on disk, when
// there is one (read-only, no request to FRM) -> the Satisfactory wiki (one background job at a time, atomic temp+rename).
// Cache misses return null immediately so requests and startup never block; a failed lookup backs off for `missMs`.
// Game art stays on the user's PC (docs/licences.md) and is never committed or shipped.
import {mkdir, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';

const CLASS = /^[A-Za-z0-9_]{1,80}$/;
const WIKI_NAME = /^[A-Za-z0-9][A-Za-z0-9_.\-']{0,79}$/;
const FRM_ICON_PATHS = [
    ['FactoryGame', 'Mods', 'FicsitRemoteMonitoring', 'Icons'],
    ['FactoryGame', 'Mods', 'GameFeatures', 'FicsitRemoteMonitoring', 'Icons'],
];
const WIKI_BASE = 'https://satisfactory.wiki.gg/images/';
const USER_AGENT = 'Satiscope';
const MAX_PNG_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10 * 1000;
export const MISS_MS = 10 * 60 * 1000;

export const isPng = (buf) =>
    Buffer.isBuffer(buf) && buf.length >= 8
    && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;

/** Safe Satisfactory wiki image stem derived only from an official item display name, or null. */
export function wikiNameOf(displayName) {
    if (typeof displayName !== 'string') return null;
    const stem = displayName.replace(/[™®]/g, '').trim().replace(/\s+/g, '_');
    if (!stem || stem.includes('..') || !WIKI_NAME.test(stem)) return null;
    return stem;
}

/** Download one item PNG from the Satisfactory wiki. Returns Buffer or null; never throws and never retries. */
export async function fetchWikiIcon(cls, displayName, {fetchFn = fetch, timeoutMs = FETCH_TIMEOUT_MS} = {}) {
    const stem = wikiNameOf(displayName);
    if (!stem) return null;
    try {
        const res = await fetchFn(`${WIKI_BASE}${encodeURIComponent(stem)}.png`, {
            headers: {'User-Agent': USER_AGENT},
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res?.ok) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        if (!isPng(buf) || buf.length > MAX_PNG_BYTES) return null;
        return buf;
    } catch {
        return null;
    }
}

export class IconStore {
    #tail = Promise.resolve();
    #seq = 0;

    /**
     * @param cacheDir   folder for the cached PNGs (null = no icons)
     * @param gameDirs   Satisfactory install folders (deps.js findGameDirs), where FRM's Icons folder may be (read-only)
     * @param recipes    RecipeBook: display name <-> item class (refreshes automatically when recipes.items grows)
     * @param fetchIcon  async (cls, displayName) => Buffer | null (defaults to wiki; null disables remote source)
     * @param missMs     wait time before retrying a failed lookup
     */
    constructor({cacheDir = null, gameDirs = [], recipes = null, fetchIcon = fetchWikiIcon, missMs = MISS_MS, now = Date.now} = {}) {
        Object.assign(this, {cacheDir, gameDirs, recipes, fetchIcon, missMs, now});
        this.miss = new Map(); // class -> time of the last miss
        this.pending = new Set(); // classes currently queued or downloading
        this.byName = null;
        this.byNameSize = -1;
    }

    /** Item class for a class name or a display name; null when unknown. */
    classOf(key) {
        const s = String(key ?? '');
        if (/^Desc_[A-Za-z0-9_]+_C$/.test(s) && CLASS.test(s)) return s;
        const items = this.recipes?.items;
        if (!items) return null;
        const buildings = this.recipes.buildings ?? new Map();
        if (!this.byName || this.byNameSize !== items.size + buildings.size) {
            // Buildings share the Desc_ class their build item has, which is also the icon's file name.
            this.byName = new Map([
                ...[...buildings].map(([cls, b]) => [b.name, cls.replace(/^Build_/, 'Desc_')]),
                ...[...items].map(([cls, i]) => [i.name, cls]),
            ]);
            this.byNameSize = items.size + buildings.size;
        }
        const cls = this.byName.get(s) ?? null;
        return cls && CLASS.test(cls) ? cls : null;
    }

    /** Official display name for a validated item class from RecipeBook, or null. */
    displayNameOf(cls) {
        const name = this.recipes?.items?.get(cls)?.name ?? this.recipes?.buildings?.get(cls.replace(/^Desc_/, 'Build_'))?.name;
        return typeof name === 'string' && name ? name : null;
    }

    /** PNG bytes for an item (class or display name) if cached, else null (queues one background fetch). */
    async get(key) {
        const cls = this.classOf(key);
        if (!cls || !CLASS.test(cls) || !this.cacheDir) return null;
        const file = path.join(this.cacheDir, `${cls}.png`);
        try {
            return await readFile(file);
        } catch { /* not cached yet */
        }
        if (this.now() - (this.miss.get(cls) ?? -Infinity) < this.missMs) return null;
        this.#enqueue(cls);
        return null;
    }

    /** Resolves when all queued background fetches have settled (useful in tests and batch checks). */
    idle() {
        return this.#tail;
    }

    #enqueue(cls) {
        if (this.pending.has(cls)) return;
        this.pending.add(cls);
        const run = this.#tail.then(() => this.#fill(cls));
        this.#tail = run.catch(() => {});
    }

    async #fill(cls) {
        const file = path.join(this.cacheDir, `${cls}.png`);
        try {
            // Another job or external cache write may have populated it meanwhile.
            try {
                await readFile(file);
                return;
            } catch { /* still missing */
            }
            let buf = await this.#readFrmIcon(cls);
            if (!buf && typeof this.fetchIcon === 'function') {
                const displayName = this.displayNameOf(cls);
                if (displayName) {
                    try {
                        const got = await this.fetchIcon(cls, displayName);
                        if (Buffer.isBuffer(got) && got.length > 0 && got.length <= MAX_PNG_BYTES) buf = got;
                    } catch { /* counts as a miss */
                    }
                }
            }
            if (!buf) {
                this.miss.set(cls, this.now());
                return;
            }
            await this.#writeAtomic(file, buf);
            this.miss.delete(cls);
        } finally {
            this.pending.delete(cls);
        }
    }

    async #readFrmIcon(cls) {
        for (const dir of this.gameDirs) {
            for (const sub of FRM_ICON_PATHS) {
                try {
                    const buf = await readFile(path.join(dir, ...sub, `${cls}.png`));
                    if (buf.length > 0 && buf.length <= MAX_PNG_BYTES) return buf;
                } catch { /* not in this install */
                }
            }
        }
        return null;
    }

    async #writeAtomic(file, buf) {
        await mkdir(this.cacheDir, {recursive: true});
        const tmp = `${file}.${process.pid}.${++this.#seq}.tmp`;
        try {
            await writeFile(tmp, buf);
            await rename(tmp, file);
        } catch (err) {
            await rm(tmp, {force: true}).catch(() => {});
            throw err;
        }
    }

    /** How many icons are cached on disk (for the Settings page and tests). */
    async info() {
        let cached = 0;
        try {
            cached = (await readdir(this.cacheDir)).filter((f) => f.endsWith('.png')).length;
        } catch { /* none yet */
        }
        return {cached};
    }
}
