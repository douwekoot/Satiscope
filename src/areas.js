// Map layers -> factory areas with the work each one needs (the map's Work layer).
// The world-specific parts (hub name, stock floor, storage halls, suppliers, local parts) come from the
// "areas" section of companion.config.json; see companion.config.example.json.
// Works on liveLayers() output (live FRM) and on save layers (no states, power or height: fewer tasks).
import {floorLevels} from './levels.js';
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export const PHASES = [
    ['power', 'Power: own circuit and battery bank per factory'],
    ['floors', 'Clear unused floors and storage'],
    ['stock', 'Outposts'],
    ['local', 'Make parts on the floor that uses them'],
    ['ore', 'Miners: connect idle ones, replace Mk.1'],
    ['fix', 'Fix inefficient factories'],
];

/** Phases with labels for these options (the map shows them in this order). */
export function phasesOf(opts = {}) {
    const o = {...DEFAULTS, ...opts};
    return PHASES
        .filter(([k]) => k !== 'local' || o.localParts)
        .map(([k, label]) => [k, k === 'stock' ? (o.stockFloor ? `Outposts deliver to ${o.stockFloor}` : 'Outposts: remove obsolete ones') : label]);
}

const DEFAULTS = {
    linkM: 150, // machines closer than this (metres, horizontal) belong to the same area
    floorGapM: 3, // a height jump larger than this starts a new floor
    smallArea: 10, // fewer production machines than this: scattered production
    ownCircuitMw: 50, // production areas with a peak above this get their own battery-backed circuit
    splitMachines: 40, // ... and above this many machines (or 2+ floors) get switched sections
    floorMin: 3, // floors with fewer machines are ignored (stairs, a lone constructor)
    floorRunningPct: 25, // a floor where fewer than this % of machines produce is "barely used"
    idlePct: 20, // idle share that makes an area inefficient
    blockedPct: 50, // backed-up share that makes an area overbuilt
    starvedPct: 80, // a producing machine below this productivity is short of input
    staleMin: 30, // storage whose contents have not changed for this long counts as unused
    // Elevator stops whose storage hall spans the whole area width (for example "Factory Storage").
    halls: [],
    storageMin: 3, // floors or areas with fewer storages get no storage task
    storageUnusedPct: 50, // ... and a storage task once at least this share is unused
    // Name for the hub: the production area with 80+ machines on 3+ floors (else the largest one).
    hubName: 'Main factory',
    // Hub floor (elevator stop name) where outposts deliver their products as building stock. null: no stock tasks.
    stockFloor: null,
    // Outpost area names that supply the hub or power plants instead of the stock floor (no stock task).
    suppliers: [],
    // true: each hub floor should make the parts it takes in (raw resources and supplier products excepted).
    localParts: false,
};

const GEN_SHORT = [
    [/coal/i, 'Coal'], [/fuel/i, 'Fuel'], [/nuclear/i, 'Nuclear'], [/geothermal/i, 'Geothermal'],
    [/biomass/i, 'Biomass'], [/alien|ficsonium|converter/i, 'Alien'],
];
const OLD_GENS = /biomass/i;
const MINER = /^Miner/i;
const OLD_MINER = /Miner Mk.1/i;
// Raw resources: what the hub has to be fed from nodes, wells and extractors.
export const RAW = new Set([
    'Iron Ore', 'Copper Ore', 'Limestone', 'Coal', 'Caterium Ore', 'Raw Quartz', 'Sulfur', 'Bauxite', 'Uranium',
    'SAM', 'Crude Oil', 'Water', 'Nitrogen Gas',
]);
const r1 = (n) => Math.round(n * 10) / 10;

