// Rebuild page, the part without React: the lines of an area as built, their balance, power, and the automatic layout.
// No planner: the counts are yours, this only adds them up.

const EXP = Math.log2(2.5); // the game's power use against clock speed
const sum = (l) => l.reduce((a, b) => a + b, 0);

/* Footprint of one machine in metres: [width, depth, height] (the sizes of src/model.js SHAPES). */
const SIZES = [
    [/smelter/i, [6, 9, 9]], [/foundry/i, [10, 9, 9]], [/constructor/i, [8, 10, 8]], [/assembler/i, [10, 15, 11]],
    [/manufacturer/i, [18, 20, 12]], [/refinery/i, [10, 20, 31]], [/packager/i, [8, 8, 12]], [/blender/i, [18, 16, 15]],
    [/collider|accelerator|encoder|converter/i, [24, 38, 32]],
];
export const sizeOf = (building) => SIZES.find(([re]) => re.test(building))?.[1] ?? [10, 10, 8];
const TIERS = [[/smelter|foundry|refinery/i, 0], [/constructor/i, 1], [/assembler/i, 2], [/manufacturer/i, 3]];
const tierOf = (building) => TIERS.find(([re]) => re.test(building))?.[1] ?? 2;

export const keyOf = (building, recipe) => `${building}|${recipe}`;

/* A line: {key, building, recipe, count, clock (%), in: [[item, perMin]], out: [...] at 100%, mw at 100% or null, floor}. */
export const outputOf = (l) => l.out[0]?.[0] ?? l.recipe;
export const perMin = (l) => (l.out[0]?.[1] ?? 0) * l.count * l.clock / 100;

/* The lines an area's machines make up now: one per building and recipe, rates and clock averaged. */
export function linesAsBuilt(machines) {
    const groups = new Map();
    for (const m of machines) {
        if (!m.recipe || !m.rates?.out?.length || !(m.speed > 0)) continue;
        const key = keyOf(m.name, m.recipe);
        const g = groups.get(key) ?? {key, building: m.name, recipe: m.recipe, ms: []};
        g.ms.push(m);
        groups.set(key, g);
    }
    const lines = [...groups.values()].map(({ms, ...g}) => {
        const clocks = sum(ms.map((m) => m.speed / 100));
        const base = (side) => {
            const total = new Map();
            for (const m of ms) for (const [item, v] of m.rates[side] ?? []) total.set(item, (total.get(item) ?? 0) + v);
            return [...total].map(([item, v]) => [item, v / clocks]);
        };
        const power = sum(ms.map((m) => Math.pow(m.speed / 100, EXP)));
        const maxMw = sum(ms.map((m) => m.maxMw || 0));
        return {...g, count: ms.length, clock: (clocks / ms.length) * 100, in: base('in'), out: base('out'), mw: maxMw > 0 ? maxMw / power : null};
    });
    return withFloors(lines);
}

/* A starting floor per kind of building (smelting at the bottom), numbered without gaps; lines in that order. */
export function withFloors(lines) {
    const tiers = [...new Set(lines.map((l) => tierOf(l.building)))].sort((a, b) => a - b);
    return lines.map((l) => ({...l, floor: tiers.indexOf(tierOf(l.building)) + 1}))
        .sort((a, b) => a.floor - b.floor || a.building.localeCompare(b.building) || a.recipe.localeCompare(b.recipe));
}

export const machineCount = (lines) => sum(lines.map((l) => l.count));

/* Power with every machine busy, or null when a line's power is unknown. */
export const powerOf = (lines) => (lines.some((l) => l.mw == null) ? null
    : sum(lines.map((l) => l.count * l.mw * Math.pow(l.clock / 100, EXP))));

function totals(lines) {
    const made = new Map(), used = new Map();
    for (const l of lines) {
        const f = l.count * l.clock / 100;
        for (const [i, v] of l.out) made.set(i, (made.get(i) ?? 0) + v * f);
        for (const [i, v] of l.in) used.set(i, (used.get(i) ?? 0) + v * f);
    }
    return {made, used};
}

const TOL = 0.5;

/* One row per item. `comesIn`: nothing here makes it, now or in the rebuild, so it arrives from outside. `arrives`: how
   much comes from outside, which for an item also made here is what the factory as built lacks. Anything else that is
   used faster than made is short, by `missing`. `wanted`: what the factory as built has left over. */
export function balanceOf(lines, built) {
    const now = totals(lines), was = totals(built);
    const items = new Set([...now.made.keys(), ...now.used.keys()]);
    for (const [i, v] of was.made) if (v - (was.used.get(i) ?? 0) > TOL) items.add(i);
    const rows = [...items].map((item) => {
        const made = now.made.get(item) ?? 0, used = now.used.get(item) ?? 0;
        const comesIn = !now.made.has(item) && !was.made.has(item);
        const left = (was.made.get(item) ?? 0) - (was.used.get(item) ?? 0);
        const arrives = comesIn ? used : Math.min(Math.max(0, -left), Math.max(0, used - made));
        const missing = used - made - arrives;
        return {item, made, used, net: made - used, comesIn, arrives, missing, short: missing > TOL, wanted: left > TOL ? left : null};
    });
    // What comes in first, then what is made, in the order it is used.
    const order = [...new Set([...lines, ...built].flatMap((l) => l.out.map(([i]) => i)))];
    return rows.sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item));
}

