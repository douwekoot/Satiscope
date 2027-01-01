// Turns the companion's /api/live and /api/status into what the pages show: machines with their area, the
// problem list (ISSUES), and what each selection (a problem, a favourites figure) opens in the detail panel.
// Coordinates are metres (the game sends centimetres), y down like the map.
import {C} from './theme.js';
import {namedTrains} from '../../src/trainnames.js';
import {fmt} from './common.jsx';
import {lossSize, rankProblems} from './problemfold.js';
import {isStopped} from './map/zoom.js';

const m = (cm) => Math.round(cm) / 100;

export const stateLabel = (s) => ({
    producing: 'Producing',
    blocked: 'Backed up',
    idle: 'Idle',
    unpowered: 'No power',
    paused: 'Paused'
}[s] || s);
/* Attention only when an item is clearly short: under 95% covered and at least 1/min missing. */
export const needsAttn = (i) => i.used - i.made >= 1 && i.made / i.used < 0.95;
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* The "What to do" sentences, one place for every page (Dashboard, Trains, Map). Rule-based, plain words. */
export const RULES = {
    // `list`: machines without power, each with `noPower` (src/powercause.js); or only how many.
    noPower: (list) => {
        if (!Array.isArray(list)) return `${plural(list, 'machine', 'machines')} without power: check wires and power switches.`;
        const by = new Map();
        for (const x of list) {
            const {why = 'wire', name} = x.noPower || {};
            const k = why === 'switch' ? `switch ${name}` : why;
            (by.get(k) ?? by.set(k, {why, name, n: 0}).get(k)).n++;
        }
        return [...by.values()].map(({why, name, n}) => `${plural(n, 'machine', 'machines')}: ${
            why === 'switch' ? `power switch “${name}” is off. Turn it on in the game.`
                : why === 'source' ? 'nothing feeds the circuit. Add generators or connect it to the grid.'
                    : 'no wire. Connect to a power pole or remove.'}`).join(' ');
    },
    machineNoPower: (x) => (x.noPower?.why === 'switch' ? `Power switch “${x.noPower.name}” is off. Turn it on in the game.`
        : x.noPower?.why === 'source' ? 'Nothing feeds its circuit. Add generators or connect it to the grid.'
            : 'No wire. Connect it to a power pole or remove it.'),
    derailed: 'Off the track. Re-rail it or rebuild the track.',
    stopped: 'Stopped between stations. Check the track and signals.',
    backedUp: (n) => `${plural(n, 'machine', 'machines')} backed up: free the output belt.`,
    idle: 'All machines are idle. Check their inputs and power.',
    fuse: 'Machines on this circuit have stopped. Reduce load or add power, then reset the fuse.',
    batteryEmpty: 'The circuit uses more than it makes. The fuse trips next: add power or cut load.',
    batteryLow: (min) => `Empty in about ${min} min. Add power or cut load before then.`,
    short: (name, by) => `${name} is short by ${fmt(by, 1)}/min: build more production.`,
};
/* Batteries draining with less than this left become a Power problem. */
const BATTERY_MINUTES = 30;
const PLURAL = {Refinery: 'Refineries', Foundry: 'Foundries'};

/* "Train 1, on the way to Iron Hub"; without a known destination just the name. */
export const headingLabel = (t) => (t.docked && !(t.speed > 0) && !t.derailed ? 'Next stop' : 'Heading to');
export const trainWhere = (t) => (t.to ? `${t.name}, ${headingLabel(t) === 'Next stop' ? 'next stop' : 'on the way to'} ${t.to}` : t.name);

