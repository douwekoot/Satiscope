import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gapsOf, liveEnd, timeTicks} from '../web/src/chartgaps.js';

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

test('timeTicks: day ticks stay on local midnight across a clock change', (t) => {
    const tz = process.env.TZ;
    process.env.TZ = 'Europe/Amsterdam';
    t.after(() => {
        if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    });
    const DAY = 24 * 60 * M;
    const at = (list) => list.map((x) => { const d = new Date(x); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}`; });
    const to = new Date(2026, 3, 1, 12).getTime();
    assert.deepEqual(at(timeTicks(to - 5 * DAY, to, DAY)), ['3/28 0', '3/29 0', '3/30 0', '3/31 0', '4/1 0']);
    const autumn = new Date(2026, 9, 27, 12).getTime();
    assert.deepEqual(at(timeTicks(autumn - 3 * DAY, autumn, DAY)), ['10/25 0', '10/26 0', '10/27 0']);
    // two days per tick: the window moving on by a day keeps the ticks that stay in it
    const a = timeTicks(to - 10 * DAY, to, 2 * DAY);
    assert.deepEqual(timeTicks(to - 9 * DAY, to + DAY, 2 * DAY).filter((x) => x <= to), a.filter((x) => x >= to - 9 * DAY));
    assert.deepEqual(at(timeTicks(new Date(2026, 5, 1, 1).getTime(), new Date(2026, 5, 1, 13).getTime(), 4 * 60 * M)), ['6/1 4', '6/1 8', '6/1 12']);
});
