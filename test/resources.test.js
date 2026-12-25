import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resourcesOf, checkNeeds, whereItem} from '../src/resources.js';
import {burnOf} from '../src/fuel.js';
import {DEMO_LINES} from '../src/demolines.js';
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
    assert.deepEqual(resourcesOf({}, []), {items: [], lines: [], fullLines: [], worldFrom: 'machines', areas: []});
    assert.equal(checkNeeds(b, {area: 'nope'}, [{name: 'x'}, null]).ok, true);
});

// A real world's rows (Douwe, 2026-12-09) looked contradictory: Made and Used now, but Net at full speed. Net is now
// made - used and netMax is makeMax - useMax, each on its own basis, and the world flows come from the game's item table.
test('resources: net is made minus used and netMax is makeMax minus useMax on every row', () => {
    const everyRow = [...book.items, ...book.areas.flatMap((a) => [...a.items, ...a.floors.flatMap((f) => f.items)])];
    for (const r of everyRow) {
        assert.ok(Math.abs(r.net - (r.made - r.used)) <= 0.11, `${r.name} net`);
        assert.ok(Math.abs(r.netMax - (r.makeMax - r.useMax)) <= 0.11, `${r.name} netMax`);
    }
});

test('resources: a throttled extractor makes 0 now but still has its full-speed rate (Bauxite)', () => {
    const l = {
        factories: [], generators: [], storage: [{id: 's', x: 0, y: 0, z: 0, stock: [['Bauxite', 4850]]}],
        extractors: [{id: 'b', x: 0, y: 0, z: 0, state: 'idle', outputs: ['Bauxite'], rate: 0, maxRate: 380}],
    };
    const b = row(resourcesOf(l, []).items, 'Bauxite');
    assert.deepEqual([b.made, b.used, b.net, b.makeMax, b.useMax, b.netMax, b.stock], [0, 0, 0, 380, 0, 380, 4850]);
});

test("resources: the game's item table is the world total, so generator burn is counted (Coal, Water, Crude Oil, Caterium)", () => {
    const l = {
        factories: [], generators: [], storage: [{id: 's', x: 0, y: 0, z: 0, stock: [['Coal', 93301]]}],
        extractors: [{id: 'c', x: 0, y: 0, z: 0, state: 'producing', outputs: ['Coal'], rate: 100, maxRate: 100}],
        items: [
            {name: 'Coal', made: 1108.7, makeMax: 1500, used: 1050.3, useMax: 1400},
            {name: 'Water', made: 2925.3, makeMax: 3000, used: 2900, useMax: 3000},
            {name: 'Crude Oil', made: 1440, makeMax: 1440, used: 1428.6, useMax: 1500},
            {name: 'Caterium Ore', made: 162.8, makeMax: 162.8, used: 162, useMax: 192.8},
        ],
    };
    const w = resourcesOf(l, []);
    assert.equal(w.worldFrom, 'game');
    const coal = row(w.items, 'Coal');
    assert.deepEqual([coal.made, coal.used, coal.net, coal.netMax, coal.stock], [1108.7, 1050.3, 58.4, 100, 93301]);
    const cat = row(w.items, 'Caterium Ore');
    assert.equal(cat.net, 0.8); // running now: a little spare ...
    assert.equal(cat.netMax, -30); // ... but short if every line ran at full speed
    assert.equal(row(w.items, 'Crude Oil').net, 11.4);
    assert.equal(row(w.items, 'Crude Oil').netMax, -60);
    assert.equal(row(w.items, 'Water').net, 25.3);
});

test('whereItem lists containers, makers, users and extractors with ids', async () => {
    const {whereItem} = await import('../src/resources.js');
    const w = whereItem(live, areas, 'Iron Plate');
    assert.equal(w.stock, 1000);
    assert.deepEqual(w.containers.map((c) => c.id), ['s1', 's2']);
    assert.equal(w.makers.length, 1);
    assert.deepEqual(w.makers[0].ids, ['h1']);
    assert.equal(w.users[0].ids[0], 'h2');
    assert.equal(whereItem(live, areas, 'Iron Ore').extractors[0].id, 'e1');
    assert.equal(whereItem(live, areas, 'Nothing').containers.length, 0);
});

const near = (a, b, tol = 0.06) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
/* What the lines make and use of an item together. */
const sums = (lines, key) => {
    const by = new Map();
    for (const l of lines) for (const [name, n] of l[key]) by.set(name, (by.get(name) ?? 0) + n);
    return by;
};

