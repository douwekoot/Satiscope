// Demo mode (--demo): replays the recorded FRM responses in test/fixtures instead of polling the game.
// Runs on any OS with no game, for testing the map, tips and Work layer, and for screenshots.
// The fixtures hold only the fast (live) endpoints, so the static layers (belts, rails, power) are drawn
// from the machine and station positions: plausible lines, not the recorded world's real ones.
import {loadFixtures} from '../test/fixtures/load.js';
import {DEMO_SERVER_WORLD} from './demoserver.js';
import {staticLayers} from './geometry.js';
import {WorldStore} from './worlds.js';

export const DEMO_WORLD = 'Demo world';
const NEAR = 5000; // world units (50 m): factories closer than this get a belt between them

const at = (e) => ({x: e.location.x, y: e.location.y, z: e.location.z ?? 0});
const seg = (id, name, a, b, extra = {}) => ({ID: id, Name: name, location0: a, location1: b, ...extra});

/** Static FRM responses built from the fixtures' positions, in the shapes geometry.staticLayers reads. */
export function demoStatic(fx = loadFixtures()) {
    const factories = fx.getFactory.filter((f) => f.location);
    const belts = [];
    factories.forEach((f, i) => {
        let best = null;
        factories.forEach((g, j) => {
            if (j <= i) return;
            const d = Math.hypot(f.location.x - g.location.x, f.location.y - g.location.y);
            if (d < NEAR && (!best || d < best.d)) best = {g, d};
        });
        if (best) belts.push(seg(`demo-belt-${i}`, 'Conveyor Belt Mk.2', at(f), at(best.g), {ItemsPerMinute: 120}));
    });
    // Rails: one loop through the stations, ordered by angle around their centre so it doesn't cross itself.
    const raw = fx.getTrainStation.filter((s) => s.location);
    const cx = raw.reduce((n, s) => n + s.location.x, 0) / (raw.length || 1);
    const cy = raw.reduce((n, s) => n + s.location.y, 0) / (raw.length || 1);
    const angle = (s) => Math.atan2(s.location.y - cy, s.location.x - cx);
    const st = raw.sort((a, b) => angle(a) - angle(b));
    const rails = st.length > 1 ? st.map((s, i) => seg(`demo-rail-${i}`, 'Railway', at(s), at(st[(i + 1) % st.length]))) : [];
    // Power: one pole per generator, a line from each generator to the next.
    const gens = fx.getGenerators.filter((g) => g.location);
    const powerPoles = gens.map((g, i) => ({ID: `demo-pole-${i}`, Name: 'Power Pole Mk.1', location: g.location}));
    const cables = gens.slice(1).map((g, i) => seg(`demo-cable-${i}`, 'Power Line', at(gens[i]), at(g)));
    // Pipes: a line from every other factory to the next one; hypertube: one run between the first two generators.
    const pipes = factories.slice(1).filter((_, i) => i % 2 === 0).map((f, i) => seg(`demo-pipe-${i}`, 'Pipeline Mk.1', at(factories[i * 2]), at(f)));
    const hyper = gens.length > 1 ? [seg('demo-tube-0', 'Hypertube', at(gens[0]), at(gens[1]))] : [];
    const entrances = gens.slice(0, 2).map((g, i) => ({
        ID: `demo-hyper-${i}`,
        Name: 'Hypertube Entrance',
        location: g.location
    }));
    // Resource nodes: a few around the first factories, one of each kind of resource, purity and form.
    const KINDS = [['Iron Ore', 'Pure', 'Solid', 'Node', true], ['Copper Ore', 'Normal', 'Solid', 'Node', false], ['Limestone', 'Impure', 'Solid', 'Node', false], ['Crude Oil', 'Normal', 'Liquid', 'Node', false], ['Nitrogen Gas', 'Pure', 'Gas', 'Fracking Satellite', false], ['Geyser', 'Normal', 'Invalid', 'Geyser', false]];
    const nodes = KINDS.map(([Name, Purity, ResourceForm, NodeType, Exploited], i) => {
        const f = factories[i % factories.length];
        return {
            ID: `demo-node-${i}`,
            Name,
            Purity,
            ResourceForm,
            NodeType,
            Exploited,
            location: {x: f.location.x + 1500 + i * 400, y: f.location.y - 1500, z: 0}
        };
    });
    // Collectibles: a ring of each kind around the factories, in FRM's names and class names.
    const near = (i, k) => {
        const f = factories[(i * 3 + k) % factories.length];
        const a = i * 2.1 + k;
        return {x: f.location.x + Math.cos(a) * (6000 + k * 2500), y: f.location.y + Math.sin(a) * (6000 + k * 2500), z: 1000 + i * 300};
    };
    const SLUGS = [['Blue Power Slug', 'BP_Crystal_C', 6], ['Yellow Power Slug', 'BP_Crystal_mk2_C', 3], ['Purple Power Slug', 'BP_Crystal_mk3_C', 2]];
    const slugs = SLUGS.flatMap(([Name, ClassName, n], k) => Array.from({length: n}, (_, i) => ({ID: `demo-slug-${k}-${i}`, Name, ClassName, location: near(i, k)})));
    const artifacts = [['Mercer Sphere', 'BP_WAT2_C', 3], ['Somersloop', 'BP_WAT1_C', 2]].flatMap(([Name, ClassName, n], k) =>
        Array.from({length: n}, (_, i) => ({ID: `demo-art-${k}-${i}`, Name, ClassName, location: near(i + 4, k + 3)})));
    const pods = [[false, false, {Name: 'Modular Frame', ClassName: 'Desc_ModularFrame_C', Amount: 5}, 0], [true, true, null, 0], [false, false, null, 40]]
        .map(([Opened, Looted, RequiredItem, RequiredPower], i) => ({
            ID: `demo-pod-${i}`, location: near(i + 7, 5), Opened, Looted, RequiredItem, RequiredPower,
        }));
    return {
        getBelts: belts, getPipes: pipes, getTrainRails: rails, getHypertube: hyper,
        getCables: cables, getPowerPoles: powerPoles, getResourceNode: nodes, getHyperEntrance: entrances,
        getPowerSlug: slugs, getArtifacts: artifacts, getDropPod: pods,
    };
}

