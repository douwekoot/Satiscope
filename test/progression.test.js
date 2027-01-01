import {test} from 'node:test';
import assert from 'node:assert/strict';
import {demoProgression, progressionFromSaveObjects, shapeProgression} from '../src/progression.js';
import {RecipeBook} from '../src/recipes.js';

test('shapeProgression normalizes a mod getProgression payload with real phase 4 and Aeronautical Engineering figures', () => {
    const raw = {
        SpaceElevator: {
            CurrentPhase: {Number: 4, Name: 'Propulsion', LastTier: 8},
            TargetPhase: {Number: 4, Name: 'Propulsion', LastTier: 8},
            Completed: false,
            Parts: [
                {ClassName: 'Desc_SpaceElevatorPart_6_C', Name: 'Magnetic Field Generator', Needed: 500, Delivered: 100, Remaining: 400},
                {ClassName: 'Desc_SpaceElevatorPart_7_C', Name: 'Assembly Director System', Needed: 500, Delivered: 500, Remaining: 0},
                {ClassName: 'Desc_SpaceElevatorPart_8_C', Name: 'Thermal Propulsion Rocket', Needed: 250, Delivered: 50, Remaining: 200},
                {ClassName: 'Desc_SpaceElevatorPart_9_C', Name: 'Nuclear Pasta', Needed: 100, Delivered: 10, Remaining: 90},
            ],
        },
        Hub: {
            HighestTier: 8,
            ActiveMilestone: 'Schematic_8-1_C',
            ShipAtHub: true,
            ShipReturnSeconds: 0,
            Milestones: [{
                ClassName: 'Schematic_8-1_C',
                Name: 'Aeronautical Engineering',
                Tier: 8,
                State: 'Available',
                IsActive: true,
                Cost: [
                    {ClassName: 'Desc_AluminumPlate_C', Name: 'Alclad Aluminum Sheet', Needed: 50, PaidOff: 50, Remaining: 0},
                    {ClassName: 'Desc_Motor_C', Name: 'Motor', Needed: 100, PaidOff: 40, Remaining: 60},
                    {ClassName: 'Desc_SteelPlateReinforced_C', Name: 'Encased Industrial Beam', Needed: 200, PaidOff: 100, Remaining: 100},
                    {ClassName: 'Desc_AluminumCasing_C', Name: 'Aluminum Casing', Needed: 300, PaidOff: 0, Remaining: 300},
                ],
                Rewards: [{Type: 'Recipe', ClassName: 'Recipe_Drone_C', Name: 'Drone'}],
            }],
        },
        Mam: {
            Activated: true,
            Ongoing: null,
            CompletedUnclaimed: [],
            HardDrives: [{Id: 1, Choices: 2, RerollsUsed: 0, Rewards: []}],
            Trees: [{
                ClassName: 'Research_AlienTech_C',
                Name: 'Alien Technology',
                Unlocked: true,
                Status: 'Started',
                Nodes: [{
                    ClassName: 'n1',
                    Name: 'SAM Analysis',
                    State: 'Available',
                    Coordinates: {X: 0, Y: 0},
                    Parents: [],
                    Cost: [{ClassName: 'Desc_SAM_C', Name: 'SAM', Amount: 10}],
                }],
            }],
        },
        AlternateRecipes: [
            {ClassName: 'Alt_CastScrew_C', Name: 'Cast Screw', Tier: 1, Unlocked: true, Available: true, Recipes: [{ClassName: 'R_1', Name: 'Screw'}]},
            {ClassName: 'Alt_Late_C', Name: 'Nitro Rocket Fuel', Tier: 9, Unlocked: false, Available: false, Recipes: [{ClassName: 'R_2', Name: 'Rocket Fuel'}]},
        ],
        Collectibles: {
            Pickups: [{ClassName: 'BP_WAT2_C', Total: 298, Remaining: 250, Collected: 48}],
            DropPods: {Total: 118, Looted: 12, Remaining: 106},
        },
    };
    const out = shapeProgression(raw, {
        source: 'mod',
        rates: {'Magnetic Field Generator': 4, 'Motor': 10},
        have: {SAM: 25},
    });
    assert.equal(out.source, 'mod');
    assert.equal(out.estimated, false);
    assert.deepEqual(out.missing, []);
    assert.deepEqual(out.spaceElevator.parts.map((p) => p.needed), [500, 500, 250, 100]);
    assert.equal(out.spaceElevator.parts[0].rate, 4);
    assert.equal(out.spaceElevator.parts[2].rate, null);
    assert.deepEqual(out.hub.milestones[0].cost.map((c) => c.needed), [50, 100, 200, 300]);
    assert.equal(out.hub.milestones[0].cost[1].rate, 10);
    assert.equal(out.mam.trees[0].nodes[0].cost[0].have, 25);
    assert.equal(out.alternateRecipes[0].later, false);
    assert.equal(out.alternateRecipes[1].later, true);
    assert.equal(out.collectibles.find((c) => c.key === 'mercer').found, 48);
    assert.equal(out.collectibles.find((c) => c.key === 'drive').found, 12);
    assert.equal(out.collectibles.find((c) => c.key === 'blue').found, null);
});

