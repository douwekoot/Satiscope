import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnose, Doctor, tierOf} from '../src/doctor.js';
import {loadFixtures} from './fixtures/load.js';
import {liveLayers} from '../src/geometry.js';
import {areasOf} from '../src/areas.js';

// Two areas far apart (cm): "Copper fields" around x 0, "Main factory" around x 100000.
const AREAS = [
    {id: 'A1', name: 'Copper fields', box: [0, 0, 5000, 5000]},
    {id: 'A2', name: 'Main factory', box: [100000, 0, 105000, 5000]},
];

let nextId = 1;

/** One FRM machine. ins/outs: [name, max/min at clock, current/min, slot amount, slot size]. */
function machine({x = 1000, name = 'Constructor', recipe, clock = 100, prod = 100, ins = [], outs = []}) {
    return {
        ID: `M${nextId++}`, Name: name, Recipe: recipe, location: {x, y: 1000, z: 0},
        ManuSpeed: clock, Productivity: prod, IsProducing: prod > 0, IsConfigured: true, IsPaused: false,
        PowerInfo: {CircuitID: 1, CircuitGroupID: 1},
        ingredients: ins.map(([n, max, cur]) => ({Name: n, MaxConsumed: max, CurrentConsumed: cur})),
        production: outs.map(([n, max, cur]) => ({Name: n, MaxProd: max, CurrentProd: cur})),
        InputInventory: ins.map(([n, , , amt, size = 200]) => ({Name: n, Amount: amt, MaxAmount: size})),
        OutputInventory: outs.map(([n, , , amt, size = 200]) => ({Name: n, Amount: amt, MaxAmount: size})),
    };
}

const stats = (...rows) => rows.map(([Name, CurrentProd, CurrentConsumed, Type = 'Solid']) => ({
    Name,
    CurrentProd,
    CurrentConsumed,
    Type
}));

/** n machines on a manifold: the first `full` run at 100%, the rest are empty. Input per machine `per`/min. */
function sheetLine(n, full, per = 20, x = 1000) {
    return Array.from({length: n}, (_, i) => {
        const run = i < full;
        return machine({
            x: x + i * 10,
            recipe: 'Copper Sheet',
            prod: run ? 100 : 0,
            ins: [['Copper Ingot', per, run ? per : 0, run ? 150 : 0]],
            outs: [['Copper Sheet', per / 2, run ? per / 2 : 0, 5]]
        });
    });
}

test('doctor: tierOf finds belt and pipe limits within 2%', () => {
    assert.equal(tierOf(270, false).name, 'Mk.3');
    assert.equal(tierOf(270, false).next.name, 'Mk.4');
    assert.equal(tierOf(266, false).rate, 270);
    assert.equal(tierOf(250, false), null);
    assert.equal(tierOf(300, true).kind, 'pipe');
    assert.equal(tierOf(40, false), null);
});

test('doctor: a line that sits at a belt tier is a likely belt limit with exact fixes', () => {
    // 16 Constructors need 320 /min, 270 arrives (13.5 machines' worth).
    const ms = sheetLine(16, 13);
    ms[13].ingredients[0].CurrentConsumed = 10; // the 14th runs at half
    const {diagnoses} = diagnose({getFactory: ms, getProdStats: stats(['Copper Ingot', 400, 270])}, AREAS);
    const d = diagnoses.find((x) => x.kind === 'limit');
    assert.ok(d);
    assert.equal(d.type, 'Transport');
    assert.equal(d.likely, true);
    assert.equal(d.title, 'Belt limit');
    assert.equal(d.need, 320);
    assert.equal(d.got, 270);
    assert.match(d.rule, /270 \/min, the Mk\.3 belt limit\. Upgrade the input belt to Mk\.4\./);
    assert.match(d.fixes[1][0], /set all 16 Constructors to 84\.4%/);
    assert.equal(d.machines.length, 16);
    assert.equal(d.areaName, 'Copper fields');
});

test('doctor: starved of a raw resource gives machines that run, the clock and the rate to add', () => {
    const ms = Array.from({length: 8}, (_, i) => machine({
        name: 'Smelter',
        recipe: 'Iron Ingot',
        prod: i < 5 ? 100 : 0,
        ins: [['Iron Ore', 30, i < 5 ? 30 : 0, i < 5 ? 80 : 0, 100]],
        outs: [['Iron Ingot', 30, i < 5 ? 30 : 0, 3, 100]]
    }));
    const {diagnoses} = diagnose({getFactory: ms, getProdStats: stats(['Iron Ore', 150, 240])}, AREAS);
    const [d] = diagnoses;
    assert.equal(d.kind, 'supply');
    assert.equal(d.type, 'Supply');
    assert.equal(d.title, 'Starved of Iron Ore');
    assert.equal(d.rule, '150 /min of Iron Ore runs 5 of 8 Smelters. Add 90 /min Iron Ore, or set all 8 Smelters to 62.5%.');
    assert.equal(d.loss, '−90 /min Iron Ingot');
    assert.equal(d.root, true);
});

