// Belt and pipe capacities, the objects of a parsed save, and the balance check for rebuild designs (test/models.test.js).

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n) => Math.round(n * 100) / 100;

/** Belt capacity per tier (items/min), lifts share it. Pipes: Mk1 300, Mk2 600 m³/min. */
export const BELT = {1: 60, 2: 120, 3: 270, 4: 480, 5: 780, 6: 1200};
export const PIPE = {1: 300, 2: 600};

/** Every object of a parsed save, flattened across levels. */
export function saveObjects(save) {
    const levels = Array.isArray(save?.levels) ? save.levels : Object.values(save?.levels || {});
    return levels.flatMap((l) => l?.objects || []);
}

/**
 * Check a rebuild design, in the shape of the Rebuild page's export (web/src/rebuild.js).
 * lines[]: { kind, recipe, count, clock (%), in: {item: perMin at 100%}, out: {item: perMin at 100%} }
 * Returns totals and a list of errors (empty when the design holds).
 */
export function balance(design, {tol = 0.5} = {}) {
    const made = {}, used = {}, errors = [];
    for (const l of arr(design?.lines)) {
        const f = (num(l.count) * num(l.clock ?? 100)) / 100;
        if (!(f > 0)) errors.push(`line ${l.recipe}: count and clock must be > 0`);
        for (const [k, v] of Object.entries(l.out || {})) made[k] = (made[k] || 0) + f * num(v);
        for (const [k, v] of Object.entries(l.in || {})) used[k] = (used[k] || 0) + f * num(v);
    }
    const net = {};
    for (const k of new Set([...Object.keys(made), ...Object.keys(used)])) net[k] = r2((made[k] || 0) - (used[k] || 0));
    const inputs = design?.inputs || {};
    // Every shortfall must be a declared input, and every declared input must match its shortfall.
    for (const [k, n] of Object.entries(net)) {
        if (n >= -tol) continue;
        if (!(k in inputs)) errors.push(`${k}: short ${r2(-n)}/min and not a declared input`);
    }
    for (const [k, v] of Object.entries(inputs)) {
        const need = -(net[k] ?? 0);
        if (Math.abs(need - num(v)) > Math.max(tol, need * 0.01)) errors.push(`input ${k}: declared ${v}/min, design uses ${r2(need)}/min`);
    }
    for (const [k, v] of Object.entries(design?.target || {})) {
        if ((net[k] ?? 0) < num(v) - tol) errors.push(`target ${k}: wants ${v}/min, design makes ${net[k] ?? 0}/min`);
    }
    // Placed machines must match the lines.
    if (Array.isArray(design?.machines) && design.machines.length) {
        const want = {}, have = {};
        for (const l of arr(design.lines)) want[`${l.kind}|${l.recipe}`] = (want[`${l.kind}|${l.recipe}`] || 0) + num(l.count);
        for (const m of design.machines) have[`${m.kind}|${m.recipe}`] = (have[`${m.kind}|${m.recipe}`] || 0) + 1;
        for (const k of new Set([...Object.keys(want), ...Object.keys(have)])) {
            if ((want[k] || 0) !== (have[k] || 0)) errors.push(`machines ${k}: lines say ${want[k] || 0}, placed ${have[k] || 0}`);
        }
    }
    for (const b of arr(design?.belts)) {
        const cap = b.pipe ? PIPE[b.tier] : BELT[b.tier];
        if (!cap) errors.push(`belt ${b.item}: unknown ${b.pipe ? 'pipe' : 'belt'} tier ${b.tier}`);
        else if (num(b.perMin) > cap + 1e-6) errors.push(`belt ${b.item}: ${b.perMin}/min over Mk${b.tier} (${cap})`);
    }
    const machines = arr(design?.lines).reduce((s, l) => s + num(l.count), 0);
    return {made, used, net, machines, errors};
}