// What an area makes and needs at full speed: recipe lines, net outputs (made, not used here) and net inputs.
export function flowsOf(prod) {
    const made = {}, used = {}, lines = {};
    for (const m of prod) {
        for (const [name, n] of arr(m.rates?.out)) made[name] = (made[name] || 0) + num(n);
        for (const [name, n] of arr(m.rates?.in)) used[name] = (used[name] || 0) + num(n);
        if (!m.recipe) continue;
        const k = `${m.recipe}|${m.kind}`;
        lines[k] ??= {recipe: m.recipe, kind: m.kind, count: 0, perMin: 0};
        lines[k].count++;
        lines[k].perMin += num(arr(m.rates?.out)[0]?.[1]);
    }
    const net = (a, b) => Object.entries(a).map(([name, n]) => ({
        name,
        perMin: r1(n - (b[name] || 0))
    })).filter((x) => x.perMin > 0.05);
    return {
        recipes: Object.values(lines).map((l) => ({
            ...l,
            perMin: r1(l.perMin)
        })).sort((a, b) => b.count - a.count || String(a.recipe).localeCompare(String(b.recipe))),
        out: net(made, used).sort((a, b) => b.perMin - a.perMin),
        in: net(used, made).map((x) => ({
            ...x,
            raw: RAW.has(x.name)
        })).sort((a, b) => b.raw - a.raw || b.perMin - a.perMin),
    };
}

/** Per outpost (not a supplier): what it makes and whether the hub's stock floor holds it yet. */
export function stockList(areas, opts = {}) {
    const o = {...DEFAULTS, ...opts};
    const list = arr(areas);
    const hub = list.find((a) => a.hub);
    const want = String(o.stockFloor ?? '').toLowerCase();
    const floor = want ? hub?.floors?.find((f) => f.name?.toLowerCase() === want) : null;
    const held = new Set(arr(floor?.items));
    return {
        stockFloor: o.stockFloor || null,
        hub: hub?.name ?? null,
        floor: floor ? floorLabel(floor) : null,
        outposts: list.filter((a) => a.role === 'production' && !a.hub && !a.supplier).map((a) => ({
            id: a.id,
            name: a.name,
            slug: slugOf(a.name),
            makes: a.makes.map((name) => ({
                name,
                perMin: arr(a.flows?.out).find((x) => x.name === name)?.perMin ?? null,
                held: held.has(name)
            })),
        })),
    };
}

// 3D model slug of an area name (same as src/model.js slugOf).
const slugOf = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const genShort = (kind) => GEN_SHORT.find(([re]) => re.test(kind))?.[1] ?? 'Power';

/**
 * Area edits you made (Edit on the area card): [{ x, y, name?, box? }] in cm, remembered by where the area sat.
 * Each edit takes the group whose box holds its anchor (else the nearest centre within 300 m). With a box, every
 * machine, extractor and generator inside it moves into that group, and the group's own ones outside it form their
 * own areas again: exactly the machines inside your box count as that factory.
 */
export function applyEdits(groups, edits, linkCm = 15000) {
    const valid = edits.filter((e) => e && Number.isFinite(e.x) && Number.isFinite(e.y));
    if (!valid.length) return groups;
    const boxOf = (g) => [Math.min(...g.map((m) => m.x)), Math.min(...g.map((m) => m.y)), Math.max(...g.map((m) => m.x)), Math.max(...g.map((m) => m.y))];
    const inBox = (b, x, y, pad = 0) => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;
    for (const e of valid) {
        const live = groups.filter((g) => g.length && !g._edit);
        let target = live.filter((g) => inBox(boxOf(g), e.x, e.y, 2000))
            .sort((a, b) => b.length - a.length)[0];
        if (!target) {
            const d = (g) => Math.hypot(g.reduce((s, m) => s + m.x, 0) / g.length - e.x, g.reduce((s, m) => s + m.y, 0) / g.length - e.y);
            target = live.filter((g) => d(g) < 30000).sort((a, b) => d(a) - d(b))[0];
        }
        if (!target) continue;
        target._edit = e;
        if (!Array.isArray(e.box) || e.box.length !== 4) continue;
        const outside = [];
        for (let i = target.length - 1; i >= 0; i--) if (!inBox(e.box, target[i].x, target[i].y)) outside.push(...target.splice(i, 1));
        for (const g of groups) {
            if (g === target) continue;
            for (let i = g.length - 1; i >= 0; i--) if (inBox(e.box, g[i].x, g[i].y)) target.push(...g.splice(i, 1));
        }
        if (outside.length) groups.push(...cluster(outside, linkCm));
    }
    return groups.filter((g) => g.length);
}

