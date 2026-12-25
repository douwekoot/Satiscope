import {test} from 'node:test';
import assert from 'node:assert/strict';
import {areasOf, phasesOf, PHASES} from '../src/areas.js';
import {liveLayers} from '../src/geometry.js';
import {loadFixtures} from './fixtures/load.js';

const m = (x, y, extra = {}) => ({
    x,
    y,
    z: 0,
    kind: 'Constructor',
    state: 'producing',
    productivity: 100,
    mw: 4,
    maxMw: 4,
    circuit: 0,
    outputs: ['Iron Plate'],
    inputs: ['Iron Ingot'], ...extra
});

// A world-specific plan as set in companion.config.json "areas" (the defaults have no stock floor or local parts).
const PLAN = {hubName: 'Megafactory', stockFloor: 'Personal Storage', halls: ['Factory Storage'], localParts: true};

// A hub of 90 machines on three floors (one floor unused) plus a small outpost 2 km away with a Mk.1 miner.
function world() {
    const factories = [];
    for (let i = 0; i < 30; i++) factories.push(m(i * 500, 0, {z: 0}));
    for (let i = 0; i < 30; i++) factories.push(m(i * 500, 0, {z: 1000}));
    for (let i = 0; i < 30; i++) factories.push(m(i * 500, 0, {z: 2000, state: 'blocked', productivity: 0}));
    for (let i = 0; i < 4; i++) factories.push(m(200000 + i * 500, 0, {
        state: i ? 'producing' : 'idle',
        productivity: i ? 50 : 0,
        outputs: ['Concrete'],
        inputs: ['Limestone']
    }));
    return {
        factories,
        extractors: [{
            x: 201000,
            y: 1000,
            z: 0,
            kind: 'Miner Mk.1',
            state: 'producing',
            outputs: ['Limestone'],
            mw: 5,
            maxMw: 5,
            circuit: 0
        }],
        generators: [{x: -300000, y: 0, z: 0, kind: 'Biomass Burner', state: 'idle', capMw: 20}],
    };
}

test('areas: clusters machines and names the hub (default "Main factory", or hubName)', () => {
    assert.equal(areasOf(world())[0].name, 'Main factory');
    const areas = areasOf(world(), {}, PLAN);
    assert.equal(areas.length, 3);
    const [hub, outpost] = areas;
    assert.equal(hub.name, 'Megafactory');
    assert.equal(hub.hub, true);
    assert.equal(hub.floors.length, 3);
    assert.equal(outpost.machines, 5);
    assert.deepEqual(outpost.makes, ['Concrete']);
});

test('areas: without a plan there are no stock or local tasks', () => {
    const areas = areasOf(world());
    assert.ok(!areas.some((a) => a.tasks.some((t) => t.key === 'stock' || t.phase === 'local')));
    assert.deepEqual(phasesOf().map(([k]) => k), ['power', 'floors', 'stock', 'ore', 'fix']);
    assert.equal(phasesOf(PLAN).find(([k]) => k === 'stock')[1], 'Outposts deliver to Personal Storage');
});

