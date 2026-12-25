// The 3D view's buildings, the part without three.js: which shape stands for which building, the shapes themselves
// (drawn from boxes and cylinders, no game art) and the belts as 3D segments.
//
// A part is [type, role, x, y, z, a, b, c, turn]: type 'b' box (a b c = width height depth), 'c' cylinder upright (a = radius,
// b = height), 'cx' / 'cz' cylinder lying along x / z (a = radius, b = length). Metres, origin at the middle of the foot,
// front towards +z. role: body | trim | light | void | state (the part that takes the machine's state colour).

const feet = [['b', 'trim', -4.2, 0, -3.8, 1.4, 0.5, 1.6], ['b', 'trim', 4.2, 0, -3.8, 1.4, 0.5, 1.6], ['b', 'trim', -4.2, 0, 3.8, 1.4, 0.5, 1.6], ['b', 'trim', 4.2, 0, 3.8, 1.4, 0.5, 1.6]];
const door = (x, y, z, w, h) => [['b', 'trim', x, y - 0.3, z, w + 1, h + 0.6, 0.5], ['b', 'void', x, y, z + 0.15, w, h, 0.5]];
const mast = (x, y, z, h = 2.4) => [['c', 'trim', x, y, z, 0.12, h], ['c', 'state', x, y + h, z, 0.3, 0.5]];