// Single-linkage clustering on a grid. A cell is so small that everything in it is within `link` of each other, so a
// dense factory costs no pair tests inside a cell, and two cells already joined none between them.
function cluster(points, link) {
    const parent = points.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const size = link / 1.5; // diagonal 0.94 link; a link reaches at most two cells away
    const cells = new Map();
    points.forEach((p, i) => {
        const cx = Math.floor(p.x / size), cy = Math.floor(p.y / size);
        const k = `${cx},${cy}`;
        const cell = cells.get(k);
        if (cell) {
            parent[find(i)] = find(cell.ids[0]);
            cell.ids.push(i);
        } else cells.set(k, {cx, cy, ids: [i]});
    });
    for (const {cx, cy, ids} of cells.values()) {
        for (let dx = 0; dx <= 2; dx++) for (let dy = dx ? -2 : 1; dy <= 2; dy++) {
            const other = cells.get(`${cx + dx},${cy + dy}`);
            if (!other || find(ids[0]) === find(other.ids[0])) continue;
            const near = ids.some((i) => other.ids.some((j) => Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y) < link));
            if (near) parent[find(ids[0])] = find(other.ids[0]);
        }
    }
    const groups = new Map();
    points.forEach((p, i) => {
        const r = find(i);
        if (!groups.has(r)) groups.set(r, []);
        groups.get(r).push(p);
    });
    return [...groups.values()];
}

const tally = (list, fn) => {
    const out = {};
    for (const x of list) for (const k of [].concat(fn(x) ?? [])) if (k) out[k] = (out[k] || 0) + 1;
    return out;
};
const top = (counts, n = 3) => Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Elevator stops as absolute heights: { x, y, stops: [{ number, name, z }] } (FRM getElevators).
export function elevatorsOf(list) {
    return arr(list)
        .filter((e) => e?.location && arr(e.FloorStops).length)
        .map((e) => ({
            x: num(e.location.x),
            y: num(e.location.y),
            stops: arr(e.FloorStops).map((st, i) => ({
                number: i + 1,
                name: String(st?.Name ?? ''),
                z: num(e.location.z) + num(st?.Height)
            })),
        }));
}

// Storage halls: stops whose storage spans the whole area, from the stop up to that elevator's next stop.
function hallsOf(elevators, names) {
    const want = new Set(arr(names).map((n) => String(n).toLowerCase()));
    return elevators.flatMap((e) => e.stops
        .map((stop, i) => ({e, stop, top: e.stops[i + 1]?.z ?? Infinity}))
        .filter(({stop}) => want.has(stop.name.toLowerCase())));
}

// Each machine or storage gets the nearest elevator's highest stop at or below it (1 m tolerance).
// Storage inside a hall's height band belongs to the hall, whichever elevator is nearer.
function namedFloorsOf(items, elevators, halls = []) {
    const floors = new Map();
    for (const m of items) {
        if (!Number.isFinite(m.z)) continue;
        const hall = m.layer === 'storage' && halls.find((h) => m.z + 100 >= h.stop.z && m.z + 100 < h.top);
        const e = hall ? hall.e : elevators.reduce((b, x) => (Math.hypot(x.x - m.x, x.y - m.y) < Math.hypot(b.x - m.x, b.y - m.y) ? x : b));
        const stop = hall ? hall.stop : [...e.stops].reverse().find((st) => st.z <= m.z + 100) || e.stops[0];
        const key = `${e.x},${e.y},${stop.number}`;
        if (!floors.has(key)) floors.set(key, {stop, list: []});
        floors.get(key).list.push(m);
    }
    return [...floors.values()].sort((a, b) => a.stop.z - b.stop.z).map(({stop, list}) => ({
        number: stop.number,
        name: stop.name,
        heightM: Math.round(stop.z / 100),
        ...floorCounts(list),
    }));
}