export function buildModel(live, status) {
    // No live game (closed, or only a save to show): speeds, fuses and states are unknown, so there are no problems to list.
    // With a last known state (status.last, kept from the previous run) the pages show it, labelled as such in the header.
    // With worlds, a save is shown as well: its figures are as old as the file.
    const at = status?.last?.time ?? (status?.world ? status.save?.time : null) ?? null;
    // Another world than the followed one can be live too: a dedicated server's, or a factory a friend shares.
    const online = !!status?.online || (!!status?.world?.away && status.world.from === 'live');
    const offline = !!status && !online && !at;
    // Stale: the game is off and the pages show the last known state, so every figure is as old as `lastTime`.
    const stale = !!status && !online && !!at;
    const health = status?.health || {};
    const areas = (live?.areas || []).map((a) => ({...a, pct: a.productivityPct ?? null, box: a.box.map(m)}));
    const areaById = Object.fromEntries(areas.map((a) => [a.id, a]));
    const areaOfMachine = {};
    for (const a of areas) for (const f of a.floors || []) for (const id of f.ids || []) areaOfMachine[id] = a.id;
    for (const a of areas) for (const id of a.extractorIds || []) areaOfMachine[id] = a.id;
    const machines = (live?.factories || []).map((f) => ({
        id: f.id,
        name: f.name,
        recipe: f.recipe,
        state: f.state,
        circuit: f.circuit,
        noPower: f.noPower,
        mw: f.mw,
        maxMw: f.maxMw,
        speed: f.speed,
        prod: f.productivity,
        area: areaOfMachine[f.id] || null,
        xy: [m(f.x), m(f.y)],
    }));
    // Machines the floors do not list (areas without named floors) belong to the smallest area whose box holds them.
    const boxArea = (x) => areas.filter((a) => a.box[0] - 2 <= x.xy[0] && x.xy[0] <= a.box[2] + 2 && a.box[1] - 2 <= x.xy[1] && x.xy[1] <= a.box[3] + 2)
        .sort((a, b) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]) - (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]))[0]?.id ?? null;
    for (const x of machines) if (!x.area) x.area = boxArea(x);
    // Miners, oil and water extractors, resource well extractors: their own layer on the map.
    const extractors = (live?.extractors || []).map((e) => ({
        id: e.id,
        name: e.name,
        recipe: e.recipe,
        state: e.state,
        circuit: e.circuit,
        noPower: e.noPower,
        mw: e.mw,
        maxMw: e.maxMw,
        prod: e.productivity,
        speed: e.speed,
        shards: e.shards,
        rate: e.rate,
        maxRate: e.maxRate,
        xy: [m(e.x), m(e.y)]
    }));
    // Extractors count as machines of their area too (the companion's area counts include them), so a miner without
    // power shows in its area's No power problem.
    for (const x of extractors) x.area = areaOfMachine[x.id] || boxArea(x);
    // Power switches (regular and priority): points with their two sides' circuits, used by the network editor and the map.
    const switches = (live?.switches || []).map((s, i) => ({
        id: `sw-${i}`,
        name: s.name,
        priority: s.priority,
        priorityNo: s.priorityNo,
        on: s.on,
        sideA: s.sideA,
        sideB: s.sideB,
        xy: [m(s.x), m(s.y)]
    }));
    const generators = (live?.generators || []).map((g) => ({
        id: g.id,
        name: g.name,
        state: g.state,
        load: g.load,
        cap: g.capMw,
        circuit: g.circuit,
        xy: [m(g.x), m(g.y)]
    }));
    // Full means what the companion counts as full (95% of slots, health.storageFullIds), so every page agrees.
    const fullIds = Array.isArray(health.storageFullIds) ? new Set(health.storageFullIds) : null;
    const storage = (live?.storage || []).map((s) => ({
        id: s.id,
        name: s.name,
        used: s.used,
        slots: s.slots,
        contents: s.contents || [],
        stock: s.stock || [],
        use: s.use || null,
        unchangedMin: s.unchangedMin ?? null,
        area: null,
        xy: [m(s.x), m(s.y)],
        full: fullIds ? fullIds.has(s.id) : !!s.slots && s.used >= s.slots,
    }));
    // Storage belongs to the smallest area whose box holds it.
    for (const x of storage) {
        const hit = areas.filter((a) => a.box[0] - 2 <= x.xy[0] && x.xy[0] <= a.box[2] + 2 && a.box[1] - 2 <= x.xy[1] && x.xy[1] <= a.box[3] + 2)
            .sort((a, b) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]) - (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]))[0];
        if (hit) x.area = hit.id;
    }
    const stations = (live?.stations || []).map((s) => ({name: s.name, xy: [m(s.x), m(s.y)]}));
    // Named here too: a last known state saved by an older version still says "Train".
    const trains = namedTrains((live?.trains || []).map((t) => ({...t, ID: t.id, Name: t.name}))).map((t) => ({
        id: t.id,
        name: t.Name,
        to: t.to,
        speed: Math.abs(t.speed ?? 0), // negative in reverse
        docked: t.docked,
        manual: t.manual, // driven by hand: standing still is parking
        derailed: t.derailed,
        saved: t.saved, // from a save: speed and docking unknown
        xy: [m(t.x), m(t.y)]
    }));
    const vehicles = (live?.vehicles || []).map((v) => ({...v, xy: [m(v.x), m(v.y)]}));
    const dronePorts = (live?.dronePorts || []).map((p) => ({...p, xy: [m(p.x), m(p.y)]}));
    const truckStations = (live?.truckStations || []).map((p) => ({...p, xy: [m(p.x), m(p.y)]}));
    const players = (live?.players || []).map((p) => ({
        id: p.id,
        name: p.name,
        online: p.online,
        hp: p.hp,
        todayMs: p.todayMs,
        totalMs: p.totalMs,
        lastSeen: p.lastSeen,
        rot: p.rot, // facing, degrees clockwise from north (FRM location.rotation; 0 when facing north, per Douwe's check in the game)
        xy: [m(p.x), m(p.y)]
    }));
    const p = health.power;
    const power = p ? {
        used: p.usedMW,
        cap: p.capacityMW,
        prod: p.productionMW, // missing from a friend's older companion
        peak: p.peakMW,
        fuse: p.fuse,
        circuits: p.circuits || []
    } : null;
    const items = (health.items || []).map((i) => ({name: i.name, made: i.made, used: i.used}));
    const count = (s) => machines.filter((x) => x.state === s).length;
    const summary = {
        machines: machines.length,
        producing: count('producing'),
        backed: count('blocked'),
        idle: count('idle'),
        unpowered: count('unpowered'),
        storage: storage.length,
        storageFull: fullIds ? health.storageFull ?? fullIds.size : storage.filter((s) => s.full).length,
        trains: trains.length,
        moving: trains.filter((t) => t.speed > 0).length,
        stuck: trains.filter(isStopped).length,
    };
    const machinesOf = (areaId, state) => machines.filter((x) => x.area === areaId && (!state || x.state === state));
    // Everything in an area that has no power: machines and extractors. The No power list row and its detail both use it.
    const unpoweredOf = (areaId) => [...machines, ...extractors].filter((x) => x.area === areaId && x.state === 'unpowered');
    const short = items.filter((i) => i.made < i.used).sort((a, b) => (a.made - a.used) - (b.made - b.used));
    const attnShort = short.filter(needsAttn);
    const fixRule = (a) => (a.tasks || []).find((t) => t.phase === 'fix')?.text;

    // Circuits: a tripped fuse is no power (red, †); batteries empty or running out are a warning (orange).
    const onCircuit = (c) => {
        const ids = new Set(c.circuits || [c.id]);
        return machines.filter((x) => ids.has(x.circuit));
    };
    const circuitIssues = (power?.circuits || []).flatMap((c) => {
        const ms = onCircuit(c);
        const facts = [{key: 'c', label: 'Circuit', children: `${c.id}`}, {
            key: 'm',
            label: 'Machines on it',
            children: `${ms.length}`
        }];
        if (c.fuse) {
            return [{
                key: 'fuse-' + c.id,
                sev: 'red',
                mark: '†',
                group: 'Power',
                title: 'Fuse tripped',
                where: `Circuit ${c.id}`,
                value: plural(ms.length, 'machine', 'machines') + ' stopped',
                machines: ms,
                circuit: c,
                rule: RULES.fuse,
                items: [...facts, {key: 'f', label: 'Fuse', children: 'Tripped'}]
            }];
        }
        if (c.batteryPct == null) return [];
        const bat = {
            key: 'b',
            label: 'Batteries',
            children: `${c.batteryPct}%${c.minutesLeft != null && c.draining ? `, about ${c.minutesLeft} min left` : ''}`
        };
        if (c.batteryPct < 1 && c.short) {
            return [{
                key: 'battery-' + c.id,
                sev: 'orange',
                group: 'Power',
                title: 'Batteries empty',
                where: `Circuit ${c.id}`,
                value: 'Empty',
                machines: ms,
                circuit: c,
                rule: RULES.batteryEmpty,
                items: [...facts, bat]
            }];
        }
        if (c.draining && c.minutesLeft != null && c.minutesLeft <= BATTERY_MINUTES) {
            return [{
                key: 'battery-' + c.id,
                sev: 'orange',
                group: 'Power',
                title: 'Batteries draining',
                where: `Circuit ${c.id}`,
                value: `${c.minutesLeft} min left`,
                machines: ms,
                circuit: c,
                rule: RULES.batteryLow(c.minutesLeft),
                items: [...facts, bat]
            }];
        }
        return [];
    });

    // Factory doctor (src/doctor.js): its root causes join the problem list, except backed up lines (often buffers).
    const doctor = offline ? [] : (live?.doctor?.diagnoses || []);
    const machineById = Object.fromEntries(machines.map((x) => [x.id, x]));
    const genById = Object.fromEntries(generators.filter((g) => g.id).map((g) => [g.id, g]));
    const docMachines = (d) => (d.machines || []).map((x) => machineById[x.id]).filter(Boolean);
    const docPoints = (d) => (d.machines || []).map((x) => (machineById[x.id] || genById[x.id])?.xy).filter(Boolean);
    // A line starved of an item that is short world-wide is already the "<item> short" problem: not listed twice.
    const shortNames = new Set(items.filter((i) => needsAttn(i)).map((i) => i.name));
    const docIssues = doctor.filter((d) => d.root && d.sev !== 'blocked' && !(d.kind === 'supply' && shortNames.has(d.item))).map((d) => ({
        key: 'doc-' + d.key,
        sev: d.sev,
        mark: d.mark,
        group: d.type === 'Transport' ? 'Trains' : d.type,
        title: d.title,
        where: `${d.areaName} · ${d.where}`,
        value: d.loss,
        size: lossSize(d.loss),
        rule: d.rule,
        area: d.area,
        machines: docMachines(d),
        points: docPoints(d),
        doc: d,
    }));

    const issues = offline ? [] : [
        ...circuitIssues,
        ...areas.map((a) => [a, unpoweredOf(a.id)]).filter(([, un]) => un.length).map(([a, un]) => ({
            key: 'np-' + a.id,
            sev: 'red',
            mark: '†',
            group: 'Power',
            title: 'No power',
            where: a.name,
            value: plural(un.length, 'machine', 'machines'),
            area: a.id,
            machines: un,
            rule: RULES.noPower(un),
        })),
        ...trains.filter((t) => t.derailed).map((t) => ({
            key: 'train-' + t.id,
            sev: 'derailed',
            mark: '‡',
            group: 'Trains',
            title: 'Train derailed',
            where: trainWhere(t),
            value: 'Derailed',
            train: t,
            rule: RULES.derailed,
        })),
        ...trains.filter(isStopped).map((t) => ({
            key: 'train-' + t.id,
            sev: 'hatch',
            mark: '§',
            group: 'Trains',
            title: 'Train stopped',
            where: trainWhere(t),
            value: '0 km/h',
            train: t,
            rule: RULES.stopped,
        })),
        ...attnShort.map((i) => ({
            key: 'short-' + i.name,
            sev: 'orange',
            group: 'Supply',
            title: `${i.name} short`,
            where: `Made ${fmt(i.made, 1)}, used ${fmt(i.used, 1)} /min`,
            value: `−${fmt(i.used - i.made, 1)} /min`,
            size: i.used - i.made,
            item: i,
            rule: RULES.short(i.name, i.used - i.made),
        })),
        ...docIssues,
        // Without the doctor (an older companion), the area-wide starved check stands in.
        ...(live?.doctor ? [] : areas).filter((a) => a.pct != null && a.pct < 50 && a.starved).map((a) => ({
            key: 'starved-' + a.id,
            sev: 'orange',
            group: 'Supply',
            title: 'Machines starved',
            where: a.name,
            value: `${a.pct}% productive`,
            area: a.id,
            machines: machinesOf(a.id),
            rule: fixRule(a),
        })),
    ];
    // Problems reported by plugins (docs/plugins.md): always "needs attention", listed after the factory's own.
    const unitById = Object.fromEntries([...machines, ...extractors].map((x) => [x.id, x]));
    if (!offline) {
        issues.push(...(live?.plugins?.problems || []).map((x) => ({
            key: x.key,
            sev: 'orange',
            group: 'Plugins',
            title: x.title,
            where: x.where,
            value: x.loss,
            machines: x.machines.map((id) => unitById[id]).filter(Boolean),
            rule: x.body,
            plugin: {id: x.plugin, name: x.name},
        })));
    }
    // Biggest consequence first inside each group (no power and derailed, then stopped, then by what is lost).
    const ORDER = ['Power', 'Trains', 'Supply', 'Plugins'].flatMap((g) => rankProblems(issues.filter((i) => i.group === g)));

    const byType = Object.values(machines.reduce((acc, x) => {
        const t = acc[x.name] || (acc[x.name] = {
            type: PLURAL[x.name] || x.name + 's',
            n: 0,
            producing: 0,
            blocked: 0,
            idle: 0,
            unpowered: 0
        });
        t.n++;
        t[x.state] = (t[x.state] || 0) + 1;
        return acc;
    }, {})).sort((a, b) => b.n - a.n);

    const areaName = (id) => (areaById[id] ? areaById[id].name : 'Outside any area');
    return {
        offline,
        stale,
        lastTime: stale ? at : null,
        estimate: !!status?.save && !online, // item rates from a save
        areas,
        areaById,
        areaName,
        machines,
        generators,
        extractors,
        switches,
        doctor,
        pluginsHeard: live?.plugins?.heard || [],
        docPoints,
        storage,
        stations,
        trains,
        vehicles,
        dronePorts,
        truckStations,
        players,
        power,
        items,
        summary,
        issues,
        ORDER,
        short,
        attnShort,
        byType,
        machinesOf,
        unpoweredOf,
        world: health.world
    };
}

