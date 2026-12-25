// Tests for src/analysis.js (poller history -> Summary, formatSummary). No network; fixtures only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyze, formatSummary} from '../src/analysis.js';
import {evaluateRules} from '../src/tips.js';
import {loadFixtures, makeSnapshot} from './fixtures/load.js';

const machine = (id, over = {}) => ({
    ID: id, Name: 'Smelter', ClassName: 'Build_SmelterMk1_C', Recipe: 'Iron Ingot',
    Productivity: 0, IsConfigured: true, IsProducing: false, IsPaused: false,
    PowerInfo: {CircuitGroupID: 0, CircuitID: 0, FuseTriggered: false, PowerConsumed: 1, MaxPowerConsumed: 4},
    ...over,
});
const train = (name, over = {}) => ({
    ID: `T_${name}`, Name: name, ForwardSpeed: 0, Derailed: false, PendingDerail: false,
    Status: 'Self-Driving', Docking: 'TDS_None', ...over,
});
const snap = (data, t = 0) => makeSnapshot({...loadFixtures(), ...data}, t);

test('power totals, headroom and per-circuit fields', () => {
    const s = analyze([makeSnapshot()]);
    assert.equal(s.polls, 1);
    assert.equal(s.power.circuits.length, 1);
    const c = s.power.circuits[0];
    assert.equal(c.id, 0);
    assert.ok(Math.abs(c.productionMW - 12324.23046875) < 1e-6);
    assert.ok(Math.abs(c.consumedMW - 3193.60302734375) < 1e-6);
    assert.ok(Math.abs(c.capacityMW - 12324.23046875) < 1e-6);
    assert.ok(Math.abs(c.maxConsumedMW - 8511.900390625) < 1e-6);
    assert.ok(Math.abs(c.usagePct - (3193.60302734375 / 12324.23046875) * 100) < 1e-6);
    assert.equal(c.fuseTripped, false);
    assert.equal(c.batteryPct, 0);
    assert.ok(Math.abs(s.power.headroomMW - (12324.23046875 - 3193.60302734375)) < 1e-6);
    assert.ok(Math.abs(s.power.consumedMW - 3193.60302734375) < 1e-6);
    assert.equal(s.power.anyFuseTripped, false);
});

test('fuse flag and zero-capacity usagePct', () => {
    const power = [
        {
            CircuitGroupID: 0,
            PowerProduction: 0,
            PowerConsumed: 5,
            PowerCapacity: 0,
            PowerMaxConsumed: 9,
            BatteryPercent: 0,
            FuseTriggered: true
        },
    ];
    const s = analyze([snap({getPower: power})]);
    assert.equal(s.power.circuits[0].fuseTripped, true);
    assert.equal(s.power.circuits[0].usagePct, 0);
    assert.equal(s.power.anyFuseTripped, true);
});

test('idle polls=3 over 3 snapshots, resets after producing snapshot', () => {
    const idleM = () => [machine('m1')];
    const prodM = () => [machine('m1', {IsProducing: true, Productivity: 100})];
    let s = analyze([0, 1, 2].map((t) => snap({getFactory: idleM()}, t)));
    assert.equal(s.machines.idle.length, 1);
    assert.equal(s.machines.idle[0].id, 'm1');
    assert.equal(s.machines.idle[0].polls, 3);
    assert.equal(s.machines.idle[0].recipe, 'Iron Ingot');

    s = analyze([snap({getFactory: idleM()}, 0), snap({getFactory: prodM()}, 1), snap({getFactory: idleM()}, 2)]);
    assert.equal(s.machines.idle[0].polls, 1);
});

test('paused machine is counted as paused, never idle', () => {
    const s = analyze([snap({getFactory: [machine('p1', {IsPaused: true})]})]);
    assert.equal(s.machines.paused, 1);
    assert.equal(s.machines.idle.length, 0);
    assert.equal(s.machines.total, 1);
});

test('producing cross-checks Productivity; unconfigured is not idle', () => {
    const s = analyze([snap({
        getFactory: [
            machine('a', {IsProducing: false, Productivity: 80}),
            machine('b', {IsConfigured: false}),
        ]
    })]);
    assert.equal(s.machines.producing, 1);
    assert.equal(s.machines.idle.length, 0);
});

test('unpowered derived from PowerInfo (CircuitID -1) with polls over 2 snapshots', () => {
    const un = () => [machine('u1', {
        PowerInfo: {
            CircuitGroupID: -1,
            CircuitID: -1,
            FuseTriggered: false,
            PowerConsumed: 0,
            MaxPowerConsumed: 4
        }
    })];
    const s = analyze([snap({getFactory: un()}, 0), snap({getFactory: un()}, 1)]);
    assert.equal(s.machines.unpowered.length, 1);
    assert.equal(s.machines.unpowered[0].id, 'u1');
    assert.equal(s.machines.unpowered[0].polls, 2);
    assert.ok(!s.machines.idle.some((m) => m.id === 'u1'));
});

