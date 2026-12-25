// 3D factory models: the as-built extract from a save (plus live rates) and the balance check for rebuild designs.
// Output feeds public/model.html. Units: metres, x east, y south, z up, origin at the area's low corner.
// See scripts/model-extract.js (writes public/models/<slug>/as-built.json) and test/models.test.js.

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const m1 = (cm) => Math.round(cm / 10) / 10; // cm -> m, 0.1 m
const r2 = (n) => Math.round(n * 100) / 100;

export const slugOf = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Belt capacity per tier (items/min), lifts share it. Pipes: Mk1 300, Mk2 600 m³/min. */
export const BELT = {1: 60, 2: 120, 3: 270, 4: 480, 5: 780, 6: 1200};
export const PIPE = {1: 300, 2: 600};
export const RAW = new Set([
    'Iron Ore', 'Copper Ore', 'Limestone', 'Coal', 'Caterium Ore', 'Raw Quartz', 'Sulfur', 'Bauxite', 'Uranium',
    'SAM', 'Crude Oil', 'Water', 'Nitrogen Gas',
]);

const className = (typePath) => String(typePath || '').split('.').pop();

// Category and footprint (w across x, d across y before yaw, h up; metres) per class.
const SHAPES = [
    [/Build_Smelter/i, 'machine', [6, 9, 9]],
    [/Build_Foundry/i, 'machine', [10, 9, 9]],
    [/Build_Constructor/i, 'machine', [8, 10, 8]],
    [/Build_Assembler/i, 'machine', [10, 15, 11]],
    [/Build_Manufacturer/i, 'machine', [18, 20, 12]],
    [/Build_OilRefinery/i, 'machine', [10, 20, 31]],
    [/Build_Packager/i, 'machine', [8, 8, 12]],
    [/Build_Blender/i, 'machine', [18, 16, 15]],
    [/Build_(HadronCollider|QuantumEncoder|Converter)/i, 'machine', [24, 38, 32]],
    [/Build_Miner/i, 'extractor', [6, 14, 18]],
    [/Build_(OilPump|WaterPump|FrackingExtractor)/i, 'extractor', [20, 20, 20]],
    [/Build_Generator/i, 'generator', [20, 26, 30]],
    [/Build_(Storage|IndustrialTank|PipeStorageTank)/i, 'storage', [5, 10, 4]],
    [/Build_ConveyorAttachment(Splitter|Merger)/i, 'junction', [2, 2, 2]],
    [/Build_ConveyorPole|Build_ConveyorCeiling|Build_ConveyorWall/i, 'support', [1, 1, 1]],
    [/Build_PowerPole|Build_PowerTower|Build_PowerSwitch|Build_PowerStorage/i, 'power', [1, 1, 8]],
    [/Build_PipelinePump|Build_PipelineJunction|Build_PipelineSupport|Build_PipeSupport/i, 'support', [1, 1, 1]],
    [/Build_TrainStation|Build_TrainDocking|Build_TrainPlatform/i, 'station', [16, 32, 6]],
];

// Lightweight buildables (foundations, walls, ramps, pillars, beams): size from the class name, e.g. Foundation_8x4.
function lightShape(cls) {
    const dims = /_(\d+)x(\d+)/.exec(cls);
    const a = dims ? Number(dims[1]) : 8;
    const b = dims ? Number(dims[2]) : 1;
    if (/Wall|Fence|Railing|Barrier|Window|Door|Gate/i.test(cls)) return ['wall', [a, 0.5, b]];
    if (/Ramp|Stair/i.test(cls)) return ['ramp', [a, a, b]];
    if (/Foundation|Floor|Quarter|Frame/i.test(cls)) return ['foundation', [a, a, b]];
    if (/Pillar|Beam|Column/i.test(cls)) return ['pillar', [1, 1, 4]];
    if (/Roof|Ceiling/i.test(cls)) return ['foundation', [a, a, 0.5]];
    return ['deco', [1, 1, 1]];
}