/* A plugin problem goes away only when its plugin has answered without it: one that is still starting has not said so yet. */
export const goneFrom = (key, M) => !M.issues.some((i) => i.key === key) && (!key.startsWith('plugin:') || M.pluginsHeard.includes(key.split(':')[1]));

/* Where a problem is, with the plugin that reports it, for lists without a place of their own for the plugin. */
export const whereOf = (i) => (i.plugin ? [i.where, `${i.plugin.name} plugin`].filter(Boolean).join(' · ') : i.where);

// The doctor diagnosis behind a problem, for "Open in Doctor": a doctor problem is its own, an item that is short
// world-wide maps to the diagnosis of a line starved of it, a starved area to its first diagnosis. Null when none.
export function doctorKeyFor(key, M) {
    if (!key || !M?.doctor?.length) return null;
    if (key.startsWith('doc-')) return key.slice(4);
    const pick = (list) => (list.find((d) => d.root) || list[0])?.key ?? null;
    if (key.startsWith('short-')) return pick(M.doctor.filter((d) => d.item === key.slice(6)));
    if (key.startsWith('starved-')) return pick(M.doctor.filter((d) => d.area === key.slice(8)));
    return null;
}

// Issue key <-> the key the favourites bar and the Items table select with.
export const keyOf = (sel) => (sel.startsWith('item:') ? 'short-' + sel.slice(5) : sel);

