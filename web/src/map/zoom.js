// Detail by zoom: what the map draws at which scale. Pure rules, no canvas and no React, so node --test covers them.
// Three bands, in px per metre: overview (areas are icons, problems stay), area (boxes and names, machines merged into
// counted badges), detail (every machine, belts, poles, local power lines, names).
// Badges are static: items are grouped on a grid fixed to the world, whose cell only changes when the zoom crosses a
// power of two, so dragging never regroups them.

export const DETAIL0 = {
    machinesFrom: 0.45, // px/m: machines (as badges) from here; below it areas are icons
    detailFrom: 1.6, // px/m: single machines, belts, poles, local power lines and machine names from here
    cluster: 44, // px: size of a grouping cell
    problems: {power: true, supply: true, derail: true, stopped: true, full: true, backed: true},
};
export const PROBLEM_TYPES = [
    ['power', 'No power †'],
    ['supply', 'Short on input'],
    ['derail', 'Train derailed ‡'],
    ['stopped', 'Train stopped §'],
    ['full', 'Storage full'],
    ['backed', 'Backed-up lines (zoomed in only)'],
];
export const RANGES = {machinesFrom: [0.1, 3, 0.05], detailFrom: [0.5, 6, 0.1], cluster: [24, 120, 2]};

export function mergeDetail(saved) {
    const num = (k) => {
        const [lo, hi] = RANGES[k];
        const v = Number(saved?.[k]);
        return Number.isFinite(v) && saved?.[k] != null ? Math.max(lo, Math.min(hi, v)) : DETAIL0[k];
    };
    const machinesFrom = num('machinesFrom');
    return {
        machinesFrom,
        detailFrom: Math.max(machinesFrom, num('detailFrom')),
        cluster: num('cluster'),
        problems: {...DETAIL0.problems, ...saved?.problems},
    };
}

/** Zoomed out, your own labels hide; large text boxes stay, as headings for a region. */
export const textStays = (p) => p.size === 'l';

export const bandOf = (scale, d) => (scale < d.machinesFrom ? 'overview' : scale < d.detailFrom ? 'area' : 'detail');
export const levelOf = (scale) => Math.floor(Math.log2(scale));
/** Side of a grouping cell in metres: `px` to 2 x `px` on screen anywhere within one power-of-two zoom step. */
export const cellSize = (px, level) => px / 2 ** level;

/** Groups items (each with xy) on the world grid. Cells with one item keep it single. */
export function gridGroups(items, cell) {
    const groups = new Map();
    for (const o of items) {
        const gx = Math.floor(o.xy[0] / cell);
        const gy = Math.floor(o.xy[1] / cell);
        const key = `${gx},${gy}`;
        let g = groups.get(key);
        if (!g) groups.set(key, g = {key, items: []});
        g.items.push(o);
    }
    for (const g of groups.values()) {
        g.xy = [g.items.reduce((s, o) => s + o.xy[0], 0) / g.items.length, g.items.reduce((s, o) => s + o.xy[1], 0) / g.items.length];
    }
    return [...groups.values()];
}

const centroid = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

/** Obstacles `[x, y, d]` on a grid of `cell` (at least the largest d), so a spot is only checked against the ones near it. */
class Obstacles {
    constructor(cell, list = []) {
        this.cell = cell;
        this.list = [];
        this.grid = new Map(); // column -> row -> places in the list
        this.least = Infinity; // the smallest d
        for (const o of list) this.add(o);
    }

    add(o) {
        const gx = Math.floor(o[0] / this.cell);
        const gy = Math.floor(o[1] / this.cell);
        const col = this.grid.get(gx) ?? this.grid.set(gx, new Map()).get(gx);
        const at = col.get(gy);
        if (at) at.push(this.list.length); else col.set(gy, [this.list.length]);
        this.list.push(o);
        this.least = Math.min(this.least, o[2]);
    }

    /** Obstacles in the cells within `r` of a spot, in the order they were added. */
    around(x, y, r) {
        const found = [];
        const c = this.cell;
        for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) {
            const col = this.grid.get(i);
            if (col) for (let j = Math.floor((y - r) / c); j <= Math.floor((y + r) / c); j++) {
                const at = col.get(j);
                if (at) found.push(...at);
            }
        }
        return found.sort((a, b) => a - b).map((i) => this.list[i]);
    }

    clear(x, y) {
        const gx = Math.floor(x / this.cell);
        const gy = Math.floor(y / this.cell);
        for (let i = gx - 1; i <= gx + 1; i++) {
            const col = this.grid.get(i);
            if (!col) continue;
            for (let j = gy - 1; j <= gy + 1; j++) {
                const at = col.get(j);
                if (at) for (const k of at) {
                    const o = this.list[k];
                    if ((x - o[0]) ** 2 + (y - o[1]) ** 2 < (o[2] * 0.999) ** 2) return false;
                }
            }
        }
        return true;
    }
}

