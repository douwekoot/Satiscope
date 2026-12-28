// The Work data lives on the host (src/board.js, GET/POST /api/board): the host's own pages and every friend with the
// board scope read and write the same board. useStore (store.js) uses this for the five sc-work-* keys while the
// companion offers a board; otherwise they stay in localStorage as before.
//
// Each key has a revision, and `base` holds the value the server had at that revision. When someone else's change comes
// in while an edit here is not saved yet (a 409, or a reload), the two are merged from that base (boardmerge.js).
// A write names the world it was made in, so an edit still waiting when the world changes goes to its own board.
// Nothing made here is dropped without a message: a store the board does not take yet stays in this browser (`kept`),
// and what is not saved when the page closes waits in localStorage for the next visit (`stash`).
import {merge3} from './boardmerge.js';
import {isShared} from './worldscope.js';
import {MAX_BODY_BYTES, bytesOf, valueOk} from '../../src/boardlimits.js';

export const BOARD_KEYS = ['sc-work-done', 'sc-work-extra', 'sc-work-projects', 'sc-work-user', 'sc-work-phases'];
const BACKUP = 'sc-backup-pre-board:'; // a copy of the host's local Work data, taken once before it moves to the board
const KEPT = 'sc-board-kept:'; // marks local Work data the board did not take yet
const UNSENT = 'sc-board-unsent:'; // edits a closing page could not save for certain
const SAVE_MS = 400;
const RETRY_MAX_MS = 30000;
const NOT_SAVED = 'The board could not be saved.';
const TOO_LARGE = 'That is too large for the board';

const blank = (token) => ({
    token, // which world was asked for (the scoped key of one Work store)
    world: null, // the world the server says this board belongs to
    loaded: false,
    keys: {}, // name -> { rev, value, base }
    pending: new Set(), // edited here, not sent yet
    sending: new Set(), // in the request on its way
    sent: {}, // name -> the value in that request
    timer: null,
    tries: 0,
    fails: 0,
    local: Object.fromEntries(BOARD_KEYS.map((n) => [n, localKey(n)])), // the browser's own copy of each store
    kept: new Map(), // name -> { first, tried, marked, mem }: stores that still live in this browser
    server: {}, // name -> { rev, value } the board holds for a kept store
    moving: null,
    moveTimer: null,
    misses: 0, // failed first loads
    told: false, // said that a store stays here
    stashed: new Set(), // the UNSENT entries that hold edits of this board
    stashKey: null,
});

let mode = null; // null = not known yet, false = this companion has no board, true = board
let guest = null; // { name, scope } on a friend's link, else null
let friend = null; // { scope } while a factory a friend shares with you is on screen, else null: that board is theirs
let notify = {info: () => {}, error: () => {}};
let localKey = (n) => n; // finds the browser's own copy of a store, to move it to the board
let board = blank(null);
const left = new Set(); // boards of other worlds with an edit still on its way
let reload = null;
const subs = new Set();
let told = 0;
let closing = false; // the page is being left: the last request must outlive it

const emit = () => subs.forEach((f) => f());
export const boardActive = () => mode === true;
export const boardGet = (name) => (board.kept.has(name) ? keptValue(board, name) : board.keys[name]?.value);
/** Would the board turn this value down? Never for a store that still lives in this browser. */
export const boardRefuses = (name, value) => mode === true && !board.kept.has(name) && !valueOk(name, value);
export const onBoard = (fn) => {
    subs.add(fn);
    return () => subs.delete(fn);
};
export const canWriteBoard = () => (guest ?? friend)?.scope !== 'read';
// A board on someone else's PC: the Work data of this browser never moves there.
const theirs = (b) => !!guest || isShared(b.token?.slice('world:'.length));

/** Called before the board it is about is loaded. What is not named stays as it is. */
export function configureBoard({guest: g, friend: f, notify: n}) {
    const could = canWriteBoard();
    if (g !== undefined) guest = g;
    if (f !== undefined) friend = f;
    if (n) notify = n;
    if (could !== canWriteBoard()) emit(); // the edit controls come or go
}

const emptyish = (v) => v == null || (Array.isArray(v) ? v.length === 0 : typeof v === 'object' ? Object.keys(v).length === 0 : false);

async function post(b, set) {
    const r = await fetch('/api/board', {
        method: 'POST',
        keepalive: closing,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({...(b.world ? {world: b.world} : {}), set}),
    });
    return {status: r.status, body: await r.json().catch(() => ({}))};
}