test('resources: what a generator burns, from its own inventory and the game rates', () => {
    const coal = {
        Name: 'Coal-Powered Generator', LoadPercentage: 100, CurrentPotential: 200, FuelResource: 'Solid', ProductionCapacity: 150,
        Supplement: {Name: 'Water', CurrentConsumed: 90, MaxConsumed: 90},
        FuelInventory: [{Name: 'Water', Amount: 50}, {Name: 'Compacted Coal', Amount: 12}],
    };
    assert.deepEqual(burnOf(coal), {burn: [['Compacted Coal', 14.29, 14.29], ['Water', 90, 90]], waste: []});
    assert.deepEqual(burnOf({...coal, LoadPercentage: 0}).burn, [['Compacted Coal', 0, 14.29], ['Water', 0, 90]]);
    // A Biomass Burner burns by the power it gives: 20 MW x 60 / 180 MJ at full load.
    const bio = {Name: 'Biomass Burner', LoadPercentage: 50, ProductionCapacity: 20, FuelInventory: '[{"Name":"Biomass","Amount":3}]', AvailableFuel: [{Name: 'Biomass', Amount: 180}], Supplement: {Name: 'N/A'}};
    assert.deepEqual(burnOf(bio).burn, [['Biomass', 3.33, 6.67]]);
    const nuclear = {Name: 'Nuclear Power Plant', LoadPercentage: 100, CurrentPotential: 100, FuelInventory: [{Name: 'Uranium Fuel Rod', Amount: 1}]};
    assert.deepEqual(burnOf(nuclear), {burn: [['Uranium Fuel Rod', 0.2, 0.2]], waste: [['Uranium Waste', 10, 10]]});
    assert.deepEqual(burnOf({Name: 'Geothermal Generator', LoadPercentage: 100}), {burn: [], waste: []});
    assert.deepEqual(burnOf(undefined), {burn: [], waste: []});
});

test('resources: recipe lines add up to made and used, per area too, with what generators burn', () => {
    const d = loadFixtures();
    const l = liveLayers(d);
    const b = resourcesOf({...l, items: []}, areasOf(l, {circuits: d.getPower}));
    assert.ok(b.lines.length > 5);
    for (const scope of [b, ...b.areas]) {
        const made = sums(scope.lines, 'out'), used = sums(scope.lines, 'in');
        for (const r of scope.items) {
            near(r.used, used.get(r.name) ?? 0, 0.1);
            if (made.has(r.name)) near(r.made, made.get(r.name), 0.1);
        }
        assert.ok(scope.lines.every((x) => [...x.in, ...x.out].every(([, n]) => n > 0)), 'nothing that stands still');
    }
    const plant = b.areas.find((a) => a.lines.some((x) => x.sink));
    assert.deepEqual(plant.lines, [{name: 'Generators', in: [['Coal', 120], ['Water', 360]], out: [], sink: true}]);
    const coal = row(plant.items, 'Coal');
    assert.deepEqual([coal.used, coal.useMax], [120, 120]);
    const w = whereItem(l, areasOf(l, {circuits: d.getPower}), 'Coal');
    assert.ok(w.users.some((u) => u.building === 'Coal-Powered Generator' && u.count === 8 && u.perMin === 120 && u.ids.length === 8));
});

test('resources: full-speed lines keep stopped machines and add up to makeMax and useMax', () => {
    const book = resourcesOf(live);
    const plate = (lines) => lines.find((l) => l.out[0]?.[0] === 'Iron Ingot').out[0][1];
    assert.equal(plate(book.lines), 30); // one of the two smelters is idle
    assert.equal(plate(book.fullLines), 60);
    for (const i of book.items.filter((x) => !x.raw)) {
        const made = book.fullLines.reduce((s, l) => s + (l.out.find(([n]) => n === i.name)?.[1] ?? 0), 0);
        assert.equal(made, i.makeMax, i.name);
    }
});

test('resources: the made-up demo lines add up to the recorded item table', () => {
    const items = liveLayers(loadFixtures()).items;
    const made = sums(DEMO_LINES, 'out'), used = sums(DEMO_LINES, 'in');
    for (const i of items) {
        if (made.has(i.name)) near(made.get(i.name), i.made, 0.1);
        near(used.get(i.name) ?? 0, i.used, Math.max(0.15, i.used * 0.01));
    }
    assert.equal(resourcesOf({items, lines: DEMO_LINES}).lines, DEMO_LINES);
});

test('resources: sources of a short item are the largest three other areas, and raw shortfalls go first', () => {
    const area = (id, items) => ({id, name: id, items, floors: []});
    const item = (name, netMax) => ({name, netMax, stock: 0});
    const made = {
        items: [item('Screw', 10), item('Iron Ore', -5)],
        areas: [area('A1', [item('Screw', 100)]), area('A2', [item('Screw', 5)]), area('A3', [item('Screw', 40)]),
            area('A4', [item('Screw', 20)]), area('A5', [item('Screw', 0)]), area('A6', [item('Screw', 30)])],
    };
    const r = checkNeeds(made, {area: 'A1'}, [{name: 'Screw', perMin: 500}, {name: 'Iron Ore', perMin: 1}, {name: 'Cable', perMin: 2}]);
    assert.deepEqual(r.needs[0].sources.map((x) => x.id), ['A3', 'A6', 'A4']);
    assert.equal(r.needs[1].have, 0, 'a world that is already short has nothing spare');
    assert.deepEqual(r.buildFirst, ['Iron Ore', 'Screw', 'Cable']);
});

test('whereItem rounds a group once, not after every machine', async () => {
    const {whereItem} = await import('../src/resources.js');
    const factories = Array.from({length: 100}, (_, i) => ({id: `q${i}`, kind: 'Constructor', recipe: 'Q', state: 'producing', productivity: 100, rates: {in: [], out: [['Q', 0.25]]}}));
    assert.equal(whereItem({factories}, [], 'Q').makers[0].perMin, 25);
});
