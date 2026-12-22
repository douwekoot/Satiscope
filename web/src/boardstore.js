// The Work data lives on the host (src/board.js, GET/POST /api/board): the host's own pages and every friend with the
// board scope read and write the same board. useStore (store.js) uses this for the five sc-work-* keys while the
// companion offers a board; otherwise they stay in localStorage as before.
//
// Each key has a revision, and `base` holds the value the server had at that revision. When someone else's change comes
// in while an edit here is not saved yet (a 409, or a reload), the two are merged from that base (boardmerge.js).
// A write names the world it was made in, so an edit still waiting when the world changes goes to its own board.
import {merge3} from './boardmerge.js';

export const BOARD_KEYS = ['sc-work-done', 'sc-work-extra', 'sc-work-projects', 'sc-work-user', 'sc-work-phases'];
const BACKUP = 'sc-backup-pre-board:'; // a copy of the host's local Work data, taken once before it moves to the board
const SAVE_MS = 400;
const RETRY_MAX_MS = 30000;
const NOT_SAVED = 'The board could not be saved.';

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
});

let mode = null; // null = not known yet, false = this companion has no board, true = board
let guest = null; // { name, scope } on a friend's link, else null
let notify = {info: () => {}, error: () => {}};
let board = blank(null);
let localKey = (n) => n; // finds the browser's own copy of a store, to move it to the board
let reload = null;
const subs = new Set();
let told = 0;
let closing = false; // the page is being left: the last request must outlive it

const emit = () => subs.forEach((f) => f());
export const boardActive = () => mode === true;
export const boardGet = (name) => board.keys[name]?.value;
export const onBoard = (fn) => {
    subs.add(fn);
    return () => subs.delete(fn);
};
export const canWriteBoard = () => !guest || guest.scope === 'board';

export function configureBoard({guest: g, notify: n}) {
    guest = g || null;
    if (n) notify = n;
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

// Moves the browser's own Work data to a board that does not have it yet (host only).
async function migrate(b) {
    const set = {};
    for (const name of BOARD_KEYS) {
        if (b.keys[name]?.rev) continue;
        let v = null;
        try {
            v = JSON.parse(localStorage.getItem(localKey(name)));
        } catch { /* nothing usable */
        }
        if (!emptyish(v)) set[name] = {rev: 0, value: v};
    }
    if (!Object.keys(set).length) return;
    try {
        for (const name of BOARD_KEYS) {
            const k = localKey(name);
            const raw = localStorage.getItem(k);
            if (raw != null && localStorage.getItem(BACKUP + k) == null) localStorage.setItem(BACKUP + k, raw);
        }
    } catch { /* the board still gets the data; the copy was a bonus */
    }
    const r = await post(b, set).catch(() => null);
    if (r?.status === 200) for (const [name, s] of Object.entries(set)) take(b, name, r.body.keys?.[name]?.rev ?? 1, s.value);
}

// Another world's board takes over the page. What was not saved yet still goes to the board it belongs to.
function leave(b) {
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
        emit();
        return;
    }
    if (!r?.ok) {
        // No answer: what is on screen stays. A board that never loaded is asked for again.
        if (mode && !board.loaded) reload = setTimeout(() => loadBoard(t), 3000);
        return;
    }
    const d = await r.json();
    if (board.token !== t) return;
    if (board.world && d.world && board.world !== d.world) { // a friend's page: the host plays another world now
        const old = board;
        board = blank(t);
        leave(old);
    }
    const b = board;
    b.world = d.world ?? null;
    for (const [name, k] of Object.entries(d.keys || {})) take(b, name, k.rev, k.value);
    mode = true;
    b.loaded = true;
    if (!guest) await migrate(b);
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

export function boardSet(name, value) {
    if (!canWriteBoard()) {
        if (Date.now() - told > 4000) {
            told = Date.now();
            notify.info('Your link is view only.');
        }
        emit(); // put the old value back on screen
        return;
    }
    const k = board.keys[name];
    board.keys[name] = {rev: k?.rev ?? 0, base: k?.base, value};
    board.pending.add(name);
    if (board.loaded) later(board);
}

if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
        closing = true;
        flush(board);
    });
    window.addEventListener('pageshow', () => {
        closing = false;
    });
}

function later(b, ms = SAVE_MS) {
    clearTimeout(b.timer);
    b.timer = setTimeout(() => flush(b), ms);
}

async function flush(b) {
    clearTimeout(b.timer);
    if (b.sending.size || !b.pending.size) return; // a request on its way looks again when it is done
    if (!b.world) { // left before its board was ever loaded
        b.pending.clear();
        notify.error(NOT_SAVED);
        return;
    }
    b.sending = b.pending;
    b.pending = new Set();
    const names = [...b.sending];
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
    } else if (!r || r.status >= 500 || r.status === 429) {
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
}