const niceName = (cls) =>
    cls.replace(/^(Build_|BP_)/, '').replace(/_C$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ Mk1$/, '').replace(/ 0\d$/, '').replace(/^Oil Refinery$/, 'Refinery');
const recipeName = (p) => {
    const c = className(p?.pathName ?? p);
    return c ? c.replace(/^Recipe_(Alternate_)?/, (_, alt) => (alt ? 'Alternate: ' : '')).replace(/_C$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2') : undefined;
};

/** Yaw in degrees (0 = +x, clockwise seen from above, as in Unreal) from a quaternion. */
export function yawOf(q) {
    if (!q || !Number.isFinite(q.w)) return 0;
    const y = (Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)) * 180) / Math.PI;
    return Math.round(((y % 360) + 360) % 360);
}

function rotate(v, q) {
    if (!q || !Number.isFinite(q.w)) return v;
    const {x: qx, y: qy, z: qz, w: qw} = q;
    const tx = 2 * (qy * v.z - qz * v.y), ty = 2 * (qz * v.x - qx * v.z), tz = 2 * (qx * v.y - qy * v.x);
    return {
        x: v.x + qw * tx + (qy * tz - qz * ty),
        y: v.y + qw * ty + (qz * tx - qx * tz),
        z: v.z + qw * tz + (qx * ty - qy * tx)
    };
}

const tr = (o) => (Number.isFinite(o?.transform?.translation?.x) ? o.transform.translation : null);

// Spline points in world cm, with z.
function spline3(o) {
    const prop = o?.properties?.mSplineData;
    const values = prop?.values ?? prop?.value?.values ?? (Array.isArray(prop) ? prop : null);
    const t = tr(o);
    if (!Array.isArray(values) || !t) return null;
    const pts = [];
    for (const v of values) {
        const loc = v?.properties?.Location?.value ?? v?.value?.properties?.Location?.value;
        if (!loc || !Number.isFinite(loc.x)) continue;
        const w = rotate({x: loc.x, y: loc.y, z: loc.z ?? 0}, o.transform.rotation);
        pts.push({x: t.x + w.x, y: t.y + w.y, z: t.z + w.z});
    }
    return pts.length >= 2 ? pts : null;
}

/** Every object of a parsed save, flattened across levels. */
export function saveObjects(save) {
    const levels = Array.isArray(save?.levels) ? save.levels : Object.values(save?.levels || {});
    return levels.flatMap((l) => l?.objects || []);
}

const inBox = (p, b) => p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3];

/**
 * The as-built model of one area.
 * @param objects parsed save objects
 * @param area live area ({ id, name, box: [x0,y0,x1,y1] cm, flows })
 * @param live live layers ({ factories, extractors, generators, storage }) for state and rates, matched by id
 * @param opts { padCm } margin around the area box (default 16 m)
 */