// Counts per floor, plus its footprint [x0, y0, x1, y1] (cm) and member ids for the map's floor-stack section.
function floorCounts(list) {
    const machines = list.filter((m) => m.layer === 'factories');
    const storages = list.filter((m) => m.layer === 'storage');
    const xs = list.map((m) => m.x), ys = list.map((m) => m.y);
    return {
        machines: machines.length,
        producing: machines.filter((m) => m.state === 'producing').length,
        blocked: machines.filter((m) => m.state === 'blocked').length,
        ...storageCounts(storages),
        // Item names held in this floor's storage (stock floor check) and the parts its machines take in.
        // `contents` is display text, cut short; `stock` has every item.
        items: [...new Set(storages.flatMap((st) => (st.stock ? arr(st.stock).map(([name]) => name) : arr(st.contents).map((c) => String(c).replace(/\s+[\d.,]+$/, '')))))],
        takes: flowsOf(machines).in,
        box: list.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : null,
        ids: list.map((m) => m.id).filter(Boolean),
    };
}

function storageCounts(storages) {
    return {
        storages: storages.length,
        storageEmpty: storages.filter((st) => st.use === 'empty').length,
        storageStale: storages.filter((st) => st.use === 'stale').length,
    };
}

function floorsOf(machines, gapCm) {
    const withZ = machines.filter((m) => Number.isFinite(m.z)).sort((a, b) => a.z - b.z);
    const floors = [];
    for (const m of withZ) {
        const f = floors.at(-1);
        if (f && m.z - f.top <= gapCm) {
            f.list.push(m);
            f.top = m.z;
        } else floors.push({list: [m], top: m.z});
    }
    return floors.map((f) => ({heightM: Math.round(f.list[0].z / 100), ...floorCounts(f.list)}));
}

const isStarved = (m, o) => m.state === 'idle' || (m.state === 'producing' && Number.isFinite(m.productivity) && m.productivity < o.starvedPct);

export const floorLabel = (f) => (f.name ? `Floor ${f.number} ${f.name} (${f.heightM} m)` : `Floor at ${f.heightM} m`);

function nameOf(role, gens, prod, extr, makes, floors, hubName) {
    if (role === 'production' && prod.length >= 80 && floors >= 3) return hubName;
    if (role === 'power') return `${genShort(top(tally(gens, (g) => g.kind), 1)[0] || '')} power`;
    if (role === 'mining') return `${top(tally(extr, (e) => e.outputs), 1)[0] || 'Resource'} mining`;
    return `${makes[0] || top(tally(prod, (m) => m.recipe), 1)[0] || 'Mixed'} factory`;
}

/**
 * @param live  liveLayers() output: { factories, extractors, generators }
 * @param ctx   { circuits: getPower list, switches: getSwitches list, elevators: getElevators list }
 * @returns areas, largest first: { id, name, role, x, y, box, counts, tasks, ... }
 */
