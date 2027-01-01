import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saveFacts, productivityOf} from '../src/savefacts.js';
import {RecipeBook, parseItemList} from '../src/recipes.js';
import {liveLayers} from '../src/geometry.js';

const P = 'Persistent_Level:PersistentLevel.';
const obj = (prop) => ({value: {levelName: 'Persistent_Level', pathName: prop}});
const at = (x, y, z) => ({translation: {x, y, z}});
const stack = (cls, n) => ({
    properties: {
        Item: {value: {itemReference: {pathName: `/Game/X/${cls}.${cls}`}}},
        NumItems: {value: n},
    },
});
const inv = (name, stacks) => ({typePath: '/Script/FactoryGame.FGInventoryComponent', instanceName: P + name, properties: {mInventoryStacks: {values: stacks}}});

const OBJECTS = [
    {
        typePath: '/Game/X/Build_SmelterMk1.Build_SmelterMk1_C',
        instanceName: `${P}Build_SmelterMk1_C_1`,
        transform: at(1000, 2000, 300),
        properties: {
            mCurrentRecipe: {value: {pathName: '/Game/X/Recipe_IngotIron.Recipe_IngotIron_C'}},
            mCurrentPotential: {value: 0.5},
            mLastProductivityMeasurementProduceDuration: {value: 150},
            mLastProductivityMeasurementDuration: {value: 300},
            mInputInventory: obj(`${P}Build_SmelterMk1_C_1.InputInventory`),
            mOutputInventory: obj(`${P}Build_SmelterMk1_C_1.OutputInventory`),
        },
    },
    inv('Build_SmelterMk1_C_1.InputInventory', [stack('Desc_OreIron_C', 40)]),
    inv('Build_SmelterMk1_C_1.OutputInventory', [stack('Desc_IronIngot_C', 100), stack('Desc_IronIngot_C', 0)]),
    {
        typePath: '/Game/X/Build_StorageContainerMk1.Build_StorageContainerMk1_C',
        instanceName: `${P}Build_StorageContainerMk1_C_2`,
        transform: at(0, 0, 0),
        properties: {mStorageInventory: obj(`${P}Build_StorageContainerMk1_C_2.StorageInventory`)},
    },
    inv('Build_StorageContainerMk1_C_2.StorageInventory', [stack('Desc_Cement_C', 500), stack('Desc_Cement_C', 0)]),
    {
        typePath: '/Game/X/Build_PriorityPowerSwitch.Build_PriorityPowerSwitch_C',
        instanceName: `${P}Build_PriorityPowerSwitch_C_3`,
        transform: at(5, 5, 5),
        properties: {mBuildingTag: {value: 'P1'}, mIsSwitchOn: {value: true}, mPriority: {value: 2}},
    },
    {
        typePath: '/Game/X/Build_Elevator.Build_Elevator_C',
        instanceName: `${P}Build_Elevator_C_4`,
        transform: at(100, 100, 0),
        properties: {
            mFloorStopInfos: {
                values: [
                    {properties: {FloorStop: obj(`${P}Build_ElevatorFloorStop_C_6`), FloorName: {value: 'Top'}}},
                    {properties: {FloorStop: obj(`${P}Build_ElevatorFloorStop_C_5`), FloorName: {value: 'Ground'}}},
                ],
            },
        },
    },
    {typePath: '/Game/X/Build_ElevatorFloorStop.Build_ElevatorFloorStop_C', instanceName: `${P}Build_ElevatorFloorStop_C_5`, transform: at(100, 100, 0)},
    {typePath: '/Game/X/Build_ElevatorFloorStop.Build_ElevatorFloorStop_C', instanceName: `${P}Build_ElevatorFloorStop_C_6`, transform: at(100, 100, 800)},
    {
        typePath: '/Script/FactoryGame.FGTrainStationIdentifier',
        instanceName: `${P}FGTrainStationIdentifier_7`,
        properties: {mStation: obj(`${P}Build_TrainStation_C_8`), mStationName: {value: {value: 'North'}}},
    },
];

