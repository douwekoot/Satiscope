import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flowGraph} from '../src/flowgraph.js';
import {solveFlow, whatIf, fairShare} from '../src/flowsolve.js';
import {causeOf} from '../src/flowcause.js';
import {scoreFlow} from '../src/flowscore.js';
import {checkFlow} from '../src/flowreport.js';
import {RecipeBook} from '../src/recipes.js';
import {simulateItems} from './helpers/beltsim.js';
import {randomFactory, randomFrom} from './helpers/randomfactory.js';
import {saveOf, SaveWriter} from './helpers/savefactory.js';

const maker = (id, needs, makes, more = {}) => ({
    id, kind: Object.keys(needs).length ? 'machine' : 'extractor', in: Object.entries(needs), out: Object.entries(makes), off: null, ...more,
});
const node = (id, kind, more = {}) => ({id, kind, ...more});
// 'S>p', 'p.Output2>K' or '>A' (open end), with the belt's items per minute.
const belts = (...list) => list.map((l) => {
    const [ends, cap = 60] = [l].flat();
    const [[from, fromPort = null], [to, toPort = null]] = ends.split('>').map((e) => e.split('.'));
    return {id: ends, from: from || null, fromPort, to: to || null, toPort, cap, belts: [ends], slowest: ends, seen: null};
});
const factory = (nodes, edges, pipes = [], fluids = []) => ({nodes, edges, pipes, fluids});
const rates = (result) => Object.fromEntries([...result.makers].map(([id, m]) => [id, Math.round(m.rate * 1000) / 1000]));
const totals = (result) => Object.fromEntries([...result.flows].map(([id, f]) => [id, Math.round(f.total * 10) / 10]));

test('fairShare gives everyone the same up to what they can take', () => {
    assert.deepEqual(fairShare(60, [10, 60, 60]), [10, 25, 25]);
    assert.deepEqual(fairShare(60, [10, 10]), [10, 10]);
});

test('a manifold that is short of ore starves its last machines', () => {
    const r = solveFlow(factory(
        [maker('S', {}, {ore: 50}), node('p', 'splitter'), node('q', 'splitter'), maker('A', {ore: 30}, {ingot: 30}), maker('B', {ore: 30}, {ingot: 30}), maker('C', {ore: 30}, {ingot: 30}), node('K', 'sink')],
        belts('S>p', 'p>A', 'p>q', 'q>B', 'q>C', 'A>K', 'B>K', 'C>K'),
    ));
    assert.ok(r.settled);
    assert.deepEqual(rates(r), {S: 1, A: 0.833, B: 0.417, C: 0.417});
    assert.deepEqual(r.makers.get('B').limit, {side: 'in', item: 'ore'});
});

test('a full belt after a merger is the cause, not the machines behind it', () => {
    const model = factory(
        [maker('A', {}, {ore: 50}), maker('B', {}, {ore: 50}), node('m', 'merger'), node('K', 'sink')],
        belts('A>m', 'B>m', 'm>K'),
    );
    const r = solveFlow(model);
    assert.deepEqual(rates(r), {A: 0.6, B: 0.6});
    assert.ok(r.flows.get('m>K').full && r.flows.get('m>K').backedUp);
    assert.deepEqual(causeOf(model, r, 'A').root, {item: 'ore', kind: 'belt', belt: 'm>K', cap: 60});
});

test('smart splitter: overflow only takes what the first output leaves', () => {
    const r = solveFlow(factory(
        [maker('S', {}, {ore: 60}), node('p', 'smart', {rules: [{out: 'Output1', item: 'any'}, {out: 'Output2', item: 'overflow'}]}), maker('A', {ore: 25}, {ingot: 25}), node('K', 'sink')],
        belts('S>p', 'p.Output1>A', 'p.Output2>K', 'A>K'),
    ));
    assert.deepEqual(totals(r), {'S>p': 60, 'p.Output1>A': 25, 'p.Output2>K': 35, 'A>K': 25});
});

