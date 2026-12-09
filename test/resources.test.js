import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resourcesOf, checkNeeds} from '../src/resources.js';
import {areasOf} from '../src/areas.js';
import {liveLayers} from '../src/geometry.js';
import {loadFixtures} from './fixtures/load.js';

const mach = (id, x, z, out, inn, extra = {}) => ({
    id, x, y: 0, z, kind: 'Constructor', state: 'producing', productivity: 50, mw: 4, maxMw: 4, circuit: 0,
    outputs: out.map(([n]) => n), inputs: inn.map(([n]) => n), rates: {out, in: inn}, ...extra,
});

// Hub: two floors. Floor 0 makes 60 Iron Plate/min at 50% from 40 Ingot; floor 1000 uses 30 plate/min at full speed.
// Outpost 3 km away: a miner and a smelter.
const live = {
    factories: [
        mach('h1', 0, 0, [['Iron Plate', 60]], [['Iron Ingot', 90]]),
        mach('h2', 500, 1000, [['Reinforced Plate', 5]], [['Iron Plate', 30]], {productivity: 100}),
        mach('o1', 300000, 0, [['Iron Ingot', 30]], [['Iron Ore', 30]], {productivity: 100}),
        mach('o2', 300000, 0, [['Iron Ingot', 30]], [['Iron Ore', 30]], {state: 'idle', productivity: 0}),
    ],
    extractors: [{id: 'e1', x: 301000, y: 0, z: 0, kind: 'Miner Mk.2', state: 'producing', outputs: ['Iron Ore'], rate: 120, maxRate: 120}],
    generators: [],
    storage: [
        {id: 's1', x: 100, y: 0, z: 0, stock: [['Iron Plate', 800], ['Concrete', 100]]},
        {id: 's2', x: 100, y: 0, z: 1000, stock: [['Iron Plate', 200]]},
    ],
};
const areas = areasOf(live, {}, {});
const book = resourcesOf(live, areas);
const hub = book.areas.find((a) => a.items.some((i) => i.name === 'Reinforced Plate'));
const row = (rows, name) => rows.find((r) => r.name === name);

test('resources: world totals separate actual and full-speed rates', () => {
    const plate = row(book.items, 'Iron Plate');
    assert.equal(plate.made, 30); // 60 at 50%
    assert.equal(plate.makeMax, 60);
    assert.equal(plate.used, 30);
    assert.equal(plate.useMax, 30);
    assert.equal(plate.netMax, 30);
    assert.equal(plate.stock, 1000);
    const ore = row(book.items, 'Iron Ore');
    assert.equal(ore.raw, true);
    assert.equal(ore.made, 120);
    assert.equal(ore.used, 30); // the idle smelter uses nothing now ...
    assert.equal(ore.useMax, 60); // ... but asks for 30 at full speed
});

test('resources: per area and per floor', () => {
    assert.ok(hub);
    assert.equal(row(hub.items, 'Iron Plate').stock, 1000);
    assert.equal(hub.floors.length, 2);
    const [f0, f1] = hub.floors;
    assert.equal(row(f0.items, 'Iron Plate').stock, 800);
    assert.equal(row(f1.items, 'Iron Plate').stock, 200);
    assert.equal(row(f1.items, 'Iron Plate').useMax, 30);
    assert.equal(row(f0.items, 'Iron Plate').useMax ?? 0, 0);
});

test('resources: amounts compare with stock in scope, rates with the world surplus', () => {
    const ok = checkNeeds(book, {area: hub.id}, [{name: 'Iron Plate', amount: 900}, {name: 'Iron Plate', perMin: 20}]);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.buildFirst, []);
    const short = checkNeeds(book, {area: hub.id, floor: hub.floors[1].id}, [{name: 'Iron Plate', amount: 500}]);
    assert.equal(short.ok, false);
    assert.equal(short.needs[0].have, 200);
    assert.equal(short.needs[0].short, 300);
    assert.deepEqual(short.buildFirst, ['Iron Plate']);
});

test('resources: short items list raw ones first and name where surplus is', () => {
    const r = checkNeeds(book, {}, [
        {name: 'Iron Plate', perMin: 100},
        {name: 'Iron Ore', perMin: 500},
        {name: 'Nothing Made Here', amount: 5},
    ]);
    assert.deepEqual(r.buildFirst, ['Iron Ore', 'Iron Plate', 'Nothing Made Here']);
    const plate = r.needs.find((n) => n.name === 'Iron Plate');
    assert.equal(plate.have, 30);
    assert.equal(plate.short, 70);
    assert.ok(plate.sources.length >= 1 && plate.sources[0].perMin > 0);
    const none = r.needs.find((n) => n.name === 'Nothing Made Here');
    assert.equal(none.have, 0);
});

test('resources: runs on the recorded fixtures and ignores bad input', () => {
    const d = loadFixtures();
    const l = liveLayers(d);
    const b = resourcesOf(l, areasOf(l, {circuits: d.getPower}));
    assert.ok(b.items.length > 0);
    assert.ok(b.items.some((i) => i.stock > 0));
    assert.deepEqual(resourcesOf({}, []), {items: [], areas: []});
    assert.equal(checkNeeds(b, {area: 'nope'}, [{name: 'x'}, null]).ok, true);
});