test('saveFacts reads machines, storage, switches, elevators and stations', () => {
    const f = saveFacts(OBJECTS);
    assert.equal(f.machines.length, 1);
    const m = f.machines[0];
    assert.deepEqual({id: m.id, kind: m.kind, recipe: m.recipe, clock: m.clock, productivity: m.productivity, z: m.z},
        {id: 'Build_SmelterMk1_C_1', kind: 'factory', recipe: 'Recipe_IngotIron_C', clock: 0.5, productivity: 0.5, z: 300});
    assert.deepEqual(m.input, [{item: 'Desc_OreIron_C', n: 40}]);
    assert.deepEqual(m.output, [{item: 'Desc_IronIngot_C', n: 100}, {item: null, n: 0}]);
    assert.deepEqual(f.storage[0].stacks, [{item: 'Desc_Cement_C', n: 500}, {item: null, n: 0}]);
    assert.deepEqual(f.switches.map(({tag, on, priority}) => ({tag, on, priority})), [{tag: 'P1', on: true, priority: 2}]);
    assert.deepEqual(f.elevators[0].stops, [{name: 'Ground', z: 0}, {name: 'Top', z: 800}]);
    assert.deepEqual(f.stations, [{id: 'Build_TrainStation_C_8', name: 'North'}]);
});

test('productivityOf falls back to the current window and is null without one', () => {
    assert.equal(productivityOf({properties: {mCurrentProductivityMeasurementProduceDuration: {value: 30}, mCurrentProductivityMeasurementDuration: {value: 60}}}), 0.5);
    assert.equal(productivityOf({properties: {}}), null);
});

test('RecipeBook reads the docs format and converts fluids to m³', () => {
    const item = (path) => `(ItemClass="/Script/Engine.BlueprintGeneratedClass'${path}'",Amount=`;
    assert.deepEqual(parseItemList(`(${item('/Game/A/Desc_OreIron.Desc_OreIron_C')}1))`), [['Desc_OreIron_C', 1]]);
    const book = new RecipeBook().loadDocs([
        {NativeClass: "/Script/CoreUObject.Class'/Script/FactoryGame.FGItemDescriptor'", Classes: [{ClassName: 'Desc_Plastic_C', mDisplayName: 'Plastic', mForm: 'RF_SOLID', mStackSize: 'SS_BIG'}]},
        {NativeClass: "/Script/CoreUObject.Class'/Script/FactoryGame.FGResourceDescriptor'", Classes: [{ClassName: 'Desc_LiquidOil_C', mDisplayName: 'Crude Oil', mForm: 'RF_LIQUID', mStackSize: 'SS_FLUID'}]},
        {
            NativeClass: "/Script/CoreUObject.Class'/Script/FactoryGame.FGRecipe'",
            Classes: [{
                ClassName: 'Recipe_Plastic_C', mDisplayName: 'Plastic', mManufactoringDuration: '6.000000',
                mIngredients: `(${item('/Game/A/Desc_LiquidOil.Desc_LiquidOil_C')}3000))`,
                mProduct: `(${item('/Game/A/Desc_Plastic.Desc_Plastic_C')}2))`,
            }],
        },
    ]);
    assert.deepEqual(book.rates('Recipe_Plastic_C', 0.5), {name: 'Plastic', out: [['Plastic', 10]], in: [['Crude Oil', 15]]});
    assert.equal(book.rates('Recipe_Unknown_C'), null);
});

test('RecipeBook learns 100% rates from FRM data for recipes the docs lack', () => {
    const book = new RecipeBook().learn([{Recipe: 'Modded Thing', ManuSpeed: 50, production: [{Name: 'Thing', MaxProd: 5}], ingredients: [{Name: 'Ore', MaxConsumed: 10}]}]);
    assert.deepEqual(book.rates('Recipe_ModdedThing_C', 1), {name: 'Modded Thing', out: [['Thing', 10]], in: [['Ore', 20]]});
});