test('fixture factory: unpowered and idle are classified', () => {
    const s = analyze([makeSnapshot()]);
    assert.equal(s.machines.total, 40);
    assert.equal(s.machines.unpowered.length, 3);
    assert.equal(s.machines.producing, 26);
    // 9 of the 11 stalled fixture machines have a full output slot: backed up, not idle.
    assert.equal(s.machines.blocked, 9);
    assert.equal(s.machines.idle.length, 2);
    for (const m of s.machines.idle) assert.equal(m.polls, 1);
});

test('forced full storage appears; pctFull from the stacks in its slots, else the slots used', () => {
    const storage = [
        {
            ID: 's1',
            Name: 'Storage Container',
            Inventory: [{Name: 'X', Amount: 11520, MaxAmount: 500}],
            Slots: 24,
            SlotsUsed: 24
        },
        {ID: 's2', Name: 'Storage Container', Inventory: [], Slots: 24, SlotsUsed: 24},
        {ID: 's3', Name: 'Storage Container', Inventory: [], Slots: 24, SlotsUsed: 2},
        {ID: 's4', Name: 'Storage Container', Inventory: [{Name: 'X', Amount: 500, MaxAmount: 500}], Slots: 24, SlotsUsed: 1}, // one full stack
        {ID: 's5', Name: 'Fluid Buffer', Inventory: [{Name: 'Water', Amount: 390, MaxAmount: 400}]}, // a tank has no slots
    ];
    const s = analyze([snap({getStorageInv: storage})]);
    assert.equal(s.storage.total, 5);
    assert.deepEqual(s.storage.full.map((f) => f.id).sort(), ['s1', 's2', 's5']);
    assert.ok(Math.abs(s.storage.full.find((f) => f.id === 's1').pctFull - 96) < 1e-6);
    assert.equal(s.storage.full.find((f) => f.id === 's2').pctFull, 100);
});

test('derailed and non-docked speed-0 train give polls=2 over 2 snapshots', () => {
    const trains = () => [
        train('Derail', {Derailed: true, ForwardSpeed: 50}),
        train('Stopped', {ForwardSpeed: 0}),
        train('Moving', {ForwardSpeed: 100}),
    ];
    const s = analyze([snap({getTrains: trains()}, 0), snap({getTrains: trains()}, 1)]);
    assert.equal(s.trains.total, 3);
    assert.equal(s.trains.derailed.length, 1);
    assert.equal(s.trains.derailed[0].name, 'Derail');
    assert.equal(s.trains.derailed[0].polls, 2);
    const st = s.trains.stuck.find((t) => t.name === 'Stopped');
    assert.ok(st);
    assert.equal(st.polls, 2);
    assert.equal(st.status, 'Self-Driving');
    assert.ok(!s.trains.stuck.some((t) => t.name === 'Moving'));
});

test('PendingDerail counts as derailed', () => {
    const s = analyze([snap({getTrains: [train('P', {PendingDerail: true})]})]);
    assert.equal(s.trains.derailed.length, 1);
});

test('docked stationary train is not stuck; manual train is not stuck', () => {
    const s = analyze([snap({
        getTrains: [
            train('Docked', {Docking: 'TDS_Docked'}),
            train('Manual', {Status: 'Manual Driving'}),
        ]
    })]);
    assert.equal(s.trains.stuck.length, 0);
});

test('consumption > production is a deficit; surplus and balanced', () => {
    const stats = [
        {Name: 'Iron Ore', ClassName: 'Desc_OreIron_C', CurrentProd: 10, CurrentConsumed: 40},
        {Name: 'Copper', ClassName: 'Desc_Copper_C', CurrentProd: 60, CurrentConsumed: 20},
        {Name: 'Rod', ClassName: 'Desc_Rod_C', CurrentProd: 30, CurrentConsumed: 30.2},
        {Name: 'Unused', ClassName: 'Desc_Unused_C', CurrentProd: 0, CurrentConsumed: 0},
    ];
    const s = analyze([snap({getProdStats: stats})]);
    assert.deepEqual(s.items.map((i) => i.name), ['Iron Ore', 'Rod', 'Copper']);
    const by = Object.fromEntries(s.items.map((i) => [i.name, i]));
    assert.equal(by['Iron Ore'].status, 'deficit');
    assert.equal(by['Iron Ore'].netPerMin, -30);
    assert.equal(by['Iron Ore'].className, 'Desc_OreIron_C');
    assert.equal(by.Copper.status, 'surplus');
    assert.equal(by.Rod.status, 'balanced');
    const s2 = analyze([snap({getProdStats: stats})], {itemEpsilon: 0.1});
    assert.equal(s2.items.find((i) => i.name === 'Rod').status, 'deficit');
});

