import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeFluids, demoFluids, fluidsFromSaveObjects} from '../src/fluids.js';

test('analyzeFluids detects head lift shortfall on a small pipe network', () => {
    const out = analyzeFluids({
        Fluids: [{ClassName: 'Desc_Water_C', Name: 'Water', Color: '#5f9ec9'}],
        Pumps: [{ID: 'p1', Name: 'Pipeline Pump Mk.1', ClassName: 'Build_PipelinePump_C', location: {x: 0, y: 0, z: 0}, NetworkID: 1, FluidClass: 'Desc_Water_C', DesignHeadLift: 20, MaxHeadLift: 20, Powered: true}],
        Buffers: [],
        Pipes: [{ID: 'pipe1', ClassName: 'Build_Pipeline_C', NetworkID: 1, FlowLimit: 300, FluidClass: 'Desc_Water_C'}],
        Connections: [
            {Id: 'p1:out', OwnerID: 'p1', OwnerClass: 'Build_PipelinePump_C', Z: 0, Direction: 'Out', NetworkID: 1, ConnectedTo: 'm1:in'},
            {Id: 'm1:in', OwnerID: 'm1', OwnerClass: 'Build_OilRefinery_C', Z: 2600, Direction: 'In', NetworkID: 1, ConnectedTo: null},
        ],
    });
    assert.equal(out.problems.length, 1);
    assert.equal(out.problems[0].kind, 'lift');
    assert.equal(out.problems[0].given, 20);
    assert.equal(out.problems[0].need, 26);
    assert.equal(out.problems[0].machine, 'Oil Refinery');
});

test('unpowered pump reports power problem, never head lift shortfall', () => {
    const out = analyzeFluids({
        Pumps: [{ID: 'p1', Name: 'Pipeline Pump Mk.1', ClassName: 'Build_PipelinePump_C', location: {x: 0, y: 0, z: 0}, NetworkID: 1, FluidClass: 'Desc_Water_C', DesignHeadLift: 20, MaxHeadLift: 0, Powered: false, CircuitID: 7}],
        Buffers: [],
        Pipes: [],
        Connections: [
            {Id: 'p1:out', OwnerID: 'p1', OwnerClass: 'Build_PipelinePump_C', Z: 0, Direction: 'Out', NetworkID: 1, ConnectedTo: 'm1:in'},
            {Id: 'm1:in', OwnerID: 'm1', OwnerClass: 'Build_OilRefinery_C', Z: 2600, Direction: 'In', NetworkID: 1, ConnectedTo: null},
        ],
    });
    assert.equal(out.problems.length, 1);
    assert.equal(out.problems[0].kind, 'power');
    assert.equal(out.problems[0].sev, 'red');
    assert.match(out.problems[0].fixes[0].text, /Circuit 7/);
});

test('pipe at Mk.1 limit reports flow problem when demand exceeds 300', () => {
    const out = analyzeFluids({
        Pumps: [],
        Buffers: [],
        Pipes: [{ID: 'pipe1', ClassName: 'Build_Pipeline_C', NetworkID: 2, FluidClass: 'Desc_Water_C', FlowLimit: 300, Demand: 360}],
        Connections: [
            {Id: 'w:out', OwnerID: 'w', OwnerClass: 'Build_WaterPump_C', Z: 0, Direction: 'Out', NetworkID: 2, ConnectedTo: null},
            {Id: 'c:in', OwnerID: 'c', OwnerClass: 'Build_GeneratorCoal_C', Z: 0, Direction: 'In', NetworkID: 2, ConnectedTo: null},
        ],
    });
    assert.equal(out.problems.length, 1);
    assert.equal(out.problems[0].kind, 'flow');
    assert.equal(out.problems[0].given, 300);
    assert.equal(out.problems[0].need, 360);
});

test('save source leaves head lift unknown and does not invent problems', () => {
    const out = analyzeFluids({
        Pumps: [{ID: 'p1', ClassName: 'Build_PipelinePump_C', location: {x: 0, y: 0, z: 0}, NetworkID: 1, FluidClass: 'Desc_Water_C', DesignHeadLift: 20, MaxHeadLift: null, Powered: null}],
        Buffers: [],
        Pipes: [{ID: 'pipe1', ClassName: 'Build_Pipeline_C', NetworkID: 1, FlowLimit: 300}],
        Connections: [],
    }, {source: 'save'});
    assert.equal(out.problems.length, 0);
    assert.equal(out.pumps[0].given, null);
    assert.equal(out.pumps[0].label, null);
});

