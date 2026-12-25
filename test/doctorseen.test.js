import {test} from 'node:test';
import assert from 'node:assert/strict';
import {doctorGone, followSeen, staleTicks} from '../web/src/doctorseen.js';

const doc = (shown, pendingKeys = [], paused = false) => ({paused, pendingKeys, diagnoses: shown.map(([key, since]) => ({key, since}))});

test('a diagnosis that still waits after a restart is not over', () => {
    assert.equal(doctorGone(doc([], ['a']), 'a'), false);
    assert.equal(doctorGone(doc([['a', 1]]), 'a'), false);
    assert.equal(doctorGone(doc([], ['b']), 'a'), true);
    assert.equal(doctorGone(doc([], [], true), 'a'), false); // paused
    assert.equal(doctorGone(undefined, 'a'), false); // a save has no doctor data
});

test('ticks made before a diagnosis came back do not count, the ones made since do', () => {
    let seen = followSeen(doc([['a', 100]]), {}, 200);
    assert.deepEqual(staleTicks(seen, {'fix:a:0': 150, 'fix:a:1': true}), []);
    seen = followSeen(doc([]), seen, 300);
    assert.deepEqual(seen, {});
    seen = followSeen(doc([['a', 1000]]), seen, 1100);
    assert.deepEqual(staleTicks(seen, {'fix:a:0': 400, 'fix:a:1': 1050, 'fix:b:0': 1, 'u-1': 1}), ['fix:a:0']);
});

test('a restart of the companion keeps the ticks, and so does the first use', () => {
    let seen = followSeen(doc([['a', 100]]), null, 200);
    assert.deepEqual(staleTicks(seen, {'fix:a:0': 50}), []);
    seen = followSeen(doc([], ['a']), seen, 500);
    seen = followSeen(doc([['a', 500]]), seen, 700);
    assert.deepEqual(staleTicks(seen, {'fix:a:0': 50}), []);
    assert.equal(followSeen(doc([['a', 500]]), seen, 800), seen); // nothing changed: the same object
});
