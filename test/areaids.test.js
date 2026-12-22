import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {AreaIds, knownFromLive, matchIds} from '../src/areaids.js';
import {areasOf} from '../src/areas.js';
import {CompanionServer} from '../src/server.js';

const smelters = (tag, n, x) => Array.from({length: n}, (_, i) => ({
    id: `${tag}${i}`, name: 'Smelter', recipe: 'Iron Ingot', state: 'producing', productivity: 100, x: x + i * 100, y: 0, z: 0, inputs: ['Iron Ore'], outputs: ['Iron Ingot'],
}));
const live = (...groups) => ({factories: groups.flat(), extractors: [], generators: [], storage: [], trains: []});
const areas = (store, l, world = 'W') => areasOf(l, {}, {idsFor: (a) => store.assign(world, a)});
const idOf = (list, tag) => list.find((a) => (a.levels || []).some((f) => f.ids.some((m) => m.startsWith(tag))))?.id;

test('a factory keeps its id when another one outgrows it', () => {
    const store = new AreaIds();
    const first = areas(store, live(smelters('a', 10, 0), smelters('b', 5, 1e6)));
    assert.deepEqual([idOf(first, 'a'), idOf(first, 'b')], ['A1', 'A2']);
    const later = areas(store, live(smelters('a', 10, 0), smelters('b', 30, 1e6)));
    assert.deepEqual([idOf(later, 'a'), idOf(later, 'b')], ['A1', 'A2']);
    assert.equal(later[0].id, 'A2', 'the list is still by size');
});

test('a new factory gets a number that was never used, also after one is gone', () => {
    const store = new AreaIds();
    areas(store, live(smelters('a', 10, 0), smelters('b', 5, 1e6)));
    const after = areas(store, live(smelters('a', 10, 0), smelters('c', 20, 3e6)));
    assert.equal(idOf(after, 'c'), 'A3');
    assert.equal(idOf(areas(store, live(smelters('a', 10, 0), smelters('b', 5, 1e6))), 'b'), 'A2', 'b comes back as itself');
});

test('two factories that join and split again get their own ids back', () => {
    const store = new AreaIds();
    const a = smelters('a', 10, 0), b = smelters('b', 5, 40000);
    areas(store, live(a, b));
    const joined = areas(store, live(a, smelters('bridge', 40, 1000).map((m, i) => ({...m, x: 1000 + i * 1000})), b));
    assert.equal(joined.length, 1);
    assert.equal(joined[0].id, 'A1');
    const split = areas(store, live(a, b));
    assert.deepEqual([idOf(split, 'a'), idOf(split, 'b')], ['A1', 'A2']);
});

test('a world that comes in half does not cost a factory its id', () => {
    const store = new AreaIds();
    const all = Array.from({length: 40}, (_, i) => ({...smelters('a', 1, 0)[0], id: `a${i}`, x: i * 10000}));
    areas(store, live(all));
    areas(store, live(all.slice(0, 10), all.slice(20)));
    assert.deepEqual(areas(store, live(all)).map((a) => a.id), ['A1']);
});

test('ids are kept on disk per world, and a broken file falls back to the last known state', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ids-'));
    const small = live(smelters('a', 10, 0), smelters('b', 5, 1e6));
    const grown = live(smelters('a', 10, 0), smelters('b', 30, 1e6));
    const seen = areas(new AreaIds({dir}), small);
    assert.equal(idOf(areas(new AreaIds({dir}), grown), 'b'), 'A2');
    assert.equal(idOf(areas(new AreaIds({dir}), grown, 'Other'), 'b'), 'A1');
    for (const f of readdirSync(dir)) writeFileSync(path.join(dir, f), '{');
    assert.equal(idOf(areas(new AreaIds({dir, seed: () => knownFromLive({areas: seen})}), grown), 'b'), 'A2');
});

test('an area without known machines takes the id of the place it stands in', () => {
    assert.deepEqual(matchIds([{x: 5, y: 5, ids: ['n']}, {x: 50, y: 5, ids: []}], [{id: 'A4', box: [0, 0, 10, 10], ids: ['o']}]), ['A4', 'A5']);
});

test('server: ids hold across polls, and a poll without machines teaches nothing', async () => {
    const srv = new CompanionServer({port: 0, fetchFn: async () => []});
    const fac = (tag, n, x) => Array.from({length: n}, (_, i) => ({ID: `${tag}${i}`, Name: 'Smelter', ClassName: 'Build_SmelterMk1_C', location: {x: x + i * 100, y: 0, z: 0, rotation: 0}, IsProducing: true, Productivity: 100}));
    const poll = (list) => srv.updateSnapshot({time: Date.now(), data: {getFactory: list}, errors: {}}, '', {world: 'W'});
    poll([]);
    poll([...fac('a', 10, 0), ...fac('b', 5, 1e6)]);
    const before = idOf(srv.live.areas, 'b');
    poll([...fac('a', 10, 0), ...fac('b', 30, 1e6)]);
    assert.equal(before, 'A2');
    assert.equal(idOf(srv.live.areas, 'b'), 'A2');
});

test('after a split, taking machines away does not swap the two ids', () => {
    const store = new AreaIds();
    const p = smelters('p', 10, 0), q = smelters('q', 8, 40000);
    areas(store, live(p, smelters('bridge', 40, 1000).map((m, i) => ({...m, x: 1000 + i * 1000})), q));
    const split = areas(store, live(p, q));
    const after = areas(store, live(p.slice(3), q));
    assert.deepEqual([idOf(after, 'p'), idOf(after, 'q')], [idOf(split, 'p'), idOf(split, 'q')]);
});