test('sorted belt without overflow: one full machine stops the items behind it', () => {
    const r = solveFlow(factory(
        [maker('S', {}, {a: 40}), maker('T', {}, {b: 30}), node('m', 'merger'), node('p', 'smart', {rules: [{out: 'Output1', item: 'a'}, {out: 'Output2', item: 'undefined'}]}), maker('X', {a: 25}, {x: 10}), maker('Y', {b: 45}, {y: 10}), node('K', 'sink')],
        belts('S>m', 'T>m', ['m>p', 120], 'p.Output1>X', 'p.Output2>Y', 'X>K', 'Y>K'),
    ));
    const y = r.makers.get('Y').rate;
    assert.equal(rates(r).X, 1);
    assert.ok(y < 0.6, `Y gets less than the 30 of 45 that T makes, ran at ${y}`);
});

const port = (id, joint, dir) => ({node: id, joint, dir, port: dir});
test('pipes share what there is, within what each pipe can carry', () => {
    const gens = [0, 1, 2, 3].map((k) => maker(`G${k}`, {water: 45}, {}, {kind: 'generator'}));
    const net = (cap) => [{id: 'n', fluid: 'water', links: [{a: 'x', b: 'y', cap, id: 'l'}], ports: [port('P', 'x', 'out'), ...gens.map((g) => port(g.id, 'y', 'in'))]}];
    const wide = factory([maker('P', {}, {water: 120}), ...gens], [], net(300), ['water']);
    assert.deepEqual(rates(solveFlow(wide)), {P: 1, G0: 0.667, G1: 0.667, G2: 0.667, G3: 0.667});
    const narrow = solveFlow({...wide, pipes: net(90)});
    assert.deepEqual(rates(narrow), {P: 0.75, G0: 0.5, G1: 0.5, G2: 0.5, G3: 0.5});
    assert.equal(causeOf(wide, solveFlow(wide), 'G0').root.kind, 'made');
    assert.equal(causeOf(wide, narrow, 'G0').root.kind, 'pipe');
});

test('a byproduct nobody uses up holds back the refinery and the pump before it', () => {
    const m = factory(
        [maker('P', {}, {oil: 120}), maker('R', {oil: 30}, {rubber: 20, residue: 20}), maker('G', {residue: 10}, {}, {kind: 'generator'}), node('K', 'sink')], belts('R>K'),
        [{id: 'n', fluid: 'oil', links: [], ports: [port('P', 'x', 'out'), port('R', 'x', 'in')]}, {id: 'm', fluid: 'residue', links: [], ports: [port('R', 'y', 'out'), port('G', 'y', 'in')]}], ['oil', 'residue'],
    );
    const r = solveFlow(m);
    assert.deepEqual(rates(r), {P: 0.125, R: 0.5, G: 1});
    assert.deepEqual(causeOf(m, r, 'P'), {path: ['P', 'R'], root: {item: 'residue', kind: 'taken', takers: ['G']}});
});

test('container stock counts for the time asked about, not for the settled state', () => {
    const m = factory([node('C', 'storage', {stock: [['ore', 100]]}), maker('A', {ore: 30}, {ingot: 30}), node('K', 'sink')], belts('C>A', 'A>K'));
    assert.equal(solveFlow(m).makers.get('A').rate, 0);
    assert.equal(rates(solveFlow(m, {horizonMin: 5})).A, 0.667);
});

// About 1 in 40 random factories differs, nearly always inside a closed loop of belts: how much circulates there depends
// on how it filled up. These first 12 do not.
const differences = (model) => {
    const a = solveFlow(model);
    const b = simulateItems(model, {warmMin: 60, measureMin: 30});
    assert.ok(a.settled);
    return model.edges.flatMap((e) => {
        const f = a.flows.get(e.id).items;
        const g = b.flows.get(e.id);
        return [...new Set([...Object.keys(f), ...Object.keys(g)])].filter((i) => Math.abs((f[i] ?? 0) - (g[i] ?? 0)) > Math.max(1.5, (g[i] ?? 0) * 0.04))
            .map((i) => `${e.id} ${i}: ${f[i] ?? 0} against ${g[i] ?? 0}`);
    });
};
for (let seed = 1; seed <= 12; seed++) {
    test(`random factory ${seed} runs as in the item-by-item simulation`, () => assert.deepEqual(differences(randomFactory(seed)), []));
}

