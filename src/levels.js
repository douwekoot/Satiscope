// Floors of an area: the height levels its machines, generators, extractors and storage stand on.
// Automatic split: an area with a Personnel Elevator gets one floor per elevator stop (the stop's name is the floor's
// name); every other area gets levels merged when they are within MERGE_CM of each other (storage shelves stack in 4 m
// steps; a gap of that size is one floor, not six). Heights are cm like the rest of the live data.
// Machines on one floor share the same Z (the foundation top), so no tuning is needed for machine levels.

export const MERGE_CM = 450;
export const FEW_ITEMS = 3; // below this a floor is flagged `few` (stairs, a lone constructor), not dropped
const MATCH_CM = 30000; // a saved floor name belongs to the floor whose centre is this near (xy) ...
const MATCH_Z_CM = 300; // ... and whose bottom is this near (z)

const arr = (v) => (Array.isArray(v) ? v : []);

function byGap(items, gap) {
    const out = [];
    for (const m of [...items].sort((a, b) => a.z - b.z)) {
        const f = out.at(-1);
        if (f && m.z - f.top <= gap) {
            f.list.push(m);
            f.top = m.z;
        } else out.push({list: [m], top: m.z, stop: null});
    }
    return out;
}

function byLifts(items, lifts) {
    const groups = new Map();
    for (const m of items) {
        const e = lifts.reduce((b, x) => (Math.hypot(x.x - m.x, x.y - m.y) < Math.hypot(b.x - m.x, b.y - m.y) ? x : b));
        const stop = [...e.stops].reverse().find((s) => s.z <= m.z + 100) || e.stops[0];
        const key = Math.round(stop.z / 100);
        if (!groups.has(key)) groups.set(key, {list: [], top: 0, stop});
        groups.get(key).list.push(m);
    }
    return [...groups.values()].sort((a, b) => a.stop.z - b.stop.z);
}

/**
 * @param items  [{ id, layer: factories|generators|extractors|storage, x, y, z, state }] (cm)
 * @param lifts  elevatorsOf() result near the area ([] = none)
 * @param names  saved floor names [{ x, y, z, name }] (cm) of this world
 * @returns floors, lowest first: { id, number, z0, z1 (m), name (yours, else the elevator stop's, else ''), stopName,
 *   x, y (centre, cm), ids, machines, producing, storage, few }
 */
export function floorLevels(items, lifts = [], names = []) {
    const list = arr(items).filter((m) => Number.isFinite(m.z) && Number.isFinite(m.x) && Number.isFinite(m.y));
    if (!list.length) return [];
    const groups = lifts.length ? byLifts(list, lifts) : byGap(list, MERGE_CM);
    const saved = arr(names).filter((n) => n && Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z) && n.name);
    return groups.map(({list: l, stop}, i) => {
        const zs = l.map((m) => m.z);
        const x = Math.round(l.reduce((a, m) => a + m.x, 0) / l.length), y = Math.round(l.reduce((a, m) => a + m.y, 0) / l.length);
        const z0 = Math.min(...zs);
        const mine = saved
            .filter((n) => Math.abs(n.z - z0) <= MATCH_Z_CM && Math.hypot(n.x - x, n.y - y) <= MATCH_CM)
            .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
        const machines = l.filter((m) => m.layer !== 'storage');
        return {
            id: `${Math.round(z0 / 100)}`, // metres; unique within an area
            number: i + 1,
            z0: Math.round(z0 / 100),
            z1: Math.round(Math.max(...zs) / 100),
            name: mine?.name || stop?.name || '',
            stopName: stop?.name || '',
            named: !!mine,
            x, y,
            ids: l.map((m) => m.id),
            machines: machines.length,
            producing: machines.filter((m) => m.state === 'producing').length,
            storage: l.length - machines.length,
            few: l.length < FEW_ITEMS,
        };
    });
}

/** The key a client sends to name a floor: where it sits now. */
export const floorAnchor = (f) => ({x: f.x, y: f.y, z: f.z0 * 100});