export function areasOf(live = {}, ctx = {}, opts = {}) {
    const o = {...DEFAULTS, ...opts};
    const prodAll = arr(live.factories).map((m) => ({...m, layer: 'factories'}));
    const extrAll = arr(live.extractors).map((m) => ({...m, layer: 'extractors'}));
    const gensAll = arr(live.generators).map((m) => ({...m, layer: 'generators'}));
    const all = [...prodAll, ...extrAll, ...gensAll].filter((m) => Number.isFinite(m.x) && Number.isFinite(m.y));
    if (!all.length) return [];
    const hasStates = all.some((m) => m.state && m.state !== 'off');
    const switches = arr(ctx.switches).filter((s) => s?.location).map((s) => ({
        x: num(s.location.x),
        y: num(s.location.y)
    }));
    // Machines carry circuit ids; a group lists the ones it joins.
    const circuits = new Map(arr(ctx.circuits).flatMap((c) => {
        const ids = arr(c.AssociatedCircuits).map(Number).filter(Number.isFinite);
        return (ids.length ? ids : [c.CircuitGroupID]).map((id) => [id, c]);
    }));
    const batteryOn = (id) => num(circuits.get(id)?.BatteryCapacity) > 0;
    const elevators = elevatorsOf(ctx.elevators);
    const storageAll = arr(live.storage).filter((st) => Number.isFinite(st.x) && Number.isFinite(st.y)).map((st) => ({
        ...st,
        layer: 'storage'
    }));
    const near = (box, p, padCm) => p.x >= box[0] - padCm && p.x <= box[2] + padCm && p.y >= box[1] - padCm && p.y <= box[3] + padCm;

    const groups = applyEdits(cluster(all, o.linkM * 100), arr(o.edits), o.linkM * 100);
    const machineCircuitAreas = new Map(); // circuit -> number of production areas on it

    const areas = groups.map((list) => {
        const prod = list.filter((m) => m.layer === 'factories');
        const extr = list.filter((m) => m.layer === 'extractors');
        const gens = list.filter((m) => m.layer === 'generators');
        const role = gens.length > prod.length ? 'power' : prod.length ? 'production' : 'mining';
        const xs = list.map((m) => m.x), ys = list.map((m) => m.y);
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const made = tally(prod, (m) => m.outputs);
        const used = tally(prod, (m) => m.inputs);
        const makes = top(Object.fromEntries(Object.entries(made).filter(([k]) => !used[k])), 4);
        const takes = top(Object.fromEntries(Object.entries(used).filter(([k]) => !made[k])), 4);
        const consumers = [...prod, ...extr];
        const circuitIds = [...new Set(consumers.map((m) => m.circuit).filter((c) => Number.isFinite(c) && c >= 0))];
        if (role === 'production') for (const c of circuitIds) machineCircuitAreas.set(c, (machineCircuitAreas.get(c) || 0) + 1);
        return {
            role,
            x: Math.round(xs.reduce((a, b) => a + b, 0) / list.length),
            y: Math.round(ys.reduce((a, b) => a + b, 0) / list.length),
            box,
            machines: prod.length + extr.length,
            extractorIds: extr.map((m) => m.id), // the client puts each extractor in this area (No power, its counts)
            generators: gens.length,
            counts: tally(consumers, (m) => m.state || 'off'),
            mw: Math.round(consumers.reduce((a, m) => a + num(m.mw), 0)),
            peakMw: Math.round(consumers.reduce((a, m) => a + num(m.maxMw), 0)),
            genMw: Math.round(gens.reduce((a, g) => a + num(g.capMw), 0)),
            genIdle: gens.filter((g) => g.state !== 'producing').length,
            genKinds: tally(gens, (g) => g.kind),
            circuits: circuitIds,
            switches: switches.filter((s) => s.x >= box[0] - 2000 && s.x <= box[2] + 2000 && s.y >= box[1] - 2000 && s.y <= box[3] + 2000).length,
            ...(() => {
                const storages = storageAll.filter((st) => near(box, st, 5000));
                const lifts = elevators.filter((e) => near(box, e, 5000));
                const floors = !hasStates ? []
                    : lifts.length ? namedFloorsOf([...prod, ...storages], lifts, hallsOf(lifts, o.halls)).filter((f) => f.machines >= o.floorMin || f.storages >= o.storageMin)
                        : floorsOf(prod, o.floorGapM * 100).filter((f) => f.machines >= o.floorMin);
                return {
                    floors,
                    levels: floorLevels([...prod, ...extr, ...gens, ...storages], lifts, o.floorNames),
                    storage: storageCounts(storages),
                    namedFloors: lifts.length > 0,
                    // Elevator shafts for the floor-stack section: position and stop heights (m).
                    lifts: lifts.map((e) => ({x: e.x, y: e.y, stops: e.stops.map((st) => Math.round(st.z / 100))})),
                };
            })(),
            makes,
            takes,
            factories: prod.length,
            flows: flowsOf(prod),
            // Input check: idle machines plus producing ones that run below starvedPct of the time.
            starved: prod.filter((m) => isStarved(m, o)).length,
            productivityPct: (() => {
                const run = prod.filter((m) => ['producing', 'idle'].includes(m.state));
                return run.length ? Math.round(run.reduce((a, m) => a + num(m.productivity), 0) / run.length) : null;
            })(),
            name: '',
            _edit: list._edit ?? null,
            _prod: prod,
            _gens: gens,
            _extr: extr,
        };
    });

    for (const a of areas) a.name = nameOf(a.role, a._gens, a._prod, a._extr, a.makes, a.floors.length, o.hubName);
    // The hub everything moves into: the one named hubName, else the largest production area.
    const prodAreas = areas.filter((a) => a.role === 'production').sort((a, b) => b.factories - a.factories);
    const mega = prodAreas.find((a) => a.name === o.hubName) || prodAreas[0];
    if (mega) mega.hub = true;

    areas.sort((a, b) => b.machines + b.generators - (a.machines + a.generators) || a.x - b.x);
    // Lasting ids when the caller keeps them (src/areaids.js), else numbers by size.
    const ids = o.idsFor?.(areas.map((a) => ({x: a.x, y: a.y, box: a.box, ids: [...a._prod, ...a._gens, ...a._extr].map((m) => m.id).filter(Boolean)})));
    const seen = {};
    areas.forEach((a, i) => {
        a.id = ids?.[i] ?? `A${i + 1}`;
        seen[a.name] = (seen[a.name] || 0) + 1;
        if (seen[a.name] > 1) a.name = `${a.name} ${seen[a.name]}`;
    });
    // Your own name and box (Edit on the area card) win over the made-up ones.
    for (const a of areas) {
        const e = a._edit;
        delete a._edit;
        if (!e) continue;
        if (e.name) a.name = e.name;
        if (e.box) a.box = e.box;
        a.edited = {x: e.x, y: e.y, name: e.name || null, box: e.box || null};
    }
    for (const a of areas) if (a.role === 'production' && !a.hub && o.suppliers.includes(a.name)) a.supplier = true;
    const want = String(o.stockFloor ?? '').toLowerCase();
    const stockFloor = (want && mega?.floors.find((f) => f.name?.toLowerCase() === want)) || null;
    // Parts the suppliers deliver may come in from outside; every other part is made on the floor that uses it.
    const supplied = new Set(areas.filter((a) => a.supplier).flatMap((a) => a.flows.out.map((x) => x.name)));
    for (const a of areas) {
        a.tasks = hasStates ? tasksOf(a, {
            o,
            machineCircuitAreas,
            batteryOn,
            stockFloor,
            supplied,
            hubName: mega?.name
        }) : saveTasks(a, o);
        delete a._prod;
        delete a._gens;
        delete a._extr;
    }
    return areas;
}