test('a factory written as save objects is read back the same', () => {
    for (let seed = 1; seed <= 30; seed++) {
        const model = randomFactory(seed, {mixed: seed % 3 === 0});
        const {objects, book, ids} = saveOf(model, randomFrom(seed + 1000));
        const read = flowGraph(objects, book);
        assert.equal(read.nodes.length, model.nodes.length);
        assert.equal(read.edges.length, model.edges.length);
        const a = solveFlow(model);
        const b = solveFlow(read);
        for (const e of model.edges) {
            const f = b.flows.get(ids.get(e.id));
            assert.equal(f.cap, e.cap);
            assert.ok(Math.abs(f.total - a.flows.get(e.id).total) < 0.5, `seed ${seed}, belt ${e.id}`);
        }
    }
});

test('flowGraph: power, recipes, fluids in m³, pipes and valves, unknown buildings', () => {
    const w = new SaveWriter();
    const book = new RecipeBook();
    book.items.set('Desc_Water_C', {name: 'Water', fluid: true, stack: 50}).set('Desc_Wet_C', {name: 'Wet', fluid: false, stack: 100});
    book.recipes.set('Recipe_Wet_C', {name: 'Wet', in: [['Desc_Water_C', 60000]], out: [['Desc_Wet_C', 20]]});
    book.extractors.set('Build_WaterPump_C', {perMin: 120000});
    const pipe = (name) => ({name, type: 'FGPipeConnectionComponent', net: 7});
    const recipe = (r) => ({value: {pathName: `/Game/X/${r}.${r}`}});
    const pump = w.building('Build_WaterPump_C', {ports: [pipe('FGPipeConnectionFactory')]});
    const p1 = w.building('Build_Pipeline_C', {powered: null, ports: [pipe('PipelineConnection0'), pipe('PipelineConnection1')]});
    const valve = w.building('Build_Valve_C', {powered: null, props: {mUserFlowLimit: {value: 1}}, ports: [pipe('Connection0'), pipe('Connection1')]});
    const p2 = w.building('Build_PipelineMK2_C', {powered: null, ports: [pipe('PipelineConnection0'), pipe('PipelineConnection1')]});
    const wet = w.building('Build_OilRefinery_C', {props: {mCurrentRecipe: recipe('Recipe_Wet_C'), mCurrentPotential: {value: 1.5}}, ports: [pipe('PipeInputFactory'), {name: 'Output1', dir: 'OUTPUT'}]});
    const dark = w.building('Build_ConstructorMk1_C', {powered: false, props: {mCurrentRecipe: recipe('Recipe_Modded_C')}});
    const modded = w.building('Build_ModSorter_C', {ports: [{name: 'Input1', dir: 'INPUT'}]});
    w.join(`${pump}.FGPipeConnectionFactory`, `${p1}.PipelineConnection0`);
    w.join(`${p1}.PipelineConnection1`, `${valve}.Connection0`);
    w.join(`${valve}.Connection1`, `${p2}.PipelineConnection0`);
    w.join(`${p2}.PipelineConnection1`, `${wet}.PipeInputFactory`);
    const belt = w.belt(3);
    w.join(`${wet}.Output1`, `${belt}.ConveyorAny0`, false);
    w.join(`${belt}.ConveyorAny1`, `${modded}.Input1`, false);
    const m = flowGraph(w.objects, book);
    const at = (id) => m.nodes.find((n) => n.id === id);
    assert.deepEqual([at(wet).in, at(wet).out], [[['Desc_Water_C', 90]], [['Desc_Wet_C', 30]]]);
    assert.equal(at(dark).off, 'unpowered');
    assert.deepEqual(m.report.unknownBuildings, {Build_ModSorter_C: 1});
    assert.deepEqual(m.report.unknownRecipes, {Recipe_Modded_C: 1});
    assert.deepEqual(m.edges.map(({from, to, cap}) => ({from, to, cap})), [{from: wet, to: modded, cap: 270}]);
    assert.equal(m.pipes.length, 1);
    assert.equal(m.pipes[0].fluid, 'Desc_Water_C');
    assert.deepEqual(m.pipes[0].links.map((l) => l.cap).sort((a, b) => a - b), [60, 60, 300, 600]);
    // The valve lets 60 of the 90 through; the unknown building's output is open, so nothing is taken in the end.
    assert.equal(solveFlow({...m, nodes: m.nodes.map((n) => (n.id === modded ? {...n, kind: 'sink'} : n))}).makers.get(wet).rate.toFixed(3), '0.667');
});

