import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {forgetWorldStores, setGuestScope, setWorldScope, storeKey, worldCounts, worldScope} from '../web/src/worldscope.js';

beforeEach(() => {
    globalThis.localStorage = Object.defineProperties({}, {
        getItem: {value(k) { return Object.hasOwn(this, k) ? this[k] : null; }},
        setItem: {value(k, v) { this[k] = String(v); }},
        removeItem: {value(k) { delete this[k]; }},
    });
});

test('a world\'s tasks are counted on the board, or here while the board did not take them', () => {
    setWorldScope({owner: 'A', shown: 'A'});
    localStorage.setItem('sc-work-user::B', '[1,2]');
    assert.equal(worldCounts('B', 3).tasks, 3);
    assert.equal(worldCounts('B', 0).tasks, 0);
    assert.equal(worldCounts('B', null).tasks, 2, 'never moved to the board');
    localStorage.setItem('sc-board-kept:sc-work-user::B', 'true');
    assert.equal(worldCounts('B', 1).tasks, 2);
});

test('a friend\'s stores follow the world the host plays, and stay when it names none', () => {
    setGuestScope('A');
    const a = storeKey('sc-hidden');
    setGuestScope('B');
    assert.notEqual(storeKey('sc-hidden'), a);
    setGuestScope(undefined);
    assert.equal(worldScope(), 'B');
});

test('forgetting a world takes its waiting edits, not those of another', () => {
    setWorldScope({owner: 'A', shown: 'A'});
    for (const [k, v] of [['x', {world: 'B'}], ['y', {world: null, token: 'world:B'}], ['z', {world: 'A'}]]) localStorage.setItem(`sc-board-unsent:${k}`, JSON.stringify(v));
    localStorage.setItem('sc-board-kept:sc-work-user::B', 'true');
    forgetWorldStores('B');
    assert.deepEqual(Object.keys(localStorage).filter((k) => k.startsWith('sc-board')), ['sc-board-unsent:z']);
});
