import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CONTRACT, CONTRACT_ENDPOINTS, MOD_ONLY_CONTRACT, MOD_ONLY_ENDPOINTS, checkAnswer} from '../src/contract.js';
import {FAST_ENDPOINTS} from '../src/poller.js';
import {STATIC_ENDPOINTS} from '../src/server.js';
import {demoStatic} from '../src/demo.js';
import {loadFixtures} from './fixtures/load.js';

test('contract covers every fast, static and serverfeed endpoint', () => {
    const serverfeedSrc = readFileSync(new URL('../src/serverfeed.js', import.meta.url), 'utf8');
    const m = serverfeedSrc.match(/const STATIC = \[([^\]]+)\]/);
    assert.ok(m, 'could not find STATIC list in src/serverfeed.js');
    const serverfeedStatic = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);

    const expected = new Set([...FAST_ENDPOINTS, ...STATIC_ENDPOINTS, ...serverfeedStatic]);
    const missing = [...expected].filter((e) => !Object.hasOwn(CONTRACT, e));
    assert.deepEqual(missing, [], `endpoints missing from CONTRACT: ${missing.join(', ')}`);
    assert.equal(CONTRACT_ENDPOINTS.length, expected.size);
});

test('every recorded and from-docs fixture in test/fixtures passes checkAnswer', () => {
    const fixtures = loadFixtures();
    for (const [endpoint, data] of Object.entries(fixtures)) {
        assert.deepEqual(checkAnswer(endpoint, data), [], `${endpoint} fixture failed contract`);
    }
});

test('checkAnswer allows unknown extra fields', () => {
    // Made-up test data (not a real FRM recording).
    const sample = [{
        CircuitGroupID: 0,
        PowerProduction: 100,
        PowerConsumed: 40,
        PowerCapacity: 100,
        PowerMaxConsumed: 60,
        FuseTriggered: false,
        ExtraFutureField: {anything: [1, 2, 3]},
    }];
    assert.deepEqual(checkAnswer('getPower', sample), []);
});

test('checkAnswer reports missing required fields with their path', () => {
    // Made-up test data (not a real FRM recording).
    const problems = checkAnswer('getPower', [{
        CircuitGroupID: 0,
        PowerProduction: 100,
        PowerConsumed: 40,
        PowerMaxConsumed: 60,
        FuseTriggered: false,
    }]);
    assert.ok(problems.some((p) => p.includes('getPower[0].PowerCapacity') && p.includes('missing required')), problems.join('\n'));
});

test('checkAnswer reports wrong field types with their path', () => {
    // Made-up test data (not a real FRM recording).
    const problems = checkAnswer('getPower', [{
        CircuitGroupID: 0,
        PowerProduction: 100,
        PowerConsumed: 40,
        PowerCapacity: '100',
        PowerMaxConsumed: 60,
        FuseTriggered: false,
    }]);
    assert.deepEqual(problems, ['getPower[0].PowerCapacity: expected number, got string']);
});

test('checkAnswer reports wrong top-level shape and non-object items', () => {
    assert.deepEqual(checkAnswer('getPower', {CircuitGroupID: 0}), ['getPower: expected array, got object']);
    assert.deepEqual(checkAnswer('getPower', null), ['getPower: expected array, got null']);
    assert.deepEqual(checkAnswer('getPower', [42]), ['getPower[0]: expected object, got number']);
});

test('checkAnswer accepts both object and list for getSessionInfo and checks fields', () => {
    // Made-up test data (not a real FRM recording).
    assert.deepEqual(checkAnswer('getSessionInfo', {SessionName: 'TestWorld', IsPaused: false}), []);
    assert.deepEqual(checkAnswer('getSessionInfo', [{SessionName: 'TestWorld', IsPaused: true}]), []);
    assert.deepEqual(checkAnswer('getSessionInfo', {SessionName: null, IsPaused: false}), []);
    const bad = checkAnswer('getSessionInfo', {SessionName: 'TestWorld', IsPaused: 'no'});
    assert.deepEqual(bad, ['getSessionInfo.IsPaused: expected boolean, got string']);
    assert.deepEqual(checkAnswer('getSessionInfo', 'bad'), ['getSessionInfo: expected object or array, got string']);
});

test('checkAnswer checks nested arrays, JSON-stringified arrays and line geometry', () => {
    // Made-up test data (not a real FRM recording).
    const validBelt = [{
        ID: 'Build_ConveyorBeltMk1_C_1',
        Name: 'Conveyor Belt Mk.1',
        SplineData: JSON.stringify([{x: 0, y: 0, z: 0}, {x: 400, y: 0, z: 0}]),
        ItemsPerMinute: 60,
    }];
    assert.deepEqual(checkAnswer('getBelts', validBelt), []);

    const noGeomBelt = [{ID: 'Build_ConveyorBeltMk1_C_2', Name: 'Conveyor Belt Mk.1'}];
    const geomProblems = checkAnswer('getBelts', noGeomBelt);
    assert.ok(geomProblems.some((p) => p.includes('getBelts[0]') && p.includes('missing geometry')), geomProblems.join('\n'));

    const badSpline = [{
        ID: 'Build_ConveyorBeltMk1_C_3',
        SplineData: [{x: 0, y: 'bad'}, {x: 100, y: 0}],
    }];
    const splineProblems = checkAnswer('getBelts', badSpline);
    assert.deepEqual(splineProblems, ['getBelts[0].SplineData[0].y: expected number, got string']);
});