/* The machines to add for the first short item that a line is for: {line, extra}, or null. A byproduct doesn't count:
   more of that line would use more too. */
export function fixFor(lines, rows) {
    for (const r of rows.filter((x) => x.short)) {
        const line = lines.find((l) => l.out[0]?.[0] === r.item);
        const each = line ? line.out[0][1] * line.clock / 100 : 0;
        if (each > 0) return {line, extra: Math.ceil((r.missing - TOL) / each)};
    }
    return null;
}

/* Automatic layout: each floor's lines as rows of machines, side by side while they fit in MAX_W metres. A line too
   long for one row wraps. Metres, per floor from its own corner. */
const MAX_W = 96;
export function layoutOf(lines) {
    const floors = [...new Set(lines.map((l) => l.floor))].sort((a, b) => a - b).map((floor) => {
        const rows = [];
        let x = 4, y = 4, depth = 0;
        for (const l of lines.filter((q) => q.floor === floor && q.count > 0)) {
            const [w, d, h] = sizeOf(l.building);
            const per = Math.max(1, Math.floor((MAX_W - 6) / (w + 2)));
            const cols = Math.min(per, l.count);
            const width = cols * (w + 2) - 2;
            if (x > 4 && x + width > MAX_W - 4) {
                x = 4;
                y += depth;
                depth = 0;
            }
            const height = Math.ceil(l.count / per) * (d + 8);
            rows.push({key: l.key, x, y, w, d, h, per, count: l.count, machines: Array.from({length: l.count}, (_, i) => ({x: x + (i % per) * (w + 2), y: y + 3 + Math.floor(i / per) * (d + 8)}))});
            depth = Math.max(depth, height);
            x += width + 8;
        }
        const w = Math.max(32, ...rows.flatMap((r) => r.machines.map((m) => m.x + r.w + 4)));
        const d = Math.max(32, ...rows.flatMap((r) => r.machines.map((m) => m.y + r.d + 5)));
        return {floor, rows, w, d};
    });
    return {floors, w: Math.max(0, ...floors.map((f) => f.w)), d: Math.max(0, ...floors.map((f) => f.d))};
}

/* The stacked floors in isometric view: `box` holds the drawing (x, y, width, height), `gap` is the height of a storey,
   `unit` a text size that stays readable as the factory grows, `label(n)` where the name of the nth floor ends. */
const COS = Math.cos(Math.PI / 6);
export const iso = (x, y, z) => [(x - y) * COS, (x + y) / 2 - z];
export function isoFrame({floors, w, d}) {
    if (!floors.length) return null;
    const tall = Math.max(8, ...floors.flatMap((f) => f.rows.map((r) => r.h)));
    const gap = (w + d) * 0.28 + tall + 6;
    const top = (floors.length - 1) * gap + tall;
    const unit = Math.max(3.2, (w + d) * COS / 40);
    const left = -d * COS - unit * 16;
    return {
        gap, unit, box: [left, -top - unit, w * COS - left + unit, (w + d) / 2 + top + unit * 3],
        label: (n) => { const [x, y] = iso(0, d, n * gap); return [x - 3, y]; },
    };
}

/* The factory as it stands: machine rectangles from their map positions (metres), and the ground they cover. */
export function asBuiltPlan(machines) {
    const boxes = machines.map((m) => {
        const [w, d] = sizeOf(m.name);
        return {key: m.recipe ? keyOf(m.name, m.recipe) : '', x: m.x / 100 - w / 2, y: m.y / 100 - d / 2, w, d};
    });
    if (!boxes.length) return {boxes, w: 0, d: 0};
    const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
    return {
        boxes: boxes.map((b) => ({...b, x: b.x - x0, y: b.y - y0})),
        w: Math.max(...boxes.map((b) => b.x + b.w)) - x0,
        d: Math.max(...boxes.map((b) => b.y + b.d)) - y0,
    };
}

const round = (v) => Math.round(v * 100) / 100;

/* The export file, in the shape of src/model.js rebuild.json (its balance() accepts it when nothing is short). */
export function exportOf(name, lines, built) {
    const rows = balanceOf(lines, built);
    return {
        name,
        lines: lines.map((l) => ({kind: l.building, recipe: l.recipe, count: l.count, clock: round(l.clock), floor: l.floor,
            in: Object.fromEntries(l.in), out: Object.fromEntries(l.out)})),
        inputs: Object.fromEntries(rows.filter((r) => r.comesIn || r.arrives > TOL).map((r) => [r.item, round(r.arrives)])),
    };
}

export const taskText = (name, l) => `${name}: ${l.count} × ${l.building} for ${outputOf(l)} at ${Math.round(l.clock)}%, floor ${l.floor}`;
