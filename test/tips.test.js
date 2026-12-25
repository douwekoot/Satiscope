// Tests for src/tips.js: rule engine and TipEngine dedupe. Summaries are built by hand.
// Summary shape (T2 authoritative):
//   power:    { circuits: [{ id, usagePct, fuseTripped, ... }] }
//   items:    [{ name, className, prodPerMin, consPerMin, netPerMin, status }]
//   machines: { idle: [{ id, name, recipe, polls }], unpowered: [...] }
//   storage:  { full: [{ id, name, pctFull }] }
//   trains:   { derailed: [{ name, polls }], stuck: [{ name, status, polls }] }
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {evaluateRules, TipEngine} from '../src/tips.js';

const healthy = () => ({
    power: {circuits: [{id: 0, usagePct: 50, fuseTripped: false}]},
    items: [],
    machines: {total: 0, producing: 0, paused: 0, idle: [], unpowered: []},
    storage: {total: 0, full: []},
    trains: {total: 1, moving: 1, derailed: [], stuck: []},
});
const topics = (tips) => tips.map((t) => t.topic);
const withPower = (usagePct, fuseTripped = false) => {
    const s = healthy();
    s.power.circuits[0] = {id: 0, usagePct, fuseTripped};
    return s;
};
const withMachines = (...problems) => {
    const s = healthy();
    for (const p of problems) s.machines[p.state].push(p);
    return s;
};
const withTrain = (status, polls) => {
    const s = healthy();
    if (status === 'derailed') s.trains.derailed = [{name: 'Iron Express', polls}];
    else if (status === 'stuck') s.trains.stuck = [{name: 'Iron Express', status, polls}];
    return s;
};

test('healthy summary yields no tips', () => {
    assert.deepEqual(evaluateRules(healthy()), []);
    assert.deepEqual(new TipEngine().update(healthy()), []);
});

test('tip shape: topic, text, severity 1-3', () => {
    const tips = evaluateRules(withPower(95));
    assert.equal(tips.length, 1);
    assert.equal(typeof tips[0].topic, 'string');
    assert.equal(typeof tips[0].text, 'string');
    assert.ok([1, 2, 3].includes(tips[0].severity));
});

test('power rule: fires above 90, not at 90', () => {
    assert.deepEqual(evaluateRules(withPower(90)), []);
    assert.deepEqual(topics(evaluateRules(withPower(91))), ['power:circuit:0:high']);
});

test('power rule honors powerHighPct option', () => {
    assert.deepEqual(evaluateRules(withPower(80), {powerHighPct: 85}), []);
    assert.equal(evaluateRules(withPower(86), {powerHighPct: 85}).length, 1);
});

test('fuse rule fires when tripped', () => {
    assert.deepEqual(evaluateRules(withPower(50, false)), []);
    const tips = evaluateRules(withPower(50, true));
    assert.deepEqual(topics(tips), ['fuse:0']);
    assert.equal(tips[0].severity, 3);
});

test('machine rule: idle polls 1 vs 2', () => {
    const m = (polls) => ({id: 'a', name: 'Smelter', recipe: 'Iron Ingot', state: 'idle', polls});
    assert.deepEqual(evaluateRules(withMachines(m(1))), []);
    const tips = evaluateRules(withMachines(m(2)));
    assert.equal(tips.length, 1);
    assert.ok(tips[0].topic.startsWith('machine:idle:'));
});

test('machine rule: unpowered fires at 2 polls; idlePolls option', () => {
    const m = (polls) => ({id: 'b', name: 'Constructor', recipe: 'Plate', state: 'unpowered', polls});
    assert.equal(evaluateRules(withMachines(m(2))).length, 1);
    assert.deepEqual(evaluateRules(withMachines(m(2)), {idlePolls: 3}), []);
    assert.equal(evaluateRules(withMachines(m(3)), {idlePolls: 3}).length, 1);
});

test('machine rule aggregates many machines of one recipe into one tip', () => {
    const ms = Array.from({length: 5}, (_, i) => ({
        id: `s${i}`, name: 'Smelter', recipe: 'Iron Ingot', state: 'idle', polls: 4,
    }));
    const tips = evaluateRules(withMachines(...ms));
    assert.equal(tips.length, 1);
    assert.match(tips[0].text, /5/);
    assert.match(tips[0].text, /Smelter/);
    assert.match(tips[0].text, /Iron Ingot/);
});

test('storage rule fires for a full storage', () => {
    const s = healthy();
    s.storage.full = [{id: 'c1', name: 'Storage Container', pctFull: 97}];
    assert.deepEqual(topics(evaluateRules(s)), ['storage:full:Storage Container']);
});

test('train rule: derailed fires at any poll count', () => {
    assert.deepEqual(topics(evaluateRules(withTrain('derailed', 1))), ['train:derailed:Iron Express']);
});

