// Copies of the dedicated server's saves on this PC: <root>/<session>-<hash>/<YYYYMMDD-HHMMSS>-<save>.sav, the time
// being the save's own, which the copy keeps as its mtime. Only files of that pattern are ever rotated or listed.
// An empty <copy>.keep beside a copy marks one that was made by hand or before a delete on the server: it is never
// rotated and does not count.
import {createHash} from 'node:crypto';
import {mkdir, readdir, rm, stat, utimes, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {readSaveHeader} from './saveheader.js';

const COPY = /^\d{8}-\d{6}-.+\.sav$/;
const clean = (s, n) => String(s).replace(/[^\w -]+/g, '_').replace(/^\s+|\s+$/g, '').slice(0, n) || 'save';

/** A folder name per session that two different sessions never share, also after cleaning. */
export const folderOf = (session) => `${clean(session, 60)}-${createHash('sha1').update(String(session)).digest('hex').slice(0, 6)}`;

const pad = (n) => String(n).padStart(2, '0');
const stamp = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
};
export const copyName = (saveName, time) => `${stamp(time)}-${clean(saveName, 100)}.sav`;

export class DiskCopies {
    constructor(root) {
        this.root = root; // null: no per-user folder
        this.headers = new Map();
    }

    get folder() {
        return this.root;
    }

    /** Newest first: [{ id, name, time, size, session, playSeconds }]. */
    async list() {
        if (!this.root) return [];
        const out = [];
        for (const d of await readdir(this.root, {withFileTypes: true}).catch(() => [])) {
            if (!d.isDirectory() || d.name.startsWith('.')) continue;
            for (const f of await readdir(path.join(this.root, d.name)).catch(() => [])) {
                if (!COPY.test(f)) continue;
                const file = path.join(this.root, d.name, f);
                const s = await stat(file).catch(() => null);
                if (!s) continue;
                const key = `${file}|${s.mtimeMs}|${s.size}`;
                let h = this.headers.get(key);
                if (h === undefined) this.headers.set(key, h = await readSaveHeader(file));
                out.push({
                    id: `${d.name}/${f}`, name: h?.saveName || f.slice(16, -4), time: s.mtimeMs, size: s.size,
                    session: h?.sessionName ?? d.name.replace(/-[0-9a-f]{6}$/, ''), playSeconds: h?.playSeconds ?? null,
                });
            }
        }
        return out.sort((a, b) => b.time - a.time);
    }

    /** The file of a listed copy, or null. The id is never used as a path before it is found in the listing. */
    async fileOf(id) {
        const found = (await this.list()).find((c) => c.id === id);
        return found ? path.join(this.root, ...found.id.split('/')) : null;
    }

    /** Add one server save: `download(file)` writes it. Returns false when that copy is already there. */
    async add({session, name, time}, download) {
        if (!this.root) throw new Error('No per-user folder (APPDATA is not set)');
        const file = path.join(this.root, folderOf(session), copyName(name, time));
        if (await stat(file).catch(() => null)) return false;
        await mkdir(path.dirname(file), {recursive: true});
        await download(file);
        await utimes(file, new Date(time), new Date(time));
        return true;
    }

    /** Keep the copy of this save for good: rotation leaves it alone. */
    async mark({session, name, time}) {
        if (!this.root) return;
        await writeFile(path.join(this.root, folderOf(session), `${copyName(name, time)}.keep`), '');
    }

    async rotate(session, keep) {
        if (!this.root) return;
        const dir = path.join(this.root, folderOf(session));
        const all = await readdir(dir).catch(() => []);
        const files = all.filter((f) => COPY.test(f) && !all.includes(`${f}.keep`)).sort().reverse();
        for (const f of files.slice(keep)) await rm(path.join(dir, f), {force: true});
    }
}

/** In memory (--demo, tests): nothing is written. */
export class MemoryCopies {
    constructor(initial = []) {
        this.items = [...initial];
        this.folder = null;
    }

    async list() {
        return [...this.items].sort((a, b) => b.time - a.time);
    }

    async fileOf(id) {
        return this.items.some((c) => c.id === id) ? id : null;
    }

    async add({session, name, time, playSeconds = null}) {
        const id = `${folderOf(session)}/${copyName(name, time)}`;
        if (this.items.some((c) => c.id === id)) return false;
        this.items.push({id, name, time, size: 6100000, session, playSeconds});
        return true;
    }

    async mark({session, name, time}) {
        const c = this.items.find((x) => x.id === `${folderOf(session)}/${copyName(name, time)}`);
        if (c) c.keep = true;
    }

    async rotate(session, keep) {
        const mine = (await this.list()).filter((c) => c.session === session && !c.keep).slice(keep);
        this.items = this.items.filter((c) => !mine.includes(c));
    }
}
