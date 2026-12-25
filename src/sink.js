// AWESOME Sink: FRM getResourceSink (points, coupons, progress to the next coupon) plus a rate worked out from the
// points between polls. Field names follow FRM's docs; the in-game graph points are not used.
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export const SINK_DEFAULTS = {windowMin: 10, dropPct: 15, gapMs: 60000};

export class SinkWatch {
    constructor(opts = {}) {
        this.opts = {...SINK_DEFAULTS, ...opts};
        this.samples = []; // [time, totalPoints]
        this.last = null; // time of the last poll
    }

    reset() {
        this.samples = [];
    }

    /** @returns null without a Sink, else {total, coupons, toNext, percent, perMin, etaMin, dropPct, series} */
    update(data, now, {paused = false} = {}) {
        const s = arr(data.getResourceSink).find((x) => x && typeof x === 'object');
        if (!s) return null;
        const total = num(s.TotalPoints);
        const keep = this.opts.windowMin * 60000;
        const passed = this.last === null ? 0 : now - this.last;
        this.last = now;
        if (passed > this.opts.gapMs) this.samples = []; // game off or away: nothing is measured across it
        else if (paused) this.samples = this.samples.map(([t, v]) => [t + passed, v]); // paused time does not count
        if (!paused) {
            const last = this.samples.at(-1);
            if (!last || total < last[1]) this.samples = []; // a new world or a reset
            if (!last || now - last[0] >= 5000) this.samples.push([now, total]);
            this.samples = this.samples.filter(([t]) => now - t <= keep);
        }
        const per = (a, b) => ((b[1] - a[1]) / Math.max(1, b[0] - a[0])) * 60000;
        const first = this.samples[0], last = this.samples.at(-1);
        const enough = this.samples.length >= 2 && last[0] - first[0] >= 30000;
        const perMin = enough ? Math.max(0, Math.round(per(first, last))) : null;
        // Rate over the older and the newer half of the window: a fall of dropPct or more is worth a line.
        let dropPct = null;
        if (enough && last[0] - first[0] >= 120000) {
            const mid = this.samples[Math.floor(this.samples.length / 2)];
            const a = per(first, mid), b = per(mid, last);
            if (a > 0 && (a - b) / a >= this.opts.dropPct / 100) dropPct = Math.round(((a - b) / a) * 100);
        }
        const toNext = num(s.PointsToCoupon);
        return {
            total, coupons: num(s.NumCoupon), toNext, percent: Math.round(num(s.Percent) * 10) / 10, perMin,
            etaMin: perMin ? Math.round(toNext / perMin) : null, dropPct,
            series: this.samples.map(([t, v], i, all) => (i ? [t, Math.max(0, Math.round(per(all[i - 1], [t, v])))] : null)).filter(Boolean),
        };
    }
}