test('healthy pump with enough head lift (e.g. 5.6 m on Mk.1 20 m) reports no problem', () => {
    const out = analyzeFluids({
        Pumps: [{ID: 'p1', ClassName: 'Build_PipelinePump_C', location: {x: 0, y: 0, z: 0}, NetworkID: 1, FluidClass: 'Desc_Water_C', DesignHeadLift: 20, MaxHeadLift: 20, IndicatorFlow: 182, Powered: true}],
        Buffers: [],
        Pipes: [{ID: 'pipe1', ClassName: 'Build_Pipeline_C', NetworkID: 1, FlowLimit: 300, IndicatorFlow: 260}],
        Connections: [
            {Id: 'p1:out', OwnerID: 'p1', OwnerClass: 'Build_PipelinePump_C', Z: 0, Direction: 'Out', NetworkID: 1, ConnectedTo: 'm1:in'},
            {Id: 'm1:in', OwnerID: 'm1', OwnerClass: 'Build_OilRefinery_C', Z: 560, Direction: 'In', NetworkID: 1, ConnectedTo: null},
        ],
    });
    assert.equal(out.problems.length, 0);
    assert.equal(out.pumps[0].need, 5.6);
});

test('handles a large network (570 pipes, 52 pumps, 2,316 connections) quickly', () => {
    const Pipes = Array.from({length: 570}, (_, i) => ({ID: `pipe-${i}`, ClassName: 'Build_Pipeline_C', NetworkID: i % 10, FlowLimit: 300}));
    const Pumps = Array.from({length: 52}, (_, i) => ({ID: `pump-${i}`, ClassName: 'Build_PipelinePump_C', location: {x: i * 100, y: 0, z: 0}, NetworkID: i % 10, DesignHeadLift: 20, MaxHeadLift: 20, Powered: true}));
    const Connections = Array.from({length: 2316}, (_, i) => ({
        Id: `c-${i}`,
        OwnerID: i < 52 ? `pump-${i}` : `pipe-${i % 570}`,
        OwnerClass: i < 52 ? 'Build_PipelinePump_C' : 'Build_Pipeline_C',
        Z: (i % 20) * 50,
        Direction: i % 2 === 0 ? 'Out' : 'In',
        NetworkID: i % 10,
        ConnectedTo: i + 1 < 2316 ? `c-${i + 1}` : null,
    }));
    const t0 = performance.now();
    const out = analyzeFluids({Pipes, Pumps, Buffers: [], Connections});
    const elapsed = performance.now() - t0;
    assert.equal(out.pumps.length, 52);
    assert.ok(elapsed < 500, `expected < 500 ms, took ${elapsed.toFixed(1)} ms`);
});

test('demoFluids provides the approved mock-up sections', () => {
    const d = demoFluids();
    assert.equal(d.empty, false);
    assert.equal(d.problems.length, 3);
    assert.equal(d.buffers.length, 4);
    assert.equal(d.pumps.length, 3);
    assert.equal(d.balance.length, 6);
});

test('a save lists pipe network members on the network, and tanks hold their own content', () => {
    const at = (name) => 'Persistent_Level:PersistentLevel.' + name;
    const raw = fluidsFromSaveObjects([
        {typePath: '/Script/FactoryGame.FGPipeNetwork', properties: {
            mPipeNetworkID: {value: 4}, mFluidDescriptor: {value: {pathName: '/Game/Desc_Water.Desc_Water_C'}},
            mFluidIntegrantScriptInterfaces: {values: [{pathName: at('Build_IndustrialTank_C_1')}]},
        }},
        {typePath: '/Game/Build_IndustrialTank.Build_IndustrialTank_C', instanceName: at('Build_IndustrialTank_C_1'), properties: {mFluidBox: {value: {value: 2100}}}},
    ]);
    assert.deepEqual([raw.Buffers[0].NetworkID, raw.Buffers[0].FluidClass, raw.Buffers[0].Content], [4, 'Desc_Water_C', 2100]);
});

test('a save takes its fluid names from the Docs', () => {
    const book = {itemName: (c) => (c === 'Desc_LiquidOil_C' ? 'Crude Oil' : null)};
    const out = analyzeFluids({Buffers: [{ID: 'b', ClassName: 'Build_IndustrialTank_C', FluidClass: 'Desc_LiquidOil_C', Content: 10, Capacity: 2400}]}, {source: 'save', book});
    assert.equal(out.buffers[0].fluid, 'Crude Oil');
});

test('a save without pipes reads as a world with no pipes yet, not as missing data', () => {
    const raw = fluidsFromSaveObjects([]);
    assert.equal(analyzeFluids(raw, {source: 'save'}).empty, true);
});

test('a valve the mod lists among the pumps is not a pump without power', () => {
    const d = analyzeFluids({Pumps: [{ID: 'v', ClassName: 'Build_Valve_C', Powered: false, DesignHeadLift: 0, MaxHeadLift: 0, CircuitID: -1}]});
    assert.deepEqual([d.pumps, d.problems], [[], []]);
});

test('a buffer the game overfilled reads as full, not as more than it holds', () => {
    const out = analyzeFluids({Buffers: [{ID: 'b', ClassName: 'Build_IndustrialTank_C', FluidClass: 'Desc_Water_C', Content: 2419.6, Capacity: 2400}]}, {source: 'save'});
    assert.equal(out.buffers[0].now, 2400);
});
