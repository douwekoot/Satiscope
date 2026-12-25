// Resources page wording (web/src/resourcetext.js): short lines, no sentences.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {needLine, planTaskKey, shortLine, taskText} from '../web/src/resourcetext.js';

test('shortLine is the size and the action', () => {
    assert.equal(shortLine({name: 'Iron Plate', raw: false, netMax: -42}), '−42/min Iron Plate, build more lines');
    assert.equal(shortLine({name: 'Iron Ore', raw: true, netMax: -243}), '−243/min Iron Ore, add miners');
    assert.equal(shortLine({name: 'Screw', raw: false, netMax: -55}, {name: 'Outpost'}),
        '−55/min Screw, build more lines or take from Outpost');
});

test('needLine names the missing amount or rate', () => {
    assert.equal(needLine({name: 'Iron Plate', kind: 'amount', short: 600, raw: false, sources: []}),
        '−600 Iron Plate, build or bring more');
    assert.equal(needLine({name: 'Iron Plate', kind: 'rate', short: 12.5, raw: false, sources: [{name: 'Iron outpost'}]}),
        '−12.5/min Iron Plate, take from Iron outpost');
});

test('taskText adds where in brackets', () => {
    assert.equal(taskText('−42/min Iron Plate, build more lines', 'Main factory'), '−42/min Iron Plate, build more lines (Main factory)');
    assert.equal(taskText('x', ''), 'x');
});

test('planTaskKey: plans with one name have their own tasks, a unique name keeps its key', () => {
    const plans = [{file: 'a.sft', name: 'Plan 1'}, {file: 'b.sft', name: 'Plan 1'}, {file: 'b.sft', name: 'Plan 1'}, {file: 'b.sft', name: 'Steel'}];
    assert.equal(new Set(plans.map((p) => planTaskKey(p, 'Desc_IronPlate_C', plans))).size, 4);
    assert.equal(planTaskKey(plans[3], 'Desc_IronPlate_C', plans), 'plan:Steel:Desc_IronPlate_C');
});