test('train rule: stuck polls 2 vs 3, and trainPolls option', () => {
    assert.deepEqual(evaluateRules(withTrain('stuck', 2)), []);
    assert.deepEqual(topics(evaluateRules(withTrain('stuck', 3))), ['train:stuck:Iron Express']);
    assert.deepEqual(evaluateRules(withTrain('stuck', 4), {trainPolls: 5}), []);
    assert.equal(evaluateRules(withTrain('stuck', 5), {trainPolls: 5}).length, 1);
});

test('train rule: moving train never fires', () => {
    assert.deepEqual(evaluateRules(withTrain('moving', 50)), []);
});

test('item deficit rule', () => {
    const s = healthy();
    s.items = [{
        className: 'Desc_IronPlate_C',
        name: 'Iron Plate',
        prodPerMin: 10,
        consPerMin: 40,
        netPerMin: -30,
        status: 'deficit'
    }];
    assert.deepEqual(topics(evaluateRules(s)), ['item:deficit:Desc_IronPlate_C']);
});

function manyIssues() {
    const s = withPower(95, true);
    s.storage.full = [{id: 'c1', name: 'Container', pctFull: 99}];
    s.items = [{
        className: 'Desc_Wire_C',
        name: 'Wire',
        prodPerMin: 0,
        consPerMin: 10,
        netPerMin: -10,
        status: 'deficit'
    }];
    s.trains.derailed = [{name: 'Coal', polls: 1}];
    return s;
}

test('TipEngine returns at most maxTips (default 3), highest severity first', () => {
    const tips = new TipEngine().update(manyIssues());
    assert.equal(tips.length, 3);
    for (let i = 1; i < tips.length; i++) {
        assert.ok(tips[i - 1].severity >= tips[i].severity);
    }
    assert.equal(new TipEngine({maxTips: 1}).update(manyIssues()).length, 1);
});

test('TipEngine dedupes the same condition on the next update', () => {
    const e = new TipEngine({now: () => 0});
    assert.equal(e.update(withPower(95)).length, 1);
    assert.deepEqual(e.update(withPower(95)), []);
});

test('tips cut by maxTips are not consumed and appear on a later update', () => {
    const e = new TipEngine({now: () => 0});
    const first = e.update(manyIssues());
    const second = e.update(manyIssues());
    assert.equal(first.length, 3);
    assert.ok(second.length >= 1);
    const seen = new Set(topics(first));
    for (const t of second) assert.ok(!seen.has(t.topic));
});

test('TipEngine re-emits after suppressMs', () => {
    let t = 1000;
    const e = new TipEngine({now: () => t, suppressMs: 60_000});
    assert.equal(e.update(withPower(95)).length, 1);
    t += 59_999;
    assert.deepEqual(e.update(withPower(95)), []);
    t += 2;
    assert.equal(e.update(withPower(95)).length, 1);
});

test('default suppression window is 30 minutes', () => {
    let t = 0;
    const e = new TipEngine({now: () => t});
    assert.equal(e.update(withPower(95)).length, 1);
    t = 29 * 60_000;
    assert.deepEqual(e.update(withPower(95)), []);
    t = 31 * 60_000;
    assert.equal(e.update(withPower(95)).length, 1);
});

test('a changed number in the text (91% -> 93%) is not a repeat', () => {
    const e = new TipEngine({now: () => 0});
    assert.equal(e.update(withPower(91)).length, 1);
    assert.deepEqual(e.update(withPower(93)), []);
});

test('tipKey: per topic, so changing numbers do not repeat a tip; text fallback without topic', () => {
    const e = new TipEngine();
    const tip = {topic: 'item:deficit:Desc_Wire_C', text: 'Wire is short by 3/min', severity: 1};
    const expected = createHash('sha1').update('topic:item:deficit:Desc_Wire_C').digest('hex');
    assert.equal(e.tipKey(tip), expected);
    assert.equal(e.tipKey({...tip, text: 'Wire is short by 1.2/min'}), expected);
    assert.notEqual(e.tipKey({...tip, topic: 'fuse:0'}), expected);
    const a = e.tipKey({text: 'Short by 3/min'});
    assert.equal(a, e.tipKey({text: 'short  by 1.2/min'}));
});

test('engine passes rule options through (idlePolls)', () => {
    const m = {id: 'a', name: 'Smelter', recipe: 'Iron Ingot', state: 'idle', polls: 1};
    assert.deepEqual(new TipEngine().update(withMachines(m)), []);
    assert.equal(new TipEngine({idlePolls: 1}).update(withMachines(m)).length, 1);
});

test('missing or empty sections never throw', () => {
    for (const s of [undefined, null, {}, {power: {}, items: null, machines: {}, storage: {}, trains: {}},
        {
            power: {circuits: [null, {}]},
            machines: {idle: [null], unpowered: [null]},
            storage: {full: [null]},
            trains: {derailed: [null], stuck: [null]},
            items: [null]
        }]) {
        assert.deepEqual(evaluateRules(s), []);
        assert.deepEqual(new TipEngine().update(s), []);
    }
});

