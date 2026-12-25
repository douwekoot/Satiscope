// Time gaps of a chart (pure, test/chartgaps.test.js). t: bucket times (ms, ascending); from/to: the x range; gapMs:
// a jump larger than this is a gap. Gaps are between two samples, and also from the left edge to the first sample and
// from the last sample to the right edge, so a game that was off at the start or end of the window shows as well.
export function gapsOf(t, from, to, gapMs) {
    if (!gapMs || !t.length) return [];
    const out = [];
    if (t[0] - from > gapMs) out.push({a: from, b: t[0]});
    for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > gapMs) out.push({a: t[i - 1], b: t[i]});
    if (to - t[t.length - 1] > gapMs) out.push({a: t[t.length - 1], b: to});
    return out;
}

/* The right edge of a live chart: while the newest sample is less than a gap behind `to`, the chart ends at it, so
   the lines reach the edge instead of stopping short by the last bucket. A longer silence stays a trailing gap. */
export function liveEnd(t, to, gapMs) {
    if (!t.length || !gapMs) return to;
    const last = t[t.length - 1];
    return to - last <= gapMs ? Math.min(to, last) : to;
}

/* Tick times from..to for the x axis, `step` ms apart on local hours. Day ticks stand on each local midnight, also
   across a clock change; with several days per tick the same days keep their tick while the window moves on. */
export function timeTicks(from, to, step) {
    const DAY = 86400e3;
    const out = [];
    if (step < DAY) {
        const off = new Date(from).getTimezoneOffset() * 60e3;
        for (let x = Math.ceil((from - off) / step) * step + off; x <= to; x += step) out.push(x);
        return out;
    }
    const d = new Date(from);
    d.setHours(0, 0, 0, 0);
    for (; d.getTime() <= to; d.setDate(d.getDate() + 1)) {
        const n = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
        if (d.getTime() >= from && n % Math.round(step / DAY) === 0) out.push(d.getTime());
    }
    return out;
}