/**
 * The clear spot nearest to x0, y0 on the circles around `src`, or where two of them cross; the first of equals. A circle
 * further away than the best spot so far (`within` to begin with) cannot hold a better one and is skipped.
 */
function spotOn(src, x0, y0, index, {within = Infinity, crossings = true} = {}) {
    let best = null;
    let reach = within * (1 + 1e-6); // a hair wider than the best distance
    let bd = reach * reach;
    const tryAt = (x, y) => {
        const d2 = (x - x0) ** 2 + (y - y0) ** 2;
        if (d2 < bd && index.clear(x, y)) { // the distance first: it rules out most spots without looking at their neighbours
            bd = d2;
            reach = Math.sqrt(d2) * (1 + 1e-6);
            best = [x, y];
        }
    };
    const away = src.map(([qx, qy, d]) => Math.abs(Math.hypot(x0 - qx, y0 - qy) - d * 1.001)); // from x0, y0 to each circle
    for (let i = 0; i < src.length; i++) {
        if (away[i] > reach) continue;
        const [qx, qy, d] = src[i];
        const dx = x0 - qx;
        const dy = y0 - qy;
        const l = Math.hypot(dx, dy);
        const r = d * 1.001;
        if (l > 1e-6) tryAt(qx + (dx / l) * r, qy + (dy / l) * r);
        for (let k = 0; k < 16; k++) {
            const a = (k * Math.PI) / 8;
            tryAt(qx + Math.cos(a) * r, qy + Math.sin(a) * r);
        }
    }
    if (crossings) for (let i = 0; i < src.length; i++) {
        if (away[i] > reach) continue;
        const [x1, y1, d1] = src[i];
        const r1 = d1 * 1.001;
        for (let j = i + 1; j < src.length; j++) {
            if (away[j] > reach) continue;
            const [x2, y2, d2] = src[j];
            const r2 = d2 * 1.001;
            const dx = x2 - x1;
            const dy = y2 - y1;
            const dist = Math.hypot(dx, dy);
            if (dist > 1e-6 && dist < r1 + r2 && dist > Math.abs(r1 - r2)) {
                const a = (r1 * r1 - r2 * r2 + dist * dist) / (2 * dist);
                const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
                const mx = x1 + (a * dx) / dist;
                const my = y1 + (a * dy) / dist;
                tryAt(mx + (h * dy) / dist, my - (h * dx) / dist);
                tryAt(mx - (h * dy) / dist, my + (h * dx) / dist);
            }
        }
    }
    return best;
}

/**
 * Where a name goes: the first of its `spots` that hits no earlier name and no mark. Only a name with `pri` 4 or more
 * (no power, derailed) covers a mark when every spot would. null: leave it out, hovering still shows it.
 */
export function nameSpot(spots, pri, hitsName, hitsMark) {
    return spots.find((s) => !hitsName(s) && !hitsMark(s)) ?? (pri >= 4 ? spots.find((s) => !hitsName(s)) : undefined) ?? null;
}

/** Nearest spot to `pt` that sits at least `d` world units from every `[qx, qy, d]` in `obs` (a list, or Obstacles). */
export function placeClear(pt, obstacles) {
    const [x0, y0] = pt;
    const index = obstacles instanceof Obstacles ? obstacles : new Obstacles(Math.max(1e-6, ...obstacles.map((o) => o[2])), obstacles);
    const obs = index.list;
    if (!obs.length || index.clear(x0, y0)) return pt;
    // A quick look close by says how far the answer can be at most; then only the obstacles within that distance matter.
    const first = spotOn(index.around(x0, y0, index.cell * 2), x0, y0, index, {crossings: false});
    const within = first ? Math.hypot(first[0] - x0, first[1] - y0) : Infinity;
    let best;
    if (within < index.least * 6.9) best = spotOn(index.around(x0, y0, within * 1.01 + index.cell * 1.01), x0, y0, index, {within});
    else {
        // Only nearby obstacles affect candidates near (x0, y0); keeps dense maps O(N) instead of O(N^3).
        const near = obs.filter(([qx, qy, d]) => (qx - x0) ** 2 + (qy - y0) ** 2 <= (d * 8) ** 2);
        best = spotOn(near.length ? near : obs, x0, y0, index);
    }
    if (best) return best;
    const maxR = Math.max(...obs.map(([qx, qy, d]) => Math.hypot(qx - x0, qy - y0) + d));
    return [x0 + maxR * 1.01, y0];
}