// The next tests hold what a real, modded save showed.
const liquids = () => {
    const w = new SaveWriter();
    const book = new RecipeBook();
    book.items.set('Desc_Water_C', {name: 'Water', fluid: true, stack: 50}).set('Desc_Wet_C', {name: 'Wet', fluid: false, stack: 100});
    book.recipes.set('Recipe_Wet_C', {name: 'Wet', in: [['Desc_Water_C', 60000]], out: [['Desc_Wet_C', 20]]});
    const pipe = (name) => ({name, type: 'FGPipeConnectionComponent', net: 7});
    const wet = w.building('Build_Packager_C', {
        props: {mCurrentRecipe: {value: {pathName: '/Game/X/Recipe_Wet_C.Recipe_Wet_C'}}},
        ports: [pipe('PipeInputFactory'), pipe('PipeOutputFactory'), {name: 'Output1', dir: 'OUTPUT'}],
    });
    const tube = w.building('SomeMod_Tube_Mk2_C', {powered: null, ports: [pipe('PipelineConnection0'), pipe('PipelineConnection1')]});
    w.join(`${tube}.PipelineConnection1`, `${wet}.PipeInputFactory`);
    const sink = w.building('Build_ResourceSink_C', {ports: [{name: 'Input1', dir: 'INPUT'}]});
    const belt = w.building('SomeMod_Build_Belt4_C', {powered: null, ports: [{name: 'ConveyorAny0'}, {name: 'ConveyorAny1'}]});
    w.join(`${wet}.Output1`, `${belt}.ConveyorAny0`);
    w.join(`${belt}.ConveyorAny1`, `${sink}.Input1`);
    return {w, book, pipe, wet, tube};
};

test('flowGraph: belts and pipes of mods, a train platform for liquids, unused pipe ports', () => {
    const {w, book, pipe, wet, tube} = liquids();
    const id = w.building('Build_TrainDockingStationLiquid_C', {
        props: {mInventory: w.inventory('Platform.inventory', [['Desc_Water_C', 150000]]), mIsInLoadMode: {value: false}},
        ports: [pipe('PipeFactoryInput0'), pipe('PipeFactoryOutput0')],
    });
    w.join(`${id}.PipeFactoryOutput0`, `${tube}.PipelineConnection0`);
    const m = flowGraph(w.objects, book);
    const platform = m.nodes.find((n) => n.id === id);
    assert.deepEqual(platform.stock, [['Desc_Water_C', 150]]);
    assert.equal(platform.room('Desc_Water_C'), 3050);
    assert.deepEqual(m.pipes.map((p) => p.ports.map((t) => [t.node, t.dir])), [[[wet, 'in'], [id, 'out']]]);
    assert.equal(m.edges.length, 1);
    assert.equal(rates(solveFlow(m, {horizonMin: 5}))[wet], 0.5);
    assert.equal(rates(solveFlow(m))[wet], 0);
});

test('flowGraph: a tank covers what is short for the time asked about', () => {
    const {w, book, pipe, wet, tube} = liquids();
    const tank = w.building('Build_IndustrialTank_C', {powered: null, props: {mFluidBox: {value: {value: 100}}}, ports: [pipe('ConnectionAny0'), pipe('ConnectionAny1')]});
    w.join(`${tank}.ConnectionAny0`, `${tube}.PipelineConnection0`);
    const m = flowGraph(w.objects, book);
    assert.equal(rates(solveFlow(m, {horizonMin: 5}))[wet], 0.333);
    assert.equal(rates(solveFlow(m))[wet], 0);
});

test('flowGraph: a circuit without a generator has no power, a closed switch joins two circuits', () => {
    const book = new RecipeBook();
    book.recipes.set('Recipe_A_C', {name: 'A', in: [], out: []});
    const offWith = (on) => {
        const w = new SaveWriter();
        const recipe = {mCurrentRecipe: {value: {pathName: '/Game/X/Recipe_A_C.Recipe_A_C'}}};
        const [a, b] = [0, 1].map(() => w.building('Build_ConstructorMk1_C', {props: recipe}));
        const gen = w.building('Build_GeneratorCoal_C');
        const sw = w.building('Build_PowerSwitch_C', {powered: null, props: on ? {mIsSwitchOn: {value: true}} : {}});
        w.part(`${gen}.powerInfo`, 'FGPowerInfoComponent', {mDynamicProductionCapacity: {value: 75}});
        w.circuit(1, [`${gen}.PowerInput`, `${a}.PowerInput`, `${sw}.PowerConnection1`]);
        w.circuit(2, [`${b}.PowerInput`, `${sw}.PowerConnection2`]);
        const m = flowGraph(w.objects, book);
        return [a, b].map((id) => m.nodes.find((n) => n.id === id).off);
    };
    assert.deepEqual(offWith(true), [null, null]);
    assert.deepEqual(offWith(false), [null, 'unpowered']);
});

