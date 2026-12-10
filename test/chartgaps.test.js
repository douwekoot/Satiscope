import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gapsOf, liveEnd} from '../web/src/chartgaps.js';

const M = 60e3;
test('gapsOf: a jump, the start and the end of the window each give a gap', () => {
    const t = [10 * M, 11 * M, 12 * M, 30 * M, 31 * M];
    assert.deepEqual(gapsOf(t, 0, 40 * M, 2.5 * M), [
        {a: 0, b: 10 * M}, {a: 12 * M, b: 30 * M}, {a: 31 * M, b: 40 * M},
    ]);
});
test('gapsOf: continuous data and an empty period have no gaps', () => {
    assert.deepEqual(gapsOf([M, 2 * M, 3 * M], 0, 4 * M, 2.5 * M), []);
    assert.deepEqual(gapsOf([], 0, 4 * M, 2.5 * M), []);
});
test('liveEnd: ends at the newest sample when it is recent, else keeps the window', () => {
    assert.equal(liveEnd([5 * M, 9 * M], 11 * M, 2.5 * M), 9 * M);
    assert.equal(liveEnd([5 * M, 9 * M], 20 * M, 2.5 * M), 20 * M);
    assert.equal(liveEnd([], 20 * M, 2.5 * M), 20 * M);
});