export function extractArea(objects, area, live = {}, {padCm = 1600} = {}) {
    const box = [area.box[0] - padCm, area.box[1] - padCm, area.box[2] + padCm, area.box[3] + padCm];
    const liveById = new Map();
    for (const key of ['factories', 'extractors', 'generators', 'storage']) for (const p of arr(live[key])) if (p?.id) liveById.set(String(p.id), p);
    const raw = [];
    const lines = [];
    for (const o of objects) {
        const special = o?.specialProperties;
        if (special?.type === 'BuildableSubsystemSpecialProperties') {
            for (const b of arr(special.buildables)) {
                const cls = className(b.typeReference?.pathName);
                const [cat, size] = lightShape(cls);
                for (const i of arr(b.instances)) {
                    const t = i?.transform?.translation;
                    if (!t || !inBox(t, box)) continue;
                    raw.push({cat, kind: niceName(cls), size, t, yaw: yawOf(i.transform.rotation)});
                }
            }
            continue;
        }
        const cls = className(o?.typePath);
        if (!/^Build_/.test(cls)) continue;
        const belt = /Build_Conveyor(Belt|Lift)Mk(\d)/i.exec(cls);
        const pipe = /Build_Pipeline(Mk2)?(?!Pump|Junction|Support)/i.exec(cls);
        if (belt || (pipe && /^Build_Pipeline(Mk2)?_C$/i.test(cls))) {
            const pts = spline3(o);
            const t = tr(o);
            if (belt && /Lift/i.test(belt[1]) && t && !pts) {
                // Lifts carry their top in mTopTransform; fall back to a short vertical stub.
                const top = o.properties?.mTopTransform?.value?.properties?.Translation?.value;
                const w = top ? rotate(top, o.transform.rotation) : {x: 0, y: 0, z: 400};
                const p = [t, {x: t.x + w.x, y: t.y + w.y, z: t.z + w.z}];
                if (p.some((q) => inBox(q, box))) lines.push({t: 'lift', tier: Number(belt[2]), p});
                continue;
            }
            if (!pts || !pts.some((q) => inBox(q, box))) continue;
            lines.push(belt ? {
                t: belt[1].toLowerCase() === 'lift' ? 'lift' : 'belt',
                tier: Number(belt[2]),
                p: pts
            } : {t: 'pipe', tier: pipe[1] ? 2 : 1, p: pts});
            continue;
        }
        const t = tr(o);
        if (!t || !inBox(t, box)) continue;
        const shape = SHAPES.find(([re]) => re.test(cls));
        if (!shape) continue;
        const id = String(o.instanceName || '').split('.').pop();
        const item = {cat: shape[1], kind: niceName(cls), size: shape[2], t, yaw: yawOf(o.transform.rotation), id};
        const rec = o.properties?.mCurrentRecipe?.value;
        if (rec) item.recipe = recipeName(rec);
        const pot = o.properties?.mCurrentPotential?.value;
        if (Number.isFinite(pot)) item.clock = Math.round(pot * 100);
        raw.push(item);
    }
    // Origin: low corner of everything found (cm).
    // Loops, not Math.min(...list): a big base has more pieces than a call takes arguments.
    const origin = {x: Infinity, y: Infinity, z: Infinity};
    const lowest = (p) => {
        for (const k of ['x', 'y', 'z']) origin[k] = Math.min(origin[k], p[k]);
    };
    for (const b of raw) lowest(b.t);
    for (const l of lines) l.p.forEach(lowest);
    const loc = (p) => [m1(p.x - origin.x), m1(p.y - origin.y), m1(p.z - origin.z)];
    const buildings = raw.map((b) => {
        const out = {t: b.cat, kind: b.kind, at: loc(b.t), yaw: b.yaw, size: b.size};
        if (b.recipe) out.recipe = b.recipe;
        if (b.clock !== undefined) out.clock = b.clock;
        const l = b.id && liveById.get(b.id);
        if (l) {
            if (l.recipe) out.recipe = l.recipe;
            if (l.kind) out.kind = l.kind;
            if (l.state) out.state = l.state;
            if (Number.isFinite(l.productivity)) out.productivity = l.productivity;
            if (Number.isFinite(l.speed) && l.speed > 0) out.clock = l.speed;
            if (l.rates) out.rates = l.rates;
        }
        return out;
    });
    const size = [0, 0, 0];
    const grow = (at, h) => at.forEach((v, i) => {
        size[i] = Math.max(size[i], v + (i === 2 ? h : 0));
    });
    for (const b of buildings) grow(b.at, b.size[2]);
    for (const l of lines) for (const p of l.p) grow(loc(p), 0);
    return {
        areaId: area.id,
        name: area.name,
        slug: slugOf(area.name),
        origin: {x: Math.round(origin.x), y: Math.round(origin.y), z: Math.round(origin.z)},
        size,
        counts: countBy(buildings),
        buildings,
        lines: lines.map((l) => ({t: l.t, tier: l.tier, p: l.p.map(loc)})),
        flows: area.flows,
    };
}

function countBy(buildings) {
    const c = {};
    for (const b of buildings) c[b.t] = (c[b.t] || 0) + 1;
    return c;
}

/**
 * Check a rebuild design (public/models/<slug>/rebuild.json).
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
