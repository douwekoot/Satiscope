// Factory simulator, part 1: the save as one connected model.
// Turns parsed save objects into nodes (machines, splitters, mergers, storage, stations), belt runs between them and
// pipe networks, using the game's own connection records (mConnectedComponent), never distances on the map.
// src/flowsolve.js calculates the flow rates on this model. Pure: no files, no FRM.
//
// Items are the game's class names (Desc_IronIngot_C). Rates are per minute; fluids in m³.
// Everything the model has to assume or cannot read is listed in `report`, so a wrong prediction can be traced.

import {stacksOf, productivityOf, isOn} from './savefacts.js';
import {BELTS, PIPES} from './doctor.js';
import {WASTE} from './fuel.js';

const LEVEL = /^Persistent_Level:PersistentLevel\./;
const short = (p) => String(p ?? '').replace(LEVEL, '');
const clsOf = (p) => {
    if (!p) return null;
    const s = String(p);
    return s.slice(s.lastIndexOf('.') + 1) || null;
};
const val = (o, k) => o?.properties?.[k]?.value;
const ref = (o, k) => val(o, k)?.pathName ?? null;
const num = (v, d = 0) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
const list = (o, k) => {
    const p = o?.properties?.[k];
    const v = p?.values ?? p?.value?.values;
    return Array.isArray(v) ? v : [];
};

// Belts, lifts and pipes are known by their ports, so those of mods count too; the tier is read from the class name.
const BELT = /^Build_(?:Conveyor(?:Belt|Lift)Mk|Belt)(\d)/i;
const MACHINE = /^Build_(Smelter|Foundry|Constructor|Assembler|Manufacturer|OilRefinery|Packager|Blender|HadronCollider|QuantumEncoder|Converter)/i;
const EXTRACTOR = /^Build_(Miner|OilPump|WaterPump|FrackingExtractor)/i;
const GENERATOR = /^Build_Generator(?!GeoThermal)/i;
const STORAGE = /^Build_(Storage(Container|Integrated|Player)|CentralStorage|IndustrialTank|PipeStorageTank)/i;
// Vehicle and train cargo stations. Loading ones feed a pool per kind, unloading ones draw from it.
const STATIONS = [
    [/^Build_TrainDockingStation/i, 'train'],
    [/^Build_TruckStation/i, 'truck'],
    [/^Build_DroneStation/i, 'drone'],
];

/** What a building does in the model, from its class. null: not part of the flow (or unknown). */
function kindOf(cls) {
    if (/^Build_ConveyorAttachment/i.test(cls)) {
        if (/Splitter(Smart|Programmable)/i.test(cls)) return 'smart';
        if (/Splitter/i.test(cls)) return 'splitter';
        if (/MergerPriority/i.test(cls)) return 'priority';
        if (/Merger/i.test(cls)) return 'merger';
    }
    if (MACHINE.test(cls)) return 'machine';
    if (EXTRACTOR.test(cls)) return 'extractor';
    if (GENERATOR.test(cls)) return 'generator';
    if (STORAGE.test(cls)) return 'storage';
    if (/^Build_ResourceSink_C$/i.test(cls)) return 'sink';
    if (STATIONS.some(([re]) => re.test(cls))) return 'station';
    return null;
}

/** Rules of a smart or programmable splitter: [{ out: 'Output1', item: class | 'any' | 'undefined' | 'overflow' }]. */
function rulesOf(o, outputs) {
    const rules = [];
    for (const r of list(o, 'mSortRules')) {
        const p = r?.properties ?? r?.value?.properties ?? r;
        const cls = clsOf(p?.ItemClass?.value?.pathName);
        const at = num(p?.OutputIndex?.value);
        const out = outputs.find((c) => c.index === at)?.port ?? `Output${at + 1}`;
        const item = !cls || /None/i.test(cls) ? null
            : /Wild_?card/i.test(cls) ? 'any'
                : /AnyUndefined/i.test(cls) ? 'undefined'
                    : /Overflow/i.test(cls) ? 'overflow' : cls;
        if (item) rules.push({out, item});
    }
    // The game does not save the default (centre output: Any, the others: None).
    if (!o?.properties?.mSortRules) rules.push({out: outputs.find((c) => c.index === 0)?.port ?? 'Output1', item: 'any'});
    return rules;
}

