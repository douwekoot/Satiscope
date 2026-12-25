// The saved history of the public demo site: recorded by scripts/build-demo-site.js, answered by web/demo/shim.js.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HistoryStore, METRICS} from '../src/history.js';
import {seedDemoHistory} from '../src/demo.js';
import {recordSeries, querySeries} from '../web/demo/series.js';
import {gapsOf} from '../web/src/chartgaps.js';

const M = 60e3;
const H = 60 * M;
const NOW = 1790000000000;
const ask = (series, from, to, step, now = to) =>
    querySeries({series, metrics: METRICS}, new URLSearchParams({from, to, step, metrics: 'powerUsedMW,topItem'}), now);
// The rule of the app's charts (gapOf in web/src/history.jsx): a jump of more than two and a half steps is a gap.
const gaps = (r) => gapsOf(r.t, r.from, r.to, r.stepSeconds * 2500);

test('the demo site keeps a sample a minute over several days, so a short range has no made-up gaps', async () => {
    const store = new HistoryStore({sampleSeconds: 60, now: () => NOW});
    try {
        seedDemoHistory(store, {days: 3, now: NOW});
        const series = await recordSeries(async (from, to, stepSeconds) => store.query({from, to, stepSeconds}), NOW - 3 * 24 * H, NOW);
        const jumps = series.t.slice(1).map((t, i) => t - series.t[i]);
        assert.deepEqual([Math.min(...jumps), Math.max(...jumps)], [M, M]);
        assert.ok(Object.values(series.series).every((v) => v.length === series.t.length));
        for (const back of [5 * M, 10 * M, 30 * M, 10 * H, 3 * 24 * H]) assert.deepEqual(gaps(ask(series, NOW - back, NOW, 60)), [], `${back / M} min`);
        // The page moves the recorded times to now, so they no longer stand on whole minutes.
        const moved = {...series, t: series.t.map((t) => t + 41234)};
        assert.deepEqual(gaps(ask(moved, NOW + 41234 - 30 * M, NOW + 41234, 60)), []);
        const real = store.query({from: NOW - 30 * M, to: NOW, stepSeconds: 60, metrics: ['powerUsedMW', 'topItem']});
        assert.deepEqual(ask(series, NOW - 30 * M, NOW, 60), real);
    } finally {
        store.close();
    }
});

test('time without samples still shows as a gap on the demo site', async () => {
    const store = new HistoryStore({sampleSeconds: 60, now: () => NOW});
    try {
        seedDemoHistory(store, {days: 1, earlierDays: 2, now: NOW});
        store.db.prepare('DELETE FROM samples WHERE t > ? AND t < ?').run(NOW - 20 * M, NOW - 10 * M);
        const series = await recordSeries(async (from, to, stepSeconds) => store.query({from, to, stepSeconds}), NOW - 3 * 24 * H, NOW);
        const [gap, ...more] = gaps(ask(series, NOW - 30 * M, NOW, 60));
        assert.deepEqual(more, []);
        assert.ok(gap.b - gap.a >= 9 * M && gap.b - gap.a <= 12 * M);
        assert.ok(gaps(ask(series, NOW - 3 * 24 * H, NOW, 432)).some((g) => g.b - g.a > 12 * H), 'the time between two sessions');
    } finally {
        store.close();
    }
});
