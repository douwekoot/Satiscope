import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {BoardStore, BOARD_KEYS} from '../src/board.js';

const WHO = {name: 'Ann'};
const put = (store, world, set, who = WHO) => store.write(world, {set}, who);
const hashName = (world) => `board-${createHash('sha256').update(world, 'utf8').digest('hex').slice(0, 16)}.json`;
const tmpDir = () => mkdtempSync(path.join(tmpdir(), 'board-'));

// A value of about `target` JSON bytes, built from strings of at most 2000 chars.
function bulk(key, target) {
    const isArr = key === 'sc-work-user' || key === 'sc-work-projects';
    const v = isArr ? [] : {};
    const size = () => Buffer.byteLength(JSON.stringify(v), 'utf8');
    for (let n = 0; ; n++) {
        const left = target - size();
        if (left < 12) break;
        const s = 'x'.repeat(Math.min(2000, left - 12));
        if (isArr) v.push(s);
        else v[`k${n}`] = s;
    }
    return v;
}

// n containers nested inside each other (the innermost holds a string).
function nest(n) {
    let v = 'x';
    for (let i = 0; i < n; i++) v = {n: v};
    return v;
}

test('an empty board reads as rev 0 with no keys', () => {
    const s = new BoardStore();
    assert.deepEqual(s.read('w'), {world: 'w', rev: 0, keys: {}});
});

test('a write is read back with its rev and value', () => {
    const s = new BoardStore();
    const r = put(s, 'w', {'sc-work-done': {rev: 0, value: {a: 1}}});
    assert.deepEqual(r, {status: 200, body: {rev: 1, keys: {'sc-work-done': {rev: 1}}}});
    assert.deepEqual(s.read('w'), {world: 'w', rev: 1, keys: {'sc-work-done': {rev: 1, value: {a: 1}}}});
});

test('a stale rev gives 409 with the stored version and applies nothing', () => {
    const s = new BoardStore();
    put(s, 'w', {'sc-work-done': {rev: 0, value: {a: 1}}});
    const r = put(s, 'w', {'sc-work-done': {rev: 0, value: {b: 2}}});
    assert.equal(r.status, 409);
    assert.deepEqual(r.body.keys, {'sc-work-done': {rev: 1, value: {a: 1}}});
    assert.deepEqual(s.read('w').keys['sc-work-done'], {rev: 1, value: {a: 1}});
});

test('one stale key among two stops the whole write', () => {
    const s = new BoardStore();
    put(s, 'w', {'sc-work-done': {rev: 0, value: {a: 1}}});
    const r = put(s, 'w', {
        'sc-work-done': {rev: 0, value: {a: 2}},
        'sc-work-extra': {rev: 0, value: {x: 1}},
    });
    assert.equal(r.status, 409);
    assert.deepEqual(Object.keys(r.body.keys), ['sc-work-done']);
    const read = s.read('w');
    assert.deepEqual(read.keys['sc-work-done'], {rev: 1, value: {a: 1}});
    assert.equal(Object.hasOwn(read.keys, 'sc-work-extra'), false);
});

test('a bad body is refused with the read error', () => {
    const s = new BoardStore();
    const bad = [
        null,
        [],
        {},
        {set: []},
        {set: {}},
        {set: {'sc-other': {rev: 0, value: {}}}},
        {set: {'sc-work-done': {rev: -1, value: {}}}},
        {set: {'sc-work-done': {rev: 1.5, value: {}}}},
        {set: {'sc-work-done': {rev: '0', value: {}}}},
        {set: {'sc-work-done': {rev: 0}}},
    ];
    for (const body of bad) {
        assert.deepEqual(s.write('w', body, WHO), {status: 400, body: {error: 'The board change could not be read'}});
    }
    assert.deepEqual(s.read('w').keys, {});
});

test('each size and shape limit refuses the value', () => {
    const s = new BoardStore();
    const refuse = (set) => assert.deepEqual(put(s, 'w', set), {status: 400, body: {error: 'That is too large for the board'}});

    // JSON text over 200000 bytes (101 strings of 2000 chars)
    refuse({'sc-work-done': {rev: 0, value: Object.fromEntries(Array.from({length: 101}, (_, i) => [`k${i}`, 'x'.repeat(2000)]))}});
    // a string over 2000 chars
    refuse({'sc-work-done': {rev: 0, value: {t: 'x'.repeat(2001)}}});
    // nesting over 8 levels
    refuse({'sc-work-extra': {rev: 0, value: nest(9)}});
    // user list over 500 items, projects over 100
    refuse({'sc-work-user': {rev: 0, value: new Array(501).fill(1)}});
    refuse({'sc-work-projects': {rev: 0, value: new Array(101).fill(1)}});

    // nothing was stored by the refused writes
    assert.deepEqual(s.read('w').keys, {});

    // the edges pass
    assert.equal(put(s, 'w', {'sc-work-done': {rev: 0, value: {t: 'x'.repeat(2000)}}}).status, 200);
    assert.equal(put(s, 'w', {'sc-work-extra': {rev: 0, value: nest(8)}}).status, 200);
    assert.equal(put(s, 'w', {'sc-work-user': {rev: 0, value: new Array(500).fill(1)}}).status, 200);
    assert.equal(put(s, 'w', {'sc-work-projects': {rev: 0, value: new Array(100).fill(1)}}).status, 200);
});

test('wrong types are refused: arrays for the object keys, objects for the list keys', () => {
    const s = new BoardStore();
    const refuse = (set) => assert.equal(put(s, 'w', set).status, 400);
    refuse({'sc-work-user': {rev: 0, value: {}}});
    refuse({'sc-work-projects': {rev: 0, value: {}}});
    refuse({'sc-work-done': {rev: 0, value: []}});
    refuse({'sc-work-extra': {rev: 0, value: []}});
    refuse({'sc-work-phases': {rev: 0, value: []}});
    refuse({'sc-work-phases': {rev: 0, value: 5}});
    assert.deepEqual(s.read('w').keys, {});
});