test('progressionFromSaveObjects never invents 0 for unknown save fields', () => {
    const objects = [
        {
            typePath: '/Script/FactoryGame.FGGamePhaseManager',
            properties: {
                mCurrentGamePhase: {value: {pathName: '/Game/GP_Project_Assembly_Phase_4.GP_Project_Assembly_Phase_4'}},
                mTargetGamePhase: {value: {pathName: '/Game/GP_Project_Assembly_Phase_4.GP_Project_Assembly_Phase_4'}},
                mTargetGamePhasePaidOffCosts: {
                    values: [{properties: {ItemClass: {value: {pathName: 'Desc_ModPart_C'}}, Amount: {value: 120}}}],
                },
                mIsGameCompleted: {value: false},
            },
        },
        {
            typePath: '/Script/FactoryGame.FGSchematicManager',
            properties: {
                mActiveSchematic: {value: {pathName: '/Game/Schematic_8-1_C.Schematic_8-1_C'}},
                mPurchasedSchematics: {values: [{pathName: 'Schematic_1-1_C'}, {pathName: 'Schematic_Alternate_CastScrew_C'}]},
            },
        },
        {
            typePath: '/Script/FactoryGame.FGScannableSubsystem',
            properties: {
                mDestroyedPickups: {values: ['a', 'b', 'c']},
                mLootedDropPods: {values: ['p1', 'p2']},
            },
        },
    ];
    const raw = progressionFromSaveObjects(objects);
    const out = shapeProgression(raw, {source: 'save', saveTime: 1700000000000});
    assert.equal(out.estimated, true);
    assert.equal(out.spaceElevator.currentPhase.number, 4);
    assert.equal(out.spaceElevator.parts[0].delivered, 120);
    assert.equal(out.spaceElevator.parts[0].needed, null);
    assert.equal(out.spaceElevator.parts[0].remaining, null);
    assert.ok(out.missing.includes('mam'));
    assert.equal(out.collectibles.find((c) => c.key === 'drive').found, 2);
    assert.equal(out.collectibles.find((c) => c.key === 'mercer').found, null);
    assert.equal(out.collectiblesExtra.pickupsDestroyedTotal, 3);
    assert.equal(out.alternateRecipes.length, 1);
    assert.equal(out.alternateRecipes[0].unlocked, true);
});

test('shapeProgression reports all sections missing when raw is null', () => {
    const out = shapeProgression(null, {source: 'save'});
    assert.equal(out.spaceElevator, null);
    assert.equal(out.hub, null);
    assert.equal(out.mam, null);
    assert.equal(out.alternateRecipes, null);
    assert.equal(out.collectibles, null);
    assert.equal(out.missing.length, 5);
});

test('demoProgression returns a complete valid shaped object', () => {
    const d = demoProgression();
    assert.equal(d.source, 'demo');
    assert.deepEqual(d.missing, []);
    assert.equal(d.spaceElevator.currentPhase.number, 3);
    assert.ok(d.hub.milestones.some((m) => m.isActive));
    assert.ok(d.alternateRecipes.some((a) => a.later));
    assert.equal(d.collectibles.length, 6);
});

