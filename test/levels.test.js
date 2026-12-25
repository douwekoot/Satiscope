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

test('floors: two separate elevators with different stops share one set of floors', () => {
    const lifts = [
        {x: 0, y: 0, stops: [{number: 1, name: 'A', z: 9000}, {number: 2, name: 'B', z: 14200}]},
        {x: 90000, y: 0, stops: [{number: 1, name: '', z: 3700}, {number: 2, name: 'C', z: 9000}, {number: 3, name: 'D', z: 11400}]},
    ];
    const f = floorLevels([m('a', 100, 0, 40), m('b', 90000, 0, 92), m('c', 100, 0, 115), m('d', 90000, 0, 143)], lifts);
    assert.deepEqual(f.map((x) => x.z0), [40, 92, 115, 143]);
    assert.deepEqual(f.map((x) => x.name), ['', 'A', 'D', 'B']);
});

test('a floor name stays with its own area: not on a neighbour at the same height', () => {
    const at = (x) => [{id: 'm', layer: 'factories', x, y: 0, z: 1000, state: 'producing'}];
    const names = [{x: 0, y: 0, z: 1000, name: 'Smelting'}];
    assert.equal(floorLevels(at(10000), [], names)[0].name, 'Smelting', 'the centre moves while you build');
    assert.equal(floorLevels(at(20000), [], names)[0].name, '');
});

test('floors: a saved name reaches 3 m up or down, not another building, and the nearer one wins', () => {
    const items = [m('a', 0, 0, 10), m('b', 0, 0, 10), m('c', 0, 0, 10)];
    const name = (x, z, text) => ({x, y: 0, z, name: text});
    const of = (...names) => floorLevels(items, [], names)[0].name;
    assert.equal(of(name(2000, 1000, 'Side')), 'Side');
    assert.equal(of(name(50000, 1000, 'Side')), '');
    assert.equal(of(name(0, 1300, 'Up')), 'Up');
    assert.equal(of(name(0, 1301, 'Up')), '');
    assert.equal(of(name(2000, 1000, 'Far'), name(500, 1000, 'Near')), 'Near');
    assert.equal(of({x: 0, y: 0, name: 'No height'}), '');
});