/** The server's copy of one key: taken as it is, or merged with an edit made here that it does not hold yet. */
function take(b, name, rev, value) {
    const k = b.keys[name];
    if (k && k.rev > rev) return; // an answer from before our last save
    const dirty = k && (b.pending.has(name) || b.sending.has(name));
    // The server may already hold what is still on its way: then only what changed here since is new.
    const base = dirty && b.sending.has(name) && JSON.stringify(b.sent[name]) === JSON.stringify(value) ? value : k?.base;
    b.keys[name] = {rev, base: value, value: dirty ? merge3(base, value, k.value) : value};
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const noAnswer = (r) => !r || r.status >= 500 || r.status === 429;

function readLocal(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null; // nothing usable
    }
}

function writeLocal(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch {
        return false; // full or blocked
    }
}

function dropLocal(key) {
    try {
        localStorage.removeItem(key);
    } catch { /* it is only read again */
    }
}

// --- Work data that still lives in this browser (host only) ---
const keptValue = (b, name) => {
    const k = b.kept.get(name);
    return k.mem !== undefined ? k.mem : readLocal(b.local[name]) ?? undefined;
};

function setKept(b, name, value) {
    const k = b.kept.get(name);
    k.mem = undefined;
    if (writeLocal(b.local[name], value)) return;
    k.mem = value;
    notify.error('Your Work list could not be saved in this browser.');
}

const isMarked = (b, name) => !!(b.kept.get(name)?.marked || readLocal(KEPT + b.local[name]));

function mark(b, name) {
    if (!writeLocal(KEPT + b.local[name], true)) b.kept.get(name).marked = true;
}

// Local data stays in use until the board has it. A board that has the store already wins, unless this browser's copy is
// marked as never moved.
function keepLocal(b, name, server) {
    if (theirs(b)) return false;
    if (b.kept.has(name)) return true;
    const own = readLocal(b.local[name]);
    if (b.keys[name]?.rev || emptyish(own) || (server?.rev && !isMarked(b, name))) return false;
    b.kept.set(name, {first: own, tried: []});
    if (b.pending.delete(name)) setKept(b, name, merge3(undefined, own, b.keys[name].value)); // edited before the board was loaded
    delete b.keys[name];
    try {
        if (localStorage.getItem(BACKUP + b.local[name]) == null) localStorage.setItem(BACKUP + b.local[name], localStorage.getItem(b.local[name]));
    } catch { /* the original stays too; the copy was a bonus */
    }
    return true;
}

function release(b, name, rev, value) {
    b.kept.delete(name);
    dropLocal(KEPT + b.local[name]);
    if (rev) b.keys[name] = {rev, base: value, value};
}

function moveLater(b, ms) {
    clearTimeout(b.moveTimer);
    b.moveTimer = setTimeout(() => {
        if (board !== b) return; // the next visit to that world goes on with it
        if (b.moving) moveLater(b, ms);
        else migrate(b);
    }, ms);
}

const migrate = (b) => (b.moving ??= moveAll(b).finally(() => {
    b.moving = null;
    if (board === b) emit();
}));

// Moves each local store to the board on its own, so one the board does not take holds nothing else back.
async function moveAll(b) {
    let retry = false;
    for (const name of [...b.kept.keys()]) {
        for (let i = 0; i < 5 && b.kept.has(name); i++) {
            const k = b.kept.get(name);
            const own = keptValue(b, name);
            const server = b.server[name] ?? {rev: 0, value: null};
            const moved = server.rev > 0 && !isMarked(b, name); // another window moved it: only what changed here since is new
            // Where this browser's copy and the board's last agreed; undefined = never, then both are kept.
            const base = moved ? k.first : k.tried.find((x) => same(x.want, server.value))?.own;
            const nothing = own == null || (emptyish(own) && !moved);
            const want = nothing ? server.value : server.rev ? merge3(base, server.value, own) : own;
            if (nothing || same(want, server.value)) {
                release(b, name, server.rev, server.value);
                break;
            }
            let r = null;
            if (valueOk(name, want)) {
                k.tried.push({own, want}); // the board may hold it although no answer came
                r = await post(b, {[name]: {rev: server.rev, value: want}}).catch(() => null);
                if (r?.status === 200) {
                    const now = keptValue(b, name);
                    release(b, name, r.body.keys?.[name]?.rev ?? server.rev + 1, want);
                    if (!same(now, own)) { // edited while it was on its way
                        b.keys[name].value = merge3(own, want, now);
                        b.pending.add(name);
                        later(b);
                    }
                    break;
                }
                mark(b, name);
                if (r?.status === 409 && r.body.keys?.[name]) {
                    b.server[name] = r.body.keys[name];
                    continue;
                }
                if (noAnswer(r)) {
                    retry = true;
                    break;
                }
            }
            mark(b, name);
            if (!b.told) notify.error('Your Work list is too large to share, so it stays in this browser.');
            b.told = true;
            break;
        }
    }
    if (!retry) return;
    if (!b.fails++) notify.error(`${NOT_SAVED} Trying again.`);
    moveLater(b, Math.min(2000 * 2 ** (b.fails - 1), RETRY_MAX_MS));
}

