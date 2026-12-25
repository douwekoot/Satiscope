import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {BoardStore, boardEvent} from '../src/board.js';
import {merge3} from '../web/src/boardmerge.js';

const t = (key, text = key) => ({key, text});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const U = 'sc-work-user';

test('merge3: additions, removals and edits of both sides are kept', () => {
    const base = [t('a'), t('b'), t('c')];
    assert.deepEqual(merge3(base, [t('a'), t('c'), t('new')], [t('a', 'mine'), t('b'), t('c')]), [t('a', 'mine'), t('c'), t('new')]);
    assert.deepEqual(merge3(base, base, [t('c')]), [t('c')]);
    assert.deepEqual(merge3([{key: 'a', text: 'x', phase: 1}], [{key: 'a', text: 'theirs', phase: 1}], [{key: 'a', text: 'x', phase: 2}]), [{key: 'a', text: 'theirs', phase: 2}]);
    assert.deepEqual(merge3([t('a')], [], [t('a', 'edited')]), [t('a', 'edited')], 'an edited task survives its removal');
    assert.deepEqual(merge3({a: true, b: true}, {a: true, b: true, c: true}, {a: true}), {a: true, c: true});
    assert.deepEqual(merge3(undefined, [t('a')], [t('b')]), [t('a'), t('b')]);
    assert.deepEqual(merge3(undefined, null, [t('b')]), [t('b')]);
    assert.deepEqual(merge3(base, [...base, t('d')], [t('c'), t('a'), t('b')]).map((x) => x.key), ['c', 'a', 'b', 'd'], 'your order holds');
});

// Every test loads the page's module again. Pages of earlier tests must be as dead as a closed tab, retries included.
const timers = new Set();
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (...a) => {
    const id = realTimeout(...a);
    timers.add(id);
    return id;
};

let store, world, down, hold, errors, B, n = 0;
beforeEach(async () => {
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    store = new BoardStore();
    world = 'One';
    down = false;
    hold = null;
    errors = [];
    globalThis.localStorage = {getItem: () => null, setItem: () => {}};
    globalThis.fetch = async (_, o) => {
        if (down) throw new Error('down');
        if (o?.method === 'POST') {
            const b = JSON.parse(o.body);
            await hold;
            const r = store.write(b.world ?? world, b, {name: 'x'});
            return {status: r.status, ok: r.status === 200, json: async () => structuredClone(r.body)};
        }
        const body = structuredClone(store.read(world));
        return {status: 200, ok: true, json: async () => body};
    };
    B = await import(`../web/src/boardstore.js?n=${n++}`);
    B.configureBoard({guest: {scope: 'board'}, notify: {info() {}, error: (m) => errors.push(m)}});
});
const other = (value, w = world) => {
    const r = store.write(w, {set: {[U]: {rev: store.read(w).keys[U]?.rev ?? 0, value}}}, {name: 'friend'});
    assert.equal(r.status, 200);
    return boardEvent(w, r.body);
};
const saved = (w = world) => (store.read(w).keys[U]?.value ?? []).map((x) => x.text);

test('an edit waiting to be saved goes to the world it was made in', async () => {
    other([t('two')], 'Two');
    await B.loadBoard('one');
    B.boardSet(U, [t('mine')]);
    world = 'Two';
    await B.loadBoard('two');
    await sleep(20);
    assert.deepEqual(saved('One'), ['mine']);
    assert.deepEqual(saved('Two'), ['two']);
    assert.deepEqual(B.boardGet(U), [t('two')]);
});

test('a change of someone else within the 400 ms before saving is kept', async () => {
    other([t('a')]);
    await B.loadBoard('one');
    B.boardSet(U, [t('a'), t('mine')]);
    B.noteBoard(other([t('a'), t('friend')]));
    await sleep(500);
    assert.deepEqual(saved().sort(), ['a', 'friend', 'mine']);
});