// Every factory gets its own battery-backed circuit and its upkeep. With a stock floor configured, outposts deliver
// their products to it (building stock); with localParts, each hub floor makes the parts it uses.
function tasksOf(a, {o, machineCircuitAreas, batteryOn, stockFloor, supplied, hubName}) {
    const t = [];
    // key: stable id of the task within its area (text carries live numbers), used to keep check-offs.
    // needs: items the task needs, [{name, perMin?}], shown by the Work task window ("what it needs").
    const add = (phase, text, key, needs) => t.push(needs?.length ? {phase, text, key, needs} : {phase, text, key});
    const n = a.counts;
    const idle = n.idle || 0, blocked = n.blocked || 0, producing = n.producing || 0, unpowered = n.unpowered || 0;

    const old = Object.entries(a.genKinds).filter(([k]) => OLD_GENS.test(k));
    for (const [k, c] of old) add('power', `Retire ${plural(c, k)}: replace with the new generators.`, `retire:${k}`);
    const idleGens = a._gens.filter((g) => g.state !== 'producing' && !OLD_GENS.test(g.kind || '')).length;
    if (idleGens > 0) add('power', `${idleGens} of ${a.generators} generators not running: fuel them or take them down.`, 'gens-idle');

    if (a.role === 'power') {
        if (a.factories) add('fix', `${plural(a.factories, 'machine')} inside the power plant: move them to the factory that uses their output, or remove.`, 'plant-machines');
        oreTasks(a, add);
        storageTasks(a, add, o);
        return sortTasks(t);
    }
    oreTasks(a, add);

    if (a.role === 'production') {
        const shared = a.circuits.some((c) => (machineCircuitAreas.get(c) || 0) > 1);
        const battery = a.circuits.length === 1 && batteryOn(a.circuits[0]);
        if (a.peakMw >= o.ownCircuitMw && (shared || !battery)) {
            add('power', `Own circuit behind a battery bank, sized for ${a.peakMw} MW peak${shared ? '; now shares the main grid' : ''}.`, 'own-circuit');
        }
        if ((a.machines >= o.splitMachines || a.floors.length >= 2) && !a.switches) {
            add('power', `Split into switched sections${a.floors.length >= 2 ? ` (one per floor, ${a.floors.length} floors)` : ''} with a control room.`, 'split');
        }
        if (!a.hub && !a.supplier) {
            if (!producing) add('stock', `Obsolete: ${plural(a.factories, 'machine')}, none producing. Remove.`, 'obsolete');
            else if (o.stockFloor) {
                // Done once the stock floor holds every product (belts can't be followed, so a stocked box counts).
                const missing = a.makes.filter((name) => !stockFloor?.items.includes(name));
                const where = stockFloor ? `${floorLabel(stockFloor)} in the ${hubName}` : `the ${hubName}'s ${o.stockFloor}`;
                if (missing.length) add('stock', `Deliver ${missing.join(', ')} straight to ${where}.`, 'stock', missing.map((name) => ({name})));
            }
        }
        if (a.hub && o.localParts) {
            for (const f of a.floors.filter((x) => x.machines)) {
                const parts = arr(f.takes).filter((x) => !x.raw && !supplied.has(x.name));
                if (!parts.length) continue;
                const list = parts.slice(0, 4).map((x) => `${x.name} ${x.perMin}`).join(', ') + (parts.length > 4 ? ` and ${parts.length - 4} more` : '');
                add('local', `${floorLabel(f)} takes in ${list} per min: build those lines on this floor.`, `local:${floorLabel(f)}`, parts.map((x) => ({name: x.name, perMin: x.perMin})));
            }
        }
        if (a.floors.length >= 2) {
            for (const f of a.floors) {
                if (f.machines >= o.floorMin && (f.producing / f.machines) * 100 < o.floorRunningPct) {
                    add('floors', `${floorLabel(f)}: ${f.producing} of ${f.machines} producing${f.blocked ? `, ${f.blocked} backed up` : ''}. Remove or repurpose.`, `floor:${floorLabel(f)}`);
                }
            }
        }
        if (a.factories && ((a.starved / a.factories) * 100 >= o.idlePct || (a.productivityPct ?? 100) < o.starvedPct)) {
            const short = tally(a._prod.filter((m) => isStarved(m, o)), (m) => m.inputs);
            const missing = top(short, 2);
            const needs = top(short, 6).map((name) => ({name}));
            add('fix', `Short of ${missing.length ? missing.join(' and ') : 'input'}: ${a.starved} of ${a.factories} machines starved, ${a.productivityPct ?? 0}% productive on average${missing.length ? `. Supply more ${missing.join(', ')}` : ''}.`, 'starved', needs);
        }
        if (a.machines >= o.smallArea) {
            if ((blocked / a.machines) * 100 >= o.blockedPct) {
                add('fix', `${blocked} of ${a.machines} backed up: output not used. Underclock or cut lines.`, 'backed-up');
            }
        }
    }
    storageTasks(a, add, o);
    if (unpowered) add('fix', `${plural(unpowered, 'machine')} without power: connect or remove.`, 'unpowered');
    return sortTasks(t);
}

