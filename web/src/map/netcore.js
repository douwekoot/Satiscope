// Pure network logic (no React): which lines are connected, and saved networks resolved against the lines. See networks.jsx.
// Two lines are joined when their ends are close. Options (`opt`) widen or narrow that:
//   machines: [[x, y]]  join lines that end at the same machine ("Through machines")
//   switches: [{ xy, priority }] the power switches; the two sides of a switch are NOT joined unless `throughSwitches` (regular
//             switches) or `throughPriority` (priority switches) is set
const JOIN = {cables: 3, belts: 4.5, pipes: 4.5, rails: 2.5, hypertubes: 4.5}; // metres between two line ends
// Power lines that carry their end heights (`z`, metres) join only when the ends are this close in 3D: poles and outlets stacked
// on one wall are within 3 m on the map but belong to different circuits.
const JOIN_3D = 0.8;
const TOWER_R = 1.5; // metres across and
const TOWER_H = 35; // metres up from a Power Tower Platform's middle where its wires end
const THROUGH = 14; // metres from a machine's middle to a line end, for "Through machines"
const SWITCH_R = 5; // metres: a line end this close to a switch belongs to that switch
export const NET_LAYERS = {cables: 'Power', belts: 'Belts', pipes: 'Pipes', rails: 'Rails', hypertubes: 'Hypertubes'};
const FALLBACK_NET_COLOR = '#e3c04d';

function parseHex(hex) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const s = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return [parseInt(s.slice(0, 2), 16) / 255, parseInt(s.slice(2, 4), 16) / 255, parseInt(s.slice(4, 6), 16) / 255];
}

function rgbToHsl(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    if (d === 0) return [0, 0, l];
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
}

function hslToHex(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
        : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    const toHex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Orange (selection/attention) and red (no power/derailed) stay reserved on the map. */
export function isReservedNetColor(hex) {
    const rgb = parseHex(hex);
    if (!rgb) return false;
    const [h, s, l] = rgbToHsl(...rgb);
    return s >= 0.22 && l >= 0.15 && l <= 0.9 && (h < 45 || h > 315);
}

export function safeNetColor(hex) {
    const rgb = parseHex(hex);
    if (!rgb) return FALLBACK_NET_COLOR;
    if (!isReservedNetColor(hex)) return hex;
    const [h, s, l] = rgbToHsl(...rgb);
    const nextH = h >= 12 && h < 45 ? 48 : 300;
    return hslToHex(nextH, Math.min(s, 0.75), Math.min(0.75, Math.max(0.35, l)));
}

class Dsu {
    constructor(n) {
        this.p = Int32Array.from({length: n}, (_, i) => i);
    }

    find(i) {
        while (this.p[i] !== i) {
            this.p[i] = this.p[this.p[i]];
            i = this.p[i];
        }
        return i;
    }

    union(a, b) {
        const x = this.find(a);
        const y = this.find(b);
        if (x !== y) this.p[x] = y;
    }
}

// Groups of line ends by grid cell, so neighbours are found without comparing every pair.
function endGrid(lines, cell) {
    const g = new Map();
    lines.forEach((l, i) => {
        const p = l.p;
        const n = p.length;
        if (n < 4) return;
        [[p[0], p[1]], [p[n - 2], p[n - 1]]].forEach(([x, y], e) => {
            const k = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
            (g.get(k) || g.set(k, []).get(k)).push([x, y, i, e]);
        });
    });
    return g;
}

const near = (g, cell, x, y, r, fn) => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const e of g.get(`${cx + dx},${cy + dy}`) || []) if (Math.hypot(e[0] - x, e[1] - y) <= r) fn(e[2], e[0], e[1], e[3]);
};

const optKey = (o) => `${o.machines ? 'm' : '-'}${o.throughSwitches ? 's' : '-'}${o.throughPriority ? 'p' : '-'}${o.switches?.length ? o.switches.length : 0}`;

