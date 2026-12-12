// Item icons from the game, through FRM's own Icons folder.
// FRM writes <Satisfactory>/FactoryGame/Mods/FicsitRemoteMonitoring/Icons/<ItemClass>.png (docs: "icons"). Reading that
// folder from disk needs no request to FRM, so it cannot disturb the game. Icons are copied once to
// USER_DIR/assets/icons and served from there, so they also show while the game is closed. Never committed.
import {copyFile, mkdir, readFile, readdir} from 'node:fs/promises';
import path from 'node:path';

const CLASS = /^[A-Za-z0-9_]{1,80}$/;
const FRM_ICONS = ['FactoryGame', 'Mods', 'FicsitRemoteMonitoring', 'Icons'];
const MISS_MS = 60 * 1000;

export class IconStore {
    /**
     * @param cacheDir  folder for the copies (null = no icons)
     * @param gameDirs  Satisfactory install folders (deps.js findGameDirs)
     * @param recipes   RecipeBook: display name -> item class
     */
    constructor({cacheDir = null, gameDirs = [], recipes = null, now = Date.now} = {}) {
        Object.assign(this, {cacheDir, gameDirs, recipes, now});
        this.miss = new Map(); // class -> time of the last miss
        this.byName = null;
        this.byNameSize = -1;
    }

    /** Item class for a class name or a display name; null when unknown. */
    classOf(key) {
        const s = String(key ?? '');
        if (/^Desc_[A-Za-z0-9_]+_C$/.test(s)) return s;
        const items = this.recipes?.items;
        if (!items) return null;
        if (!this.byName || this.byNameSize !== items.size) {
            this.byName = new Map([...items].map(([cls, i]) => [i.name, cls]));
            this.byNameSize = items.size;
        }
        return this.byName.get(s) ?? null;
    }

    /** PNG bytes for an item (class or display name), or null. */
    async get(key) {
        const cls = this.classOf(key);
        if (!cls || !CLASS.test(cls) || !this.cacheDir) return null;
        const file = path.join(this.cacheDir, `${cls}.png`);
        try {
            return await readFile(file);
        } catch { /* not cached yet */
        }
        if (this.now() - (this.miss.get(cls) ?? -Infinity) < MISS_MS) return null;
        for (const dir of this.gameDirs) {
            try {
                await mkdir(this.cacheDir, {recursive: true});
                await copyFile(path.join(dir, ...FRM_ICONS, `${cls}.png`), file);
                return await readFile(file);
            } catch { /* not in this install */
            }
        }
        this.miss.set(cls, this.now());
        return null;
    }

    /** How many icons FRM has on disk and how many are cached (for the Settings page and tests). */
    async info() {
        let cached = 0;
        try {
            cached = (await readdir(this.cacheDir)).filter((f) => f.endsWith('.png')).length;
        } catch { /* none yet */
        }
        return {cached};
    }
}
