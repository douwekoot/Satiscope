// Transport > Analytics: figures from the recorded train station visits (GET /api/history/trains). Times in seconds.
const DAYS = 7; // points of the small graphs

const sum = (l) => l.reduce((a, b) => a + b, 0);
const mean = (l) => (l.length ? sum(l) / l.length : null);
const median = (l) => {
    if (!l.length) return null;
    const s = [...l].sort((a, b) => a - b);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const groupBy = (list, key) => {
    const m = new Map();
    for (const x of list) (m.get(key(x)) ?? m.set(key(x), []).get(key(x))).push(x);
    return m;
};
const total = (v) => v.travel + v.wait + v.load;

// A round trip: the usual time of each stop's leg, added up. Null until every stop of the route was visited.
function roundOf(route, visits) {
    const by = groupBy(visits, (v) => v.stop);
    const legs = route.map((stop) => mean((by.get(stop) ?? []).map(total)));
    return legs.length && legs.every((x) => x != null) ? sum(legs) : null;
}

// The value per slice of the period, for a small graph; slices without visits are left out.
function series(visits, from, to, f) {
    const size = (to - from) / DAYS;
    const by = groupBy(visits, (v) => Math.min(DAYS - 1, Math.floor((v.t - from) / size)));
    return [...by.keys()].sort((a, b) => a - b).map((k) => f(by.get(k))).filter((v) => v != null);
}

const routeName = (route) => (route.length > 2 ? `${route[0]} → ${route[1]} and ${route.length - 2} more` : route.join(' → '));

/** visits: all from `from - (to - from)` on, so the period before can be compared. */
export function trainStats(visits, from, to) {
    const now = visits.filter((v) => v.t >= from && v.t <= to);
    const before = visits.filter((v) => v.t < from && v.t >= from - (to - from));
    const oldRoutes = groupBy(before, (v) => v.route);
    const routes = [...groupBy(now, (v) => v.route)].map(([key, list]) => {
        const route = key.split('\n');
        const round = roundOf(route, list);
        const prev = roundOf(route, oldRoutes.get(key) ?? []);
        return {
            key, name: routeName(route), trains: new Set(list.map((v) => v.train)).size, round,
            change: round != null && prev != null ? round - prev : null,
            waiting: sum(list.map((v) => v.wait)) / (sum(list.map(total)) || 1),
            trend: series(list, from, to, (l) => roundOf(route, l)),
        };
    }).sort((a, b) => b.waiting - a.waiting);
    const oldStops = groupBy(before, (v) => v.stop);
    const stops = [...groupBy(now, (v) => v.stop)].map(([stop, list]) => {
        const wait = mean(list.map((v) => v.wait));
        const prev = mean((oldStops.get(stop) ?? []).map((v) => v.wait));
        return {
            stop, wait, prev, change: prev == null ? null : wait - prev, trains: new Set(list.map((v) => v.train)).size,
            trend: series(list, from, to, (l) => mean(l.map((v) => v.wait))),
        };
    }).sort((a, b) => b.wait - a.wait);
    const trains = [...groupBy(now, (v) => v.train)].map(([id, list]) => {
        const all = sum(list.map(total)) || 1;
        return {id, name: list.at(-1).name, travel: sum(list.map((v) => v.travel)) / all, load: sum(list.map((v) => v.load)) / all, wait: sum(list.map((v) => v.wait)) / all};
    }).sort((a, b) => b.wait - a.wait);
    const share = (l) => (l.length ? sum(l.map((v) => v.wait)) / (sum(l.map(total)) || 1) : null);
    // One stop is named only when trains wait there for a minute or more and clearly longer than elsewhere.
    const [worst, ...rest] = stops;
    const usual = median(rest.map((s) => s.wait));
    const slow = worst && worst.wait >= 60 && (usual == null || worst.wait >= usual * 1.5) ? worst : null;
    return {
        trips: now.length, routes, stops, trains, slow,
        round: median(routes.map((r) => r.round).filter((v) => v != null)),
        waiting: share(now), waitingBefore: share(before),
    };
}

/** 130 -> "2:10". */
export const clock = (s) => (s == null ? '–' : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);
/** A change in time, signed. */
export const change = (s) => (s == null ? '–' : Math.round(s) === 0 ? '0:00' : `${s > 0 ? '+' : '−'}${clock(Math.abs(s))}`);