test('doctor: a shortage is traced back to its first cause in another factory', () => {
    const copper = sheetLine(16, 13); // Copper fields, belt limit at 270 /min
    copper[13].ingredients[0].CurrentConsumed = 10;
    const boards = Array.from({length: 10}, (_, i) => machine({
        x: 101000 + i * 10,
        name: 'Assembler',
        recipe: 'Circuit Board',
        prod: i < 7 ? 100 : 0,
        ins: [['Copper Sheet', 10, i < 7 ? 10 : 0, i < 7 ? 50 : 0], ['Plastic', 20, i < 7 ? 20 : 0, 100]],
        outs: [['Circuit Board', 5, i < 7 ? 5 : 0, 2]]
    }));
    const {diagnoses} = diagnose({
        getFactory: [...copper, ...boards],
        getProdStats: stats(['Copper Ingot', 400, 270], ['Copper Sheet', 135, 160], ['Plastic', 300, 200])
    }, AREAS);
    const limit = diagnoses.find((x) => x.kind === 'limit');
    const starved = diagnoses.find((x) => x.item === 'Copper Sheet');
    assert.equal(starved.causedBy, limit.key);
    assert.equal(starved.root, false);
    assert.equal(starved.rule, 'Caused by the belt limit in Copper fields. Fix that first; this line recovers by itself.');
    assert.deepEqual(starved.chain.map((s) => s.title), ['Belt limit: Copper Ingot', 'Copper Sheet short', 'Starved of Copper Sheet']);
    assert.equal(starved.chain[0].root, true);
    // The root also shows what it slows further down.
    assert.deepEqual(limit.chain.map((s) => s.title), ['Belt limit: Copper Ingot', 'Copper Sheet short', 'Starved of Copper Sheet']);
});

test('doctor: a line that gets enough in total is filling up, not a problem', () => {
    const ms = sheetLine(6, 5);
    ms[0].ingredients[0].CurrentConsumed = 40; // the first machine catches up the total
    const out = diagnose({getFactory: ms, getProdStats: stats(['Copper Ingot', 200, 120])}, AREAS);
    assert.equal(out.diagnoses.length, 0);
    assert.equal(out.filling.length, 1);
    assert.match(out.filling[0].title, /filling up/);
});

test('doctor: enough made in the world but too little arrives is a Transport problem', () => {
    const ms = sheetLine(4, 1);
    const {diagnoses} = diagnose({getFactory: ms, getProdStats: stats(['Copper Ingot', 500, 100])}, AREAS);
    assert.equal(diagnoses[0].kind, 'delivery');
    assert.equal(diagnoses[0].type, 'Transport');
    assert.equal(diagnoses[0].title, 'Copper Ingot does not arrive');
});

test('doctor: backed up lines say how much is taken and how many machines to pause', () => {
    const ms = Array.from({length: 4}, (_, i) => machine({
        recipe: 'Concrete',
        prod: i === 0 ? 100 : 0,
        ins: [['Limestone', 45, i === 0 ? 45 : 0, 100]],
        outs: [['Concrete', 15, i === 0 ? 15 : 0, i === 0 ? 100 : 500, 500]]
    }));
    const {diagnoses} = diagnose({getFactory: ms, getProdStats: stats(['Concrete', 15, 15])}, AREAS);
    const [d] = diagnoses;
    assert.equal(d.kind, 'blocked');
    assert.equal(d.sev, 'blocked');
    assert.equal(d.rule, 'Everything after this line is full: only 15 /min of Concrete is taken. Pause 3 of 4 Constructors, or send the rest to an AWESOME Sink.');
    assert.equal(d.loss, '45 /min not used');
});