/**
 * Every problem that has a place on the map. `unit` problems are one object (a machine without power, a train, a full
 * container) and are drawn with that object's own mark; the others are a line of machines (a doctor root cause, or the
 * backed-up lines of one area). `red` is no power or derailed.
 */
/** A train that stands still outside a station. One driven by hand or read from a save (no speed) is only parked. */
export const isStopped = (t) => !t.derailed && !t.saved && !t.manual && !t.speed && !t.docked;

export function mapProblems(M, types) {
    const out = [];
    const unit = (type, ref, o, extra) => out.push({
        key: `${type}:${o.id}`, type, ref, unit: o, xy: o.xy, ids: [o.id], area: o.area ?? null, ...extra
    });
    if (types.power) {
        for (const x of M.machines) if (x.state === 'unpowered') unit('power', 'machine', x, {red: true, title: 'No power', where: x.name});
        for (const x of M.extractors) if (x.state === 'unpowered') unit('power', 'extractor', x, {red: true, title: 'No power', where: x.name});
    }
    for (const t of M.trains) {
        if (t.derailed) {
            if (types.derail) unit('derail', 'train', t, {red: true, title: 'Train derailed', where: t.name});
        } else if (types.stopped && isStopped(t)) unit('stopped', 'train', t, {title: 'Train stopped', where: t.name});
    }
    if (types.full) for (const s of M.storage) if (s.full) unit('full', 'storage', s, {title: 'Storage full', where: s.name || 'Storage'});
    const backed = new Map(); // area id -> diagnoses
    for (const d of M.doctor || []) {
        if (d.sev === 'blocked') {
            if (!types.backed) continue;
            if (!backed.has(d.area)) backed.set(d.area, []);
            backed.get(d.area).push(d);
            continue;
        }
        if (!types.supply || !d.root) continue;
        const pts = M.docPoints(d);
        if (!pts.length) continue;
        out.push({
            key: `doc:${d.key}`, type: 'supply', xy: centroid(pts), ids: (d.machines || []).map((m) => m.id),
            area: d.area ?? null, title: d.item && !d.title.includes(d.item) ? `${d.title}: ${d.item}` : d.title,
            where: `${d.areaName} · ${d.where}`, doc: d, red: d.sev === 'red'
        });
    }
    for (const [area, list] of backed) {
        const pts = list.flatMap((d) => M.docPoints(d));
        if (!pts.length) continue;
        out.push({
            key: `backed:${area}`, type: 'backed', xy: centroid(pts), area: area ?? null,
            ids: list.flatMap((d) => (d.machines || []).map((m) => m.id)), title: 'Backed up',
            where: list[0].areaName, docs: list
        });
    }
    return out;
}

// The problems of a model do not depend on the zoom, so they are worked out once per model and choice of types.
const problemsOf = new WeakMap(); // model -> Map(types -> problems)
function problemsFor(M, types) {
    const byType = problemsOf.get(M) ?? problemsOf.set(M, new Map()).get(M);
    const key = PROBLEM_TYPES.filter(([k]) => types[k]).map(([k]) => k).join();
    return byType.get(key) ?? byType.set(key, mapProblems(M, types)).get(key);
}

/**
 * The plan for one frame. `shown(kind, object)` says whether layers and filters show an object; `keep` holds ids that are
 * always drawn on their own (selection, rings, picked floors); `iconArea(area)` says whether an area gets an icon.
 *   hidden    ids the base layers skip (merged into a badge, below this band, or drawn by the problem layer)
 *   badges    merged machines, generators and storage
 *   icons     areas drawn as icons (overview), each with the problems folded into it
 *   marks     problem marks: { xy, list } (a list of one is a single mark)
 *   diagIds   machines of a line problem, ringed once they are drawn
 */