export const SHAPES = {
    Smelter: [['b', 'state', 0, 0, 0, 9.4, 0.5, 10], ...feet,
        ['b', 'body', 0, 0.5, 1.3, 7.4, 3.6, 6.2], ...door(0, 1, 4.45, 5, 2.4), ['b', 'trim', 0, 4.1, 1.3, 7.8, 0.5, 6.6],
        ['b', 'body', 0, 4.6, -2.6, 6.2, 5.2, 3.6], ['b', 'body', 1.2, 9.8, -2.6, 3.6, 1.6, 3.2], ['b', 'light', -1.7, 4.6, -0.7, 1, 6.4, 0.5],
        ...[0, 1, 2, 3, 4].map((i) => ['b', 'trim', 3.95, 1.1 + i * 0.6, 1.3, 0.5, 0.3, 5]),
        ['c', 'light', -3.2, 4.6, 1.5, 0.45, 4.2], ...mast(-3.8, 4.6, 3.8, 2.2)],
    Constructor: [['b', 'state', 0, 0, 0, 10, 0.5, 10], ...feet,
        ['b', 'body', 0, 0.5, 0, 8, 3.6, 7.6], ...door(-0.6, 1, 3.95, 4.6, 2.5), ['b', 'trim', 0, 4.1, 0, 8.6, 0.6, 8.2],
        ...[[-3.2, -3], [3.2, -3], [-3.2, 3], [3.2, 3]].map(([x, z]) => ['c', 'light', x, 4.7, z, 0.75, 2.8]),
        ['b', 'trim', 0, 7.5, 0, 8.4, 1.3, 8], ['b', 'body', 0, 8.8, 0, 6.2, 0.8, 6],
        ['b', 'trim', 4.9, 4.7, 2.6, 0.7, 0.7, 2.6], ['b', 'light', 4.9, 4.2, 4.2, 0.9, 0.9, 1.6, 0.7], ['b', 'body', 4.4, 6.3, -2, 0.6, 1.4, 0.6],
        ...mast(-3.6, 8.8, -3.4, 1.8)],
    Assembler: [['b', 'state', 0, 0, 0, 10.6, 0.5, 11], ...feet,
        ['b', 'body', 0, 0.5, 0, 9.2, 2.6, 10], ...door(-2.4, 1, 5.05, 3.2, 1.9), ...door(2.4, 1, 5.05, 3.2, 1.9), ['b', 'trim', 0, 3.1, 0, 9.8, 0.5, 10.4],
        ['b', 'trim', -4.4, 3.6, 0, 1.1, 4.6, 1.3], ['b', 'trim', 4.4, 3.6, 0, 1.1, 4.6, 1.3], ['b', 'trim', 0, 8.2, 0, 7.8, 1, 1.3],
        ['b', 'trim', -3.6, 7.2, 0, 2.4, 1, 1.3, 0.7], ['b', 'trim', 3.6, 7.2, 0, 2.4, 1, 1.3, -0.7],
        ['b', 'body', 0, 3.6, 0, 7.6, 4, 1], ['cz', 'light', 0, 4.4, -0.2, 2.4, 2.4], ['cz', 'void', 0, 4.8, 1.6, 1.4, 0.5],
        ['b', 'body', 0, 3.6, 3.6, 5.8, 1.4, 2.4], ...mast(4.6, 8.2, -0.2, 1.8)],
    Foundry: [['b', 'state', 0, 0, 0, 10.6, 0.5, 9.4], ...feet,
        ['b', 'body', 0, 0.5, 0.4, 10, 3.9, 7.8], ...door(-2.6, 1, 4.35, 3.4, 2.5), ...door(2.6, 1, 4.35, 3.4, 2.5), ['b', 'trim', 0, 4.4, 0.4, 10.4, 0.5, 8.2],
        ...[0, 1, 2, 3, 4, 5].map((i) => ['b', 'light', -4.4 + i * 1.76, 4.9, 0.4, 0.9, 0.2, 7]),
        ['b', 'body', -2.6, 4.9, -2.5, 4.4, 5.2, 3.4], ['b', 'trim', -2.6, 10.1, -2.5, 5, 0.5, 3.8], ['b', 'trim', 2, 4.9, -2.7, 4.4, 2.6, 3], ['b', 'light', -4.7, 4.9, -0.8, 1, 7, 0.5],
        ...mast(4.8, 4.9, 3.2, 2.2)],
    Refinery: [['b', 'state', 0, 0, 0, 9.6, 0.5, 10], ...feet,
        ['b', 'body', 0, 0.5, 0, 8, 3.6, 8.4], ...door(0, 1, 4.35, 3.4, 2.4), ['cx', 'light', 0, 0.9, 4.9, 0.8, 8],
        ['b', 'trim', 0, 4.1, 0, 8.6, 0.5, 9], ['b', 'body', -0.8, 4.6, -1.2, 6, 3.6, 5.6], ['c', 'trim', 2.4, 4.6, 2.2, 1.9, 4.4],
        ['b', 'trim', 0, 8.2, -1.2, 6.6, 0.4, 6.2], ['c', 'body', 2.4, 9, 2.2, 1.7, 1.6],
        ['c', 'light', -2.6, 8.4, -1.8, 0.55, 6.2], ['c', 'trim', -2.6, 14.6, -1.8, 0.75, 0.5], ['c', 'light', -2.6, 8.4, 2.8, 0.4, 2.6], ...mast(3.8, 4.6, -3.4, 2)],
    Miner: [['c', 'state', 0, 0, 0, 3.4, 0.5], ['c', 'void', 0, 0.5, 0, 1.6, 3],
        ...[[-2, -2], [2, -2], [-2, 2], [2, 2]].map(([x, z]) => ['b', 'trim', x, 0.5, z, 0.5, 10.5, 0.5]),
        ...[2.8, 5.6, 8.4].flatMap((y) => [['b', 'trim', 0, y, -2, 4.5, 0.35, 0.35], ['b', 'trim', 0, y, 2, 4.5, 0.35, 0.35], ['b', 'trim', -2, y, 0, 0.35, 0.35, 4.5], ['b', 'trim', 2, y, 0, 0.35, 0.35, 4.5]]),
        ['b', 'body', 0, 11, 0, 3, 1.6, 3], ['c', 'light', 0, 6.4, 0, 0.7, 4.6], ['b', 'light', 0, 9.2, 0, 1.4, 1.8, 1.4],
        ['b', 'body', -3.4, 0.5, 3, 3, 2.4, 3.4], ['b', 'trim', -3.4, 2.9, 3, 3.3, 0.35, 3.7], ...mast(-4.4, 3.2, 3.8, 2)],
    Generator: [['b', 'state', 0, 0, 0, 10.6, 0.5, 8.4], ...feet.map((f) => [f[0], f[1], f[2] * 1.1, f[3], f[4] * 0.75, f[5], f[6], f[7]]),
        ['b', 'body', 1.2, 0.5, 0, 8.2, 3.8, 6.8], ...door(2.2, 1, 3.55, 3.6, 2.3), ['b', 'trim', 1.2, 4.3, 0, 8.6, 0.5, 7.2],
        ['b', 'body', -3.7, 0.5, -0.4, 2.8, 12.4, 3.2], ['b', 'trim', -3.7, 8.2, -0.4, 3.1, 0.45, 3.5], ['b', 'light', -3.7, 12.9, -0.4, 2.4, 0.3, 2.6],
        ...[0, 1, 2].map((i) => ['c', 'light', -0.4 + i * 2.1, 4.8, -1.2, 0.55, 2.6]), ['b', 'trim', 1.7, 4.8, 1.6, 5, 1.1, 2],
        ['cx', 'void', -4.9, 0.9, 3.2, 1.3, 0.6]],
    Container: [['b', 'state', 0, 0, 0, 10.6, 0.5, 6], ['b', 'body', 0, 0.5, 0, 10, 4.2, 5.4], ['b', 'trim', 0, 4.7, 0, 10.3, 0.5, 5.7],
        ...[-3.6, -1.8, 0, 1.8, 3.6].map((x) => ['b', 'trim', x, 0.8, 2.75, 0.6, 3.5, 0.35]), ['b', 'trim', 0, 5.2, 0, 4.6, 0.3, 5.8], ...door(-4.2, 1, 2.8, 1.7, 2.4), ['b', 'trim', 4.9, 0.5, 3, 0.35, 4.5, 0.35]],
    Generic: [['b', 'state', 0, 0, 0, 9, 0.5, 9], ['b', 'body', 0, 0.5, 0, 8, 5, 8], ['b', 'trim', 0, 5.5, 0, 8.4, 0.5, 8.4], ...door(0, 1, 4.1, 3.6, 2.4)],
};