test('a stale page does not bring removed tasks back, and its own rename is kept', async () => {
    other([t('a'), t('b')]);
    await B.loadBoard('one');
    other([t('b')]);
    B.boardSet(U, [t('a'), t('b', 'renamed')]);
    await sleep(900);
    assert.deepEqual(saved(), ['renamed']);
    assert.deepEqual(B.boardGet(U), [t('b', 'renamed')]);
});

test('an edit made while another save is on its way is saved after it', async () => {
    await B.loadBoard('one');
    let go;
    hold = new Promise((r) => { go = r; });
    B.boardSet(U, [t('a')]);
    await sleep(450);
    B.boardSet(U, [t('a'), t('b')]);
    await sleep(450);
    go();
    await sleep(500);
    assert.deepEqual(saved(), ['a', 'b']);
});

test('a save without an answer is tried again', async () => {
    await B.loadBoard('one');
    down = true;
    B.boardSet(U, [t('a')]);
    await sleep(450);
    assert.equal(errors.length, 1);
    down = false;
    await sleep(2100);
    assert.deepEqual(saved(), ['a']);
});

test('a refused edit is taken off the screen with a message', async () => {
    other([t('a')]);
    await B.loadBoard('one');
    B.boardSet(U, [t('a'), t('long', 'x'.repeat(3000))]);
    await sleep(450);
    assert.deepEqual(errors, ['That is too large for the board']);
    assert.deepEqual(B.boardGet(U), [t('a')]);
});

test('an event for a key with a lower revision than another key still loads', async () => {
    for (let i = 0; i < 5; i++) other([t(`a${i}`)]);
    await B.loadBoard('one');
    const r = store.write(world, {set: {'sc-work-done': {rev: 0, value: {x: true}}}}, {name: 'f'});
    B.noteBoard(boardEvent(world, r.body));
    await sleep(20);
    assert.deepEqual(B.boardGet('sc-work-done'), {x: true});
});

test('a task removed while its own save is on its way stays removed', async () => {
    await B.loadBoard('one');
    const real = globalThis.fetch;
    let go;
    const gate = new Promise((r) => { go = r; });
    globalThis.fetch = async (u, o) => { // the server has the write, the answer is still travelling
        const r = await real(u, o);
        if (o?.method === 'POST') await gate;
        return r;
    };
    B.boardSet(U, [t('a')]);
    await sleep(450);
    B.boardSet(U, []);
    await B.loadBoard('one');
    assert.deepEqual(B.boardGet(U), []);
    go();
    await sleep(500);
    assert.deepEqual(saved(), []);
});

// --- the host's own page: moving local Work data to the board, and closing the page ---
const memory = (from = {}) => Object.defineProperties({...from}, {
    getItem: {value(k) { return Object.hasOwn(this, k) ? this[k] : null; }},
    setItem: {value(k, v) { if (this.full) throw new Error('quota'); this[k] = String(v); }},
    removeItem: {value(k) { delete this[k]; }},
    full: {value: false, writable: true},
});
const tasks = (count, p = 'k') => Array.from({length: count}, (_, i) => t(`${p}${i}`));
const inBrowser = (k = U) => JSON.parse(localStorage.getItem(k) ?? 'null');
const unsent = () => Object.keys(localStorage).filter((k) => k.startsWith('sc-board-unsent:'));
/** A page (another tab, or the same one loaded again) on the same browser storage. */
async function page(guest = null) {
    globalThis.window = new EventTarget();
    const b = await import(`../web/src/boardstore.js?n=${n++}`);
    b.configureBoard({guest, notify: {info() {}, error: (m) => errors.push(m)}});
    const w = globalThis.window;
    return Object.assign({close: () => w.dispatchEvent(new Event('pagehide'))}, {get: b.boardGet, set: b.boardSet, load: b.loadBoard, note: b.noteBoard, refuses: b.boardRefuses, active: b.boardActive});
}