test('flowGraph: a train platform no train has used for an hour gives nothing and only fills up', () => {
    const book = new RecipeBook();
    book.items.set('Desc_Ore_C', {name: 'Ore', fluid: false, stack: 100});
    const read = (seconds) => {
        const w = new SaveWriter();
        w.building('Build_TrainDockingStation_C', {props: {
            mInventory: w.inventory('T.inventory', [['Desc_Ore_C', 40], ['', 0]]), mTimeSinceLastLoadTransferUpdate: {value: seconds},
        }, ports: [{name: 'Input0', dir: 'INPUT'}]});
        const m = flowGraph(w.objects, book);
        return [m.nodes[0].idle, m.nodes[0].room('Desc_Ore_C'), m.report.stationsIdle];
    };
    assert.deepEqual(read(60), [false, 160, 0]);
    assert.deepEqual(read(7200), [true, 160, 1]);
    const line = (idle) => factory(
        [maker('S', {}, {ore: 60}), node('L', 'station', {pool: 'train', stock: [], room: () => 50, idle}), node('U', 'station', {pool: 'train', stock: [['ore', 0]], room: () => 0}), node('K', 'sink')],
        belts('S>L', 'U>K'),
    );
    assert.equal(rates(solveFlow(line(false), {horizonMin: 5})).S, 1);
    assert.equal(rates(solveFlow(line(true), {horizonMin: 5})).S, 0.167);
});

test('a container that sends out two items on one belt stops when one of them is not taken', () => {
    const m = (room) => factory(
        [maker('S', {}, {a: 30}), node('C', 'storage', {stock: [['b', 400]], room: () => 0}), node('D', 'storage', {stock: [], room: (i) => (i === 'b' ? room : 1000)})],
        belts('S>C', ['C>D', 120]),
    );
    assert.equal(rates(solveFlow(m(1000), {horizonMin: 5})).S, 1);
    assert.equal(rates(solveFlow(m(0), {horizonMin: 5})).S, 0);
});

test('causeOf follows the belts to the first cause', () => {
    const line = (cap) => factory(
        [maker('S', {}, {ore: 120}), maker('A', {ore: 120}, {ingot: 120}), maker('B', {ingot: 90}, {plate: 60}), node('K', 'sink')],
        belts(['S>A', cap], ['A>B', 120], ['B>K', 120]),
    );
    const slow = solveFlow(line(60));
    assert.deepEqual(causeOf(line(60), slow, 'B'), {path: ['B', 'A'], root: {item: 'ore', kind: 'belt', belt: 'S>A', cap: 60}});
    const fast = solveFlow(line(120));
    assert.equal(causeOf(line(120), fast, 'B'), null);
    assert.deepEqual(causeOf(line(120), fast, 'S'), {path: ['S', 'A'], root: {item: 'ingot', kind: 'taken', takers: ['B']}});
    const cut = {...line(120), edges: line(120).edges.slice(1)};
    assert.deepEqual(causeOf(cut, solveFlow(cut), 'B'), {path: ['B', 'A'], root: {item: 'ore', kind: 'open', side: 'in', node: 'A'}});
    const off = whatIf(line(120), {off: ['A']});
    assert.deepEqual(causeOf(off, solveFlow(off), 'B').root, {item: null, kind: 'off', node: 'A', reason: 'switched off'});
});

test('causeOf names the item that blocks a mixed belt', () => {
    const m = factory([maker('S', {}, {a: 30}), maker('T', {}, {b: 30}), node('m', 'merger'), maker('A', {a: 30}, {c: 30}), node('K', 'sink')], belts('S>m', 'T>m', 'm>A', 'A>K'));
    assert.deepEqual(causeOf(m, solveFlow(m), 'A').root, {item: 'a', kind: 'stuck', belt: 'm>A', stuck: 'b'});
});