test('a save names its managers after their Blueprint, and the Docs give the milestone its name', () => {
    const raw = progressionFromSaveObjects([{
        typePath: '/Game/FactoryGame/Schematics/Progression/BP_SchematicManager.BP_SchematicManager_C',
        properties: {mActiveSchematic: {value: {pathName: '/Game/Schematic_7-4.Schematic_7-4_C'}}, mPurchasedSchematics: {values: []}},
    }]);
    const book = {schematic: () => ({name: 'Control System Development', tier: 7, cost: [['Desc_A_C', 100]]}), itemName: () => 'Part A', amount: (c, n) => n};
    const [milestone] = shapeProgression(raw, {source: 'save', book}).hub.milestones;
    assert.equal(milestone.name, 'Control System Development');
    // The save lists everything handed in, so a cost it does not mention has had nothing.
    assert.deepEqual([milestone.cost[0].needed, milestone.cost[0].paidOff, milestone.cost[0].remaining], [100, 0, 100]);
});

test('a save opens the tiers of the phase being delivered and fills the rest from the Docs', () => {
    const book = new RecipeBook().loadDocs([
        {NativeClass: "FGItemDescriptor'", Classes: ['Assembly Director System', 'Nuclear Pasta', 'Screw'].map((n, i) => ({ClassName: `Desc_P${i}_C`, mDisplayName: n, mStackSize: 'SS_SMALL'}))},
        {NativeClass: "FGRecipe'", Classes: [
            {ClassName: 'Recipe_Drone_C', mDisplayName: 'Drone', mManufactoringDuration: '0', mProduct: ''},
            {ClassName: 'Recipe_Alternate_Screw_C', mDisplayName: 'Alternate: Cast Screw', mManufactoringDuration: '24', mProduct: '((ItemClass="Desc_P2.Desc_P2_C",Amount=20))', mIngredients: ''},
        ]},
        {NativeClass: "FGSchematic'", Classes: [
            {ClassName: 'Schematic_7-1_C', mDisplayName: 'Bauxite Refinement', mType: 'EST_Milestone', mTechTier: '7', mUnlocks: []},
            {ClassName: 'Schematic_8-1_C', mDisplayName: 'Aeronautical Engineering', mType: 'EST_Milestone', mTechTier: '8', mCost: '((ItemClass="Desc_P2.Desc_P2_C",Amount=30))', mUnlocks: [{mRecipes: "(\"/Game/Recipe_Drone.Recipe_Drone_C'\")"}]},
            {ClassName: 'Schematic_Alternate_Screw_C', mDisplayName: 'Alternate: Cast Screw', mType: 'EST_Alternate', mTechTier: '3', mUnlocks: [{mRecipes: "(\"/Game/Recipe_Alternate_Screw.Recipe_Alternate_Screw_C'\")"}]},
        ]},
    ]);
    const phase = (n) => ({value: {pathName: `/Game/GP_Project_Assembly_Phase_${n}.GP_Project_Assembly_Phase_${n}`}});
    const raw = progressionFromSaveObjects([
        {typePath: '/Game/BP_GamePhaseManager.BP_GamePhaseManager_C', properties: {mCurrentGamePhase: phase(3), mTargetGamePhase: phase(4),
            mTargetGamePhasePaidOffCosts: {values: [{properties: {ItemClass: {value: {pathName: '/Game/Desc_P0.Desc_P0_C'}}, Amount: {value: 120}}}]}}},
        {typePath: '/Game/BP_SchematicManager.BP_SchematicManager_C', properties: {mPurchasedSchematics: {values: [{pathName: '/Game/Schematic_7-1.Schematic_7-1_C'}]}}},
    ]);
    const out = shapeProgression(raw, {source: 'save', book});
    assert.equal(out.hub.highestTier, 8);
    assert.deepEqual(out.hub.milestones.map((m) => [m.name, m.state]), [['Bauxite Refinement', 'Purchased'], ['Aeronautical Engineering', 'Available']]);
    assert.deepEqual(out.hub.milestones[1].rewards.map((r) => r.name), ['Drone']);
    // A milestone the save does not mention still shows its cost, with nothing handed in.
    assert.deepEqual(out.hub.milestones[1].cost.map((c) => [c.name, c.needed, c.paidOff, c.remaining]), [['Screw', 30, 0, 30]]);
    assert.deepEqual(out.spaceElevator.parts.map((p) => [p.name, p.delivered, p.needed]),
        [['Assembly Director System', 120, 500], ['Magnetic Field Generator', 0, 500], ['Thermal Propulsion Rocket', 0, 250], ['Nuclear Pasta', 0, 100]]);
    assert.deepEqual(out.alternateRecipes.map((a) => [a.name, a.unlocked, a.output]), [['Cast Screw', false, 'Screw']]);
});

