// Rule-based power forecast: plain least-squares trends over the saved history plus the live Summary. No models,
// no guessing beyond a straight line over the last `windowMin` minutes. Pure: forecastOf() touches nothing.
export const FORECAST_DEFAULTS = {windowMin: 60, watchMinutes: 240, warnMinutes: 60};
const MIN_SAMPLES = 5;
const MIN_SPAN_MIN = 10; // a trend needs this much unbroken history
const MAX_GAP_MIN = 5; // a longer gap between samples (paused, offline, restart) breaks the history
const FLAT_MW_PER_H = 0.05; // slopes below this count as flat
const BATTERY_IDLE_MW = 0.1;

const r1 = (n) => Math.round(n * 10) / 10;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** Validates a `forecast` settings change (known keys only, whole numbers in range). Throws with a short message. */
export function cleanForecastSettings(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected an object');
    const out = {};
    const whole = (k, lo, hi) => {
        if (!(k in input)) return;
        const v = input[k];
        if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new Error(`${k} must be a whole number from ${lo} to ${hi}`);
        out[k] = v;
    };
    whole('windowMin', 10, 1440);
    whole('watchMinutes', 1, 10080);
    whole('warnMinutes', 1, 10080);
    const merged = {...FORECAST_DEFAULTS, ...out};
    if (('watchMinutes' in out || 'warnMinutes' in out) && merged.warnMinutes > merged.watchMinutes) throw new Error('warnMinutes must not be larger than watchMinutes');
    return out;
}

/** Least-squares slope of y over t (ms), in y-units per hour. Null with fewer than 2 points or no spread in t. */
export function slopePerHour(t, y) {
    const pts = [];
    for (let i = 0; i < t.length; i++) if (finite(t[i]) && finite(y[i])) pts.push([t[i] / 3600000, y[i]]);
    if (pts.length < 2) return null;
    const n = pts.length;
    const mx = pts.reduce((a, p) => a + p[0], 0) / n;
    const my = pts.reduce((a, p) => a + p[1], 0) / n;
    let sxx = 0;
    let sxy = 0;
    for (const [x, v] of pts) {
        sxx += (x - mx) ** 2;
        sxy += (x - mx) * (v - my);
    }
    return sxx > 0 ? sxy / sxx : null;
}

function batteryOf(summary, series, t) {
    const circuits = (summary?.power?.circuits || []).filter((c) => c.batteryCapacity > 0);
    const lastPct = [...(series.batteryPct || [])].reverse().find(finite);
    if (!circuits.length && lastPct === undefined) return {
        state: 'none',
        pct: null,
        netMW: 0,
        minutesLeft: null,
        minutesToFull: null
    };
    let pct;
    let capacityMWh = 0;
    let netMW = null;
    if (circuits.length) {
        capacityMWh = circuits.reduce((a, c) => a + c.batteryCapacity, 0);
        pct = circuits.reduce((a, c) => a + c.batteryPct * c.batteryCapacity, 0) / capacityMWh;
        netMW = circuits.reduce((a, c) => a + c.batteryInputMW - c.batteryOutputMW, 0); // + charging, - draining
    } else {
        pct = lastPct;
    }
    let state = 'idle';
    let minutesLeft = null;
    let minutesToFull = null;
    if (netMW !== null) {
        if (netMW < -BATTERY_IDLE_MW) state = 'draining';
        else if (netMW > BATTERY_IDLE_MW) state = 'charging';
        const energy = (capacityMWh * pct) / 100; // MWh stored
        if (state === 'draining') minutesLeft = Math.round((energy / -netMW) * 60);
        if (state === 'charging') minutesToFull = Math.round(((capacityMWh - energy) / netMW) * 60);
    } else {
        // No live flow: use the slope of the saved percentage instead (percent per minute).
        const s = slopePerHour(t, series.batteryPct || []);
        const pctPerMin = s === null ? 0 : s / 60;
        if (pctPerMin < -0.01) {
            state = 'draining';
            minutesLeft = Math.round(pct / -pctPerMin);
        } else if (pctPerMin > 0.01) {
            state = 'charging';
            minutesToFull = Math.round((100 - pct) / pctPerMin);
        }
    }
    return {state, pct: r1(pct), netMW: r1(netMW ?? 0), minutesLeft, minutesToFull};
}