test('checkAnswer checks made-up samples for endpoints without fixtures', () => {
    // Made-up test data (not real FRM recordings).
    const madeUp = {
        getExtractor: [{
            ID: 'Build_MinerMk2_C_1', Name: 'Miner Mk.2', location: {x: 0, y: 0, z: 0},
            Productivity: 100, ManuSpeed: 100, PowerShards: 0,
            IsConfigured: true, IsProducing: true, IsPaused: false,
            production: [{Name: 'Iron Ore', CurrentProd: 120, MaxProd: 120}],
            PowerInfo: {CircuitID: 1, CircuitGroupID: 0, PowerConsumed: 12, MaxPowerConsumed: 12},
        }],
        getElevators: [{
            ID: 'Build_Elevator_C_1', Name: 'Personnel Elevator', location: {x: 0, y: 0, z: 1000},
            FloorStops: [{Name: 'Ground', Height: 0}, {Name: 'Roof', Height: 1200}],
        }],
        getSwitches: [{
            ID: 'Build_PowerSwitch_C_1', Name: 'Power Switch', location: {x: 0, y: 0},
            SwitchTag: 'South', Priority: -1, IsOn: true, Primary: 1, Secondary: 2,
        }],
        getPipes: [{ID: 'Build_Pipeline_C_1', location0: {x: 0, y: 0, z: 0}, location1: {x: 500, y: 0, z: 0}}],
        getTrainRails: [{ID: 'Build_RailroadTrack_C_1', location0: {x: 0, y: 0}, location1: {x: 1000, y: 0}}],
        getHypertube: [{ID: 'Build_PipeHyper_C_1', location0: {x: 0, y: 0}, location1: {x: 500, y: 0}}],
        getCables: [{ID: 'Build_PowerLine_C_1', location0: {x: 0, y: 0, z: 100}, location1: {x: 800, y: 0, z: 200}}],
        getPowerPoles: [{ID: 'Build_PowerPoleMk1_C_1', Name: 'Power Pole Mk.1', location: {x: 0, y: 0, z: 0}}],
        getResourceNode: [{ID: 'FGResourceNode_1', Name: 'Iron Ore', location: {x: 0, y: 0}, Purity: 'Pure', ResourceForm: 'Solid', NodeType: 'Node', Exploited: true}],
        getHyperEntrance: [{ID: 'Build_PipeHyperStart_C_1', Name: 'Hypertube Entrance', location: {x: 0, y: 0}}],
        getPowerSlug: [{ID: 'BP_Crystal_C_1', Name: 'Blue Power Slug', ClassName: 'BP_Crystal_C', location: {x: 0, y: 0, z: 0}}],
        getArtifacts: [{ID: 'BP_WAT1_C_1', Name: 'Somersloop', ClassName: 'BP_WAT1_C', location: {x: 0, y: 0, z: 0}}],
        getDropPod: [{ID: 'BP_DropPod_C_1', location: {x: 0, y: 0, z: 0}, Opened: false, Looted: false, RequiredItem: null, RequiredPower: 40}],
    };
    for (const [endpoint, sample] of Object.entries(madeUp)) {
        assert.deepEqual(checkAnswer(endpoint, sample), [], `${endpoint} made-up sample failed`);
    }
});

test('demoStatic made-up map layers pass checkAnswer', () => {
    const layers = demoStatic();
    for (const [endpoint, data] of Object.entries(layers)) {
        assert.deepEqual(checkAnswer(endpoint, data), [], `${endpoint} demoStatic failed contract`);
    }
});

test('checkAnswer never throws on unknown endpoints or bad inputs', () => {
    for (const bad of [null, undefined, 123, 'str', true, NaN, () => {}]) {
        assert.ok(Array.isArray(checkAnswer('getPower', bad)));
        assert.ok(Array.isArray(checkAnswer(bad, [])));
    }
    assert.deepEqual(checkAnswer('getUnknown', []), ['getUnknown: unknown endpoint']);
});