test('frmFromSave: generators burn fuel and water; raw items drop out while an extractor rate is unknown', async () => {
    const {frmFromSave} = await import('../src/savesource.js');
    const book = new RecipeBook();
    book.items.set('Desc_Coal_C', {name: 'Coal', fluid: false, stack: 100, energy: 300, raw: true});
    book.items.set('Desc_Water_C', {name: 'Water', fluid: true, stack: 50, energy: 0, raw: true});
    book.generators.set('Build_GeneratorCoal_C', {mw: 75, water: 10});
    const gen = {id: 'G1', cls: 'Build_GeneratorCoal_C', kind: 'generator', x: 0, y: 0, z: 0, clock: 1, productivity: 1, paused: false, fuel: 'Desc_Coal_C', input: [], output: []};
    const miner = {id: 'M1', cls: 'Build_MinerMk1_C', kind: 'extractor', x: 0, y: 0, z: 0, clock: 1, productivity: 1, paused: false, input: [], output: []};
    const facts = (machines) => ({facts: {machines, storage: [], switches: [], elevators: [], stations: []}});
    const used = (d) => Object.fromEntries(d.getProdStats.map((p) => [p.Name, p.CurrentConsumed]));
    assert.deepEqual(used(frmFromSave(facts([gen]), book)), {Coal: 15, Water: 45});
    assert.deepEqual(used(frmFromSave(facts([gen, miner]), book)), {});
    book.extractorRates.set('M1', {item: 'Coal', perMin: 60});
    const d = frmFromSave(facts([gen, miner]), book);
    assert.deepEqual(d.getProdStats.find((p) => p.Name === 'Coal'), {Name: 'Coal', CurrentProd: 60, MaxProd: 60, CurrentConsumed: 15, MaxConsumed: 15, ProdPercent: 100, ConsPercent: 100});
    assert.equal(d.getGenerators[0].Name, 'Coal-Powered Generator');
    assert.deepEqual(liveLayers(d).generators[0].burn, [['Coal', 15, 15], ['Water', 45, 45]]);
});

test('frmFromSave: generators follow their clock, Somersloops raise the output only', async () => {
    const {frmFromSave} = await import('../src/savesource.js');
    const book = new RecipeBook();
    book.items.set('Desc_Coal_C', {name: 'Coal', fluid: false, stack: 100, energy: 300, raw: true});
    book.items.set('Desc_Ingot_C', {name: 'Ingot', fluid: false, stack: 100});
    book.items.set('Desc_Plate_C', {name: 'Plate', fluid: false, stack: 100});
    book.generators.set('Build_GeneratorCoal_C', {mw: 75, water: 0});
    book.buildings.set('Build_GeneratorCoal_C', {name: 'Coal-Powered Generator', mw: 75});
    book.recipes.set('Recipe_Plate_C', {name: 'Plate', out: [['Desc_Plate_C', 20]], in: [['Desc_Ingot_C', 30]]});
    book.learned.set('Modded Thing', {out: [['Thing', 10]], in: []});
    const base = {x: 0, y: 0, z: 0, clock: 1, boost: 1, productivity: 1, paused: false, input: [], output: []};
    const d = frmFromSave({facts: {storage: [], switches: [], elevators: [], stations: [], machines: [
        {...base, id: 'G', cls: 'Build_GeneratorCoal_C', kind: 'generator', clock: 2.5, fuel: 'Desc_Coal_C'},
        {...base, id: 'C', cls: 'Build_ConstructorMk1_C', kind: 'factory', boost: 2, recipe: 'Recipe_Plate_C'},
        {...base, id: 'M', cls: 'Build_ConstructorMk1_C', kind: 'factory', boost: 2, recipe: 'Recipe_ModdedThing_C'},
    ]}}, book);
    assert.equal(d.getGenerators[0].ProductionCapacity, 187.5);
    assert.deepEqual(d.getGenerators[0].Burned, [['Coal', 37.5, 37.5]]);
    assert.equal(d.getFactory[0].production[0].CurrentProd, 40);
    assert.equal(d.getFactory[0].ingredients[0].CurrentConsumed, 30);
    assert.equal(d.getFactory[1].production[0].MaxProd, 10); // learned from live data: the boost is in it
    const smelter = structuredClone(OBJECTS);
    smelter[0].properties.mCurrentProductionBoost = {value: 2};
    assert.equal(saveFacts(smelter).machines[0].boost, 2);
    assert.equal(saveFacts(OBJECTS).machines[0].boost, 1);
});