/** Input priorities of a priority merger by port (higher first), or null when the save lists none. */
function prioritiesOf(o) {
    const key = Object.keys(o?.properties ?? {}).find((k) => /priorit/i.test(k));
    const values = key ? list(o, key) : [];
    if (!values.length) return null;
    const out = {};
    values.forEach((v, i) => {
        const raw = v?.value?.value ?? v?.value ?? v;
        const named = /low|medium|normal|high/i.exec(String(raw))?.[0]?.toLowerCase();
        out[`Input${i + 1}`] = named ? {low: 0, medium: 1, normal: 1, high: 2}[named] : num(raw);
    });
    return out;
}

class Union {
    constructor() {
        this.parent = new Map();
    }

    find(a) {
        if (!this.parent.has(a)) this.parent.set(a, a);
        let r = a;
        while (this.parent.get(r) !== r) r = this.parent.get(r);
        while (a !== r) {
            const n = this.parent.get(a);
            this.parent.set(a, r);
            a = n;
        }
        return r;
    }

    join(a, b) {
        const x = this.find(a);
        const y = this.find(b);
        if (x !== y) this.parent.set(x, y);
    }
}

/**
 * Which buildings are on a circuit that something feeds, { has(id), gridOf(id) }. Closed power switches join circuits.
 * Null when the save lists no circuits. Overloaded circuits (fuse) are not worked out.
 */
function poweredBy(objects) {
    const circuitOf = new Map(); // building -> [circuit]
    const joined = new Union();
    const feeds = [];
    const switches = [];
    for (const o of objects) {
        const cls = clsOf(o.typePath) ?? '';
        const id = short(o.instanceName);
        if (cls === 'FGPowerCircuit') for (const c of list(o, 'mComponents')) {
            const b = short(c?.pathName);
            const at = b.slice(0, b.lastIndexOf('.'));
            (circuitOf.get(at) ?? circuitOf.set(at, []).get(at)).push(id);
        }
        else if (cls === 'FGPowerInfoComponent' && (num(val(o, 'mBaseProduction')) > 0 || num(val(o, 'mDynamicProductionCapacity')) > 0)) feeds.push(id.slice(0, id.lastIndexOf('.')));
        else if (/^Build_PowerStorage/i.test(cls)) feeds.push(id);
        else if (/^Build_(Priority)?PowerSwitch/i.test(cls) && isOn(o, 'mIsSwitchOn')) switches.push(id);
    }
    if (!circuitOf.size) return null;
    for (const id of switches) {
        const [a, b] = circuitOf.get(id) ?? [];
        if (a && b) joined.join(a, b);
    }
    const fed = new Set(feeds.flatMap((id) => circuitOf.get(id) ?? []).map((c) => joined.find(c)));
    return {
        has: (id) => (circuitOf.get(id) ?? []).some((c) => fed.has(joined.find(c))),
        gridOf: (id) => (circuitOf.has(id) ? joined.find(circuitOf.get(id)[0]) : null),
    };
}

/**
 * @param objects parsed save objects (every level, see saveObjects in src/model.js)
 * @param book RecipeBook (src/recipes.js); its learned extractor rates give the node purity a save does not hold
 * @returns {
 *   nodes: [{ id, cls, kind, x, y, z, measured,           // measured: share of time producing in the save, or null
 *             in: [[item, perMin]], out: [[item, perMin]], off,   // machines, extractors, generators
 *             held: [[item, n]],                       // what it holds of items no belt or pipe brings (filled by hand)
 *             grid,                                   // the circuit of an unpowered one, null without a wire
 *             rules, priorities, stock: [[item, n]], room: (item) => n, pool, idle, level, size }],  // level and size: tanks, m³
 *   edges: [{ id, from, to, fromPort, toPort, cap, belts, slowest, seen }],   // from or to is null on an open end
 *   pipes: [{ id, fluid, links: [{ a, b, cap, id }], ports: [{ node, joint, dir }] }],
 *   fluids: [item],                                       // every item that travels by pipe
 *   report: { counts, ... } }
 */
