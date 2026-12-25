// Shared Work board: the Work page's data per world, kept on the host so every browser that opens the companion sees the
// same tasks. Each key has its own revision. A write says which revision it was made from and is refused (409, nothing
// applied) when any of its keys has moved on, so two browsers cannot silently overwrite each other.
//
// Storage: with a dir, one file per world, board-<first 16 hex of sha256(world)>.json, so the world name never becomes
// part of a path. Memory only when dir is null.
import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {valueOk} from './boardlimits.js';

export const BOARD_KEYS = ['sc-work-done', 'sc-work-extra', 'sc-work-projects', 'sc-work-user', 'sc-work-phases'];

const MAX_FILE_BYTES = 1000000;
const MAX_WORLD = 200;
const MAX_BY = 40;

const READ_ERROR = 'The board change could not be read';
const TOO_LARGE = 'That is too large for the board';
const FULL = 'The board is full';
const STALE = 'Someone changed this. Reload and try again.';

const fail = (status, error) => ({status, body: {error}});
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function worldName(world) {
    return typeof world === 'string' && world.length <= MAX_WORLD ? world : 'default';
}

function fileName(world) {
    return `board-${createHash('sha256').update(world, 'utf8').digest('hex').slice(0, 16)}.json`;
}

/** What pages hear after a write: which keys moved on, and to which revision. */
export const boardEvent = (world, body) => ({
    world, rev: body?.rev ?? null, keys: Object.fromEntries(Object.entries(body?.keys || {}).map(([k, v]) => [k, v.rev])),
});

export class BoardStore {
    #dir;
    #now;
    #worlds = new Map(); // world -> {key: {rev, value, updatedAt, by}}, loaded on first use

    constructor({dir = null, now = Date.now} = {}) {
        this.#dir = dir;
        this.#now = now;
    }

    #board(world) {
        if (!this.#worlds.has(world)) this.#worlds.set(world, this.#load(world));
        return this.#worlds.get(world);
    }

    #load(world) {
        if (!this.#dir) return {};
        const file = path.join(this.#dir, fileName(world));
        let text;
        try {
            text = readFileSync(file, 'utf8');
        } catch (e) {
            if (e.code === 'ENOENT') return {};
            throw e; // locked for a moment, say: an empty board here would be written over the real one
        }
        try {
            const data = JSON.parse(text);
            if (!isPlainObject(data?.keys)) throw new Error('No board in this file');
            const keys = {};
            for (const [name, entry] of Object.entries(data.keys)) {
                if (BOARD_KEYS.includes(name) && isPlainObject(entry) && Number.isSafeInteger(entry.rev)) keys[name] = entry;
            }
            return keys;
        } catch {
            copyFileSync(file, `${file}.broken-${Date.now()}`); // broken: the next write replaces the file, so no copy means no board
            return {};
        }
    }

    #persist(world, text) {
        mkdirSync(this.#dir, {recursive: true});
        const file = path.join(this.#dir, fileName(world));
        const tmp = path.join(this.#dir, `.${fileName(world)}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
        try {
            writeFileSync(tmp, text, {mode: 0o600});
            renameSync(tmp, file);
        } catch (err) {
            try {
                unlinkSync(tmp);
            } catch {
                // the temp file was never made
            }
            throw err;
        }
    }

    /** Keeps a copy of a world's board file as it is now, as board-<hash>.json.before-editors. */
    backup(world) {
        if (!this.#dir) return;
        const file = path.join(this.#dir, fileName(worldName(world)));
        try {
            copyFileSync(file, `${file}.before-editors`);
        } catch { /* no board yet */
        }
    }

    /** Delete a world's board, with the copies made of its file. */
    forget(world) {
        const name = worldName(world);
        this.#worlds.delete(name);
        if (!this.#dir) return;
        const file = fileName(name);
        let all = [];
        try {
            all = readdirSync(this.#dir);
        } catch { /* no boards yet */
        }
        for (const f of all) if (f === file || f.startsWith(`${file}.`)) rmSync(path.join(this.#dir, f), {force: true});
    }

    read(world) {
        const name = worldName(world);
        const keys = this.#board(name);
        const out = {};
        let rev = 0;
        for (const k of BOARD_KEYS) {
            if (!Object.hasOwn(keys, k)) continue;
            out[k] = {rev: keys[k].rev, value: keys[k].value};
            rev = Math.max(rev, keys[k].rev);
        }
        return {world: name, rev, keys: out};
    }

    /** How many tasks of your own a world's board holds; null when it has none or cannot be read. */
    taskCount(world) {
        try {
            const list = this.read(world).keys['sc-work-user']?.value;
            return Array.isArray(list) ? list.length : null;
        } catch {
            return null;
        }
    }

    /** read() and write() throw when the board's file cannot be read or written: nothing is changed then. */
    write(world, body, who) {
        const name = worldName(world);
        const set = isPlainObject(body) ? body.set : undefined;
        if (!isPlainObject(set) || Object.keys(set).length === 0) return fail(400, READ_ERROR);
        for (const k of Object.keys(set)) {
            const entry = set[k];
            if (!BOARD_KEYS.includes(k) || !isPlainObject(entry) || !Number.isSafeInteger(entry.rev) || entry.rev < 0 || !('value' in entry)) {
                return fail(400, READ_ERROR);
            }
        }
        for (const k of Object.keys(set)) {
            if (!valueOk(k, set[k].value)) return fail(400, TOO_LARGE);
        }

        const keys = this.#board(name);
        const stale = {};
        for (const k of Object.keys(set)) {
            const has = Object.hasOwn(keys, k);
            const current = has ? keys[k].rev : 0;
            if (set[k].rev !== current) stale[k] = {rev: current, value: has ? keys[k].value : null};
        }
        if (Object.keys(stale).length) return {status: 409, body: {error: STALE, keys: stale}};

        const by = who && typeof who.name === 'string' && who.name ? who.name.slice(0, MAX_BY) : 'Host';
        const now = this.#now();
        const next = {...keys};
        for (const k of Object.keys(set)) next[k] = {rev: set[k].rev + 1, value: set[k].value, updatedAt: now, by};

        const text = JSON.stringify({world: name, keys: next});
        if (Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) return fail(413, FULL);
        if (this.#dir) this.#persist(name, text);
        this.#worlds.set(name, next);

        const rev = Math.max(0, ...Object.values(next).map((e) => e.rev));
        const out = {};
        for (const k of Object.keys(set)) out[k] = {rev: next[k].rev};
        return {status: 200, body: {rev, keys: out}};
    }
}