test('a save lists the Space Elevator parts without the game\'s Docs file', () => {
    const phase = {value: {pathName: '/Game/GP_Project_Assembly_Phase_2.GP_Project_Assembly_Phase_2'}};
    const paid = (n, amount) => ({properties: {ItemClass: {value: {pathName: `/Game/Desc_SpaceElevatorPart_${n}.Desc_SpaceElevatorPart_${n}_C`}}, Amount: {value: amount}}});
    const raw = progressionFromSaveObjects([{typePath: '/Script/FactoryGame.FGGamePhaseManager',
        properties: {mCurrentGamePhase: phase, mTargetGamePhase: phase, mTargetGamePhasePaidOffCosts: {values: [paid(1, 200), paid(3, 100)]}}}]);
    assert.deepEqual(shapeProgression(raw, {source: 'save'}).spaceElevator.parts.map((p) => [p.name, p.delivered, p.needed]),
        [['Smart Plating', 200, 1000], ['Versatile Framework', 0, 1000], ['Automated Wiring', 100, 100]]);
});

test('the Docs file names the coupon and the hard drive only in costs, so the book adds them', () => {
    const book = new RecipeBook().loadDocs([{NativeClass: "FGItemDescriptor'", Classes: [{ClassName: 'Desc_Screw_C', mDisplayName: 'Screw', mStackSize: 'SS_SMALL'}]}]);
    assert.equal(book.itemName('Desc_ResourceSinkCoupon_C'), 'FICSIT Coupon');
    assert.equal(book.itemName('Desc_HardDrive_C'), 'Hard Drive');
    assert.equal(new RecipeBook().loadDocs([]).items.size, 0);
    assert.deepEqual([book.stackSize('Desc_ResourceSinkCoupon_C'), book.stackSize('Desc_HardDrive_C')], [500, 100]);
});

test('from the mod, alternates read like from a save and a tier the phase still locks stays closed', () => {
    const book = new RecipeBook().loadDocs([
        {NativeClass: "FGItemDescriptor'", Classes: [{ClassName: 'Desc_Screw_C', mDisplayName: 'Screw', mStackSize: 'SS_SMALL'}]},
        {NativeClass: "FGRecipe'", Classes: [{ClassName: 'Recipe_Alternate_Screw_C', mDisplayName: 'Alternate: Cast Screw', mManufactoringDuration: '24', mProduct: '((ItemClass="Desc_Screw.Desc_Screw_C",Amount=20))', mIngredients: ''}]},
    ]);
    const raw = {
        SpaceElevator: {CurrentPhase: {Number: 3}, TargetPhase: {Number: 4}, Completed: false, Parts: []},
        Hub: {HighestTier: 9, Milestones: [{ClassName: 'Schematic_8-1_C', Name: 'Nuclear Power', Tier: 8, State: 'Purchased'}]},
        AlternateRecipes: [
            {ClassName: 'Schematic_Alternate_Screw_C', Name: 'Alternate: Cast Screw', Tier: 3, Unlocked: true, Recipes: [{ClassName: 'Recipe_Alternate_Screw_C', Name: 'Alternate: Cast Screw'}]},
            {ClassName: 'Schematic_Alternate_InventorySlots1_C', Name: 'Inflated Pocket Dimension', Tier: 2, Unlocked: true, Recipes: []},
        ],
    };
    const out = shapeProgression(raw, {source: 'mod', recipeBook: book});
    assert.deepEqual(out.alternateRecipes.map((a) => [a.name, a.output, a.recipes[0].name]), [['Cast Screw', 'Screw', 'Cast Screw']]);
    assert.equal(out.hub.highestTier, 8);
});