// --demo-alerts: a looping script of problems, one per step, so every alert can be seen without the game.
// Each step lasts `stepMs`; even steps are calm, so each problem clears before the next one starts.
export const DEMO_ALERT_STEPS = ['fuse', 'batteryLow', 'batteryEmpty', 'derailed', 'storageFull'];

function breakIt(kind, a) {
    const c = a.getPower[0];
    if (!c) return;
    if (kind === 'fuse') c.FuseTriggered = true;
    if (kind === 'batteryLow' || kind === 'batteryEmpty') {
        Object.assign(c, {
            BatteryCapacity: 400,
            BatteryInput: 0,
            BatteryOutput: 0,
            BatteryPercent: 0,
            BatteryTimeEmpty: '00:00:00'
        });
        if (kind === 'batteryLow') Object.assign(c, {
            BatteryPercent: 18,
            BatteryOutput: 240,
            BatteryTimeEmpty: '00:06:00'
        });
        else c.PowerConsumed = c.PowerProduction + 120;
    }
    if (kind === 'derailed' && a.getTrains[0]) Object.assign(a.getTrains[0], {Derailed: true, ForwardSpeed: 0});
    if (kind === 'storageFull') {
        // A box that is not full in the recording, so it counts as "just filled up".
        const box = a.getStorageInv.find((st) => st.SlotsUsed < st.Slots && st.Inventory?.every((i) => i.Amount < i.MaxAmount));
        if (box) {
            box.Inventory = box.Inventory.map((i) => ({...i, Amount: (i.MaxAmount * box.Slots) / box.Inventory.length})); // MaxAmount is one slot
            box.SlotsUsed = box.Slots;
        }
    }
}