export function flowGraph(objects, book) {
    const byName = new Map();
    const comps = new Map(); // short name -> { building, port, to, dir, index, type }
    const others = [];
    const buildings = new Map(); // id -> object
    const portsOf = new Map(); // building id -> [component]
    const wired = new Map(); // building id -> has a power line on any of its power connections
    const fluidOfNet = new Map(); // game pipe network id -> fluid class
    const chains = [];
    const report = {
        unknownBuildings: {}, unknownBelts: {}, unknownRecipes: {}, assumedPurity: [], looseConnections: 0,
        prioritiesNotRead: 0, stationsPooled: 0, stationsIdle: 0, itemsUnknown: [], pipesWithoutFluid: 0,
    };
    const count = (into, k) => {
        into[k] = (into[k] ?? 0) + 1;
    };

    for (const o of objects) {
        const cls = clsOf(o.typePath) ?? '';
        const id = short(o.instanceName);
        if (/^FG(Factory|Pipe)Connection/.test(cls) && !/Hyper/i.test(cls)) {
            const dot = id.lastIndexOf('.');
            const c = {
                name: id, building: id.slice(0, dot), port: id.slice(dot + 1),
                to: ref(o, 'mConnectedComponent') ? short(ref(o, 'mConnectedComponent')) : null,
                dir: /INPUT/.test(JSON.stringify(val(o, 'mDirection') ?? '')) ? 'in' : /OUTPUT/.test(JSON.stringify(val(o, 'mDirection') ?? '')) ? 'out' : null,
                index: num(val(o, 'mInventoryAccessIndex'), null),
                net: val(o, 'mPipeNetworkID') ?? null,
                pipe: cls.startsWith('FGPipe'),
            };
            comps.set(id, c);
            (portsOf.get(c.building) ?? portsOf.set(c.building, []).get(c.building)).push(c);
        } else if (cls === 'FGPowerConnectionComponent') {
            const b = id.slice(0, id.lastIndexOf('.'));
            const has = list(o, 'mWires').length > 0 || list(o, 'mHiddenConnections').length > 0;
            wired.set(b, (wired.get(b) ?? false) || has);
        } else if (cls === 'FGPipeNetwork') {
            const f = clsOf(ref(o, 'mFluidDescriptor'));
            if (f && val(o, 'mPipeNetworkID') !== undefined) fluidOfNet.set(val(o, 'mPipeNetworkID'), f);
        } else if (cls.startsWith('FGInventoryComponent')) byName.set(o.instanceName, o);
        else if (cls.startsWith('FGConveyorChainActor')) chains.push(o);
        else if (cls.startsWith('Build_')) buildings.set(id, o);
        else others.push([id, o]);
    }
    for (const [id, o] of others) if (portsOf.has(id)) buildings.set(id, o); // parts of mods with names of their own
    // A link is written on both ends; read it from either.
    for (const c of comps.values()) {
        const d = c.to && comps.get(c.to);
        if (c.to && !d) {
            report.looseConnections++;
            c.to = null;
        } else if (d && !d.to) d.to = c.name;
    }
    const isBelt = (id) => comps.has(`${id}.ConveyorAny0`) && comps.has(`${id}.ConveyorAny1`);
    const isPipe = (id) => comps.has(`${id}.PipelineConnection0`) && comps.has(`${id}.PipelineConnection1`);
    const inv = (o, ...keys) => {
        for (const k of keys) {
            const i = byName.get(ref(o, k));
            if (i) return stacksOf(i);
        }
        return [];
    };

    // Items lying on each belt, from the conveyor chains (game version 1.0 and later).
    const onBelt = new Map(); // belt id -> chain { items: {cls: n}, fill }
    for (const o of chains) {
        const s = o.specialProperties;
        if (!Array.isArray(s?.beltsInChain)) continue;
        const items = {};
        for (const i of s.items ?? []) {
            const c = clsOf(i?.item?.itemReference?.pathName);
            if (c) count(items, c);
        }
        const total = Object.values(items).reduce((a, n) => a + n, 0);
        const chain = {items, fill: s.totalLength > 0 ? Math.min(1, (total * ITEM_CM) / s.totalLength) : 0};
        for (const b of s.beltsInChain) onBelt.set(short(b?.beltRef?.pathName), chain);
    }

    // ---- nodes ----
    const nodes = new Map();
    const powered = poweredBy(objects);
    const amount = (cls, n) => book.amount(cls, n);
    const nameToCls = new Map([...book.items].map(([cls, i]) => [i.name, cls]));
    const add = (o, id, cls, kind, more) => {
        const t = o.transform?.translation ?? {};
        const q = o.transform?.rotation;
        const yaw = q && Number.isFinite(q.w) ? Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)) : 0;
        const n = {id, cls, kind, x: num(t.x), y: num(t.y), z: num(t.z), yaw, ...more};
        nodes.set(id, n);
        return n;
    };
    for (const [id, o] of buildings) {
        const cls = clsOf(o.typePath);
        const kind = kindOf(cls);
        const ports = portsOf.get(id) ?? [];
        if (isBelt(id) || isPipe(id)) continue;
        if (!kind) {
            // A building with belts the model does not know (mods, new parts): passed through, and reported.
            if (ports.some((c) => !c.pipe && c.to)) {
                count(report.unknownBuildings, cls);
                add(o, id, cls, 'merger', {unknown: true});
            }
            continue;
        }
        if (kind === 'splitter' || kind === 'merger' || kind === 'sink') add(o, id, cls, kind);
        else if (kind === 'smart') add(o, id, cls, kind, {rules: rulesOf(o, ports)});
        else if (kind === 'priority') {
            const priorities = prioritiesOf(o);
            if (!priorities) report.prioritiesNotRead++;
            add(o, id, cls, kind, {priorities: priorities ?? {}});
        } else if (kind === 'storage') add(o, id, cls, kind, storeOf(o, cls, inv(o, 'mStorageInventory'), book));
        else if (kind === 'station') {
            const pool = STATIONS.find(([re]) => re.test(cls))[1];
            const stacks = inv(o, 'mInventory', 'mCargoInventory', 'mOutputInventory', 'mInputInventory', 'mStorageInventory');
            const idle = unserved(o, stacks);
            if (idle) report.stationsIdle++;
            add(o, id, cls, kind, {pool, idle, ...storeOf(o, cls, stacks, book)});
            report.stationsPooled++;
        } else {
            const clock = num(val(o, 'mCurrentPotential'), 1);
            const boost = num(val(o, 'mCurrentProductionBoost'), 1);
            let off = isOn(o, 'mIsProductionPaused') ? 'paused' : null;
            // A Resource Well Extractor has no power connection (the pressurizer has it), unless this save gives it one.
            const plugged = !/^Build_FrackingExtractor/i.test(cls) || wired.has(id) || (powered?.gridOf(id) ?? null) !== null;
            if (!off && kind !== 'generator' && plugged && (powered ? !powered.has(id) : wired.get(id) === false)) off = 'unpowered';
            const node = add(o, id, cls, kind, {in: [], out: [], off, clock, boost, measured: productivityOf(o)});
            if (off === 'unpowered') node.grid = powered?.gridOf(id) ?? null;
            if (kind === 'machine') {
                const recipe = clsOf(ref(o, 'mCurrentRecipe'));
                node.recipe = recipe;
                const r = recipe && book.recipes.get(recipe);
                if (r) {
                    node.in = r.in.map(([c, v]) => [c, amount(c, v) * clock]);
                    node.out = r.out.map(([c, v]) => [c, amount(c, v) * clock * boost]);
                } else if (recipe && book.rates(recipe)) { // learned from live data, by display name
                    const l = book.rates(recipe, clock);
                    node.in = l.in.map(([n, v]) => [nameToCls.get(n) ?? n, v]);
                    node.out = l.out.map(([n, v]) => [nameToCls.get(n) ?? n, v]);
                } else {
                    node.off ??= recipe ? 'unknown recipe' : 'no recipe';
                    if (recipe) count(report.unknownRecipes, recipe);
                }
            } else if (kind === 'extractor') {
                const known = book.extractorRates.get(id);
                const base = book.extractors.get(cls);
                let item = known ? nameToCls.get(known.item) ?? known.item : /WaterPump/i.test(cls) ? 'Desc_Water_C' : null;
                item ??= inv(o, 'mOutputInventory').find((s) => s.item)?.item ?? null;
                if (!item) for (const c of ports) item ??= Object.keys(onBelt.get(c.to?.split('.')[0])?.items ?? {})[0] ?? null;
                if (!item) for (const c of ports) item ??= fluidOfNet.get(c.net) ?? null;
                if (!known && !/WaterPump/i.test(cls)) report.assumedPurity.push(id);
                const perMin = known ? known.perMin : base ? amount(item, base.perMin) : 0;
                if (item && perMin > 0) node.out = [[item, perMin * clock * (known ? 1 : boost)]];
                else {
                    node.off ??= 'unknown resource';
                    report.itemsUnknown.push(id);
                }
            } else {
                const g = book.generators.get(cls);
                const fuel = clsOf(ref(o, 'mCurrentFuelClass')) ?? inv(o, 'mFuelInventory').find((s) => s.item)?.item ?? null;
                const energy = book.items.get(fuel)?.energy;
                if (g?.mw > 0 && energy > 0) {
                    node.in.push([fuel, amount(fuel, (g.mw * 60) / energy) * clock]);
                    const waste = WASTE[book.items.get(fuel).name];
                    if (waste) node.out.push([nameToCls.get(waste[0]) ?? waste[0], node.in[0][1] * waste[1]]);
                    if (g.water > 0) node.in.push(['Desc_Water_C', amount('Desc_Water_C', g.mw * 60 * g.water) * clock]);
                } else node.off ??= 'no fuel known';
            }
            // Filled by hand: only for what no belt or pipe can bring, so a belt that brings too little still shows.
            const joined = (pipe) => ports.some((c) => c.pipe === pipe && c.to && (pipe || c.dir === 'in' || /^Input/i.test(c.port)));
            const byHand = node.in.filter(([i]) => !joined(Boolean(book.items.get(i)?.fluid))).map(([i]) => i);
            if (byHand.length) {
                const stacks = inv(o, kind === 'generator' ? 'mFuelInventory' : 'mInputInventory');
                const held = byHand.map((i) => [i, amount(i, stacks.reduce((a, s) => a + (s.item === i ? s.n : 0), 0))]).filter(([, n]) => n > 0);
                if (held.length) node.held = held;
            }
        }
    }

    // ---- belt runs: belts and lifts joined end to end, from one building's port to the next ----
    const edges = [];
    const capOf = (id) => {
        const tier = BELT.exec(id)?.[1];
        const hit = tier && BELTS[Number(tier) - 1];
        if (hit) return hit[0];
        count(report.unknownBelts, id.replace(/_\d+$/, ''));
        return Infinity;
    };
    const endOf = (id, dir) => comps.get(`${id}.${dir === 'in' ? 'ConveyorAny0' : 'ConveyorAny1'}`);
    const seenBelts = new Set();
    const runFrom = (first, fromComp) => {
        const belts = [];
        let cap = Infinity;
        let slowest = null;
        let id = first;
        let to = null;
        while (id && !seenBelts.has(id)) {
            seenBelts.add(id);
            belts.push(id);
            const c = capOf(id);
            if (c < cap) {
                cap = c;
                slowest = id;
            }
            const next = endOf(id, 'out')?.to;
            const n = next && comps.get(next);
            id = null;
            if (!n) break;
            if (isBelt(n.building)) id = n.building;
            else to = n;
        }
        const chain = belts.map((b) => onBelt.get(b)).find(Boolean) ?? null;
        edges.push({
            id: belts[0], from: nodes.has(fromComp?.building) ? fromComp.building : null, fromPort: fromComp?.port ?? null,
            to: nodes.has(to?.building) ? to.building : null, toPort: to?.port ?? null,
            cap, belts, slowest, seen: chain,
        });
    };
    for (const id of buildings.keys()) {
        if (!isBelt(id)) continue;
        const from = endOf(id, 'in')?.to;
        const c = from && comps.get(from);
        if (!c || !isBelt(c.building)) runFrom(id, c || null);
    }
    for (const id of buildings.keys()) if (isBelt(id) && !seenBelts.has(id)) runFrom(id, null); // a closed ring of belts
    // Buildings joined port to port, without a belt between them.
    for (const c of comps.values()) {
        const d = c.to && comps.get(c.to);
        if (!d || c.pipe || isBelt(c.building) || isBelt(d.building) || !/^Output/i.test(c.port) || !nodes.has(c.building) || !nodes.has(d.building)) continue;
        edges.push({
            id: `${c.name}>${d.name}`, from: c.building, fromPort: c.port, to: d.building, toPort: d.port,
            cap: BELTS.at(-1)[0], belts: [], slowest: null, seen: null,
        });
    }

    // ---- pipe networks ----
    const joints = new Union();
    const links = [];
    const ports = [];
    for (const c of comps.values()) {
        if (!c.pipe) continue;
        joints.find(c.name);
        if (c.to) joints.join(c.name, c.to);
    }
    for (const [id, list2] of portsOf) {
        const pc = list2.filter((c) => c.pipe);
        if (!pc.length) continue;
        const cls = clsOf(buildings.get(id)?.typePath) ?? id;
        if (isPipe(id)) links.push({a: `${id}.PipelineConnection0`, b: `${id}.PipelineConnection1`, cap: PIPES[/Mk2/i.test(cls) ? 1 : 0][0], id});
        else if (nodes.has(id) && nodes.get(id).kind !== 'storage') {
            for (const c of pc) if (c.to) ports.push({node: id, joint: c.name, port: c.port});
        }
        else {
            const limit = num(val(buildings.get(id), 'mUserFlowLimit'), -1); // m³ per second on a valve, -1 for none
            const cap = /Valve/i.test(cls) && limit >= 0 ? (limit > 20 ? limit : limit * 60) : Infinity;
            for (const c of pc) links.push({a: c.name, b: `${id}.*`, cap, id, pipe: false}); // a valve or tank is not a pipe to upgrade
            if (nodes.has(id)) ports.push({node: id, joint: `${id}.*`, port: '*'});
        }
    }
    const nets = new Union();
    for (const l of links) nets.join(joints.find(l.a), joints.find(l.b));
    const pipes = new Map();
    const netAt = (joint) => {
        const r = nets.find(joints.find(joint));
        return pipes.get(r) ?? pipes.set(r, {id: `pipe-${pipes.size + 1}`, fluid: null, links: [], ports: []}).get(r);
    };
    for (const l of links) netAt(l.a).links.push({a: joints.find(l.a), b: joints.find(l.b), cap: l.cap, id: l.id, ...(l.pipe === false ? {pipe: false} : {})});
    for (const c of comps.values()) if (c.pipe && fluidOfNet.has(c.net)) netAt(c.name).fluid ??= fluidOfNet.get(c.net);
    for (const p of ports) netAt(p.joint).ports.push({...p, joint: joints.find(p.joint)});
    for (const net of pipes.values()) {
        const has = (side, f) => (p) => nodes.get(p.node)[side]?.some(([i]) => i === f);
        // No fluid recorded: what a connected extractor or machine makes and another one here can use.
        if (!net.fluid) {
            const made = net.ports.flatMap((p) => (nodes.get(p.node).out ?? []).map(([i]) => i)).filter((i) => book.items.get(i)?.fluid);
            net.fluid = made.find((f) => net.ports.some(has('in', f))) ?? made[0]
                ?? net.ports.flatMap((p) => (nodes.get(p.node).in ?? []).map(([i]) => i)).find((i) => book.items.get(i)?.fluid) ?? null;
        }
        if (!net.fluid && net.ports.length) report.pipesWithoutFluid++;
        for (const p of net.ports) {
            const {kind} = nodes.get(p.node);
            const named = /out/i.test(p.port) ? 'out' : /in(put)?\d*(factory)?$/i.test(p.port) ? 'in' : null;
            p.dir = kind === 'storage' ? 'store' : kind === 'station' ? (net.fluid ? named : null)
                : ['out', 'in'].find((d) => (named ?? d) === d && has(d, net.fluid)(p)) ?? null;
        }
        net.ports = net.ports.filter((p) => p.dir);
    }
    const kinds = {};
    for (const n of nodes.values()) count(kinds, n.kind);
    report.counts = {
        ...kinds, runs: edges.length, belts: seenBelts.size, pipeNetworks: [...pipes.values()].filter((p) => p.ports.length).length,
        openStarts: edges.filter((e) => !e.from).length, openEnds: edges.filter((e) => !e.to).length,
    };
    const fluids = [...book.items].filter(([, i]) => i.fluid).map(([c]) => c);
    return {nodes: [...nodes.values()], edges, pipes: [...pipes.values()].filter((p) => p.ports.length), fluids, report};
}

