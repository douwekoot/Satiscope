import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {cleanPlans, parseSft, comparePlans, itemFromClass} from '../src/sftplan.js';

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

// The current tools' export (format "1"), laid out as their SftContainer and PlanDataSerializer write it.
const node = (name, data, subplans = []) => ({id: name, name, data: JSON.stringify(data), subplans});
const file1 = (roots) => `# Satisfactory Tools plans export\n# Game version: 1.1\n# Contains:\n#   Plan: x\n\n1${deflateSync(JSON.stringify({type: 'sftools-plans', exportedAt: '2026-12-24T00:00:00.000Z', version: {id: 'v', name: '1.1', slug: '1.1', custom: false}, roots})).toString('base64')}\n`;

test('sft: reads plans and folders from a current export', () => {
    const plates = node('Plates', {
        settings: {calculationMode: 'automatic', enabledRecipes: ['Recipe_IronPlate_C', 'Recipe_Alternate_X_C']},
        requests: [
            {itemClassName: 'Desc_IronPlate_C', ratePerMinute: 120},
            {itemClassName: 'Desc_Cement_C', ratePerMinute: 10, mode: 'maximise'},
            {itemClassName: 'Desc_Wire_C', ratePerMinute: 10, mode: 'maximise'},
            {itemClassName: '__power_target', ratePerMinute: 500, powerUnit: 'MW'},
        ],
        inputs: [{itemClassName: 'Desc_OreIron_C', amount: 60, weight: 1}, {itemClassName: 'Desc_Water_C', amount: 5, weight: 1, infinite: true}],
        metadata: {graphDirty: false, achievedMaximums: {Desc_Wire_C: 45}},
    }, [node('Sub', {requests: [{itemClassName: 'Desc_Screw_C', ratePerMinute: 1}]})]);
    const folder = {id: 'f', name: 'F', data: '{}', plans: [node('', {requests: []})], children: []};
    const plans = parseSft(file1([{type: 'plan', node: plates}, {type: 'folder', node: folder}]));
    assert.deepEqual(plans.map((p) => p.name), ['Plates', 'Plan 2']);
    assert.deepEqual(plans[0].targets, [{item: 'Desc_IronPlate_C', perMin: 120}, {item: 'Desc_Wire_C', perMin: 45}]);
    assert.equal(plans[0].otherTargets, 2);
    assert.deepEqual(plans[0].inputs, [{item: 'Desc_OreIron_C', perMin: 60}]);
    assert.deepEqual(plans[0].alternates, ['Recipe_Alternate_X_C']);
    assert.throws(() => parseSft(file1([])), /no production/);
});

test('sft: rejects other text', () => {
    assert.throws(() => parseSft(''), /empty/);
    assert.throws(() => parseSft('hello'), /not a Satisfactory/);
    assert.throws(() => parseSft('2AAAA'), /Unknown export version "2"/);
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

test('sft: plans read once can be sent back without the file', () => {
    const plans = parseSft(file([tab('Plates', [{item: 'Desc_IronPlate_C', type: 'perMinute', amount: 120}, {item: 'Desc_Cement_C', type: 'max', amount: 0}], [{item: 'Desc_OreIron_C', amount: 60}])]));
    assert.deepEqual(cleanPlans(JSON.parse(JSON.stringify(plans))), plans);
    assert.throws(() => cleanPlans('x'), /not a Satisfactory/);
    assert.deepEqual(cleanPlans([null, {name: 'A', targets: [{item: 'X', perMin: 'no'}, null, {item: 'Y', perMin: 2}], inputs: 3}]),
        [{name: 'A', targets: [{item: 'Y', perMin: 2}], otherTargets: 0, inputs: [], alternates: []}]);
});