test('aggregation is per recipe/name: different recipes give separate tips', () => {
    const mk = (id, recipe) => ({id, name: 'Smelter', recipe, state: 'idle', polls: 3});
    const tips = evaluateRules(withMachines(mk('a', 'Iron Ingot'), mk('b', 'Iron Ingot'), mk('c', 'Copper Ingot')));
    assert.equal(tips.length, 2);
});

test('deficit tip names the item and the shortfall', () => {
    const s = healthy();
    s.items = [{
        className: 'Desc_Wire_C',
        name: 'Wire',
        prodPerMin: 10,
        consPerMin: 40,
        netPerMin: -30,
        status: 'deficit'
    }];
    const [tip] = evaluateRules(s);
    assert.match(tip.text, /Wire/);
    assert.match(tip.text, /30/);
});

test('engine orders by severity: fuse before storage', () => {
    const s = withPower(50, true);
    s.storage.full = [{id: 'c1', name: 'Container', pctFull: 99}];
    const tips = new TipEngine().update(s);
    assert.deepEqual(topics(tips), ['fuse:0', 'storage:full:Container']);
});

test('full storages are aggregated per name into distinct tips', () => {
    const s = healthy();
    s.storage.full = [
        ...[1, 2, 3, 4].map((i) => ({id: `c${i}`, name: 'Storage Container', pctFull: 100})),
        {id: 'i1', name: 'Industrial Storage Container', pctFull: 100},
    ];
    const tips = evaluateRules(s);
    assert.deepEqual(topics(tips), ['storage:full:Storage Container', 'storage:full:Industrial Storage Container']);
    assert.match(tips[0].text, /^4 Storage Containers just filled up/);
    assert.match(tips[1].text, /^Industrial Storage Container is 100% full/);
});

test('TipEngine.update never returns identical texts', () => {
    const s = healthy();
    s.trains.stuck = [{name: 'A', status: 'x', polls: 5}, {name: 'A', status: 'x', polls: 5}];
    s.storage.full = [{id: 'a', name: 'Box', pctFull: 100}, {id: 'b', name: 'Box', pctFull: 100}];
    const texts = new TipEngine({maxTips: 10}).update(s).map((t) => t.text);
    assert.equal(new Set(texts).size, texts.length);
});

test('storage that was already full (newlyFull false) gives no tip; plural of Box', () => {
    const s = healthy();
    s.storage.full = [
        {id: 'c1', name: 'Storage Container', pctFull: 100, newlyFull: false},
        {id: 'p1', name: 'Personal Storage Box', pctFull: 100, newlyFull: true},
        {id: 'p2', name: 'Personal Storage Box', pctFull: 100, newlyFull: true},
    ];
    const tips = evaluateRules(s);
    assert.deepEqual(topics(tips), ['storage:full:Personal Storage Box']);
    assert.match(tips[0].text, /^2 Personal Storage Boxes just filled up/);
});

test('more than maxIdleGroups idle groups collapse into one summary tip', () => {
    const recipes = ['Wire', 'Screws', 'Plastic', 'Silica'];
    const idle = recipes.flatMap((r, k) =>
        Array.from({length: k + 1}, (_, i) => ({
            id: `${r}${i}`,
            name: r === 'Plastic' ? 'Refinery' : 'Constructor',
            recipe: r,
            polls: 3
        })));
    const s = healthy();
    s.machines.idle = idle;
    const tips = evaluateRules(s);
    assert.deepEqual(topics(tips), ['machine:idle:summary']);
    assert.match(tips[0].text, /^10 machines idle .* across 4 recipes, most: 4 Constructors \(Silica\), 3 Refineries \(Plastic\)/);
    assert.equal(evaluateRules(s, {maxIdleGroups: 4}).length, 4);
});

test('train label is not doubled', () => {
    const s = healthy();
    s.trains.stuck = [{id: 't1', name: 'Train to Copper', status: 'Self-Driving', polls: 5}];
    assert.match(evaluateRules(s)[0].text, /^Train to Copper looks stuck/);
});

test('tips: the most severe come first, then rule order, and only maxTips of them', () => {
    const s = healthy();
    s.items = [{className: 'Desc_IronPlate_C', name: 'Iron Plate', status: 'deficit', prodPerMin: 10, consPerMin: 25}];
    s.storage.full = [{id: 'c1', name: 'Storage Container', pctFull: 97}];
    s.power.circuits = [{id: 0, fuseTripped: false, usagePct: 95}, {id: 1, fuseTripped: true, usagePct: 0}];
    const tips = new TipEngine({maxTips: 3}).update(s);
    assert.deepEqual(tips.map((t) => t.severity), [3, 2, 1]);
    assert.deepEqual(topics(tips), ['fuse:1', 'power:circuit:0:high', 'storage:full:Storage Container']);
    assert.match(evaluateRules(s).at(-1).text, /Iron Plate is short by 15\/min/);
});
