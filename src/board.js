// Shared Work board: the Work page's data per world, kept on the host so every browser that opens the companion sees the
// same tasks. Each key has its own revision. A write says which revision it was made from and is refused (409, nothing
// applied) when any of its keys has moved on, so two browsers cannot silently overwrite each other.
//
// Storage: with a dir, one file per world, board-<first 16 hex of sha256(world)>.json, so the world name never becomes
// part of a path. Memory only when dir is null.
import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import path from 'node:path';

export const BOARD_KEYS = ['sc-work-done', 'sc-work-extra', 'sc-work-projects', 'sc-work-user', 'sc-work-phases'];

const MAX_VALUE_BYTES = 200000;
const MAX_STRING = 2000;
const MAX_DEPTH = 8; // nested objects or arrays, the top level counting as 1
const MAX_USER = 500;
const MAX_PROJECTS = 100;
const MAX_FILE_BYTES = 1000000;
const MAX_WORLD = 200;
const MAX_BY = 40;
const ARRAY_KEYS = new Set(['sc-work-user', 'sc-work-projects']);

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

// Strings (and object keys) at most MAX_STRING chars, containers nested at most MAX_DEPTH deep.
function shapeOk(v, depth) {
    if (typeof v === 'string') return v.length <= MAX_STRING;
    if (v === null || typeof v !== 'object') return true;
    if (depth > MAX_DEPTH) return false;
    if (Array.isArray(v)) return v.every((item) => shapeOk(item, depth + 1));
    return Object.keys(v).every((k) => k.length <= MAX_STRING && shapeOk(v[k], depth + 1));
}

function valueOk(name, value) {
    const text = JSON.stringify(value);
    if (text === undefined || Buffer.byteLength(text, 'utf8') > MAX_VALUE_BYTES) return false;
    if (ARRAY_KEYS.has(name)) {
        if (!Array.isArray(value)) return false;
        if (value.length > (name === 'sc-work-user' ? MAX_USER : MAX_PROJECTS)) return false;
    } else if (!isPlainObject(value)) {
        return false;
    }
    return shapeOk(value, 1);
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
        try {
            const data = JSON.parse(readFileSync(path.join(this.#dir, fileName(world)), 'utf8'));
            const keys = {};
            if (data && isPlainObject(data.keys)) {
                for (const [name, entry] of Object.entries(data.keys)) {
                    if (BOARD_KEYS.includes(name) && isPlainObject(entry) && Number.isSafeInteger(entry.rev)) keys[name] = entry;
                }
            }
            return keys;
        } catch (e) {
            if (e.code !== 'ENOENT') { // broken or unreadable: keep a copy, the next write replaces the file
                try {
                    copyFileSync(path.join(this.#dir, fileName(world)), path.join(this.#dir, `${fileName(world)}.broken-${Date.now()}`));
                } catch { /* nothing to copy */
                }
            }
            return {}; // missing or unreadable: an empty board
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