test('doctor: generators out of fuel and without water', () => {
    const gen = (i, coal, water, load, circuit = 2) => ({
        ID: `G${i}`,
        Name: 'Coal-Powered Generator',
        location: {x: 2000 + i, y: 1000},
        LoadPercentage: load,
        CurrentPotential: 100,
        PowerProductionPotential: 75,
        FuelInventory: [{Name: 'Coal', Amount: coal, MaxAmount: 100}, {Name: 'Water', Amount: water, MaxAmount: 50}],
        Supplement: {Name: 'Water', MaxConsumed: 45, Amount: water, Capacity: 50},
        PowerInfo: {CircuitID: circuit},
        NuclearWarning: '',
    });
    const fuel = diagnose({
        getGenerators: [0, 1, 2, 3, 4, 5].map((i) => gen(i, i < 3 ? 80 : 0, 50, i < 3 ? 100 : 0)),
        getProdStats: stats(['Coal', 45, 45])
    }, AREAS).diagnoses;
    assert.equal(fuel.length, 1);
    assert.equal(fuel[0].type, 'Power');
    assert.equal(fuel[0].rule, '45 /min of Coal runs 3 of 6 Coal-Powered Generators. Add 45 /min Coal to get 225 MW back.');

    const pumps = [{ID: 'W1', Name: 'Water Extractor', location: {x: 2500, y: 1000}, PowerInfo: {CircuitID: 2}}];
    const dry = diagnose({getGenerators: [gen(0, 100, 0, 0), gen(1, 100, 0, 0)], getExtractor: pumps}, AREAS).diagnoses;
    assert.equal(dry.length, 1);
    assert.equal(dry[0].title, 'Generators without water');
    assert.match(dry[0].rule, /Water Extractors run on the circuit these generators feed/);
    assert.equal(dry[0].chain[0].root, true);
    assert.equal(dry[0].loss, '−150 MW Capacity');
});

test('doctor: paused, unpowered and healthy machines give no diagnosis', () => {
    const ok = sheetLine(3, 3);
    const off = sheetLine(2, 0).map((m) => ({...m, PowerInfo: {CircuitID: -1, CircuitGroupID: -1}}));
    const paused = sheetLine(2, 0, 20, 102000).map((m) => ({...m, IsPaused: true}));
    assert.equal(diagnose({getFactory: [...ok, ...off, ...paused]}, AREAS).diagnoses.length, 0);
});

test('Doctor: shows a diagnosis only after it lasted persistMs, holds while paused', () => {
    const data = {getFactory: sheetLine(4, 1), getProdStats: stats(['Copper Ingot', 20, 80])};
    const doc = new Doctor({persistMs: 120000});
    assert.equal(doc.update(data, AREAS, {now: 0}).diagnoses.length, 0);
    assert.equal(doc.update(data, AREAS, {now: 60000}).diagnoses.length, 0);
    assert.equal(doc.last.pending, 1);
    const r = doc.update(data, AREAS, {now: 120000});
    assert.equal(r.diagnoses.length, 1);
    assert.equal(r.diagnoses[0].since, 0);
    assert.equal(r.pending, 0);
    const p = doc.update({}, AREAS, {now: 200000, paused: true});
    assert.equal(p.paused, true);
    assert.equal(p.diagnoses.length, 1);
    // Gone, then back: it starts over.
    doc.update({getFactory: sheetLine(4, 4)}, AREAS, {now: 210000});
    assert.equal(doc.update(data, AREAS, {now: 220000}).diagnoses.length, 0);
});

test('doctor: the recorded world gives diagnoses with complete fields', () => {
    const fx = loadFixtures();
    const areas = areasOf(liveLayers(fx), {circuits: fx.getPower});
    const {diagnoses} = diagnose(fx, areas);
    assert.ok(diagnoses.length > 0);
    for (const d of diagnoses) {
        for (const k of ['key', 'type', 'sev', 'title', 'rule', 'loss', 'areaName', 'where']) assert.ok(d[k], `${d.key} has ${k}`);
        assert.ok(['Power', 'Transport', 'Supply'].includes(d.type));
        assert.ok(d.fixes.length >= 1);
        assert.ok(d.chain.length >= 1);
        assert.ok(d.machines.length >= 1);
    }
    assert.equal(new Set(diagnoses.map((d) => d.key)).size, diagnoses.length);
});

