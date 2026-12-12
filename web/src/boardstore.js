// The Work data lives on the host (src/board.js, GET/POST /api/board): the host's own pages and every friend with the
// board scope read and write the same board. useStore (store.js) uses this for the five sc-work-* keys while the
// companion offers a board; otherwise they stay in localStorage as before.
//
// Each key has a revision. A write that meets a newer revision gets a 409 with the current value; the two are merged
// (lists by key, objects by name, the server's copy first) and the write is tried again.
import {message} from 'antd';

export const BOARD_KEYS = ['sc-work-done', 'sc-work-extra', 'sc-work-projects', 'sc-work-user', 'sc-work-phases'];
const BACKUP = 'sc-backup-pre-board:'; // a copy of the host's local Work data, taken once before it moves to the board

let mode = null; // null = not known yet, false = this companion has no board, true = board
let guest = null; // { name, scope } on a friend's link, else null
let board = {rev: 0, keys: {}};
let loaded = false;
let token = null; // which world's board is loaded
let loading = null;
let timer = null;
let flushing = false;
let tries = 0;
const pending = new Set();
const subs = new Set();
let told = 0;

const emit = () => subs.forEach((f) => f());
export const boardActive = () => mode === true && loaded;
export const boardGet = (name) => board.keys[name]?.value;
export const onBoard = (fn) => {
    subs.add(fn);
    return () => subs.delete(fn);
};
export const canWriteBoard = () => !guest || guest.scope === 'board';

export function configureBoard({guest: g}) {
    guest = g || null;
}

const emptyish = (v) => v == null || (Array.isArray(v) ? v.length === 0 : typeof v === 'object' ? Object.keys(v).length === 0 : false);
const idOf = (x) => (x && typeof x === 'object' ? x.key ?? x.id ?? JSON.stringify(x) : JSON.stringify(x));

/** Server's copy first, plus what only this page has. */
export function mergeValues(server, local) {
    if (Array.isArray(server) && Array.isArray(local)) {
        const seen = new Set(server.map(idOf));
        return [...server, ...local.filter((x) => !seen.has(idOf(x)))];
    }
    if (server && local && typeof server === 'object' && typeof local === 'object' && !Array.isArray(server) && !Array.isArray(local)) {
        return {...server, ...local};
    }
    return local;
}

async function post(set) {
    const r = await fetch('/api/board', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({set})});
    return {status: r.status, body: await r.json().catch(() => ({}))};
}

async function migrate(storeKey) {
    const set = {};
    for (const name of BOARD_KEYS) {
        if (board.keys[name]) continue;
        let v = null;
        try {
            v = JSON.parse(localStorage.getItem(storeKey(name)));
        } catch { /* nothing usable */
        }
        if (!emptyish(v)) set[name] = {rev: 0, value: v};
    }
    if (!Object.keys(set).length) return;
    try {
        for (const name of BOARD_KEYS) {
            const k = storeKey(name);
            const raw = localStorage.getItem(k);
            if (raw != null && localStorage.getItem(BACKUP + k) == null) localStorage.setItem(BACKUP + k, raw);
        }
    } catch { /* the board still gets the data; the copy was a bonus */
    }
    const r = await post(set).catch(() => null);
    if (r?.status === 200) {
        for (const [name, s] of Object.entries(set)) board.keys[name] = {rev: r.body.keys?.[name]?.rev ?? 1, value: s.value};
        board.rev = r.body.rev ?? board.rev;
    }
}

/** Load the board of the world named by `t` (the scoped key of one Work store). `storeKey` finds the local copy to move. */
export function loadBoard(t, storeKey = (n) => n) {
    token = t;
    loading = (async () => {
        const r = await fetch('/api/board').catch(() => null);
        if (token !== t) return;
        if (!r) return; // no answer: whatever was there stays
        if (r.status === 404) {
            mode = false;
            loaded = false;
            emit();
            return;
        }
        if (!r.ok) return;
        const d = await r.json();
        if (token !== t) return;
        const next = {rev: d.rev ?? 0, keys: {}};
        for (const [name, k] of Object.entries(d.keys || {})) next.keys[name] = {rev: k.rev, value: k.value};
        for (const name of pending) if (board.keys[name] && loaded) next.keys[name] = {...board.keys[name], rev: next.keys[name]?.rev ?? 0};
        board = next;
        mode = true;
        loaded = true;
        if (!guest) await migrate(storeKey);
        emit();
    })().catch(() => {
    });
    return loading;
}

/** An SSE `board` event, or a poll: reload unless it is our own change. */
export function noteBoard(d, storeKey) {
    if (d && Number.isFinite(d.rev) && d.rev <= board.rev && !pending.size) return;
    if (token) loadBoard(token, storeKey);
}

export function boardSet(name, value) {
    if (!canWriteBoard()) {
        if (Date.now() - told > 4000) {
            told = Date.now();
            message.info('Your link is view only.');
        }
        emit(); // put the old value back on screen
        return;
    }
    if (!loaded) return;
    board.keys[name] = {rev: board.keys[name]?.rev ?? 0, value};
    pending.add(name);
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
}

async function flush() {
    if (flushing) {
        timer = setTimeout(flush, 400);
        return;
    }
    if (!pending.size) return;
    flushing = true;
    const names = [...pending];
    pending.clear();
    const set = {};
    for (const n of names) set[n] = {rev: board.keys[n]?.rev ?? 0, value: board.keys[n]?.value};
    try {
        const r = await post(set);
        if (r.status === 200) {
            for (const n of names) if (board.keys[n]) board.keys[n].rev = r.body.keys?.[n]?.rev ?? board.keys[n].rev;
            board.rev = Math.max(board.rev, r.body.rev ?? 0);
            tries = 0;
        } else if (r.status === 409 && tries < 3) {
            tries++;
            for (const [n, cur] of Object.entries(r.body.keys || {})) board.keys[n] = {rev: cur.rev, value: mergeValues(cur.value, board.keys[n]?.value)};
            for (const n of names) pending.add(n);
            emit();
            timer = setTimeout(flush, 200);
        } else {
            tries = 0;
            message.error(r.body?.error || 'The board could not be saved.');
        }
    } catch {
        message.error('The board could not be saved.');
    } finally {
        flushing = false;
    }
}