/** Samples of the unbroken stretch that ends at the newest one: walks back until a gap longer than MAX_GAP_MIN. */
export function unbrokenRun(t, ys) {
    const idx = [];
    for (let i = 0; i < t.length; i++) if (finite(t[i]) && finite(ys[i])) idx.push(i);
    let from = idx.length ? idx.length - 1 : 0;
    while (from > 0 && t[idx[from]] - t[idx[from - 1]] <= MAX_GAP_MIN * 60000) from--;
    const run = idx.slice(from);
    return {t: run.map((i) => t[i]), y: run.map((i) => ys[i])};
}

const clock = (min) => (min >= 120 ? `${r1(min / 60)} h` : `${Math.round(min)} min`);

/**
 * `data` is HistoryStore.query() output ({ t, series }) for the window ending now; `summary` the current Summary
 * (analysis.analyze) or null; `opts` the forecast settings; `now` ms since epoch.
 */
export function forecastOf({data, summary = null, opts = {}, now = Date.now()} = {}) {
    const o = {...FORECAST_DEFAULTS, ...opts};
    const t = data?.t || [];
    const series = data?.series || {};
    const used = series.powerUsedMW || [];
    const cap = series.powerCapacityMW || [];
    const notes = [];
    const lastOf = (a) => [...a].reverse().find(finite);
    const hasLive = !!summary?.power?.circuits?.length;
    const usedMW = hasLive ? summary.power.consumedMW : lastOf(used) ?? null;
    const capacityMW = hasLive ? summary.power.capacityMW : lastOf(cap) ?? null;
    const headroomMW = usedMW !== null && capacityMW !== null ? capacityMW - usedMW : null;
    const run = unbrokenRun(t, used);
    const samples = run.t.length;
    const spanMin = samples > 1 ? (run.t[samples - 1] - run.t[0]) / 60000 : 0;

    const power = {
        usedMW: usedMW === null ? null : r1(usedMW),
        capacityMW: capacityMW === null ? null : r1(capacityMW),
        headroomMW: headroomMW === null ? null : r1(headroomMW),
        trendMWPerHour: null,
        capacityTrendMWPerHour: null,
        minutesToLimit: null,
        level: 'ok',
        windowMin: o.windowMin,
        samples,
    };

    if (samples < MIN_SAMPLES || spanMin < MIN_SPAN_MIN) {
        notes.push('Not enough history yet');
    } else {
        const trend = slopePerHour(run.t, run.y);
        const from = run.t[0];
        const capIn = t.map((x, i) => i).filter((i) => t[i] >= from);
        const capTrend = slopePerHour(capIn.map((i) => t[i]), capIn.map((i) => cap[i])) ?? 0;
        power.trendMWPerHour = r1(trend);
        power.capacityTrendMWPerHour = r1(capTrend);
        const net = trend - capTrend; // how fast the headroom shrinks
        if (headroomMW !== null && headroomMW > 0 && net > FLAT_MW_PER_H) power.minutesToLimit = Math.round((headroomMW / net) * 60);
        if (trend > FLAT_MW_PER_H) notes.push(`Use is rising ${r1(trend)} MW/h over the last ${o.windowMin} min`);
        else if (trend < -FLAT_MW_PER_H) notes.push(`Use is falling ${r1(-trend)} MW/h over the last ${o.windowMin} min`);
        else notes.push(`Use is steady over the last ${o.windowMin} min`);
        if (power.minutesToLimit !== null) notes.push(`At this pace the limit is reached in ${clock(power.minutesToLimit)}`);
    }
    if (headroomMW !== null && headroomMW < 0) {
        power.level = 'warn';
        notes.push(`Use is ${r1(-headroomMW)} MW over capacity`);
    } else if (power.minutesToLimit !== null) {
        power.level = power.minutesToLimit < o.warnMinutes ? 'warn' : power.minutesToLimit < o.watchMinutes ? 'watch' : 'ok';
    }

    const battery = batteryOf(summary, series, t);
    if (battery.state === 'draining' && battery.minutesLeft !== null) {
        notes.push(`Batteries drain empty in ${clock(battery.minutesLeft)}`);
        // Draining batteries raise the level by the same thresholds: once they are empty the fuse trips.
        const bl = battery.minutesLeft < o.warnMinutes ? 'warn' : battery.minutesLeft < o.watchMinutes ? 'watch' : 'ok';
        const rank = {ok: 0, watch: 1, warn: 2};
        if (rank[bl] > rank[power.level]) power.level = bl;
    } else if (battery.state === 'charging' && battery.minutesToFull !== null) notes.push(`Batteries are full in ${clock(battery.minutesToFull)}`);

    return {at: now, power, battery, notes};
}