const SERVED_S = 3600;
const LIQUID_PLATFORM = 3200; // m3 in a platform for liquids

/**
 * A train platform no train has used for an hour although it could: an empty one that unloads, or one that loads and
 * holds cargo. Without the game's transfer times (other vehicles) it counts as served.
 */
function unserved(o, stacks) {
    const loads = !o.properties?.mIsInLoadMode || isOn(o, 'mIsInLoadMode'); // the save leaves out the default, loading
    const since = val(o, loads ? 'mTimeSinceLastLoadTransferUpdate' : 'mTimeSinceLastUnloadTransferUpdate');
    if (since === undefined || num(since) < SERVED_S) return false;
    return stacks.some((s) => s.item) === loads;
}

/** Belt length one item takes up when the belt is backed up (cm). */
export const ITEM_CM = 120;

// What a container or station holds: `stock` per item, and `room(item)`, how many more fit (a free slot takes a full stack).
function storeOf(o, cls, stacks, book) {
    const stock = new Map();
    const tank = /Tank/i.test(cls);
    if (tank) {
        const level = num(val(o, 'mFluidBox')?.value ?? val(o, 'mFluidBox'));
        return {stock: [], room: () => 0, fluid: true, level, size: /Industrial/i.test(cls) ? 2400 : 400}; // m³
    }
    // A platform for liquids holds one stack, which the save counts in litres.
    if (/^Build_\w*StationLiquid/i.test(cls)) {
        const held = stacks.filter((s) => s.item).map((s) => [s.item, s.n / 1000]);
        return {stock: held, room: (item) => (held.length && held[0][0] !== item ? 0 : Math.max(0, LIQUID_PLATFORM - (held[0]?.[1] ?? 0)))};
    }
    let free = 0;
    const partly = new Map(); // space left in the slots an item already has
    for (const s of stacks) {
        if (!s.item) {
            free++;
            continue;
        }
        stock.set(s.item, (stock.get(s.item) ?? 0) + s.n);
        partly.set(s.item, (partly.get(s.item) ?? 0) + Math.max(0, (book.stackSize(s.item) ?? s.n) - s.n));
    }
    return {stock: [...stock], room: (item) => free * (book.stackSize(item) ?? 100) + (partly.get(item) ?? 0)};
}
