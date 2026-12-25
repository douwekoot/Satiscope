// The saved history of the public demo site (pure, test/demosite.test.js): scripts/build-demo-site.js records it, the
// shim answers GET /api/history from it.
const DAY = 86400000;
const MINUTE = 60000;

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

/** The same bucketing as HistoryStore.query, over the recorded one-minute samples. `q`: the URLSearchParams asked with. */
export function querySeries(data, q, now = Date.now()) {
    const raw = data.series;
    const to = Number(q.get('to')) || Date.parse(q.get('to') ?? '') || now;
    const from = Number(q.get('from')) || Date.parse(q.get('from') ?? '') || to - DAY;
    const names = q.get('metrics')?.split(',') ?? Object.keys(raw.series);
    const step = Math.max(Math.round(Number(q.get('step')) || 0) || 60, Math.ceil((to - from) / 1000 / 2000));
    const size = step * 1000;
    const buckets = new Map();
    const end = raw.t[raw.t.length - 1];
    const add = (t, i) => {
        if (t < from || t > to) return;
        const k = Math.floor(t / size);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(i);
    };
    raw.t.forEach(add);
    // Time spent on the page since it loaded: the demo factory has not changed.
    for (let t = end + 60000; t <= Math.min(now, to); t += 60000) add(t, raw.t.length - 1);
    const t = [];
    const series = Object.fromEntries(names.map((n) => [n, []]));
    const net = raw.series.topItemNetPerMin;
    for (const [k, list] of buckets) {
        t.push(k * size);
        const top = list.filter((i) => net[i] !== null).reduce((a, i) => (a === null || Math.abs(net[i]) > Math.abs(net[a]) ? i : a), null);
        for (const n of names) {
            const col = raw.series[n] ?? [];
            if (data.metrics[n] === 'top') {
                series[n].push(top === null ? null : col[top]);
                continue;
            }
            const vals = list.map((i) => col[i]).filter((v) => v !== null && v !== undefined);
            series[n].push(!vals.length ? null : data.metrics[n] === 'max' ? Math.max(...vals) : Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100);
        }
    }
    return {from, to, stepSeconds: step, t, series};
}