// --- edits a closing page may not get saved ---
function dropStash(b) {
    for (const key of b.stashed) dropLocal(key);
    b.stashed.clear();
}

function stash(b) {
    const names = new Set([...b.sending, ...b.pending]);
    if (!names.size) return true;
    b.stashKey ??= UNSENT + Math.random().toString(36).slice(2);
    b.stashed.add(b.stashKey);
    return writeLocal(b.stashKey, {
        world: b.world, token: b.token,
        set: Object.fromEntries([...names].map((n) => [n, {base: b.keys[n].base, value: b.keys[n].value, sent: b.sending.has(n) ? b.sent[n] : undefined}])),
    });
}

// Edits left by a page that closed. Where someone changed the same field since, theirs stays: these may be old.
function restore(b) {
    if (!canWriteBoard()) return;
    for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(UNSENT) || b.stashed.has(key)) continue;
        const old = readLocal(key);
        if (!old?.set || (old.world ? old.world !== b.world : old.token !== b.token)) continue;
        const next = {};
        for (const [name, s] of Object.entries(old.set)) {
            if (!BOARD_KEYS.includes(name) || s?.value == null) continue;
            const now = b.kept.has(name) ? keptValue(b, name) : b.keys[name]?.value;
            const base = s.sent !== undefined && same(s.sent, now) ? s.sent : s.base;
            const value = now == null ? s.value : merge3(base, s.value, now);
            if (!same(value, now)) next[name] = value;
        }
        if (Object.entries(next).some(([name, value]) => boardRefuses(name, value))) {
            notify.error(TOO_LARGE); // it stays where it is, for when the list is shorter
            continue;
        }
        b.stashed.add(key);
        for (const [name, value] of Object.entries(next)) {
            if (b.kept.has(name)) setKept(b, name, value);
            else {
                b.keys[name] = {rev: b.keys[name]?.rev ?? 0, base: b.keys[name]?.base, value};
                b.pending.add(name);
            }
        }
    }
    if (!b.pending.size && !b.sending.size) dropStash(b);
}

// Another world's board takes over the page. What was not saved yet still goes to the board it belongs to.
function leave(b) {
    if (b.pending.size || b.sending.size) left.add(b);
    if (b.pending.size) flush(b);
}

/** Load the board of the world named by `t`. `storeKey` finds the local copy to move. */
export function loadBoard(t, storeKey = localKey) {
    localKey = storeKey;
    clearTimeout(reload);
    if (board.token !== t) {
        const old = board;
        board = blank(t);
        leave(old);
        if (mode) emit();
    }
    return fetchBoard(t).catch(() => {
    });
}

async function fetchBoard(t) {
    const r = await fetch('/api/board').catch(() => null);
    if (board.token !== t) return;
    if (r?.status === 404) {
        mode = false;
        for (const n of board.pending) writeLocal(board.local[n], merge3(undefined, readLocal(board.local[n]), board.keys[n].value)); // edited before this was known
        board.pending.clear();
        emit();
        return;
    }
    if (!r?.ok) {
        // No answer: what is on screen stays. A board that never loaded is asked for again. One that did not answer is still
        // a board: an edit made now waits for it, instead of ending up in this browser only.
        if (mode === null && noAnswer(r)) {
            mode = true;
            emit();
        }
        if (mode && !board.loaded) {
            if (++board.misses === 2) notify.error('The Work board could not be read. Trying again.');
            reload = setTimeout(() => loadBoard(t), 3000);
        }
        return;
    }
    const d = await r.json();
    if (board.token !== t) return;
    if (!guest && isShared(d.world) !== theirs(board)) return; // the companion has switched already: the status that says so loads the right board
    if (board.world && d.world && board.world !== d.world) { // a friend's page: the host plays another world now
        const old = board;
        board = blank(t);
        leave(old);
    }
    const b = board;
    b.world = d.world ?? null;
    mode = true;
    for (const name of BOARD_KEYS) {
        const k = d.keys?.[name];
        if (keepLocal(b, name, k)) b.server[name] = k;
        else if (k) take(b, name, k.rev, k.value);
    }
    b.loaded = true;
    restore(b);
    if (b.kept.size) {
        if (board === b) emit();
        await migrate(b);
    }
    if (b.pending.size) later(b);
    if (board === b) emit();
}