export const NAMES = {
    Smelter: 'Smelter', Constructor: 'Constructor', Assembler: 'Assembler / Manufacturer', Foundry: 'Foundry', Refinery: 'Refinery / Blender',
    Miner: 'Miner / Pump', Generator: 'Generator', Container: 'Storage', Generic: 'Other building',
};

/** The shape that stands for a building class (Build_ConstructorMk1_C) or, failing that, a building name. */
export function kindOfBuilding(cls, name = '') {
    const s = `${cls ?? ''} ${name}`;
    const tests = [
        ['Smelter', /Smelter/i], ['Foundry', /Foundry/i], ['Constructor', /Constructor/i],
        ['Assembler', /Assembler|Manufacturer|Converter|QuantumEncoder|HadronCollider/i], ['Refinery', /Refinery|Blender|Packager/i],
        ['Miner', /Miner|OilPump|WaterPump|Fracking/i], ['Generator', /Generator/i], ['Container', /Storage|Tank/i],
    ];
    return tests.find(([, re]) => re.test(s))?.[0] ?? 'Generic';
}

/* Buildings whose class is not their name in the game. */
const CLASS_NAMES = new Map([['refinery', 'oilrefinery'], ['particleaccelerator', 'hadroncollider']]);

/** The class out of `classes` (Build_SmelterMk1_C) of a building known by its name in the game (Smelter), or null. */
export function classNamed(name, classes) {
    const plain = String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
    const want = CLASS_NAMES.get(plain) ?? plain;
    return classes.find((c) => c.replace(/^Build_|(Mk1)?_C$/g, '').toLowerCase() === want) ?? null;
}

/**
 * Turns the triangles of a model around, in place, when they face against its normals: the exported models have them inside
 * out, so only the unlit far side of a machine was drawn. Both are plain lists, three corners of x, y, z per triangle.
 */
export function faceOut(position, normal) {
    let sum = 0;
    for (let i = 0; i < position.length; i += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = position.subarray(i, i + 9);
        const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
        sum += Math.sign((uy * vz - uz * vy) * normal[i] + (uz * vx - ux * vz) * normal[i + 1] + (ux * vy - uy * vx) * normal[i + 2]);
    }
    if (sum >= 0) return false;
    for (const list of [position, normal]) {
        for (let i = 0; i < list.length; i += 9) {
            for (let k = 3; k < 6; k++) [list[i + k], list[i + k + 3]] = [list[i + k + 3], list[i + k]];
        }
    }
    return true;
}

/**
 * Turn of a machine whose belts leave towards +z, on a ground plan where it takes `w` by `d` metres (d along the belts), for a
 * model of `sx` by `sz` metres. Most models are long along Unreal's Y and give at -Y (docs/3d-view.md); one that fits the
 * plan only on its side gives at its front, +X.
 */
export const planTurn = ([sx, sz], [w, d]) => (Math.abs(sx - w) + Math.abs(sz - d) <= Math.abs(sx - d) + Math.abs(sz - w) ? Math.PI : -Math.PI / 2);

/** The tallest point of a shape in metres. */
export const heightOf = (kind) => Math.max(...SHAPES[kind].filter((p) => p[1] !== 'void').map((p) => p[3] + (p[0] === 'b' || p[0] === 'c' ? p[6] : p[0] === 'cx' || p[0] === 'cz' ? p[5] * 2 : 0)));

/** The state colours of a machine (the same as the Predicted speed layer on the 2D map). */
export const STATE_COLOR = {full: '#d4d4d4', waiting: '#8f8f94', slow: '#ff6f00', unpowered: '#ff4d4f', off: '#4a4a50', none: '#6b6b70'};