const unusedText = (c) => {
    const parts = [c.storageEmpty && `${c.storageEmpty} empty`, c.storageStale && `${c.storageStale} unchanged for 30+ min`].filter(Boolean);
    return `${c.storageEmpty + c.storageStale} of ${c.storages} storages unused (${parts.join(', ')})`;
};
const mostlyUnused = (c, o) => c.storages >= o.storageMin && ((c.storageEmpty + c.storageStale) / c.storages) * 100 >= o.storageUnusedPct;

function storageTasks(a, add, o) {
    if (a.namedFloors) {
        for (const f of a.floors) if (mostlyUnused(f, o)) add('floors', `${floorLabel(f)}: ${unusedText(f)}. Empty them and remove.`, `storage:${floorLabel(f)}`);
    } else if (mostlyUnused(a.storage, o)) {
        add('floors', `${unusedText(a.storage)}. Empty them and remove.`, 'storage');
    }
}

// Ore: outposts keep their own miners. Idle mines get connected or removed, Mk.1 miners replaced.
function oreTasks(a, add) {
    // Coal miners next to coal generators fuel the plant itself: they stay.
    const coalPlant = a._gens.some((g) => /coal/i.test(g.kind || ''));
    const miners = a._extr.filter((m) => MINER.test(m.kind || '') && !(coalPlant && m.outputs?.includes('Coal')));
    if (!miners.length) return;
    const ores = top(tally(miners, (m) => m.outputs), 3).join(', ');
    if (a.role === 'mining' && miners.every((m) => m.state !== 'producing')) {
        add('ore', `${plural(miners.length, 'miner')} (${ores}) not delivering: connect to a factory that uses it or remove.`, 'ore-idle');
    }
    const old = miners.filter((m) => OLD_MINER.test(m.kind || '')).length;
    if (old) add('ore', `Upgrade ${plural(old, 'Miner Mk.1', 'Miner Mk.1s')} to Mk.2 or Mk.3.`, 'miner-mk1');
}

