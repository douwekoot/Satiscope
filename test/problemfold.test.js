// Ranking and folding of the problem lists (web/src/problemfold.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FOLD_SHOW, famOfDiagnosis, famOfIssue, foldRows, lossSize, rankProblems} from '../web/src/problemfold.js';

const belt = (n) => ({key: `b${n}`, sev: 'orange', size: n, doc: {kind: 'limit', title: 'Belt limit'}});

test('lossSize reads the number after the minus sign', () => {
    assert.equal(lossSize('−225 /min Rifle Ammo'), 225);
    assert.equal(lossSize('-12.5 MW Capacity'), 12.5);
    assert.equal(lossSize('1,200 /min not used'), 0);
    assert.equal(lossSize(undefined), 0);
});

test('rankProblems: no power and derailed first, then stopped, then by size; ties keep their order', () => {
    const rows = [
        {key: 'a', sev: 'orange', size: 5},
        {key: 'b', sev: 'hatch'},
        {key: 'c', sev: 'orange', size: 50},
        {key: 'd', sev: 'red'},
        {key: 'e', sev: 'derailed'},
        {key: 'f', sev: 'orange', size: 5},
    ];
    assert.deepEqual(rankProblems(rows).map((r) => r.key), ['d', 'e', 'b', 'c', 'a', 'f']);
});

test('families: belt and pipe limits, deliveries, starved lines and short items; the rest stand alone', () => {
    assert.equal(famOfDiagnosis({kind: 'limit', title: 'Belt limit'}).id, 'limit-belt');
    assert.equal(famOfDiagnosis({kind: 'limit', title: 'Pipe limit'}).id, 'limit-pipe');
    assert.equal(famOfDiagnosis({kind: 'delivery'}).id, 'delivery');
    assert.equal(famOfDiagnosis({kind: 'fuel'}), null);
    assert.equal(famOfIssue({item: {}}).id, 'short');
    assert.deepEqual(famOfIssue({plugin: {id: 'x', name: 'X plug'}}), {id: 'plugin-x', label: 'from X plug'});
    assert.equal(famOfIssue({key: 'np-1'}), null);
});

test('foldRows keeps the biggest few of a family and folds the rest into one row', () => {
    const rows = [{key: 'np', sev: 'red'}, ...[9, 8, 7, 6, 5, 4].map(belt)];
    const out = foldRows(rows, famOfIssue);
    assert.deepEqual(out.map((r) => r.key), ['np', 'b9', 'b8', 'b7', 'fold:limit-belt']);
    const fold = out.at(-1);
    assert.equal(fold.n, 6 - FOLD_SHOW);
    assert.equal(fold.label, 'belt limits');
});

test('a family at or under the limit is not folded', () => {
    const rows = [9, 8, 7].map(belt);
    assert.deepEqual(foldRows(rows, famOfIssue).map((r) => r.key), ['b9', 'b8', 'b7']);
});

test('an opened family shows every row and ends in a Show fewer row; the picked row opens its family', () => {
    const rows = [9, 8, 7, 6, 5].map(belt);
    const opened = foldRows(rows, famOfIssue, new Set(['limit-belt']));
    assert.deepEqual(opened.map((r) => r.key), ['b9', 'b8', 'b7', 'b6', 'b5', 'fold:limit-belt']);
    assert.equal(opened.at(-1).isOpen, true);
    const picked = foldRows(rows, famOfIssue, new Set(), 'b5');
    assert.equal(picked.filter((r) => !r.fold).length, 5);
});

test('two families fold independently and a lone problem stays where it was', () => {
    const delivery = (n) => ({key: `d${n}`, sev: 'orange', doc: {kind: 'delivery'}});
    const rows = [...[5, 4, 3, 2].map(belt), {key: 'fuse', sev: 'red'}, ...[4, 3, 2, 1].map(delivery)];
    const keys = foldRows(rows, famOfIssue).map((r) => r.key);
    assert.deepEqual(keys, ['b5', 'b4', 'b3', 'fold:limit-belt', 'fuse', 'd4', 'd3', 'd2', 'fold:delivery']);
});