/**
 * The machines of a Predicted speed answer that can stand in the 3D view: those the save holds, since only they have a
 * height and a turn. [{ id, kind, x, y, z, yaw, state, rate, unit }], metres.
 */
export function unitsOf(F) {
    const out = [];
    for (const u of F?.units ?? []) {
        const p = u.p;
        if (!p || !Number.isFinite(p.z) || !u.xy) continue;
        out.push({id: u.id, kind: kindOfBuilding(p.cls, p.building), cls: p.cls, x: u.xy[0], y: u.xy[1], z: p.z, yaw: p.yaw ?? 0, state: p.state ?? 'none', rate: p.rate ?? 0, unit: u});
    }
    return out;
}

/**
 * One belt as 3D segments [x0, y0, z0, x1, y1, z1], metres. A belt without heights gives none; a lone lift (one point and
 * two heights) goes straight up.
 */
export function beltSegments(b) {
    const p = b.p;
    const z = b.z;
    if (!z || !p) return [];
    const n = p.length / 2;
    if (n === 1 && z.length === 2) return [[p[0], p[1], z[0], p[0], p[1], z[1]]];
    if (z.length !== n) return [];
    const out = [];
    for (let i = 1; i < n; i++) out.push([p[2 * i - 2], p[2 * i - 1], z[i - 1], p[2 * i], p[2 * i + 1], z[i]]);
    return out;
}

/**
 * Which side of a machine its belts leave and arrive on, from the save alone. For each building class: the mean angle
 * (degrees) of the belt ends that leave the machine (`out`) and that arrive (`in`), in the machine's own frame where 0 is
 * its forward axis (Unreal +X) and angles turn the way yaw turns. Compares with the way a model is turned in the view.
 */
export function portSides(F) {
    const byId = new Map();
    for (const u of F?.units ?? []) if (u.p && u.xy) byId.set(u.id, u);
    const acc = {};
    const add = (cls, key, ang) => {
        const a = (acc[cls] ??= {in: [0, 0, 0], out: [0, 0, 0]})[key];
        a[0] += Math.cos(ang);
        a[1] += Math.sin(ang);
        a[2] += 1;
    };
    for (const b of F?.belts ?? []) {
        const p = b.p;
        if (!p || p.length < 2) continue;
        const out = byId.get(b.from);
        const into = byId.get(b.to);
        if (out && out.p.cls) add(out.p.cls, 'out', Math.atan2(p[1] - out.xy[1], p[0] - out.xy[0]) - (out.p.yaw ?? 0));
        if (into && into.p.cls) add(into.p.cls, 'in', Math.atan2(p[p.length - 1] - into.xy[1], p[p.length - 2] - into.xy[0]) - (into.p.yaw ?? 0));
    }
    const deg = ([c, s, n]) => (n ? {deg: Math.round((Math.atan2(s, c) * 180) / Math.PI), n, spread: Math.round((1 - Math.hypot(c, s) / n) * 100) / 100} : null);
    // Arrive and leave sit on opposite sides (about 180 apart): at the ends of a long machine, or its back and front.
    const apart = (a, b) => (a && b ? Math.abs((((a.deg - b.deg) % 360) + 360) % 360 - 180) <= 30 : null);
    return Object.fromEntries(Object.entries(acc).map(([cls, v]) => [cls, {in: deg(v.in), out: deg(v.out), opposite: apart(deg(v.in), deg(v.out))}]));
}

/**
 * Turn about the vertical axis (radians, three.js sense) that puts a building in the scene. The scene uses (x, z, y) of
 * Unreal's (x, y, z), the same swap the exporter applies to a model, so a model keeps its handedness and turns by minus the
 * yaw. The hand-built shapes face +Z, a quarter turn from an exported model's +X.
 */
export const turnOf = (yaw, ownModel) => (ownModel ? 0 : Math.PI / 2) - yaw;

/** Unreal point (cm or m, left handed) to the scene's axes, as the exporter and the view both do it. */
export const toScene = ([x, y, z]) => [x, z, y];

/** A scene point turned about the vertical axis by `turn`, as `Object3D.rotation.y` does. */
export const turned = ([x, y, z], turn) => [x * Math.cos(turn) + z * Math.sin(turn), y, -x * Math.sin(turn) + z * Math.cos(turn)];

/** How fast a right-drag turns the camera at a zoom (px per metre): full speed zoomed out, slower the closer you are. */
export const turnSpeed = (zoom) => Math.min(1, Math.max(0.35, zoom ** -0.25));
