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