test('a list too large for the board stays usable in this browser, and the other stores move', async () => {
    globalThis.localStorage = memory({[U]: JSON.stringify(tasks(501)), 'sc-work-projects': '[{"id":"p"}]'});
    let p = await page();
    await p.load('one');
    assert.equal(p.get(U).length, 501);
    assert.deepEqual(store.read(world).keys['sc-work-projects'].value, [{id: 'p'}]);
    assert.equal(errors.length, 1);
    assert.equal(p.refuses(U, tasks(600)), false, 'no board limit in this browser');
    p.set(U, [...p.get(U), t('new')]);
    await sleep(450);
    assert.equal(store.read(world).keys[U], undefined);
    other([t('friend')]);
    p = await page();
    await p.load('one');
    assert.equal(p.get(U).length, 502, 'after a reload, and with a friend on the board already');
    p.set(U, p.get(U).slice(0, 10));
    await sleep(450);
    assert.equal(p.get(U).length, 11);
    assert.equal(saved().length, 11, 'short enough now: moved, the friend kept');
    p.set(U, p.get(U).slice(5));
    await sleep(450);
    p = await page();
    await p.load('one');
    assert.equal(p.get(U).length, 6, 'the old copy in the browser does not come back');
});

test('a move without an answer keeps the tasks on screen and is tried again', async () => {
    globalThis.localStorage = memory({[U]: JSON.stringify(tasks(3))});
    const p = await page();
    const real = globalThis.fetch;
    const lost = ['before', null, 'after']; // the second is refused: a friend wrote first
    globalThis.fetch = async (u, o) => {
        const how = o?.method === 'POST' && lost.shift();
        if (!how) return real(u, o);
        if (how === 'after') await real(u, o); // the board has it, the answer got lost
        throw new Error('dropped');
    };
    await p.load('one');
    assert.equal(p.get(U).length, 3);
    p.set(U, [...p.get(U), t('mine')]);
    other([t('friend')]);
    await sleep(500);
    assert.equal(saved().length, 5);
    p.set(U, p.get(U).filter((x) => x.key !== 'k0'));
    await sleep(4500);
    assert.deepEqual(saved().sort(), ['friend', 'k1', 'k2', 'mine']);
    assert.deepEqual(p.get(U).map((x) => x.key).sort(), ['friend', 'k1', 'k2', 'mine']);
});

test('an edit made while the store is being moved is saved too, and a second window adds only its own', async () => {
    globalThis.localStorage = memory({[U]: JSON.stringify(tasks(3))});
    const one = await page();
    const two = await page();
    down = false;
    let go;
    hold = new Promise((r) => { go = r; });
    const loading = one.load('one');
    await sleep(20);
    one.set(U, [...one.get(U), t('during')]);
    const loading2 = two.load('one');
    await sleep(20);
    go();
    await Promise.all([loading, loading2]);
    await sleep(900);
    assert.deepEqual(saved().sort(), ['during', 'k0', 'k1', 'k2']);
    one.set(U, one.get(U).slice(1));
    await sleep(450);
    two.note(null);
    await sleep(500);
    assert.equal(saved().length, 3);
    assert.equal(two.get(U).length, 3);
});

test('a full browser storage loses nothing that is on screen', async () => {
    globalThis.localStorage = memory({[U]: JSON.stringify(tasks(501))});
    localStorage.full = true;
    const p = await page();
    await p.load('one');
    p.set(U, p.get(U).slice(0, 400));
    assert.equal(p.get(U).length, 400);
    await sleep(450);
    assert.equal(saved().length, 400);
});

test('a board that cannot be read at first is asked again, and an edit made meanwhile is merged into it', async () => {
    globalThis.localStorage = memory({[U]: JSON.stringify([t('old copy')])});
    other([t('a')]);
    const real = globalThis.fetch;
    globalThis.fetch = async () => ({status: 503, ok: false, json: async () => ({})});
    const p = await page();
    await p.load('one');
    assert.equal(p.active(), true);
    p.set(U, [t('mine')]);
    globalThis.fetch = real;
    await sleep(3600);
    assert.deepEqual(saved().sort(), ['a', 'mine']);
});