/** Which scripted problem is on at time t (null = calm). */
export function demoAlertAt(t, start, stepMs) {
    const step = Math.floor((t - start) / stepMs) % (DEMO_ALERT_STEPS.length * 2);
    return step % 2 ? DEMO_ALERT_STEPS[(step - 1) / 2] : null;
}

/**
 * The demo grid's figures, from the recorded machines and wired generators. The recorded getPower is the whole
 * world's grid, while the fixtures hold only some of its machines and generators, so the pages contradicted it.
 */
export function demoPower(fx = loadFixtures()) {
    const sum = (list, value) => Math.round((list ?? []).reduce((n, x) => n + (value(x) || 0), 0) * 100) / 100;
    const cap = sum(
        (fx.getGenerators ?? []).filter((g) => Number.isFinite(g.PowerInfo?.CircuitGroupID) && g.PowerInfo.CircuitGroupID >= 0),
        (g) => g.ProductionCapacity,
    );
    const machines = [...(fx.getFactory ?? []), ...(fx.getExtractor ?? [])];
    return (fx.getPower ?? []).map((c) => ({
        ...c,
        PowerProduction: cap,
        PowerCapacity: cap,
        PowerConsumed: sum(machines, (f) => f.PowerInfo?.PowerConsumed),
        PowerMaxConsumed: sum(machines, (f) => f.PowerInfo?.MaxPowerConsumed),
    }));
}

/**
 * A fetchFn for Poller and CompanionServer: same signature as frm.fetchEndpoint, answers from the fixtures.
 * Endpoints the fixtures don't hold answer an empty list, so the poller logs no errors.
 * alerts: true plays the --demo-alerts script on top (a new problem every other `stepMs`).
 * menu: true simulates the game at its main menu, where FRM cannot answer.
 */
export function createDemoFetch({alerts = false, menu = false, stepMs = 20000, now = Date.now} = {}) {
    if (menu) return async () => {
        throw new Error('Demo main menu: FRM unavailable');
    };
    const fx = loadFixtures();
    const answers = {...demoStatic(fx), ...fx, getPower: demoPower(fx), getSessionInfo: {SessionName: DEMO_WORLD, IsPaused: false}};
    const start = now();
    return async (endpoint) => {
        const kind = alerts ? demoAlertAt(now(), start, stepMs) : null;
        if (!kind) return demoMoving(structuredClone(answers[endpoint] ?? []), endpoint, now() - start);
        const a = structuredClone({
            getPower: answers.getPower,
            getTrains: answers.getTrains,
            getStorageInv: answers.getStorageInv
        });
        breakIt(kind, a);
        return a[endpoint] ?? demoMoving(structuredClone(answers[endpoint] ?? []), endpoint, now() - start);
    };
}

/** Vehicles change their next stop every 20 s (so round trips show up) and the Sink gains points over time. */
function demoMoving(data, endpoint, elapsedMs) {
    const leg = Math.floor(elapsedMs / 20000) % 2;
    if (endpoint === 'getVehicles') {
        for (const v of data) {
            if (v.ForwardSpeed > 0 || v.IsCurrentlyDocking) {
                v.NextStopIndex = leg;
                v.NextStop = v.Route?.[leg]?.Name ?? v.NextStop;
            }
        }
    } else if (endpoint === 'getDrone') {
        for (const d of data) if (d.FlyingSpeed > 0) d.CurrentDestination = leg ? d.HomeStation : d.PairedStation;
    } else if (endpoint === 'getResourceSink' && data[0]) {
        const gain = Math.round((elapsedMs / 60000) * 38400);
        data[0].TotalPoints += gain;
        data[0].PointsToCoupon = Math.max(0, data[0].PointsToCoupon - gain);
    }
    return data;
}

/**
 * --demo worlds: the recorded one is played; two more are cut-down copies of it, shown as saves, and so is the made-up
 * dedicated server's world (src/demoserver.js). The multiplayer entry only shows where such a world will sit.
 */