test('every slow machine has a cause, every full one none', () => {
    for (let seed = 1; seed <= 60; seed++) {
        const m = randomFactory(seed, {mixed: seed % 4 === 0});
        const r = solveFlow(m);
        for (const [id, x] of r.makers) assert.equal(causeOf(m, r, id) === null, x.rate >= 0.999, `seed ${seed}, ${id}`);
    }
});

test('whatIf changes a copy: a faster belt, another clock', () => {
    const m = factory([maker('S', {}, {ore: 120}), maker('A', {ore: 100}, {ingot: 100}, {clock: 1}), node('K', 'sink')], belts('S>A', ['A>K', 120]));
    assert.equal(rates(solveFlow(m)).A, 0.6);
    assert.equal(rates(solveFlow(whatIf(m, {belts: {'S>A': 120}}))).A, 1);
    const half = whatIf(m, {clocks: {A: 0.5}});
    assert.deepEqual([half.nodes[1].in, rates(solveFlow(half)).A], [[['ore', 50]], 1]);
    assert.equal(m.edges[0].cap, 60);
});

test('scoreFlow compares with the save and with two simple guesses', () => {
    const m = factory([
        maker('S', {}, {ore: 45}, {measured: 1}), node('p', 'splitter'), maker('A', {ore: 30}, {ingot: 30}, {measured: 0.75}), maker('B', {ore: 30}, {ingot: 30}, {measured: 0.35}),
        maker('C', {ore: 30}, {ingot: 30}, {measured: 0.6, off: 'paused'}), node('K', 'sink'),
    ], belts('S>p', 'p>A', 'p>B', 'A>K', 'B>K'));
    m.edges[0].seen = {items: {ore: 4, coal: 1}, fill: 0.4};
    const s = scoreFlow(m, solveFlow(m));
    const g = s.groups.machine;
    assert.equal(g.n, 2);
    assert.equal(g.simulator.meanError.toFixed(2), '0.20');
    assert.equal(g.full.meanError.toFixed(2), '0.45');
    assert.equal(g.average.meanError.toFixed(2), '0.20');
    assert.deepEqual([g.simulator.near, g.slow], [0.5, {measured: 2, predicted: 2, both: 2}]);
    assert.deepEqual([s.skipped, s.offButRan], [{paused: 1}, 1]);
    assert.deepEqual(s.belts, {n: 1, full: 0, predicted: 0, both: 0, wrongItems: 1});
    assert.equal(s.rows[0].id, 'B');
});

test('checkFlow reports the score, the misses and what it assumed', () => {
    const model = randomFactory(7, {steps: 30});
    const {objects, book, ids} = saveOf(model, randomFrom(3));
    const real = solveFlow(model);
    const missed = [...real.makers].find(([, m]) => m.rate < 0.5)[0];
    for (const o of objects) {
        const id = [...ids].find(([, v]) => o.instanceName.endsWith(`.${v}`))?.[0];
        if (!real.makers.has(id)) continue;
        o.properties.mLastProductivityMeasurementDuration = {value: 300};
        o.properties.mLastProductivityMeasurementProduceDuration = {value: id === missed ? 300 : 300 * real.makers.get(id).rate};
    }
    const {text, score} = checkFlow(objects, book, {world: 'My world', why: ids.get(missed)});
    assert.match(text, /^My world: \d+ machines/);
    assert.match(text, /every resource node is taken as normal purity/);
    assert.match(text, /Guess: all at 100%/);
    assert.ok(text.split('Largest misses')[1].includes(ids.get(missed)));
    assert.equal(score.rows.filter((r) => Math.abs(r.diff) > 0.01).length, 1);
});

test('a belt stuck on a foreign item does not take the share of the good belt', () => {
    const m = factory([maker('S', {}, {ore: 60}), maker('J', {}, {ore: 30}), maker('X', {}, {junk: 30}), node('g', 'merger'), maker('A', {ore: 30}, {bar: 30}), node('K', 'sink')],
        belts('S>A.1', 'J>g.1', 'X>g.2', 'g>A.2', 'A>K'));
    assert.equal(rates(solveFlow(m)).A, 1);
});