test('areas: tasks follow the plan phases', () => {
    const [hub, outpost, power] = areasOf(world(), {}, PLAN);
    const phases = (a) => a.tasks.map((t) => t.phase);
    assert.ok(hub.tasks.some((t) => t.phase === 'floors' && /Floor at 20 m: 0 of 30/.test(t.text)));
    assert.ok(hub.tasks.some((t) => /battery bank/.test(t.text)));
    assert.ok(!phases(hub).includes('stock'), 'the hub delivers nothing to itself');
    assert.ok(outpost.tasks.some((t) => t.phase === 'stock' && /Deliver Concrete straight to the Megafactory's Personal Storage/.test(t.text)));
    assert.ok(!outpost.tasks.some((t) => t.phase === 'ore' && /Megafactory/.test(t.text)), 'outposts keep their own miners');
    assert.ok(outpost.tasks.some((t) => /Upgrade 1 Miner Mk\.1/.test(t.text)));
    assert.ok(outpost.tasks.some((t) => t.phase === 'fix' && /^Short of \S/.test(t.text)));
    const starved = outpost.tasks.find((t) => t.key === 'starved');
    assert.ok(starved.needs.length && starved.needs.every((n) => typeof n.name === 'string' && n.name));
    assert.ok(power.tasks.some((t) => /Retire 1 Biomass Burner/.test(t.text)));
    const order = PHASES.map(([k]) => k);
    for (const a of [hub, outpost, power]) {
        const idx = phases(a).map((p) => order.indexOf(p));
        assert.deepEqual(idx, [...idx].sort((x, y) => x - y), 'tasks sorted by phase');
        const keys = a.tasks.map((t) => t.key);
        assert.ok(keys.every((k) => typeof k === 'string' && k), 'every task has a key (the map keeps check-offs by it)');
        assert.equal(new Set(keys).size, keys.length, 'task keys are unique within an area');
    }
});

test('areas: a switch and a battery-backed own circuit clear the power tasks', () => {
    const w = world();
    w.factories.forEach((f, i) => {
        if (i < 90) f.circuit = 7;
    });
    const areas = areasOf(w, {
        circuits: [{CircuitGroupID: 7, BatteryCapacity: 500}],
        switches: [{location: {x: 100, y: 0}}],
    });
    assert.ok(!areas[0].tasks.some((t) => t.phase === 'power'));
});

test('areas: save layers (no states) give only outpost checks', () => {
    const w = world();
    for (const k of ['factories', 'extractors', 'generators']) w[k] = w[k].map(({x, y, kind}) => ({
        x,
        y,
        kind,
        state: 'off'
    }));
    const areas = areasOf(w);
    assert.ok(areas.every((a) => a.tasks.every((t) => t.phase === 'stock')));
});

test('areas: run on the recorded FRM fixtures without errors', () => {
    const d = loadFixtures();
    const areas = areasOf(liveLayers(d), {circuits: d.getPower});
    assert.ok(areas.length > 0);
    for (const a of areas) assert.match(a.id, /^A\d+$/);
});

test('storage watch: empty at once, unchanged after 30 min, paused time does not count', async () => {
    const {StorageWatch} = await import('../src/areas.js');
    const inv = (n) => [{ID: 's1', Inventory: [{Name: 'Screws', Amount: n}]}, {ID: 's2', Inventory: []}];
    const w = new StorageWatch();
    const t = 1_000_000;
    let u = w.update(inv(5), t);
    assert.equal(u.get('s2').use, 'empty');
    assert.equal(u.get('s1').use, null);
    u = w.update(inv(5), t + 31 * 60000);
    assert.equal(u.get('s1').use, 'stale');
    u = w.update(inv(6), t + 32 * 60000);
    assert.equal(u.get('s1').use, null, 'a change resets the clock');
    u = w.update(inv(6), t + 80 * 60000, {paused: true});
    assert.equal(u.get('s1').use, null, 'the pause is not counted');
    assert.equal(w.watchedMin(t + 80 * 60000), 32);
});

test('areas: floors take the elevator stop names; unused storage gives a floor task', () => {
    const w = world();
    w.storage = [];
    for (let i = 0; i < 6; i++) w.storage.push({
        id: `s${i}`,
        x: i * 500,
        y: 500,
        z: 3000 + i * 400,
        use: i < 4 ? 'stale' : null
    });
    const elevators = [{
        location: {x: 0, y: 0, z: 0},
        FloorStops: [{Name: 'Ground', Height: 0}, {Name: 'Upper', Height: 1000}, {
            Name: 'Factory Storage',
            Height: 3000
        }]
    }];
    const [hub] = areasOf(w, {elevators});
    assert.deepEqual(hub.floors.map((f) => f.name), ['Ground', 'Upper', 'Factory Storage']);
    const fs = hub.floors[2];
    assert.equal(fs.storages, 6);
    assert.ok(hub.tasks.some((t) => /Floor 3 Factory Storage \(30 m\): 4 of 6 storages unused/.test(t.text)));
    // Floor-stack section data: footprint, member ids, elevator shafts with stop heights in m.
    assert.deepEqual(fs.box, [0, 500, 2500, 500]);
    assert.deepEqual(fs.ids, ['s0', 's1', 's2', 's3', 's4', 's5']);
    assert.deepEqual(hub.lifts, [{x: 0, y: 0, stops: [0, 10, 30]}]);
});

test('areas: storage in a hall belongs to the hall stop, whichever elevator is nearer', () => {
    const w = world();
    // Two elevators; the far one has a stop at 32 m that would win by distance.
    w.storage = [{id: 'h1', x: 14000, y: 500, z: 3300, use: 'empty'}, {
        id: 'h2',
        x: 14000,
        y: 500,
        z: 3600,
        use: 'empty'
    }, {id: 'h3', x: 14000, y: 500, z: 3900, use: 'empty'}];
    const elevators = [
        {
            location: {x: 0, y: 0, z: 0},
            FloorStops: [{Name: 'Ground', Height: 0}, {Name: 'Factory Storage', Height: 3000}, {
                Name: 'Top',
                Height: 5000
            }]
        },
        {location: {x: 14500, y: 0, z: 0}, FloorStops: [{Name: 'East', Height: 0}, {Name: 'Mezzanine', Height: 3200}]},
    ];
    const [hub] = areasOf(w, {elevators}, PLAN);
    const hall = hub.floors.find((f) => f.name === 'Factory Storage');
    assert.equal(hall.storages, 3);
    assert.ok(!hub.floors.some((f) => f.name === 'Mezzanine' && f.storages));
});

test('stock: an outpost delivers to Personal Storage until that floor holds its products', async () => {
    const {stockList} = await import('../src/areas.js');
    const w = world();
    const elevators = [{
        location: {x: 0, y: 0, z: 0},
        FloorStops: [{Name: 'Ground', Height: 0}, {Name: 'Personal Storage', Height: 1000}, {Name: 'Top', Height: 2000}]
    }];
    w.storage = [{id: 'p1', x: 500, y: 500, z: 1200, contents: ['Screws 500']}];
    let [hub, outpost] = areasOf(w, {elevators}, PLAN);
    assert.ok(outpost.tasks.some((t) => t.key === 'stock' && /Deliver Concrete straight to Floor 2 Personal Storage \(10 m\) in the Megafactory/.test(t.text)));
    assert.deepEqual(stockList([hub, outpost], PLAN).outposts[0].makes.map((x) => [x.name, x.held]), [['Concrete', false]]);
    w.storage.push({id: 'p2', x: 1000, y: 500, z: 1200, contents: ['Concrete 1,200']});
    const areas = areasOf(w, {elevators}, PLAN);
    [hub, outpost] = areas;
    assert.ok(!outpost.tasks.some((t) => t.key === 'stock'), 'cleared once Personal Storage holds Concrete');
    const r = stockList(areas, PLAN);
    assert.equal(r.floor, 'Floor 2 Personal Storage (10 m)');
    assert.deepEqual(r.outposts[0].makes.map((x) => [x.name, x.held]), [['Concrete', true]]);
});

test('stock: a supplier outpost gets no Personal Storage task, and its parts may come into the hub', () => {
    const w = world();
    w.factories.slice(-4).forEach((f) => {
        f.recipe = 'Plastic';
        f.rates = {out: [['Plastic', 20]], in: [['Crude Oil', 30]]};
        f.outputs = ['Plastic'];
        f.inputs = ['Crude Oil'];
    });
    w.factories.slice(0, 30).forEach((f) => {
        f.recipe = 'Rubber';
        f.rates = {out: [['Rubber', 10]], in: [['Plastic', 5]]};
    });
    const [hub, outpost] = areasOf(w, {}, {...PLAN, suppliers: ['Plastic factory']});
    assert.equal(outpost.supplier, true);
    assert.ok(!outpost.tasks.some((t) => t.phase === 'stock'));
    assert.ok(!hub.tasks.some((t) => t.phase === 'local' && /Plastic/.test(t.text)));
});

test('local: a hub floor that takes in parts gets a task to make them on the floor; raw inputs are fine', () => {
    const w = world();
    w.factories.slice(0, 30).forEach((f) => {
        f.recipe = 'Iron Plate';
        f.rates = {out: [['Iron Plate', 20]], in: [['Iron Ingot', 30]]};
    });
    w.factories.slice(30, 60).forEach((f) => {
        f.recipe = 'Iron Ingot';
        f.rates = {out: [['Iron Ingot', 30]], in: [['Iron Ore', 30]]};
    });
    assert.ok(!areasOf(w)[0].tasks.some((t) => t.phase === 'local'), 'off unless localParts');
    const [hub] = areasOf(w, {}, PLAN);
    const local = hub.tasks.filter((t) => t.phase === 'local');
    assert.equal(local.length, 1);
    assert.match(local[0].text, /^Floor at 0 m takes in Iron Ingot 900 per min: build those lines on this floor\.$/);
    assert.equal(local[0].key, 'local:Floor at 0 m');
});

test('areas: your edits rename an area and move exactly the machines inside your box into it', async () => {
    const {areasOf} = await import('../src/areas.js');
    const mk = (id, x, y) => ({id, name: 'Constructor', x, y, state: 'producing', outputs: ['Iron Plate'], inputs: ['Iron Ingot']});
    // Two clusters far apart: A at x 0..2000 cm, B at x 100000.
    const live = {factories: [mk('a1', 0, 0), mk('a2', 1000, 0), mk('a3', 2000, 0), mk('b1', 100000, 0), mk('b2', 101000, 0)]};
    const plain = areasOf(live);
    assert.equal(plain.length, 2);
    // Rename A (anchor near its centre) and give it a box that leaves a3 out (it becomes its own area).
    const edits = [{x: 1000, y: 0, name: 'Plates', box: [-500, -500, 1500, 500]}];
    const areas = areasOf({factories: [...live.factories, mk('c1', 1200, 300)]}, {}, {edits});
    const plates = areas.find((a) => a.name === 'Plates');
    assert.ok(plates, 'renamed');
    assert.deepEqual(plates.box, [-500, -500, 1500, 500]);
    assert.equal(plates.machines, 3); // a1, a2, c1 inside the box
    assert.ok(plates.edited);
    assert.equal(areas.reduce((n, a) => n + a.machines, 0), 6, 'no machine lost');
});

test('areas: the battery is found by the circuit id machines carry, not the group number', () => {
    const line = (circuit) => ({factories: Array.from({length: 12}, (_, i) => m(i * 500, 0, {circuit, maxMw: 100}))});
    const own = (circuits) => areasOf(line(7), {circuits})[0].tasks.some((t) => t.key === 'own-circuit');
    assert.equal(own([{CircuitGroupID: 2, AssociatedCircuits: [7, 9], BatteryCapacity: 500}]), false);
    assert.equal(own([{CircuitGroupID: 7, AssociatedCircuits: [3], BatteryCapacity: 500}]), true);
    assert.equal(own([{CircuitGroupID: 7, BatteryCapacity: 500}]), false); // no list: the group number is all there is
});

test('areas: "Short of" names what starved machines use, not what backed-up ones hold', () => {
    const starved = Array.from({length: 6}, (_, i) => m(i * 500, 0, {state: 'idle', productivity: 0}));
    const full = Array.from({length: 10}, (_, i) => m(i * 500, 1000, {state: 'blocked', productivity: 0, inputs: ['Steel Ingot'], outputs: ['Steel Pipe']}));
    const t = areasOf({factories: [...starved, ...full]})[0].tasks.find((x) => x.key === 'starved');
    assert.match(t.text, /^Short of Iron Ingot: 6 of 16/);
    assert.deepEqual(t.needs, [{name: 'Iron Ingot'}]);
});

test('areas: running Biomass Burners do not hide idle generators', () => {
    const gen = (i, kind, state) => ({x: i * 500, y: 0, z: 0, kind, state, capMw: 30});
    const generators = [...Array.from({length: 8}, (_, i) => gen(i, 'Coal-Powered Generator', 'idle')), ...Array.from({length: 10}, (_, i) => gen(i, 'Biomass Burner', 'producing'))];
    assert.match(areasOf({generators})[0].tasks.find((t) => t.key === 'gens-idle').text, /^8 of 18 /);
});

test('areas: the stock floor sees every item of a full container', () => {
    const w = world();
    const elevators = [{Name: 'Elevator', location: {x: 0, y: 0, z: 0}, FloorStops: [{Name: 'Personal Storage', Height: 0}]}];
    const names = [...Array.from({length: 8}, (_, i) => `Item ${i}`), 'Concrete'];
    w.storage = [{id: 's', x: 0, y: 0, z: 0, stock: names.map((n) => [n, 10]), contents: names.slice(0, 8).map((n) => `${n} 10`)}];
    const [hub] = areasOf(w, {elevators}, PLAN);
    assert.ok(hub.floors.find((f) => f.name === 'Personal Storage').items.includes('Concrete'));
});