test('without a board, an edit made before that was known goes to the browser', async () => {
    globalThis.localStorage = memory({[U]: JSON.stringify([t('a')])});
    globalThis.fetch = async () => { throw new Error('down'); };
    const p = await page();
    await p.load('one');
    p.set(U, [t('mine')]);
    globalThis.fetch = async () => ({status: 404, ok: false});
    await p.load('one');
    assert.equal(p.active(), false);
    assert.deepEqual(inBrowser().map((x) => x.key), ['a', 'mine']);
});

test('edits not saved when the page closes are saved on the next visit, next to those of a friend', async () => {
    globalThis.localStorage = memory();
    other([t('a'), t('b')]);
    let p = await page();
    await p.load('one');
    down = true; // as a browser does with a last request over 64 KB
    p.set(U, [t('a', 'mine'), t('b'), t('c')]);
    p.close();
    await sleep(20);
    assert.equal(unsent().length, 1);
    down = false;
    other([t('a'), t('b', 'friend')]);
    p = await page();
    await p.load('one');
    await sleep(450);
    assert.deepEqual(saved(), ['mine', 'friend', 'c']);
    assert.deepEqual(unsent(), []);
});

test('an edit made during a save is not lost when the page closes then', async () => {
    globalThis.localStorage = memory();
    let p = await page();
    await p.load('one');
    let go;
    hold = new Promise((r) => { go = r; });
    p.set(U, [t('a')]);
    await sleep(450);
    p.set(U, [t('a'), t('b')]);
    p.close();
    const left = JSON.parse(localStorage.getItem(unsent()[0]));
    assert.deepEqual(left.set[U].value, [t('a'), t('b')]);
    go();
    await sleep(500);
    localStorage.setItem('sc-board-unsent:x', JSON.stringify(left)); // the closed page ran no more code
    p = await page();
    await p.load('one');
    await sleep(450);
    assert.deepEqual(saved(), ['a', 'b']);
    assert.deepEqual(unsent(), []);
});

test('unsaved edits wait for their own world, also when its board was never read', async () => {
    globalThis.localStorage = memory();
    other([t('two')], 'Two');
    const real = globalThis.fetch;
    const p = await page();
    await p.load('world:Two');
    globalThis.fetch = async () => { throw new Error('down'); };
    await p.load('world:One');
    p.set(U, [t('mine')]);
    const next = p.load('world:Two');
    globalThis.fetch = real;
    world = 'Two';
    await next;
    await p.load('world:Two');
    await sleep(450);
    assert.deepEqual(saved('Two'), ['two']);
    world = 'One';
    await p.load('world:One');
    await sleep(450);
    assert.deepEqual(saved('One'), ['mine']);
    assert.deepEqual(unsent(), []);
});

test('stores that are too much for one request go in two', async () => {
    globalThis.localStorage = memory();
    const p = await page();
    await p.load('one');
    const sizes = [];
    const real = globalThis.fetch;
    globalThis.fetch = async (u, o) => {
        if (o?.method === 'POST') sizes.push(o.body.length);
        return real(u, o);
    };
    const big = Object.fromEntries(Array.from({length: 90}, (_, i) => [`k${i}`, 'x'.repeat(2000)]));
    p.set('sc-work-extra', big);
    p.set('sc-work-done', big);
    p.set(U, [t('small')]);
    await sleep(1400);
    assert.ok(sizes.length > 1 && sizes.every((x) => x <= 262144), String(sizes));
    assert.deepEqual(Object.keys(store.read(world).keys).sort(), ['sc-work-done', 'sc-work-extra', U]);
});

test('an edit that is too large takes no earlier unsaved edit with it', async () => {
    globalThis.localStorage = memory();
    const p = await page();
    await p.load('one');
    p.set(U, [t('a')]);
    assert.equal(p.set(U, tasks(501)), false);
    assert.equal(p.refuses(U, tasks(501)), true);
    await sleep(450);
    assert.deepEqual(saved(), ['a']);
});