test('frmFromSave: power circuits, with closed switches joined and batteries covering a shortfall', async () => {
    const {frmFromSave} = await import('../src/savesource.js');
    const circuit = (n, ...owners) => ({
        typePath: '/Script/FactoryGame.FGPowerCircuit',
        instanceName: `${P}CircuitSubsystem.FGPowerCircuit_${n}`,
        properties: {mCircuitID: {value: n}, mComponents: {values: owners.map((o) => ({pathName: `${P}${o}.PowerConnection`}))}},
    });
    const info = (owner, props) => ({
        typePath: '/Script/FactoryGame.FGPowerInfoComponent',
        instanceName: `${P}${owner}.powerInfo`,
        properties: Object.fromEntries(Object.entries(props).map(([k, value]) => [k, {value}])),
    });
    const build = (cls, n, properties = {}) => ({typePath: `/Game/X/${cls}.${cls}_C`, instanceName: `${P}${cls}_C_${n}`, transform: at(0, 0, 0), properties});
    const facts = saveFacts([
        build('Build_GeneratorCoal', 1), info('Build_GeneratorCoal_C_1', {mDynamicProductionCapacity: 75}),
        build('Build_PowerSwitch', 1, {mIsSwitchOn: {value: true}}),
        build('Build_PowerStorageMk1', 1, {mPowerStore: {value: 50}}),
        build('Build_ConstructorMk1', 1, {mCurrentPotential: {value: 2}}), info('Build_ConstructorMk1_C_1', {mTargetConsumption: 90}),
        build('Build_SmelterMk1', 1), info('Build_SmelterMk1_C_1', {mTargetConsumption: 0.1}),
        circuit(3, 'Build_GeneratorCoal_C_1', 'Build_PowerSwitch_C_1', 'Build_PowerStorageMk1_C_1'),
        circuit(7, 'Build_PowerSwitch_C_1', 'Build_ConstructorMk1_C_1'),
        circuit(9, 'Build_SmelterMk1_C_1'),
    ]);
    const book = new RecipeBook();
    book.buildings.set('Build_ConstructorMk1_C', {name: 'Constructor', mw: 4});
    book.buildings.set('Build_SmelterMk1_C', {name: 'Smelter', mw: 4});
    const d = frmFromSave({facts}, book);
    const [main, dead] = d.getPower;
    assert.deepEqual([main.CircuitGroupID, main.AssociatedCircuits, main.PowerCapacity, main.PowerConsumed], [3, [3, 7], 75, 90]);
    assert.deepEqual([main.BatteryPercent, main.BatteryOutput, main.BatteryTimeEmpty], [50, 15, '03:20:00']);
    assert.equal(main.PowerMaxConsumed, 90); // what it drew beats the estimate of 4 MW at 200% (10 MW)
    assert.deepEqual([dead.PowerCapacity, dead.PowerConsumed, dead.PowerMaxConsumed], [0, 0, 4]);
    const c = d.getFactory.find((m) => m.ID === 'Build_ConstructorMk1_C_1').PowerInfo;
    assert.deepEqual([c.CircuitID, c.CircuitGroupID, c.PowerConsumed], [7, 3, 90]);
    assert.equal(d.getGenerators[0].LoadPercentage, 100);
    assert.deepEqual([d.getSwitches[0].Primary, d.getSwitches[0].Secondary], [3, 7]);
});

test('saveFacts: Augmenters boost their whole grid, more while they burn Matrix', () => {
    const power = (augmenters) => {
        const objects = [];
        const add = (cls, n, info, properties = {}) => {
            const id = `Build_${cls}_C_${n}`;
            objects.push({typePath: `/Game/X/Build_${cls}.Build_${cls}_C`, instanceName: P + id, transform: at(0, 0, 0), properties},
                {typePath: '/Script/FactoryGame.FGPowerInfoComponent', instanceName: `${P}${id}.powerInfo`, properties: info});
            return id;
        };
        const ids = [add('GeneratorBiomass_Automated', 1, {mDynamicProductionCapacity: {value: 60}}),
            ...augmenters.map((fuelled, i) => add('AlienPowerBuilding', i, {mBaseProduction: {value: 500}},
                fuelled ? {mCurrentFuelClass: obj('/Game/X/Desc_AlienPowerFuel.Desc_AlienPowerFuel_C')} : {}))];
        objects.push({typePath: '/Script/FactoryGame.FGPowerCircuit', instanceName: `${P}CircuitSubsystem.FGPowerCircuit_1`,
            properties: {mCircuitID: {value: 1}, mComponents: {values: ids.map((id) => ({pathName: `${P}${id}.PowerConnection`}))}}});
        return Math.round(saveFacts(objects).grids[0].capacityMW);
    };
    assert.equal(power([false]), 616); // (500 + 60) * 1.1, as the game showed it
    assert.equal(power([true]), 728);
    assert.equal(power([true, false]), 1484); // the shares add up: (1000 + 60) * 1.4
});