/* A burner, a constructor, a nuclear plant with a waste belt, and a well extractor, as save objects. */
const cls = (n) => ({value: {pathName: `/Game/X/${n}.${n}`}});
const partOf = (w, id, more) => Object.assign(w.objects.find((o) => o.instanceName.endsWith(`.${id}`)).properties, more);

test('flowGraph: what a hand-filled building holds counts for the time asked about, not beside a belt', () => {
    const run = (belted) => {
        const w = new SaveWriter();
        const book = new RecipeBook();
        book.items.set('Desc_Ingot_C', {name: 'Ingot', stack: 100}).set('Desc_Plate_C', {name: 'Plate', stack: 200});
        book.recipes.set('Recipe_Plate_C', {name: 'Plate', in: [['Desc_Ingot_C', 30]], out: [['Desc_Plate_C', 20]]});
        const c = w.building('Build_ConstructorMk1_C', {props: {mCurrentRecipe: cls('Recipe_Plate_C')}, ports: [{name: 'Input0', dir: 'INPUT'}, {name: 'Output0', dir: 'OUTPUT'}]});
        partOf(w, c, {mInputInventory: w.inventory('c.inv', [['Desc_Ingot_C', 300]])});
        const link = (from, to) => {
            const t = w.belt(1);
            if (from) w.join(from, `${t}.ConveyorAny0`);
            w.join(`${t}.ConveyorAny1`, to);
        };
        link(`${c}.Output0`, `${w.building('Build_ResourceSink_C', {ports: [{name: 'Input0', dir: 'INPUT'}]})}.Input0`);
        if (belted) link(null, `${c}.Input0`);
        const m = flowGraph(w.objects, book);
        return [5, Infinity].map((horizonMin) => solveFlow(m, {horizonMin}).makers.get(c).rate);
    };
    assert.deepEqual(run(false), [1, 0]);
    assert.deepEqual(run(true), [0, 0]);
});

test('flowGraph: a nuclear plant puts out waste, a well extractor needs no power line', () => {
    const w = new SaveWriter();
    const book = new RecipeBook();
    book.items.set('Desc_Rod_C', {name: 'Uranium Fuel Rod', stack: 50, energy: 750000}).set('Desc_Waste_C', {name: 'Uranium Waste', stack: 500}).set('Desc_Gas_C', {name: 'Nitrogen Gas', fluid: true});
    book.generators.set('Build_GeneratorNuclear_C', {mw: 2500, water: 0});
    book.extractors.set('Build_FrackingExtractor_C', {perMin: 60000});
    const plant = w.building('Build_GeneratorNuclear_C', {props: {mCurrentFuelClass: cls('Desc_Rod_C')}, ports: [{name: 'Output1', dir: 'OUTPUT'}]});
    const gas = {ports: [{name: 'PipeOutputFactory', type: 'FGPipeConnectionComponent', net: 7}]};
    const well = w.building('Build_FrackingExtractor_C', {...gas, powered: null});
    const cut = w.building('Build_FrackingExtractor_C', {...gas, powered: false}); // one with a power connection, on no circuit
    w.part('net7', 'FGPipeNetwork', {mPipeNetworkID: {value: 7}, mFluidDescriptor: cls('Desc_Gas_C')});
    w.part(`${plant}.powerInfo`, 'FGPowerInfoComponent', {mDynamicProductionCapacity: {value: 2500}});
    w.circuit(1, [`${plant}.PowerInput`]);
    const m = flowGraph(w.objects, book);
    const at = (id) => m.nodes.find((n) => n.id === id);
    assert.deepEqual(at(plant).out, [['Desc_Waste_C', 10]]);
    assert.equal(at(well).off, null);
    assert.equal(at(cut).off, 'unpowered');
});

test('causeOf keeps its lookups per result', () => {
    const m = factory([maker('S', {}, {ore: 20}), maker('A', {ore: 30}, {bar: 30}), node('K', 'sink')], belts('S>A', 'A>K'));
    const r = solveFlow(m);
    let reads = 0;
    const flows = r.flows;
    const spied = {...r, get flows() { reads++; return flows; }};
    assert.deepEqual([causeOf(m, spied, 'A'), causeOf(m, spied, 'A')].map((c) => c.root.kind), ['made', 'made']);
    assert.equal(reads, 1);
});