/** Components of one layer: { of: Map lineId -> component index, comps: [[line, ...]] }. */
export function components(S, layer, opt) {
    opt = opt || {};
    const key = `_net_${layer}_${optKey(opt)}`;
    if (S[key]) return S[key];
    const lines = S[layer] || [];
    const tol = JOIN[layer];
    const dsu = new Dsu(lines.length);
    const g = endGrid(lines, tol);
    // Power: a line end next to a switch that is not joined through is kept apart from the other side's ends.
    // A switch has two connectors, one per side: the line ends around it are sorted into two groups by position (2-means), and
    // ends of different groups are not joined.
    const blocking = layer === 'cables' ? (opt.switches || []).filter((s) => (s.priority ? !opt.throughPriority : !opt.throughSwitches)) : [];
    const side = new Map(); // `${line}:${end}` -> `${switch}:${group}`
    blocking.forEach((sw, si) => {
        const ends = [];
        near(g, tol, sw.xy[0], sw.xy[1], SWITCH_R, (j, x, y, e) => ends.push([x, y, j, e]));
        if (ends.length < 2) return;
        let a = ends[0];
        let b = ends[1];
        let far = -1;
        for (const u of ends) for (const w of ends) {
            const d = Math.hypot(u[0] - w[0], u[1] - w[1]);
            if (d > far) {
                far = d;
                a = u;
                b = w;
            }
        }
        let ca = [a[0], a[1]];
        let cb = [b[0], b[1]];
        for (let it = 0; it < 6; it++) {
            const ga = ends.filter((u) => Math.hypot(u[0] - ca[0], u[1] - ca[1]) <= Math.hypot(u[0] - cb[0], u[1] - cb[1]));
            const gb = ends.filter((u) => !ga.includes(u));
            if (ga.length) ca = [ga.reduce((t, u) => t + u[0], 0) / ga.length, ga.reduce((t, u) => t + u[1], 0) / ga.length];
            if (gb.length) cb = [gb.reduce((t, u) => t + u[0], 0) / gb.length, gb.reduce((t, u) => t + u[1], 0) / gb.length];
        }
        for (const u of ends) side.set(`${u[2]}:${u[3]}`, `${si}:${Math.hypot(u[0] - ca[0], u[1] - ca[1]) <= Math.hypot(u[0] - cb[0], u[1] - cb[1]) ? 0 : 1}`);
    });
    lines.forEach((l, i) => {
        const p = l.p;
        const n = p.length;
        [[p[0], p[1]], [p[n - 2], p[n - 1]]].forEach(([x, y], e) => near(g, tol, x, y, tol, (j, jx, jy, je) => {
            if (l.n != null && lines[j].n != null) return; // both known from the save: joined by net below, not by distance
            const zi = l.z?.[e];
            const zj = lines[j].z?.[je];
            if (zi != null && zj != null && Math.hypot(x - jx, y - jy, zi - zj) > JOIN_3D) return;
            if (side.size) {
                const si = side.get(`${i}:${e}`);
                const sj = side.get(`${j}:${je}`);
                if (si && sj && si.split(':')[0] === sj.split(':')[0] && si !== sj) return;
            }
            dsu.union(i, j);
        }));
    });
    // Power lines the save lists carry `n` (network: the real wiring, switches cut) and `s` (ends on a switch). Same `n` = joined; the
    // two sides of a switch are joined only when that kind of switch is set to go through. Lines without `n` (new since the last
    // autosave) use the distance rules above until a save lists them.
    if (layer === 'cables') {
        const firstOf = new Map();
        const sw = new Map();
        lines.forEach((l, i) => {
            if (l.n == null) return;
            if (firstOf.has(l.n)) dsu.union(firstOf.get(l.n), i); else firstOf.set(l.n, i);
            (l.s || []).forEach((x) => {
                if (x) {
                    const o = sw.get(x[0]) || sw.set(x[0], {prio: x[2], sides: [[], []]}).get(x[0]);
                    o.sides[x[1]].push(i);
                }
            });
        });
        for (const o of sw.values()) if ((o.prio ? opt.throughPriority : opt.throughSwitches) && o.sides[0].length && o.sides[1].length) dsu.union(o.sides[0][0], o.sides[1][0]);
    }
    // Power: wires of a Power Tower Platform end up to 28 m above its middle (same x and y), so the 3D rule alone would split them.
    // An end directly above a tower (TOWER_R metres across, 0 to TOWER_H metres up) belongs to that tower, and all ends of one tower join.
    if (layer === 'cables' && S.poles?.length) {
        const towers = S.poles.filter((q) => q.form === 'tower' && q.z != null);
        if (towers.length) {
            const first = new Map();
            lines.forEach((l, i) => {
                const p = l.p;
                const n = p.length;
                [[p[0], p[1]], [p[n - 2], p[n - 1]]].forEach(([x, y], e) => {
                    const z = l.z?.[e];
                    if (z == null || l.n != null) return;
                    let best = null;
                    let bd = TOWER_R;
                    for (const q of towers) {
                        const dz = z - q.z;
                        if (dz < -1 || dz > TOWER_H) continue;
                        const d = Math.hypot(q.xy[0] - x, q.xy[1] - y);
                        if (d <= bd) {
                            bd = d;
                            best = q;
                        }
                    }
                    if (!best) return;
                    if (first.has(best.id)) dsu.union(first.get(best.id), i); else first.set(best.id, i);
                });
            });
        }
    }
    if (opt.machines) {
        const g2 = endGrid(lines, THROUGH);
        for (const [mx, my] of opt.machines) {
            let first = -1;
            near(g2, THROUGH, mx, my, THROUGH, (j) => {
                if (first < 0) first = j; else dsu.union(first, j);
            });
        }
    }
    const idx = new Map();
    const comps = [];
    const of = new Map();
    lines.forEach((l, i) => {
        const r = dsu.find(i);
        if (!idx.has(r)) {
            idx.set(r, comps.length);
            comps.push([]);
        }
        comps[idx.get(r)].push(l);
        of.set(l.id, idx.get(r));
    });
    return (S[key] = {of, comps});
}

