// Rebuild page logic (web/src/rebuild.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {asBuiltPlan, balanceOf, exportOf, fixFor, layoutOf, linesAsBuilt, machineCount, powerOf} from '../web/src/rebuild.js';
import {balance} from '../src/model.js';
import {RecipeBook} from '../src/recipes.js';

const machine = (name, recipe, speed, inp, out, maxMw = 4) => ({name, recipe, speed, maxMw, x: 0, y: 0, rates: {in: inp, out}});
const smelters = Array.from({length: 4}, () => machine('Smelter', 'Iron Ingot', 100, [['Iron Ore', 30]], [['Iron Ingot', 30]]));
const rods = Array.from({length: 4}, () => machine('Constructor', 'Iron Rod', 50, [['Iron Ingot', 7.5]], [['Iron Rod', 7.5]], 4 * Math.pow(0.5, Math.log2(2.5))));
const screws = [machine('Constructor', 'Screw', 100, [['Iron Rod', 10]], [['Screw', 40]])];

test('as built: one line per building and recipe, rates back at 100%', () => {
    const lines = linesAsBuilt([...rods, ...smelters, ...screws]);
    assert.deepEqual(lines.map((l) => [l.recipe, l.count, l.clock, l.floor]), [['Iron Ingot', 4, 100, 1], ['Iron Rod', 4, 50, 2], ['Screw', 1, 100, 2]]);
    const rod = lines[1];
    assert.deepEqual(rod.out, [['Iron Rod', 15]]);
    assert.ok(Math.abs(rod.mw - 4) < 1e-9);
    assert.equal(machineCount(lines), 9);
    assert.ok(Math.abs(powerOf(lines) - (20 + 4 * 4 * Math.pow(0.5, Math.log2(2.5)))) < 1e-9);
});

test('balance flags what is short, not what comes in, and says what to add', () => {
    const built = linesAsBuilt([...smelters, ...rods, ...screws]);
    const lines = built.map((l) => (l.recipe === 'Screw' ? {...l, count: 4} : l));
    const rows = balanceOf(lines, built);
    const by = Object.fromEntries(rows.map((r) => [r.item, r]));
    assert.equal(rows[0].item, 'Iron Ore');
    assert.equal(by['Iron Ore'].comesIn, true);
    assert.equal(by['Iron Ore'].short, false);
    assert.equal(by['Iron Rod'].net, -10);
    assert.equal(by['Iron Rod'].short, true);
    assert.equal(by['Iron Ingot'].wanted, 90);
    const fix = fixFor(lines, rows);
    assert.equal(fix.line.recipe, 'Iron Rod');
    assert.equal(fix.extra, 2);
    // Removing a line that made something leaves it short, not "coming in".
    const gone = balanceOf(built.filter((l) => l.recipe !== 'Iron Rod'), built);
    assert.equal(gone.find((r) => r.item === 'Iron Rod').short, true);
});

test('layout keeps machines apart and wraps long lines', () => {
    const lines = linesAsBuilt(Array.from({length: 30}, () => smelters[0])).concat(linesAsBuilt(screws).map((l) => ({...l, floor: 1})));
    const {floors, w, d} = layoutOf(lines);
    const boxes = floors[0].rows.flatMap((r) => r.machines.map((m) => ({...m, w: r.w, d: r.d})));
    assert.equal(boxes.length, 31);
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.d <= b.y || b.y + b.d <= a.y);
    assert.ok(w <= 96 && d > 30);
});

test('as built plan starts at its own corner', () => {
    const plan = asBuiltPlan([{...screws[0], x: 1000, y: 2000}, {...screws[0], x: 3000, y: 2000}]);
    assert.deepEqual([plan.boxes[0].x, plan.boxes[0].y, plan.w, plan.d], [0, 0, 28, 10]);
});

test('the export passes the rebuild file check', () => {
    const built = linesAsBuilt([...smelters, ...rods, ...screws]);
    assert.deepEqual(balance(exportOf('A', built, built)).errors, []);
});

test('the recipe list names the building, and leaves hand recipes out', () => {
    const book = new RecipeBook().loadDocs([
        {NativeClass: "Class'/Script/FactoryGame.FGItemDescriptor'", Classes: [{ClassName: 'Desc_IronIngot_C', mDisplayName: 'Iron Ingot', mStackSize: 'SS_MEDIUM', mForm: 'RF_SOLID'}]},
        {NativeClass: "Class'/Script/FactoryGame.FGBuildableManufacturer'", Classes: [{ClassName: 'Build_SmelterMk1_C', mDisplayName: 'Smelter', mPowerConsumption: '4'}]},
        {NativeClass: "Class'/Script/FactoryGame.FGRecipe'", Classes: [
            {ClassName: 'Recipe_IngotIron_C', mDisplayName: 'Iron Ingot', mManufactoringDuration: '2', mProduct: '((ItemClass="/Game/X/Desc_IronIngot.Desc_IronIngot_C",Amount=1))', mIngredients: '',
                mProducedIn: '("/Game/FactoryGame/Buildable/Factory/SmelterMk1/Build_SmelterMk1.Build_SmelterMk1_C","/Game/FactoryGame/Buildable/-Shared/WorkBench/BP_WorkBenchComponent.BP_WorkBenchComponent_C")'},
            {ClassName: 'Recipe_Hand_C', mDisplayName: 'By hand', mManufactoringDuration: '2', mProduct: '', mIngredients: '', mProducedIn: '("/Game/X/BP_WorkshopComponent.BP_WorkshopComponent_C")'},
        ]},
    ]);
    assert.deepEqual(book.machineRecipes(), [{recipe: 'Iron Ingot', building: 'Smelter', mw: 4, in: [], out: [['Iron Ingot', 30]]}]);
});

test('water piped into a loop that also makes some is not short, and gets no endless fix', () => {
    const solution = Array.from({length: 4}, () => machine('Refinery', 'Alumina Solution', 100, [['Bauxite', 120], ['Water', 180]], [['Alumina Solution', 120], ['Silica', 50]], 30));
    const scrap = Array.from({length: 2}, () => machine('Refinery', 'Aluminum Scrap', 100, [['Alumina Solution', 240], ['Coal', 120]], [['Aluminum Scrap', 360], ['Water', 120]], 30));
    const built = linesAsBuilt([...solution, ...scrap]);
    const rows = balanceOf(built, built);
    assert.deepEqual(rows.filter((r) => r.short), []);
    assert.equal(rows.find((r) => r.item === 'Water').arrives, 480);
    assert.deepEqual(balance(exportOf('Alu', built, built)).errors, []);
    // Twice the solution needs more water than comes in now; more scrap would not solve that.
    const more = built.map((l) => (l.recipe === 'Alumina Solution' ? {...l, count: 8} : l));
    const water = balanceOf(more, built).find((r) => r.item === 'Water');
    assert.deepEqual([water.short, water.missing], [true, 720]);
    assert.equal(fixFor(more, [water]), null);
});
