// The saved history of the public demo site (pure, test/demosite.test.js): scripts/build-demo-site.js records it, the
// shim answers GET /api/history from it.
const DAY = 86400000;
const MINUTE = 60000;

export {querySeries} from '../../src/series.js';

/**
 * Every sample from `oldest` to `to`, a minute apart. Asked for day by day: the API answers at most 2000 points, so one
 * question over several days comes back in wider steps, and the charts then show gaps that are not real.
 */
export async function recordSeries(query, oldest, to) {
    const out = {t: [], series: {}};
    for (let from = Math.floor(oldest / MINUTE) * MINUTE; from <= to; from += DAY) {
        const part = await query(from, Math.min(from + DAY - 1, to), MINUTE / 1000);
        out.t.push(...part.t);
        for (const [name, values] of Object.entries(part.series)) (out.series[name] ??= []).push(...values);
    }
    return out;
}