export function createDemoWorlds({fx = loadFixtures(), now = Date.now()} = {}) {
    const OTHERS = {'Fresh start': {share: 0.15, age: 3600000, playSeconds: 6300, modded: false}, 'Test world': {share: 0.4, age: 80 * 86400000, playSeconds: 14400, modded: true}};
    const saved = [
        {name: DEMO_WORLD, time: now, playSeconds: 936000, modded: true, files: []},
        ...Object.entries(OTHERS).map(([name, o]) => ({name, time: now - o.age, playSeconds: o.playSeconds, modded: o.modded, files: []})),
    ];
    const store = new WorldStore(null);
    store.ensureOwner(DEMO_WORLD);
    return {
        store,
        list: async () => saved,
        fixed: [
            {name: 'Co-op factory', kind: 'joined', placeholder: true, time: null},
        ],
        async build(name) {
            const o = name === DEMO_SERVER_WORLD ? {share: 0.3, age: 120000} : OTHERS[name];
            if (!o) return null;
            const cut = (list = []) => list.slice(0, Math.max(1, Math.round(list.length * o.share)));
            const data = structuredClone({
                getFactory: cut(fx.getFactory), getExtractor: cut(fx.getExtractor), getGenerators: cut(fx.getGenerators),
                getStorageInv: cut(fx.getStorageInv), getTrainStation: cut(fx.getTrainStation), getTrains: cut(fx.getTrains),
                getProdStats: cut(fx.getProdStats), getSwitches: [], getElevators: [], getPlayer: [],
                getSessionInfo: {SessionName: name, IsPaused: false},
            });
            return {time: now - o.age, data, static: staticLayers(demoStatic({...fx, ...data}))};
        },
    };
}

/** What the demo factory built and removed: [hours ago, machines, factory, first fixture machine]. */
const DEMO_BUILDS = [
    [66, 4, 'Iron Ingot factory', 0], [55, 3, 'Concrete factory', 20], [49, 4, 'Iron Ingot factory', 4], [47, -2, 'Machines'],
    [34, 3, 'Concrete factory', 23], [23, 6, 'Copper Ingot factory', 12], [9, 3, 'Copper Ingot factory', 18], [2.5, 5, 'Iron Ingot factory', 8],
];
const DEMO_OUTAGE = {hoursAgo: 29, mins: 100}; // one long power cut, so the machine graph has a deep dip

/** Made-up events and train, vehicle and drone visits for the Timeline and Transport analytics. Coal Depot gets slower over the days. */
function seedDemoLog(store, {days, now, fx}) {
    const ids = (list, from, n) => list.slice(from, from + n).map((x) => x.ID); // real ids, so Show on map finds them
    const trainId = fx.getTrains.find((t) => t.Name === 'Coal 2')?.ID ?? fx.getTrains[0]?.ID;
    const H = 3600000;
    const ev = (hoursAgo, kind, name, {delta = null, mins = 0, on = []} = {}) => ({t: now - hoursAgo * H, end: now - hoursAgo * H + mins * 60000, kind, name, delta, ids: on});
    store.log({
        events: [
            ev(1.5, 'fuse', 'Circuit 3', {mins: 2, on: ids(fx.getFactory, 0, 5)}),
            ev(3, 'full', 'Iron Storage', {mins: 14, on: ids(fx.getStorageInv, 0, 1)}),
            ev(22, 'derailed', 'Coal 2', {mins: 6, on: trainId === undefined ? [] : [trainId]}),
            ev(DEMO_OUTAGE.hoursAgo, 'fuse', 'Circuit 1', {mins: DEMO_OUTAGE.mins, on: ids(fx.getFactory, 0, 20)}),
            ...DEMO_BUILDS.map(([hoursAgo, delta, name, from]) => (delta > 0
                ? ev(hoursAgo, 'built', name, {delta, on: ids(fx.getFactory, from, delta)})
                : ev(hoursAgo, 'removed', name, {delta}))),
        ].filter((e) => e.t > now - days * 86400000),
    });
    const routes = [
        {stops: ['Coal Depot', 'Coal Power'], trains: ['Coal 1', 'Coal 2', 'Coal 3'], travel: 230},
        {stops: ['Iron Hub', 'Main factory'], trains: ['Iron 1', 'Iron 2'], travel: 160},
        {stops: ['Oil Refinery', 'Plastic Plant'], trains: ['Oil 1'], travel: 120},
        {stops: ['Iron Mine', 'Main factory'], trains: ['Truck 1', 'Truck 2'], travel: 140, kind: 'vehicle:'},
        {stops: ['Arlanda', 'Kiruna'], trains: ['Drone 1'], travel: 90, kind: 'drone:'},
    ];
    const visits = [];
    for (const r of routes) r.trains.forEach((name, n) => {
        let t = now - days * 86400000 + n * 90000;
        for (let k = 0; t < now; k++) {
            const stop = r.stops[k % r.stops.length];
            const age = 1 - (now - t) / (days * 86400000); // 0 at the start, 1 now
            const wait = r.kind === 'drone:' ? 0 : stop === 'Coal Depot' ? Math.round(40 + 110 * age + 10 * (k % 3)) : 15 + 5 * (k % 4);
            const travel = r.travel + 6 * (k % 3);
            const load = 45 + 3 * (k % 5);
            t += (travel + wait + load) * 1000;
            if (t < now) visits.push({t, train: `${r.kind ?? ''}demo-${name}`, name, route: r.stops.join('\n'), stop, travel, wait, load});
        }
    });
    store.log({visits: visits.sort((a, b) => a.t - b.t)});
}