test('doctor: a steady shortage is a supply problem, unless something that makes the item is backed up', () => {
    // 30 made, 30 used, while the line asks for 45: it would use more if there were more.
    const line = sheetLine(3, 2, 15);
    const world = [{Name: 'Copper Ingot', CurrentProd: 30, CurrentConsumed: 30, MaxConsumed: 45, Type: 'Solid'}];
    const [d] = diagnose({getFactory: line, getProdStats: world}, AREAS).diagnoses;
    assert.equal(d.kind, 'supply');
    assert.deepEqual(d.facts[0], ['Copper Ingot in the world', 'Made 30, used 30, needed 45 /min']);
    // A smelter with a full output could make more: the belts are the problem.
    const full = machine({x: 101000, name: 'Smelter', recipe: 'Copper Ingot', prod: 97, outs: [['Copper Ingot', 30, 30, 100, 100]]});
    assert.equal(diagnose({getFactory: [...line, full], getProdStats: world}, AREAS).diagnoses[0].kind, 'delivery');
    const miner = {ID: 'E1', Name: 'Miner', location: {x: 0, y: 0}, OutputInventory: [{Name: 'Copper Ingot', Amount: 100, MaxAmount: 100}]};
    assert.equal(diagnose({getFactory: line, getExtractor: [miner], getProdStats: world}, AREAS).diagnoses[0].kind, 'delivery');
});

/** n starved machines of one recipe: `run` of them get their input. */
const starvedLine = (recipe, from, to, x, run = 1, n = 2) => Array.from({length: n}, (_, i) => machine({
    x: x + i * 10, name: 'Refinery', recipe, prod: i < run ? 100 : 0,
    ins: [[from, 10, i < run ? 10 : 0, i < run ? 100 : 0]], outs: [[to, 10, i < run ? 10 : 0, 0]],
}));

test('doctor: lines that feed each other keep a root cause with its own fix', () => {
    const loop = [...starvedLine('Scrap', 'Alumina', 'Water', 1000), ...starvedLine('Alumina', 'Water', 'Alumina', 2000)];
    const short = stats(['Alumina', 10, 20], ['Water', 10, 20], ['Ore', 10, 20]);
    const two = diagnose({getFactory: loop, getProdStats: short}, AREAS).diagnoses;
    assert.deepEqual(two.map((d) => d.root), [true, false]);
    assert.match(two[0].fixes[0][0], /^Add 10 /);
    // A line outside the loop that makes the same item is the better cause for both.
    const outside = starvedLine('Wet Ore', 'Ore', 'Water', 101000);
    const three = diagnose({getFactory: [...loop, ...outside], getProdStats: short}, AREAS).diagnoses;
    assert.deepEqual(three.filter((d) => d.root).map((d) => d.item), ['Ore']);
});

test('doctor: chains stay short however many lines are starved', () => {
    const areas = Array.from({length: 60}, (_, a) => ({id: `A${a}`, name: `Factory ${a}`, box: [a * 100000, 0, a * 100000 + 50000, 5000]}));
    const factory = areas.flatMap((_, a) => Array.from({length: 25}, (_, r) => starvedLine(`R${r}`, `Item ${r}`, `Item ${r + 1}`, a * 100000 + r * 100)).flat());
    const {diagnoses} = diagnose({getFactory: factory, getProdStats: stats(...Array.from({length: 26}, (_, i) => [`Item ${i}`, 10, 20]))}, areas);
    assert.equal(diagnoses.length, 1500);
    assert.ok(Math.max(...diagnoses.map((d) => d.chain.length)) <= 70);
    const last = diagnoses.find((d) => d.item === 'Item 24');
    assert.equal(last.chain[0].root, true);
    assert.equal(last.chain[1].title, '13 more slowed lines');
    assert.match(diagnoses.find((d) => d.root && d.chain.length > 1).chain.at(-1).title, /^\d+ more slowed lines$/);
});

test('doctor: a line that gets nothing is not told to run at 0%', () => {
    const [d] = diagnose({getFactory: sheetLine(3, 0), getProdStats: stats(['Copper Ingot', 0, 60])}, AREAS).diagnoses;
    assert.equal(d.fixes.length, 1);
    assert.doesNotMatch(JSON.stringify(d), /set all/);
});

test('doctor: lines with names outside A-Z keep their own keys', () => {
    const ms = ['Проволока', 'Ротор'].flatMap((recipe) => sheetLine(2, 1).map((m) => ({...m, Name: 'Конструктор', Recipe: recipe})));
    const {diagnoses} = diagnose({getFactory: ms, getProdStats: stats(['Copper Ingot', 500, 100])}, AREAS);
    assert.equal(new Set(diagnoses.map((d) => d.key)).size, 2);
});

test('Doctor: names what it found but does not show yet', () => {
    const doc = new Doctor({persistMs: 120000});
    const r = doc.update({getFactory: sheetLine(4, 1), getProdStats: stats(['Copper Ingot', 20, 80])}, AREAS, {now: 0});
    assert.deepEqual(r.pendingKeys, ['supply-a1-constructor-copper-sheet']);
});
