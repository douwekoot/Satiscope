import {test} from 'node:test';
import assert from 'node:assert/strict';
import {revertChanges} from '../web/src/undomerge.js';

test('undo of a delete keeps tasks a friend added meanwhile', () => {
    const before = [{key: 'a', text: 'A'}, {key: 'b', text: 'B'}];
    const after = [{key: 'b', text: 'B'}];
    const now = [{key: 'b', text: 'B'}, {key: 'c', text: 'C'}];
    const out = revertChanges(before, after, now);
    assert.deepEqual(out.map((x) => x.key).sort(), ['a', 'b', 'c']);
});

test('undo of a rename leaves other edits', () => {
    const before = [{key: 'a', text: 'A'}, {key: 'b', text: 'B'}];
    const after = [{key: 'a', text: 'A2'}, {key: 'b', text: 'B'}];
    const now = [{key: 'a', text: 'A2'}, {key: 'b', text: 'B!'}];
    assert.deepEqual(revertChanges(before, after, now), [{key: 'a', text: 'A'}, {key: 'b', text: 'B!'}]);
});

test('undo of an added task removes only that task', () => {
    const before = [{key: 'a'}];
    const after = [{key: 'a'}, {key: 'n'}];
    assert.deepEqual(revertChanges(before, after, [{key: 'a'}, {key: 'n'}, {key: 'f'}]), [{key: 'a'}, {key: 'f'}]);
});

test('maps revert only the changed keys', () => {
    const out = revertChanges({x: {phase: 1}}, {x: {phase: 2}}, {x: {phase: 2}, y: {phase: 3}});
    assert.deepEqual(out, {x: {phase: 1}, y: {phase: 3}});
});

test('a single value comes back only if unchanged since', () => {
    assert.equal(revertChanges('all', 'p1', 'p1'), 'all');
    assert.equal(revertChanges('all', 'p1', 'p2'), 'p2');
});
