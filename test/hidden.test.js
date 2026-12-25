// Undo for hidden problems (web/src/hidden.js).
import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {undoHidden} from '../web/src/hidden.js';
import {storeKey} from '../web/src/worldscope.js';

let mem;
const read = () => JSON.parse(mem[storeKey('sc-hidden')] ?? '{}');
const set = (v) => { mem[storeKey('sc-hidden')] = JSON.stringify(v); };
beforeEach(() => {
    mem = {};
    globalThis.localStorage = {getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }};
});
const act = (key, entry) => {
    const next = {...read(), [key]: entry};
    const undo = undoHidden(read(), next, set);
    set(next);
    return undo;
};

test('undoHidden puts back its own problem and leaves what was hidden after it', () => {
    const undoOne = act('one', {how: 'fixed'});
    const undoTwo = act('two', {how: 'snoozed', until: undefined, at: 5});
    undoOne();
    assert.deepEqual(read(), {two: {how: 'snoozed', at: 5}});
    undoTwo();
    assert.deepEqual(read(), {});
});

test('undoHidden brings back the earlier choice, and not over a later one', () => {
    act('one', {how: 'fixed'});
    act('one', {how: 'hidden'})();
    assert.deepEqual(read(), {one: {how: 'fixed'}});
    const undo = act('one', {how: 'snoozed', at: 5});
    act('one', {how: 'hidden'});
    undo();
    assert.deepEqual(read(), {one: {how: 'hidden'}});
});