test('MOD_ONLY_CONTRACT stays separate from FRM CONTRACT and validates mod-only endpoints', () => {
    for (const ep of MOD_ONLY_ENDPOINTS) {
        assert.ok(!Object.hasOwn(CONTRACT, ep), `${ep} must not be in FRM CONTRACT`);
        assert.ok(Object.hasOwn(MOD_ONLY_CONTRACT, ep));
    }
    const sampleProgression = {
        SpaceElevator: {
            CurrentPhase: {Number: 1, Name: 'Distribution Platform', LastTier: 2},
            TargetPhase: {Number: 2, Name: 'Construction Dock', LastTier: 4},
            Completed: false,
            Parts: [
                {ClassName: 'Desc_SpaceElevatorPart_1_C', Name: 'Smart Plating', Needed: 50, Delivered: 20, Remaining: 30},
            ],
        },
        Hub: {
            HighestTier: 2,
            ActiveMilestone: 'Schematic_2-1_C',
            ShipAtHub: true,
            ShipReturnSeconds: 0,
            Milestones: [
                {
                    ClassName: 'Schematic_2-1_C',
                    Name: 'Part Assembly',
                    Tier: 2,
                    State: 'Available',
                    IsActive: true,
                    Cost: [{ClassName: 'Desc_Cable_C', Name: 'Cable', Needed: 200, PaidOff: 50, Remaining: 150}],
                    Rewards: [{Type: 'Recipe', ClassName: 'Recipe_AssemblerMk1_C', Name: 'Assembler'}],
                },
            ],
        },
        Mam: {
            Activated: true,
            Ongoing: {Schematic: 'Research_HardDrive_C', Name: 'Hard Drive', Tree: 'BPD_ResearchTree_HardDrive_C', TimeLeftSeconds: 240, DurationSeconds: 600},
            CompletedUnclaimed: [],
            HardDrives: [{Id: 1, Choices: 2, RerollsUsed: 0, Rewards: [{ClassName: 'Schematic_Alternate_CastScrew_C', Name: 'Alternate: Cast Screw'}]}],
            Trees: [
                {
                    ClassName: 'BPD_ResearchTree_AlienTechnology_C',
                    Name: 'Alien Technology',
                    Unlocked: true,
                    Status: 'Started',
                    Nodes: [
                        {
                            ClassName: 'Research_AlienTech_1_C',
                            Name: 'SAM Analysis',
                            State: 'Purchased',
                            DurationSeconds: 3,
                            Coordinates: {X: 0, Y: 0},
                            Parents: [],
                            Cost: [{ClassName: 'Desc_SAM_C', Name: 'SAM', Amount: 10}],
                        },
                    ],
                },
            ],
        },
        AlternateRecipes: [
            {
                ClassName: 'Schematic_Alternate_CastScrew_C',
                Name: 'Alternate: Cast Screw',
                Tier: 1,
                Unlocked: true,
                Available: false,
                Recipes: [{ClassName: 'Recipe_Alternate_Screw_C', Name: 'Alternate: Cast Screw'}],
            },
        ],
        Collectibles: {
            Pickups: [{ClassName: 'BP_Crystal_C', Total: 596, Remaining: 500, Collected: 96}],
            DropPods: {Total: 118, Looted: 12, Remaining: 106},
        },
    };
    assert.deepEqual(checkAnswer('getProgression', sampleProgression), []);
    assert.ok(checkAnswer('getProgression', []).some((p) => p.includes('expected object')));

    const sampleDepot = {
        Researched: true,
        Built: true,
        StackLimit: 3,
        TimeToUploadSeconds: 1.0,
        Items: [
            {ClassName: 'Desc_IronPlate_C', Name: 'Iron Plate', Amount: 450, Limit: 600, UploadRate: 60},
        ],
    };
    assert.deepEqual(checkAnswer('getCentralStorage', sampleDepot), []);

    const sampleFluids = {
        Fluids: [{ClassName: 'Desc_Water_C', Name: 'Water', Form: 'Liquid', Color: '#3A7BD5'}],
        Networks: [{NetworkID: 1, FluidClass: 'Desc_Water_C', Form: 'Liquid'}],
        Buffers: [{ID: 'Build_PipeStorageTank_C_1', Name: 'Fluid Buffer', ClassName: 'Build_PipeStorageTank_C', location: {x: 0, y: 0, z: 0}, NetworkID: 1, FluidClass: 'Desc_Water_C', Content: 120, Capacity: 400, FlowFill: 60, FlowDrain: 30}],
        Pumps: [{ID: 'Build_PipelinePump_C_1', Name: 'Pipeline Pump Mk.1', ClassName: 'Build_PipelinePump_C', location: {x: 100, y: 0, z: 200}, NetworkID: 1, FluidClass: 'Desc_Water_C', DesignHeadLift: 20, MaxHeadLift: 22, IndicatorHeadLift: 12, IndicatorFlow: 180, Powered: true, CircuitID: 2}],
        Pipes: [{ID: 'Build_Pipeline_C_1', ClassName: 'Build_Pipeline_C', NetworkID: 1, FluidClass: 'Desc_Water_C', FlowLimit: 300, IndicatorFlow: 180}],
        Connections: [{Id: 'Build_Pipeline_C_1:PipeConnection0', OwnerID: 'Build_Pipeline_C_1', OwnerClass: 'Build_Pipeline_C', Z: 200, Direction: 'Any', NetworkID: 1, ConnectedTo: 'Build_PipelinePump_C_1:PipeConnection0', ConnectedOwnerID: 'Build_PipelinePump_C_1'}],
    };
    assert.deepEqual(checkAnswer('getFluids', sampleFluids), []);
});