const ORDER = Object.fromEntries(PHASES.map(([k], i) => [k, i]));
const sortTasks = (t) => t.sort((a, b) => ORDER[a.phase] - ORDER[b.phase]);

// Save mode: no states, power or heights; only size tells us anything.
function saveTasks(a, o) {
    if (a.role === 'production' && a.machines < o.smallArea) {
        return [{
            phase: 'stock',
            text: `Small outpost, ${plural(a.machines, 'machine')}: check whether it is still needed.`,
            key: 'small'
        }];
    }
    return [];
}

const sigOf = (inv) => arr(inv).filter((i) => i && num(i.Amount) > 0).map((i) => `${i.Name}:${Math.round(num(i.Amount))}`).sort().join('|');

/** Tracks storage use across polls: 'empty', 'stale' (unchanged for staleMin) or null (in use). */
export class StorageWatch {
    constructor({staleMin = DEFAULTS.staleMin} = {}) {
        this.staleMin = staleMin;
        this.seen = new Map(); // id -> { sig, since }
        this.start = null;
        this.last = null;
    }

    memory() {
        return {start: this.start, last: this.last, seen: [...this.seen]};
    }

    restore(m) {
        if (!Array.isArray(m?.seen) || !Number.isFinite(m.last)) return;
        this.seen = new Map(m.seen);
        this.start = m.start;
        this.last = m.last;
        this.restored = true;
    }

    update(list, now = Date.now(), {paused = false} = {}) {
        if (this.restored) {
            if (!arr(list).length) return new Map(); // still loading
            this.restored = false;
            paused = true; // the time the companion was off does not count, like a pause
        }
        // Frozen data while paused: move every clock forward so the pause does not count as "unchanged".
        if (paused && this.last !== null) {
            const dt = now - this.last;
            for (const v of this.seen.values()) v.since += dt;
            if (this.start !== null) this.start += dt;
        }
        this.last = now;
        this.start ??= now;
        const out = new Map();
        const ids = new Set();
        for (const st of arr(list)) {
            if (!st?.ID) continue;
            ids.add(st.ID);
            const sig = sigOf(st.Inventory);
            const prev = this.seen.get(st.ID);
            const since = prev && prev.sig === sig ? prev.since : now;
            this.seen.set(st.ID, {sig, since});
            const unchangedMin = Math.floor((now - since) / 60000);
            out.set(st.ID, {use: !sig ? 'empty' : unchangedMin >= this.staleMin ? 'stale' : null, unchangedMin});
        }
        for (const id of this.seen.keys()) if (!ids.has(id)) this.seen.delete(id);
        return out;
    }

    watchedMin(now = Date.now()) {
        return this.start === null ? 0 : Math.floor((now - this.start) / 60000);
    }
}