/**
 * A plausible past for the graphs under --demo: `days` of one sample per `everyMin`, ending now. Power follows a
 * daily curve, the battery drains and refills, the factory grows
 * to the recorded machine count, trains wobble around theirs, and a power cut, a short
 * fuse trip and derailment give the graphs something to show. Deterministic (no randomness).
 */
export function seedDemoHistory(store, {days = 3, everyMin = 1, earlierDays = 0, now = Date.now(), fx = loadFixtures()} = {}) {
    const factories = fx.getFactory.length || 40;
    const trains = fx.getTrains.length || 3;
    const grid = demoPower(fx);
    const cap = Math.max(100, Math.round(grid.reduce((a, c) => a + (Number(c.PowerCapacity) || 0), 0)) || 400);
    // The last sample equals the live reading (fixture consumption and max consumption), so stats and graph agree.
    const liveUsed = grid.reduce((a, c) => a + (Number(c.PowerConsumed) || 0), 0) || cap * 0.5;
    const liveMax = grid.reduce((a, c) => a + (Number(c.PowerMaxConsumed) || 0), 0) || liveUsed * 1.25;
    const wave = (t, periodMin, phase = 0) => Math.sin((t / 60000 / periodMin) * 2 * Math.PI + phase);
    const r2 = (n) => Math.round(n * 100) / 100;
    const items = ['Iron Plate', 'Copper Ingot', 'Screw', 'Reinforced Iron Plate', 'Concrete'];
    const rampAt = (u) => Math.max(0, (u - (now - 5400000)) / 5400000) * 0.12; // a new build lifts use over the last 90 min, so the forecast has a trend
    const maxShape = (u) => 1 + 0.1 * wave(u, 53) + rampAt(u);
    const first = Math.floor((now - days * 86400000) / 60000) * 60000;
    // Machines standing at `t`: today's count less everything built since.
    const standing = (t) => factories - DEMO_BUILDS.reduce((a, [hoursAgo, delta]) => (now - hoursAgo * 3600000 > t ? a + delta : a), 0);
    const atStart = standing(first);
    store.db.exec('BEGIN');
    for (let t = first; t <= now; t += everyMin * 60000) {
        const minute = Math.floor(t / 60000);
        const old = t < now - 3600000; // the incidents are in the past, so a fresh demo starts calm
        const dayAt = (u) => (wave(u, 1440, -Math.PI / 2) + 1) / 2; // 0 at night, 1 in the afternoon
        const day = dayAt(t);
        const tripped = old && minute % 2900 < 4;
        const cut = t >= now - DEMO_OUTAGE.hoursAgo * 3600000 && t < now - DEMO_OUTAGE.hoursAgo * 3600000 + DEMO_OUTAGE.mins * 60000;
        const total = standing(t);
        const derailed = old && minute % 4100 < 3 ? 1 : 0;
        const stuck = minute % 997 < 2 ? 1 : 0;
        const topIdx = Math.floor(t / 3600000) % items.length;
        const shape = (u) => 0.45 + 0.35 * dayAt(u) + 0.03 * wave(u, 37) + rampAt(u);
        const used = r2(Math.min(cap, (liveUsed * shape(t)) / shape(now)));
        store.insertRow(t, {
            powerUsedMW: used,
            powerCapacityMW: cap,
            powerMaxMW: r2(Math.min(cap, Math.max(used, (liveMax * maxShape(t)) / maxShape(now)))),
            batteryPct: r2(Math.min(100, Math.max(5, 55 + 40 * wave(t, 1440, Math.PI / 3)))),
            fuseTripped: tripped || cut ? 1 : 0,
            machinesTotal: total,
            machinesProducing: Math.round(total * (cut ? 0.1 : 0.66 + 0.14 * day + 0.04 * wave(t, 190))),
            machinesPaused: 0,
            machinesBlocked: Math.round(total * 0.08 * (1 + wave(t, 53))),
            machinesIdle: Math.round(total * 0.05 * (1 + wave(t, 71))),
            machinesUnpowered: cut ? Math.round(total * 0.9) : tripped ? Math.round(total / 3) : 0,
            generatorsTotal: fx.getGenerators.length - (t < now - 86400000 ? 3 : 0),
            storageFull: Math.round(2 + 2 * (1 + wave(t, 600)) + day),
            storageTotal: fx.getStorageInv.length,
            trainsMoving: Math.max(0, trains - derailed - stuck),
            trainsTotal: trains,
            trainsDerailed: derailed,
            trainsStuck: stuck,
            topItem: items[topIdx],
            topItemNetPerMin: r2((topIdx % 2 ? -1 : 1) * (40 + 30 * (1 + wave(t, 90)))),
        });
    }
    // Made and used per item every 5 minutes: a day wave around what the fixtures report now.
    const prod = fx.getProdStats.filter((p) => p.CurrentProd > 0 || p.CurrentConsumed > 0);
    const itemsAt = (t, level) => prod.map((p, i) => ({
        name: p.Name,
        made: (Number(p.CurrentProd) || 0) * level * (1 + 0.08 * wave(t - now, 240 + i * 17)),
        used: (Number(p.CurrentConsumed) || 0) * level * (1 + 0.08 * wave(t - now, 300 + i * 13)),
    }));
    for (let t = now; t >= first; t -= 300000) store.insertItems(t, itemsAt(t, 1));
    // Earlier evenings, when the factory was smaller, so the recap has a week before this one to compare with.
    for (let d = earlierDays; d > days; d--) {
        const end = now - d * 86400000;
        const level = 1 - d * 0.02;
        const made = Math.round(atStart * level);
        for (let t = end - (2 + (d % 3)) * 3600000; t <= end; t += everyMin * 60000) {
            store.insertRow(t, {
                powerUsedMW: r2(liveUsed * level), powerCapacityMW: r2(cap * (d > 7 ? 0.85 : 1)), powerMaxMW: r2(liveMax * level),
                batteryPct: 60, fuseTripped: 0, machinesTotal: made, machinesProducing: Math.round(made * 0.7),
                machinesPaused: 0, generatorsTotal: Math.round(fx.getGenerators.length * level) - 3, machinesBlocked: 2, machinesIdle: 2, machinesUnpowered: 0, storageFull: 3,
                storageTotal: fx.getStorageInv.length, trainsMoving: trains, trainsTotal: trains, trainsDerailed: 0, trainsStuck: 0,
                topItem: null, topItemNetPerMin: null,
            });
            if (Math.floor(t / 60000) % 5 === 0) store.insertItems(t, itemsAt(t, level));
        }
    }
    seedDemoLog(store, {days, now, fx});
    store.db.exec('COMMIT');
    return store;
}