test('the file limit refuses the write that would overfill the board with 413', () => {
    const s = new BoardStore({dir: tmpDir()});
    for (const k of BOARD_KEYS.slice(0, 4)) {
        assert.equal(put(s, 'full', {[k]: {rev: 0, value: bulk(k, 199990)}}).status, 200);
    }
    const last = BOARD_KEYS[4];
    const r = put(s, 'full', {[last]: {rev: 0, value: bulk(last, 199990)}});
    assert.deepEqual(r, {status: 413, body: {error: 'The board is full'}});
    assert.equal(Object.hasOwn(s.read('full').keys, last), false);
});

test('each key counts its own revisions', () => {
    const s = new BoardStore();
    put(s, 'w', {'sc-work-done': {rev: 0, value: {a: 1}}});
    put(s, 'w', {'sc-work-done': {rev: 1, value: {a: 2}}});
    const r = put(s, 'w', {'sc-work-extra': {rev: 0, value: {x: 1}}});
    assert.deepEqual(r.body, {rev: 2, keys: {'sc-work-extra': {rev: 1}}}); // rev is the highest of the board
    const read = s.read('w');
    assert.equal(read.keys['sc-work-done'].rev, 2);
    assert.equal(read.keys['sc-work-extra'].rev, 1);
    assert.equal(read.rev, 2);
});

test('two worlds keep separate boards', () => {
    const s = new BoardStore();
    put(s, 'alpha', {'sc-work-done': {rev: 0, value: {a: 1}}});
    assert.deepEqual(s.read('beta'), {world: 'beta', rev: 0, keys: {}});
    assert.equal(put(s, 'beta', {'sc-work-done': {rev: 0, value: {b: 1}}}).status, 200);
    assert.deepEqual(s.read('alpha').keys['sc-work-done'].value, {a: 1});
    assert.deepEqual(s.read('beta').keys['sc-work-done'].value, {b: 1});
});

test('a world name cannot leave the folder, only its hashed file is made', () => {
    const base = tmpDir();
    const dir = path.join(base, 'board');
    const s = new BoardStore({dir});
    assert.equal(put(s, '../../evil', {'sc-work-done': {rev: 0, value: {a: 1}}}).status, 200);
    assert.deepEqual(readdirSync(base), ['board']);
    assert.deepEqual(readdirSync(dir), [hashName('../../evil')]);
    assert.deepEqual(s.read('../../evil').keys['sc-work-done'].value, {a: 1});
});

test('data survives a new store on the same folder', () => {
    const dir = tmpDir();
    put(new BoardStore({dir}), 'w', {'sc-work-user': {rev: 0, value: [{title: 'Pump'}]}});
    const again = new BoardStore({dir});
    assert.deepEqual(again.read('w'), {world: 'w', rev: 1, keys: {'sc-work-user': {rev: 1, value: [{title: 'Pump'}]}}});
    assert.equal(put(again, 'w', {'sc-work-user': {rev: 1, value: []}}).status, 200);
});

test('memory mode works without a folder', () => {
    const s = new BoardStore({dir: null});
    assert.equal(put(s, 'w', {'sc-work-phases': {rev: 0, value: {p: 1}}}).status, 200);
    assert.deepEqual(s.read('w').keys, {'sc-work-phases': {rev: 1, value: {p: 1}}});
});

test('a deleted world loses its board and the copies of it, another world keeps its own', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sc-forget-'));
    const b = new BoardStore({dir});
    const set = {'sc-work-user': {rev: 0, value: [{key: 'a'}]}};
    b.write('A', {set}, {name: 'Host'});
    b.write('B', {set}, {name: 'Host'});
    b.backup('A');
    b.forget('A');
    assert.equal(readdirSync(dir).length, 1);
    assert.equal(b.read('A').rev, 0);
    assert.equal(new BoardStore({dir}).read('B').rev, 1);
    rmSync(dir, {recursive: true, force: true});
});

test('a board file that cannot be read is not taken for an empty board', () => {
    const dir = tmpDir();
    const file = path.join(dir, hashName('w'));
    put(new BoardStore({dir}), 'w', {'sc-work-user': {rev: 0, value: [{key: 'a'}, {key: 'b'}]}});
    renameSync(file, `${file}.aside`);
    mkdirSync(file); // reading it fails with another error than "not there", as a locked file does
    const s = new BoardStore({dir});
    assert.throws(() => s.read('w'));
    assert.throws(() => put(s, 'w', {'sc-work-done': {rev: 0, value: {x: true}}}));
    assert.equal(s.taskCount('w'), null);
    rmSync(file, {recursive: true});
    renameSync(`${file}.aside`, file);
    assert.equal(s.read('w').keys['sc-work-user'].value.length, 2, 'read again once it can be');
    assert.equal(s.taskCount('w'), 2);
    assert.equal(s.taskCount('other'), null);
    rmSync(dir, {recursive: true});
});

test('a broken board file is copied before it is replaced', () => {
    for (const text of ['{"keys": {', 'null', '[]']) {
        const dir = tmpDir();
        writeFileSync(path.join(dir, hashName('w')), text);
        const s = new BoardStore({dir});
        assert.equal(s.read('w').rev, 0);
        put(s, 'w', {'sc-work-done': {rev: 0, value: {x: true}}});
        const copy = readdirSync(dir).find((f) => f.includes('.broken-'));
        assert.equal(readFileSync(path.join(dir, copy), 'utf8'), text);
        rmSync(dir, {recursive: true});
    }
});