/** The lines connected to `lineId` in `layer`. */
export function networkOf(S, layer, lineId, opt) {
    const c = components(S, layer, opt);
    const i = c.of.get(lineId);
    return i == null ? [] : c.comps[i];
}

/** Seeds that bring back all these lines: the first few of every connected part. */
export function partSeeds(S, layer, lines, opt) {
    const {of} = components(S, layer, opt);
    const n = new Map(); // part -> seeds taken
    return lines.filter((l) => {
        const part = of.get(l.id);
        n.set(part, (n.get(part) ?? 0) + 1);
        return n.get(part) <= 6;
    }).map((l) => l.id);
}

export const mid = (lines) => {
    let best = lines[0];
    for (const l of lines) if (l.len > best.len) best = l;
    const p = best.p;
    const k = Math.floor(p.length / 4) * 2;
    return [p[k], p[k + 1]];
};

/** The options of a saved network, given what the map knows (machine and switch positions). */
export const optOf = (net, ctx) => ({
    machines: net?.through ? ctx.machines : null,
    switches: ctx.switches, throughSwitches: !!net?.throughSwitches, throughPriority: !!net?.throughPriority,
});

/** Saved networks resolved against the current lines: [{ ...net, lines, at }], skipping ones whose lines are gone.
 A custom network is exactly the lines it lists; an automatic one is whatever is connected to any of its seeds. */
export function resolveNetworks(S, saved, ctx) {
    const out = [];
    for (const n of saved) {
        let lines;
        if (n.custom) lines = (n.lines || []).map((id) => S.lineById?.get(id)).filter(Boolean);
        else {
            // Every seed's connected lines: a network you added another one to keeps both, and both still grow.
            const seen = new Set();
            lines = [];
            for (const id of n.seeds || []) {
                if (seen.has(id) || !S.lineById?.has(id)) continue;
                for (const l of networkOf(S, n.layer, id, optOf(n, ctx))) if (!seen.has(l.id)) {
                    seen.add(l.id);
                    lines.push(l);
                }
            }
        }
        if (!lines.length) continue;
        out.push({...n, color: safeNetColor(n.color), lines, at: mid(lines)});
    }
    return out;
}

/** Lines of `layer` with a vertex or the middle of a segment inside the box [x0, y0, x1, y1] (metres). */
export function linesInBox(S, layer, box) {
    const [x0, y0, x1, y1] = [Math.min(box[0], box[2]), Math.min(box[1], box[3]), Math.max(box[0], box[2]), Math.max(box[1], box[3])];
    const hit = [];
    for (const l of S[layer] || []) {
        const b = l.box;
        if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
        const p = l.p;
        let inside = false;
        for (let i = 0; i + 1 < p.length && !inside; i += 2) {
            if (p[i] >= x0 && p[i] <= x1 && p[i + 1] >= y0 && p[i + 1] <= y1) inside = true;
            else if (i + 3 < p.length) {
                const mx = (p[i] + p[i + 2]) / 2;
                const my = (p[i + 1] + p[i + 3]) / 2;
                if (mx >= x0 && mx <= x1 && my >= y0 && my <= y1) inside = true;
            }
        }
        if (inside) hit.push(l);
    }
    return hit;
}