// What the detail panel shows for a selection: a problem key ('np-A9', 'train-...', 'short-Fuel', 'starved-A1')
// or a favourites figure ('machines', 'power', 'storage', 'supply', 'trains', 'item:Name').
export function selection(sel, M) {
    if (!M) return null;
    const {areaById, summary: S, power} = M;
    if (sel.startsWith('fuse-') || sel.startsWith('battery-')) {
        const i = M.issues.find((x) => x.key === sel);
        if (!i) return null;
        // A circuit can hold the whole factory, so the detail gives the count and Show on map rings them all; no long list.
        return {
            sev: i.sev,
            mark: i.mark,
            title: i.title,
            where: i.where,
            machines: null,
            items: i.items,
            rule: i.rule,
            mapKey: sel
        };
    }
    if (sel.startsWith('doc-')) {
        const i = M.issues.find((x) => x.key === sel);
        if (!i) return null;
        const d = i.doc;
        return {
            sev: d.sev,
            mark: d.mark,
            title: d.title,
            where: i.where,
            machines: i.machines.length ? i.machines : null,
            rule: d.rule,
            mapKey: sel,
            doc: d,
            items: (d.facts || []).map(([label, v], n) => ({key: 'f' + n, label, children: v}))
        };
    }
    if (sel.startsWith('plugin:')) {
        const i = M.issues.find((x) => x.key === sel);
        if (!i) return null;
        return {
            sev: i.sev,
            title: i.title,
            where: i.where,
            machines: i.machines.length ? i.machines : null,
            rule: i.rule,
            items: [{key: 'p', label: 'Plugin', children: i.plugin.name}, ...(i.value ? [{key: 'v', label: 'Loss', children: i.value}] : [])]
        };
    }
    if (sel.startsWith('np-')) {
        const a = areaById[sel.slice(3)];
        if (!a) return null;
        const ms = M.unpoweredOf(a.id);
        if (!ms.length) return null; // over
        return {
            sev: 'red', mark: '†', title: 'No power', where: a.name, machines: ms,
            items: [{key: 'a', label: 'Area', children: a.name}, {
                key: 'm',
                label: 'Without power',
                children: `${ms.length} of ${plural(a.machines, 'machine', 'machines')}`
            }, ...(ms.every((x) => (x.noPower?.why ?? 'wire') === 'wire') ? [{key: 'c', label: 'Circuit', children: 'None'}] : [])],
            rule: RULES.noPower(ms)
        };
    }
    if (sel.startsWith('starved-')) {
        const a = areaById[sel.slice(8)];
        if (!a) return null;
        const ms = M.machinesOf(a.id);
        return {
            sev: 'orange', title: 'Machines starved', where: a.name, machines: ms,
            items: [{key: 'a', label: 'Area', children: a.name}, {
                key: 's',
                label: 'Starved',
                children: `${a.starved} of ${a.machines} machines`
            }, {key: 'p', label: 'Productive', children: `${a.pct}% on average`}, {
                key: 'w',
                label: 'Power',
                children: `${fmt(a.mw)} MW now, peak ${fmt(a.peakMw)} MW`
            }],
            rule: (a.tasks || []).find((t) => t.phase === 'fix')?.text
        };
    }
    if (sel === 'machines') {
        const un = [...M.machines, ...M.extractors].filter((x) => x.state === 'unpowered');
        return {
            sev: null,
            title: 'Machines',
            where: `${S.producing} of ${S.machines} producing`,
            byType: true,
            machines: un.length ? un : null,
            rule: un.length ? RULES.noPower(un) : null,
            ruleSev: 'red'
        };
    }
    if (sel === 'trains') {
        const t = M.issues.find((i) => i.train)?.train;
        if (!t) return {
            sev: null, title: 'Trains', where: `${S.moving} of ${S.trains} moving`, mapKey: 'trains',
            items: [{key: 'm', label: 'Moving', children: `${S.moving}`}, {
                key: 'd',
                label: 'Docked',
                children: `${M.trains.filter((x) => x.docked).length}`
            }, {key: 't', label: 'Total', children: `${S.trains}`}], note: 'No train needs attention.'
        };
        sel = 'train-' + t.id;
    }
    if (sel.startsWith('train-')) {
        const t = M.trains.find((x) => 'train-' + x.id === sel);
        if (!t || !(t.derailed || isStopped(t))) return null; // gone, or running again
        const derailed = t.derailed;
        return {
            sev: derailed ? 'derailed' : 'hatch',
            mark: derailed ? '‡' : '§',
            title: derailed ? 'Train derailed' : 'Train stopped',
            where: trainWhere(t),
            train: t,
            items: [{key: 't', label: headingLabel(t), children: t.to || 'Unknown'}, {
                key: 's',
                label: 'Speed',
                children: `${Math.round(t.speed)} km/h`
            }, {key: 'd', label: 'Docked', children: t.docked ? 'Yes' : 'No'}, {
                key: 'o',
                label: 'Other trains',
                children: `${S.moving} moving, ${M.trains.filter((x) => x.docked).length} docked`
            }],
            rule: derailed ? RULES.derailed : RULES.stopped
        };
    }
    if (sel === 'power') {
        if (!power) return {sev: null, title: 'Power', where: 'No power data yet', items: []};
        const coal = M.generators.filter((g) => g.state === 'producing').length;
        const trip = M.issues.find((i) => i.key.startsWith('fuse-'));
        return {
            sev: trip ? 'red' : null,
            mark: trip ? '†' : null,
            title: 'Power',
            where: 'Power grid',
            power: true,
            rule: trip ? RULES.fuse : null,
            items: [{key: 'h', label: 'Headroom', children: `${fmt(power.cap - power.used)} MW`}, {
                key: 'p',
                label: 'Peak',
                children: `${fmt(power.peak)} MW`
            },
                {key: 'g', label: 'Generators running', children: `${coal} of ${M.generators.length}`}, {
                    key: 'f',
                    label: 'Fuse',
                    children: power.fuse ? 'Tripped' : 'Fine'
                }]
        };
    }
    if (sel === 'storage') {
        return {
            sev: null, title: 'Storage full', where: `${S.storageFull} of ${S.storage} containers`, storage: true,
            items: [{key: 'n', label: 'Full', children: `${S.storageFull} containers`}, {
                key: 'a',
                label: 'Alert',
                children: 'Off: full boxes are often buffers'
            }]
        };
    }
    if (sel === 'supply') {
        if (!M.attnShort.length) return {sev: null, title: 'Items', where: 'Nothing is short', items: []};
        sel = 'item:' + M.attnShort[0].name;
    }
    if (sel.startsWith('short-')) sel = 'item:' + sel.slice(6);
    if (sel.startsWith('item:')) {
        const i = M.items.find((x) => x.name === sel.slice(5));
        if (!i) return null;
        const makers = M.machines.filter((x) => x.recipe === i.name);
        const net = i.made - i.used;
        const attn = needsAttn(i);
        return {
            sev: attn ? 'orange' : null,
            title: net < 0 ? `${i.name} short` : i.name,
            where: makers.length ? `Made by ${plural(makers.length, 'machine', 'machines')}` : 'Not made by a mapped machine',
            item: i,
            machines: makers.length ? makers : null,
            items: [{key: 'm', label: M.estimate ? 'Made (estimate)' : 'Made', children: `${fmt(i.made, 1)} /min`}, {
                key: 'u',
                label: 'Used',
                children: `${fmt(i.used, 1)} /min`
            },
                {
                    key: 'n',
                    label: net < 0 ? 'Short by' : 'Surplus',
                    children: <b style={{color: attn ? C.orange : C.text}}>{fmt(Math.abs(net), 1)} /min</b>
                }],
            rule: attn ? RULES.short(i.name, -net) : null,
            note: net < 0 && !attn ? `Short by ${fmt(-net, 1)}/min, ${fmt((i.made / i.used) * 100, 1)}% covered` : null
        };
    }
    return null;
}