test('missing endpoints yield empty sections without throwing', () => {
    const snapshot = {time: 5, durationMs: 1, data: {}, errors: {getPower: 'timeout'}};
    const s = analyze([snapshot]);
    assert.equal(s.polls, 1);
    assert.equal(s.time, 5);
    assert.equal(s.errors.getPower, 'timeout');
    assert.deepEqual(s.power.circuits, []);
    assert.equal(s.power.anyFuseTripped, false);
    assert.deepEqual(s.items, []);
    assert.deepEqual(s.machines.idle, []);
    assert.deepEqual(s.machines.unpowered, []);
    assert.deepEqual(s.storage.full, []);
    assert.deepEqual(s.trains.stuck, []);
    assert.doesNotThrow(() => analyze([]));
    assert.doesNotThrow(() => analyze([makeSnapshot({getPower: null, getFactory: 'bad'}, 0)]));
});

test('formatSummary is non-empty and compact', () => {
    const text = formatSummary(analyze([makeSnapshot(undefined, 0), makeSnapshot(undefined, 1)]));
    assert.equal(typeof text, 'string');
    assert.ok(text.trim().length > 0);
    assert.ok(text.trim().split('\n').length <= 9);
    assert.doesNotThrow(() => formatSummary(analyze([])));
});

test('analyze output feeds tips.evaluateRules without throwing', () => {
    const s = analyze([0, 1, 2].map((t) => makeSnapshot(undefined, t)));
    let tips;
    assert.doesNotThrow(() => {
        tips = evaluateRules(s);
    });
    assert.ok(Array.isArray(tips));
    assert.doesNotThrow(() => evaluateRules(analyze([])));
});

test('storage newlyFull only when it was below threshold earlier in history', () => {
    const box = (pct) => [{ID: 'b1', Name: 'Storage Container', Slots: 100, SlotsUsed: pct}];
    let s = analyze([snap({getStorageInv: box(100)}, 0), snap({getStorageInv: box(100)}, 1)]);
    assert.equal(s.storage.full[0].newlyFull, false);
    s = analyze([snap({getStorageInv: box(50)}, 0), snap({getStorageInv: box(100)}, 1)]);
    assert.equal(s.storage.full[0].newlyFull, true);
});

test('trains with the same Name are tracked per ID and labeled by station', () => {
    const tr = (id, station) => ({
        ID: id,
        Name: 'Train',
        ForwardSpeed: 0,
        Status: 'Self-Driving',
        Docking: 'TDS_None',
        TrainStation: station
    });
    const s = analyze([
        snap({getTrains: [tr('t1', 'Iron')]}, 0),
        snap({getTrains: [tr('t1', 'Iron'), tr('t2', 'Coal')]}, 1),
    ]);
    const byId = Object.fromEntries(s.trains.stuck.map((t) => [t.id, t]));
    assert.equal(byId.t1.polls, 2);
    assert.equal(byId.t2.polls, 1);
    assert.equal(byId.t1.name, 'Train 2 to Iron');
});

test('analyze: power usage, unpowered machines and full containers at their limits', () => {
    const snap = (data) => ({time: 0, data, errors: {}});
    const machine = (ID, o) => ({ID, Name: 'Smelter', IsConfigured: true, PowerInfo: {CircuitID: 1, CircuitGroupID: 1}, ...o});
    const s = analyze([snap({
        getPower: [{CircuitGroupID: 1, PowerConsumed: 45, PowerCapacity: 60}, {CircuitGroupID: 2, PowerConsumed: 5, PowerCapacity: 0}],
        getFactory: [
            machine('a', {Productivity: 40}),
            machine('b', {PowerInfo: {CircuitID: -1, CircuitGroupID: 1}, IsProducing: true}),
            machine('c', {PowerInfo: {CircuitID: 1, CircuitGroupID: -1}}),
            machine('d', {Productivity: 0}),
        ],
    })]);
    assert.equal(s.power.circuits[0].usagePct, 75);
    assert.equal(s.power.circuits[1].usagePct, 0, 'no capacity: no percentage');
    assert.equal(s.power.usagePct, (50 / 60) * 100);
    assert.equal(s.machines.producing, 1);
    assert.deepEqual(s.machines.unpowered.map((m) => m.id), ['b', 'c']);
    assert.deepEqual(s.machines.idle.map((m) => m.id), ['d']);
});