/** An SSE `board` event ({ world, keys: { name: rev } }), or a poll (null): reload unless everything in it is known. */
export function noteBoard(d, storeKey) {
    if (!board.token) return;
    const known = d?.keys && d.world === board.world
        && Object.entries(d.keys).every(([name, rev]) => (board.keys[name]?.rev ?? 0) >= rev);
    if (!known) loadBoard(board.token, storeKey);
}

/** Save an edit. False when it was turned down: the old value is back on screen then. */
export function boardSet(name, value) {
    if (!canWriteBoard()) {
        if (Date.now() - told > 4000) {
            told = Date.now();
            notify.info(guest ? 'Your link is view only.' : 'This factory is view only.');
        }
        emit(); // put the old value back on screen
        return false;
    }
    if (board.kept.has(name)) {
        setKept(board, name, value);
        moveLater(board, SAVE_MS);
        return true;
    }
    if (!valueOk(name, value)) {
        notify.error(TOO_LARGE);
        emit();
        return false;
    }
    const k = board.keys[name];
    board.keys[name] = {rev: k?.rev ?? 0, base: k?.base, value};
    board.pending.add(name);
    if (board.loaded) later(board);
    return true;
}

if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
        closing = true;
        for (const b of [board, ...left]) {
            stash(b); // the last request may be refused (a browser sends at most 64 KB then) or never be answered
            if (b.world) flush(b);
        }
    });
    window.addEventListener('pageshow', () => {
        closing = false;
        for (const b of [board, ...left]) if (b.pending.size && b.loaded) later(b);
    });
}

function later(b, ms = SAVE_MS) {
    clearTimeout(b.timer);
    b.timer = setTimeout(() => flush(b), ms);
}

async function flush(b) {
    clearTimeout(b.timer);
    if (b.sending.size || !b.pending.size) return; // a request on its way looks again when it is done
    if (!b.world) { // left before its board was ever loaded: kept for the next visit to that world
        if (!stash(b)) notify.error(NOT_SAVED);
        b.pending.clear();
        left.delete(b);
        return;
    }
    const names = [];
    let size = 2000; // the rest of the request
    for (const n of b.pending) {
        size += bytesOf(b.keys[n].value);
        if (names.length && size > MAX_BODY_BYTES) break; // the others go with the next one
        names.push(n);
        b.pending.delete(n);
    }
    b.sending = new Set(names);
    const set = Object.fromEntries(names.map((n) => [n, {rev: b.keys[n].rev, value: b.keys[n].value}]));
    b.sent = Object.fromEntries(names.map((n) => [n, set[n].value]));
    let r = null;
    try {
        r = await post(b, set);
    } catch { /* no answer */
    }
    let wait = SAVE_MS;
    let refused = null;
    if (r?.status === 200) {
        b.tries = b.fails = 0;
        for (const n of names) {
            const rev = r.body.keys?.[n]?.rev ?? set[n].rev + 1;
            if (rev > b.keys[n].rev) Object.assign(b.keys[n], {rev, base: set[n].value});
        }
    } else if (r?.status === 409 && r.body.keys && b.tries < 5) {
        b.tries++;
        for (const [n, cur] of Object.entries(r.body.keys)) take(b, n, cur.rev, cur.value);
        for (const n of names) b.pending.add(n);
        wait = 200;
        if (board === b) emit();
    } else if (noAnswer(r)) {
        if (!b.fails++) notify.error(`${NOT_SAVED} Trying again.`);
        for (const n of names) b.pending.add(n);
        wait = Math.min(2000 * 2 ** (b.fails - 1), RETRY_MAX_MS);
    } else {
        b.tries = b.fails = 0;
        refused = r.body?.error || NOT_SAVED;
    }
    b.sending = new Set();
    if (refused) {
        notify.error(refused);
        // The edit was turned down: show what the board really holds.
        for (const n of names) if (!b.pending.has(n)) {
            if (b.keys[n].rev) b.keys[n].value = b.keys[n].base;
            else delete b.keys[n];
        }
        if (board === b) {
            emit();
            loadBoard(b.token);
        }
    }
    if (b.pending.size) later(b, wait);
    else {
        dropStash(b);
        left.delete(b);
    }
}
