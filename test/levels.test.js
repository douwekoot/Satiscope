import {test} from 'node:test';
import assert from 'node:assert/strict';
import {floorLevels, floorAnchor} from '../src/levels.js';

const m = (id, x, y, zM, layer = 'factories', state = 'producing') => ({id, layer, x, y, z: zM * 100, state});

test('floors: machines at the same height are one floor; a gap makes a new one', () => {
    const f = floorLevels([m('a', 0, 0, 121.3), m('b', 100, 0, 121.3), m('c', 0, 0, 133.3), m('d', 0, 0, 133.3), m('e', 5, 5, 133.3)]);
    assert.equal(f.length, 2);
    assert.deepEqual(f.map((x) => x.z0), [121, 133]);
    assert.equal(f[0].machines, 2);
    assert.equal(f[1].number, 2);
});

test('floors: storage shelves 4 m apart merge into one floor', () => {
    const items = [62, 66, 70, 74, 78, 82].map((z, i) => m(`s${i}`, i, 0, z, 'storage', 'full'));
    const f = floorLevels(items);
    assert.equal(f.length, 1);
    assert.equal(f[0].storage, 6);
    assert.equal(f[0].machines, 0);
});

test('floors: elevator stops give one floor each and their names', () => {
    const lifts = [{x: 0, y: 0, stops: [{number: 1, name: 'Lab', z: 12000}, {number: 2, name: 'Top', z: 15000}]}];
    const f = floorLevels([m('a', 10, 0, 121.3), m('b', 10, 0, 150.3), m('c', 10, 0, 150.3)], lifts);
    assert.deepEqual(f.map((x) => x.name), ['Lab', 'Top']);
    assert.equal(f[1].machines, 2);
});

test('floors: your name wins and sticks to the floor by position; few-item floors are flagged', () => {
    const items = [m('a', 0, 0, 10), m('b', 0, 0, 10), m('c', 0, 0, 10), m('d', 0, 0, 30)];
    const f = floorLevels(items);
    assert.equal(f[1].few, true);
    assert.equal(f[0].few, false);
    const named = floorLevels(items, [], [{...floorAnchor(f[0]), name: 'Smelting'}]);
    assert.equal(named[0].name, 'Smelting');
    assert.equal(named[0].named, true);
    assert.equal(named[1].name, '');
});

test('floors: items without a height are ignored', () => {
    assert.deepEqual(floorLevels([{id: 'x', layer: 'factories', x: 0, y: 0}]), []);
});
