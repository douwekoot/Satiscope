import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {parseSft, comparePlans, itemFromClass} from '../src/sftplan.js';

const tab = (name, production, input = []) => ({
    metadata: {name, icon: null, schemaVersion: 1, gameVersion: '0'},
    request: {production, input, allowedAlternateRecipes: ['Recipe_Alternate_X_C'], blockedRecipes: [], sinkableResources: [], resourceMax: {}, resourceWeight: {}, blockedResources: []},
});
const file = (tabs) => `# Satisfactory Tools export (version 1)\n\n# - x\n\n0${deflateSync(JSON.stringify({type: 'tabs', tabs})).toString('base64')}\n\n# Exported on now\n`;

test('sft: reads plans from an export file', () => {
    const plans = parseSft(file([tab('Plates', [{item: 'Desc_IronPlate_C', type: 'perMinute', amount: 120, ratio: 100}, {item: 'Desc_Cement_C', type: 'max', amount: 0, ratio: 100}], [{item: 'Desc_OreIron_C', amount: 60}])]));
    assert.equal(plans.length, 1);
    assert.equal(plans[0].name, 'Plates');
    assert.deepEqual(plans[0].targets, [{item: 'Desc_IronPlate_C', perMin: 120}]);
    assert.equal(plans[0].otherTargets, 1);
    assert.equal(plans[0].inputs[0].perMin, 60);
});

test('sft: rejects other text', () => {
    assert.throws(() => parseSft(''), /empty/);
    assert.throws(() => parseSft('hello'), /version|not a Satisfactory/);
    assert.throws(() => parseSft('0AAAA'), /not a Satisfactory/);
    assert.throws(() => parseSft(`0${deflateSync('{"type":"x"}').toString('base64')}`), /no production/);
});

test('sft: compares targets with the world', () => {
    const plans = parseSft(file([tab('P', [{item: 'Desc_IronPlate_C', type: 'perMinute', amount: 100}, {item: 'Desc_Cement_C', type: 'perMinute', amount: 30}, {item: 'Desc_Wire_C', type: 'perMinute', amount: 10}])]));
    const items = [{name: 'Iron Plate', made: 80, net: 60}, {name: 'Concrete', made: 40, net: 40}];
    const book = {itemName: (c) => ({Desc_IronPlate_C: 'Iron Plate', Desc_Cement_C: 'Concrete'}[c] ?? null)};
    const [r] = comparePlans(plans, items, book);
    assert.deepEqual(r.targets.map((t) => [t.name, t.state, t.gap]), [['Iron Plate', 'short', 40], ['Concrete', 'met', 0], ['Wire', 'missing', 10]]);
    assert.equal(r.met, 1);
});

test('sft: item name from class', () => {
    assert.equal(itemFromClass('Desc_IronPlateReinforced_C'), 'Iron Plate Reinforced');
});
