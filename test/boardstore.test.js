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

let store, world, down, hold, errors, B, n = 0;
beforeEach(async () => {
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
