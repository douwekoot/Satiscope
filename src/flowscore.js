// Factory simulator, part 4: how well the prediction matches the save it was made from.
// Every machine in a save carries its own measured productivity over the last few minutes (productivityOf in
// src/savefacts.js), and every belt the items lying on it. The simulator never reads either, so both can score it.

const SLOW = 0.9; // a machine measured under this counts as slow
const NEAR = 0.1; // a prediction this close counts as right

const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const errors = (rows, guess) => {
    const e = rows.map((r) => Math.abs(guess(r) - r.measured));
    return {meanError: mean(e), near: mean(e.map((x) => (x <= NEAR ? 1 : 0)))};
};

/**
 * @param model from flowGraph, result from solveFlow
 * @returns {
 *   groups: { machine | extractor | generator: { n, simulator, full, average, slow } },
 *     // simulator, full (everything at full speed) and average (everything at the measured mean): { meanError, near },
 *     // shares 0..1. The simulator is only worth something when it beats both simple guesses.
 *     // slow: { measured, predicted, both } counts of machines under 90%
 *   belts: { n, full, predicted, both, wrongItems },   // runs with items on them; full: backed up in the save
 *   rows: [{ id, cls, kind, recipe, x, y, predicted, measured, diff }], largest miss first
 *   skipped: { reason: count },                        // machines left out: no measurement or switched off
 *   offButRan }                                        // of those, taken as off while the save measured them running
 */
export function scoreFlow(model, result) {
    const rows = [];
    const skipped = {};
    const skip = (why) => {
        skipped[why] = (skipped[why] ?? 0) + 1;
    };
    let offButRan = 0;
    for (const n of model.nodes) {
        const m = result.makers.get(n.id);
        if (!m) continue;
        if (n.off && n.measured > NEAR) offButRan++;
        if (n.off) skip(n.off);
        else if (n.measured === null || n.measured === undefined) skip('no measurement');
        else rows.push({id: n.id, cls: n.cls, kind: n.kind, recipe: n.recipe ?? null, x: n.x, y: n.y, predicted: m.rate, measured: n.measured, diff: m.rate - n.measured});
    }
    const groups = {};
    for (const kind of ['machine', 'extractor', 'generator']) {
        const of = rows.filter((r) => r.kind === kind);
        if (!of.length) continue;
        const avg = mean(of.map((r) => r.measured));
        groups[kind] = {
            n: of.length,
            simulator: errors(of, (r) => r.predicted), full: errors(of, () => 1), average: errors(of, () => avg),
            slow: {
                measured: of.filter((r) => r.measured < SLOW).length,
                predicted: of.filter((r) => r.predicted < SLOW).length,
                both: of.filter((r) => r.measured < SLOW && r.predicted < SLOW).length,
            },
        };
    }
    const belts = {n: 0, full: 0, predicted: 0, both: 0, wrongItems: 0};
    for (const e of model.edges) {
        const kinds = Object.keys(e.seen?.items ?? {});
        const f = result.flows.get(e.id);
        if (!kinds.length || !f) continue;
        const full = e.seen.fill > 0.9;
        belts.n++;
        belts.full += full;
        belts.predicted += f.backedUp;
        belts.both += full && f.backedUp;
        belts.wrongItems += kinds.some((i) => !(f.offer[i] > 0));
    }
    rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    return {groups, belts, rows, skipped, offButRan};
}
