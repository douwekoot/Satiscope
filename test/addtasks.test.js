// Add to Work from Resources and Plans (web/src/addtasks.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addTasks, isOpenTask} from '../web/src/addtasks.js';

const old = {key: 'res:a', text: '−5 Wire', phase: 'fix', project: 'p1'};

test('a ticked task counts as not added, and adding it again opens it with the new text', () => {
    assert.equal(isOpenTask([old], {}, 'res:a'), true);
    assert.equal(isOpenTask([old], {'res:a': 1}, 'res:a'), false);
    const r = addTasks([old], {'res:a': 1, other: 2}, [{key: 'res:a', text: '−9 Wire', phase: 'fix', project: 'none'}]);
    assert.deepEqual(r.tasks, [{...old, text: '−9 Wire'}]);
    assert.deepEqual(r.done, {other: 2});
});

test('an open task stays as it is and a new one is added once', () => {
    const b = {key: 'res:b', text: '−1 Screw'};
    const r = addTasks([old], {}, [{key: 'res:a', text: 'x'}, b, b]);
    assert.deepEqual(r.tasks, [old, b]);
    assert.deepEqual(r.done, {});
});