export function planOf(M, scale, d, {shown = () => true, keep = new Set(), iconArea = () => true} = {}) {
    const band = bandOf(scale, d);
    const level = levelOf(scale);
    const cell = cellSize(d.cluster, level);
    const hidden = new Set();
    const problems = problemsFor(M, d.problems).filter((p) => !(p.type === 'backed' && band === 'overview'));
    const marked = new Set(); // objects the problem layer draws
    for (const p of problems) if (p.unit) marked.add(p.unit.id);
    for (const id of marked) hidden.add(id);

    const s = Math.max(1e-4, scale);
    const icons = [];
    const folded = new Set();
    if (band === 'overview') {
        const byArea = new Map();
        for (const p of problems) (byArea.get(p.area) ?? byArea.set(p.area, []).get(p.area)).push(p);
        for (const a of M.areas) {
            if (!iconArea(a)) continue;
            const list = (byArea.get(a.id) ?? []).filter((p) => !(p.unit && keep.has(p.unit.id)));
            for (const p of list) folded.add(p.key);
            icons.push({area: a, xy: [(a.box[0] + a.box[2]) / 2, (a.box[1] + a.box[3]) / 2], count: list.length, red: list.some((p) => p.red)});
        }
        // Anchor larger areas first, nudging smaller neighbours outward so icons and their corner count pills never overlap.
        const iconGap = 48 / s;
        const iconObs = new Obstacles(iconGap);
        const byPri = [...icons].sort((p, q) => ((q.area.machines || 0) + (q.area.generators || 0)) - ((p.area.machines || 0) + (p.area.generators || 0))
            || q.count - p.count || String(p.area.id).localeCompare(String(q.area.id)));
        for (const ic of byPri) {
            ic.xy = placeClear(ic.xy, iconObs);
            iconObs.add([ic.xy[0], ic.xy[1], iconGap]);
        }
        icons.sort((p, q) => (p.area.machines || 0) - (q.area.machines || 0)); // the biggest is drawn last, on top
    }

    // Problem marks. Zoomed in, single objects sit at their own position; below that, neighbours share one counted mark.
    const marks = [];
    const loose = problems.filter((p) => !folded.has(p.key));
    const alone = loose.filter((p) => (p.unit && keep.has(p.unit.id)) || (band === 'detail' && p.unit));
    for (const p of alone) marks.push({id: `pm-${p.key}`, xy: p.xy, list: [p]});
    const single = new Set(alone);
    const rest = loose.filter((p) => !single.has(p));
    for (const g of gridGroups(rest, cell * 0.8)) {
        marks.push({id: g.items.length > 1 ? `pc-${level}-${g.key}` : `pm-${g.items[0].key}`, xy: g.xy, list: g.items});
    }
    if (band === 'overview' && marks.length) {
        const markObs = new Obstacles(44 / s, icons.map((ic) => [ic.xy[0], ic.xy[1], 44 / s]));
        for (const mk of marks) {
            mk.xy = placeClear(mk.xy, markObs);
            markObs.add([mk.xy[0], mk.xy[1], 36 / s]);
        }
    }

    // Badges (area band) or nothing at all (overview) for the healthy items.
    const badges = [];
    const groups = [
        ['m', [['machine', M.machines], ['extractor', M.extractors]]],
        ['g', [['generator', M.generators]]],
        ['s', [['storage', M.storage]]],
    ];
    const hideStorage = band !== 'detail' && scale < d.machinesFrom * 1.5;
    for (const [kind, lists] of groups) {
        const free = [];
        for (const [name, list] of lists) for (const o of list) {
            if (!o.id || marked.has(o.id) || keep.has(o.id) || !shown(name, o)) continue;
            if (band === 'overview' || (kind === 's' && hideStorage)) hidden.add(o.id);
            else if (band === 'area') free.push(o);
        }
        for (const g of gridGroups(free, cell)) {
            if (g.items.length < 2) continue;
            for (const o of g.items) hidden.add(o.id);
            badges.push({id: `cl-${kind}-${level}-${g.key}`, kind, n: g.items.length, xy: g.xy, items: g.items});
        }
    }
    if (badges.length) {
        const badgeGap = 34 / s;
        const badgeObs = new Obstacles(badgeGap, marks.map((mk) => [mk.xy[0], mk.xy[1], badgeGap]));
        for (const b of badges) {
            b.xy = placeClear(b.xy, badgeObs);
            badgeObs.add([b.xy[0], b.xy[1], badgeGap]);
        }
    }

    const diagIds = new Set();
    if (band !== 'overview') for (const p of problems) if (p.type === 'supply') for (const id of p.ids) diagIds.add(id);

    return {band, level, hidden, badges, icons, marks, diagIds};
}

/** The scale that fits points (metres) into a window with `padM` around them, never tighter than 150 x 100 m. The left, right and bottom px stay free. */
export function scaleFor(pts, padM, {w, h}, {left = 0, right = 0, bottom = 0} = {}) {
    const span = (i) => Math.max(...pts.map((p) => p[i])) - Math.min(...pts.map((p) => p[i])) + 2 * padM;
    return Math.min((w - left - right) / Math.max(span(0), 150), (h - bottom) / Math.max(span(1), 100));
}

/** Does an area you drew show its name plate: not when it is wider than the box, unless the area is picked. Widths in px. */
export const plateShown = (textW, boxW, {on, quiet}) => on || (!quiet && textW + 10 <= boxW);

/** Degrees from one heading to another the shortest way round, -180 to 180, however often either went round. */
export const turnBetween = (from, to) => ((((to - from + 180) % 360) + 360) % 360) - 180;
