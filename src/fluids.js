// Fluids page data shaping and pipe-graph problem detection (mod `getFluids` and save fallback).
// Walks the pipe connection graph once per new answer; callers cache the result by data reference.
// Never reports a head-lift shortfall when head lift is unknown (e.g. from a save) or a pump has no power.

const SHORT_PREFIX = /^Persistent_Level:PersistentLevel\./;
const clsOf = (raw) => {
    if (!raw) return null;
    const s = String(raw).replace(SHORT_PREFIX, '');
    const i = s.lastIndexOf('.');
    return (i >= 0 ? s.slice(i + 1) : s).replace(/['"]/g, '') || null;
};
const fin = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
const val = (o, k) => o?.properties?.[k]?.value;

const niceClass = (cls) => {
    if (!cls) return null;
    return String(cls)
        .replace(/^(Build_|Desc_|BP_)/, '')
        .replace(/_C$/, '')
        .replace(/_/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .trim() || null;
};

const areaNameOf = (loc, areas) => {
    if (!loc || !Array.isArray(areas) || !areas.length) return 'Factory';
    const x = fin(loc.x ?? loc.X);
    const y = fin(loc.y ?? loc.Y);
    if (x === null || y === null) return 'Factory';
    let best = null;
    let bestDist = Infinity;
    for (const a of areas) {
        if (a.box && x >= a.box[0] && x <= a.box[2] && y >= a.box[1] && y <= a.box[3]) return a.name;
        const cx = fin(a.x ?? a.cx);
        const cy = fin(a.y ?? a.cy);
        if (cx === null || cy === null) continue;
        const d = Math.hypot(cx - x, cy - y);
        if (d < bestDist) {
            bestDist = d;
            best = a;
        }
    }
    return best?.name ?? 'Factory';
};

const DESIGN_HEAD_LIFT = (cls) => (/Mk2/i.test(cls ?? '') ? 50 : 20);
const PIPE_LIMIT = (cls) => (/Mk2/i.test(cls ?? '') ? 600 : 300);

const FALLBACK_COLORS = {
    Water: '#5f9ec9',
    'Crude Oil': '#4a4350',
    'Heavy Oil Residue': '#8b4e8f',
    Fuel: '#d98f2b',
    'Turbofuel': '#c94c4c',
    'Alumina Solution': '#b8c0c8',
    'Sulfuric Acid': '#c9c43b',
    'Nitrogen Gas': '#9dc4b5',
    'Nitric Acid': '#b8cc7a',
    'Liquid Biofuel': '#6a9a3c',
    'Rocket Fuel': '#c9503c',
    'Ionized Fuel': '#d9b23c',
    'Dissolved Silica': '#c9a9b8',
    'Dark Matter Residue': '#8a5cc9',
    'Excited Photonic Matter': '#8fd0c4',
};

/**
 * Walk a pipe connection graph once (BFS from each pump) to find the highest downstream inlet (in m) and
 * the consumer machine classes connected to each network.
 */
function analyzeGraph(connections, machineById) {
    const byId = new Map();
    const byOwner = new Map();
    const byNet = new Map();
    for (const c of connections) {
        if (!c?.Id) continue;
        byId.set(c.Id, c);
        if (c.OwnerID) {
            const list = byOwner.get(c.OwnerID) ?? [];
            list.push(c);
            byOwner.set(c.OwnerID, list);
        }
        if (c.NetworkID !== undefined && c.NetworkID !== null) {
            const list = byNet.get(c.NetworkID) ?? [];
            list.push(c);
            byNet.set(c.NetworkID, list);
        }
    }

    const netInfo = new Map(); // networkId -> { maxInletZ, consumers: Map<cls, count>, sources: Map<cls, count> }
    for (const [netId, list] of byNet) {
        let maxInletZ = -Infinity;
        const consumers = new Map();
        const sources = new Map();
        const seenConsumer = new Set();
        const seenSource = new Set();
        for (const c of list) {
            const z = fin(c.Z);
            if (z !== null && c.Direction === 'In' && z > maxInletZ) maxInletZ = z;
            if (!c.OwnerID) continue;
            const cls = c.OwnerClass ?? machineById.get(c.OwnerID)?.kind ?? null;
            if (!cls || /^Build_(Pipeline|PipeStorage|IndustrialTank)/i.test(cls)) continue;
            const label = niceClass(cls) ?? cls;
            if (c.Direction === 'In' && !seenConsumer.has(c.OwnerID)) {
                seenConsumer.add(c.OwnerID);
                consumers.set(label, (consumers.get(label) ?? 0) + 1);
            } else if (c.Direction === 'Out' && !seenSource.has(c.OwnerID)) {
                seenSource.add(c.OwnerID);
                sources.set(label, (sources.get(label) ?? 0) + 1);
            }
        }
        netInfo.set(netId, {
            maxInletZ: Number.isFinite(maxInletZ) ? maxInletZ : null,
            consumers,
            sources,
        });
    }

    const topEntry = (map) => {
        let best = null;
        for (const [name, count] of map) {
            if (!best || count > best.count) best = {name, count};
        }
        return best;
    };

    /** Reachable max inlet height (cm) starting from a pump via BFS through ConnectedTo and same-owner pipe nodes. */
    const maxReachableInletZ = (pumpId, fallbackNetId) => {
        const starts = byOwner.get(pumpId);
        if (!starts?.length) return netInfo.get(fallbackNetId)?.maxInletZ ?? null;
        const visited = new Set();
        const queue = [];
        for (const s of starts) {
            if (s.Direction === 'Out' || s.Direction === 'Any') {
                visited.add(s.Id);
                queue.push(s);
            }
        }
        let maxZ = -Infinity;
        let head = 0;
        while (head < queue.length) {
            const cur = queue[head++];
            if (cur.ConnectedTo && !visited.has(cur.ConnectedTo)) {
                const next = byId.get(cur.ConnectedTo);
                if (next) {
                    visited.add(next.Id);
                    const z = fin(next.Z);
                    if (z !== null && next.Direction === 'In' && z > maxZ) maxZ = z;
                    // Continue through pipes/junctions/buffers, stop at machines.
                    if (/^Build_(Pipeline|PipeStorage|IndustrialTank)/i.test(next.OwnerClass ?? '') && next.OwnerID) {
                        for (const sibling of byOwner.get(next.OwnerID) ?? []) {
                            if (!visited.has(sibling.Id)) {
                                visited.add(sibling.Id);
                                queue.push(sibling);
                            }
                        }
                    }
                }
            }
        }
        if (Number.isFinite(maxZ)) return maxZ;
        return netInfo.get(fallbackNetId)?.maxInletZ ?? null;
    };

    return {netInfo, topEntry, maxReachableInletZ};
}

/**
 * Analyze a `getFluids` payload (from SatiscopeLink or save) plus optional live areas and item balance.
 * Returns { source, empty, problems, buffers, pumps, balance, colors }.
 */
export function analyzeFluids(raw, {source = 'mod', areas = [], balance = [], factories = [], book = null} = {}) {
    if (!raw || typeof raw !== 'object') {
        return {source, empty: true, problems: [], buffers: [], pumps: [], balance: [], colors: {}};
    }
    const pipes = Array.isArray(raw.Pipes ?? raw.pipes) ? (raw.Pipes ?? raw.pipes) : [];
    const rawBuffers = Array.isArray(raw.Buffers ?? raw.buffers) ? (raw.Buffers ?? raw.buffers) : [];
    // The game builds a valve on the pump class, so the mod lists it too. It lifts nothing and takes no power.
    const rawPumps = (Array.isArray(raw.Pumps ?? raw.pumps) ? (raw.Pumps ?? raw.pumps) : []).filter((p) => !/Valve/i.test(p.ClassName ?? ''));
    const connections = Array.isArray(raw.Connections ?? raw.connections) ? (raw.Connections ?? raw.connections) : [];
    const fluidDefs = Array.isArray(raw.Fluids ?? raw.fluids) ? (raw.Fluids ?? raw.fluids) : [];

    const fluidName = new Map();
    const colors = {...FALLBACK_COLORS};
    for (const f of fluidDefs) {
        if (!f?.ClassName) continue;
        const name = f.Name ?? niceClass(f.ClassName);
        fluidName.set(f.ClassName, name);
        if (typeof f.Color === 'string' && /^#[0-9a-fA-F]{6}$/.test(f.Color)) colors[name] = f.Color;
    }
    // A save has only class names (Desc_LiquidOil_C is Crude Oil): the game's Docs file has the real ones.
    const nameOf = (cls) => (cls ? (fluidName.get(cls) ?? book?.itemName(cls) ?? niceClass(cls)) : 'Fluid');

    const machineById = new Map();
    for (const f of factories) if (f?.id) machineById.set(f.id, f);

    const graph = analyzeGraph(connections, machineById);
    const problems = [];

    const pumps = rawPumps.map((p, idx) => {
        const id = p.ID ?? `pump-${idx}`;
        const cls = p.ClassName ?? '';
        const name = p.Name ?? (/Mk2/i.test(cls) ? 'Pipeline Pump Mk.2' : 'Pipeline Pump Mk.1');
        const fluid = nameOf(p.FluidClass);
        const area = areaNameOf(p.location, areas);
        const designLift = fin(p.DesignHeadLift) ?? DESIGN_HEAD_LIFT(cls);
        const powered = source === 'save' ? null : (typeof p.Powered === 'boolean' ? p.Powered : null);
        // Save cannot know live head lift or power state; leave maxHeadLift null when unknown.
        const maxLift = source === 'save' ? null : (fin(p.MaxHeadLift) ?? fin(p.IndicatorHeadLift));
        const pumpZ = fin(p.location?.z ?? p.location?.Z);
        const maxInletZ = graph.maxReachableInletZ(id, p.NetworkID);
        const needM = maxInletZ !== null && pumpZ !== null
            ? Math.max(0, Math.round(((maxInletZ - pumpZ) / 100) * 10) / 10)
            : fin(p.NeededHeadLift);
        const circuit = fin(p.CircuitID);
        const net = graph.netInfo.get(p.NetworkID);
        const target = net ? graph.topEntry(net.consumers) : null;

        let sev = 'ok';
        let stateLabel = 'Ok';
        if (powered === false) {
            sev = 'red';
            stateLabel = 'No power';
            problems.push({
                id: `pwr-${id}`,
                kind: 'power',
                sev: 'red',
                ref: '†',
                title: 'Pump has no power',
                area,
                fluid,
                pump: name,
                given: 0,
                need: needM ?? designLift,
                machine: target?.name ?? 'Machine',
                count: target?.count ?? 1,
                fixes: [{
                    id: `wire-${id}`,
                    pic: 'Power Pole Mk.1',
                    text: circuit != null && circuit >= 0 ? `Connect the pump to Circuit ${circuit}` : 'Connect the pump to power',
                    to: `${designLift} m`,
                    given: designLift,
                }],
            });
        } else if (maxLift !== null && needM !== null && needM > maxLift + 0.2) {
            sev = 'orange';
            stateLabel = 'Head lift too low';
            const mk2 = /Mk2/i.test(cls);
            const fixes = [];
            if (!mk2 && needM <= 50) {
                fixes.push({id: `mk2-${id}`, pic: 'Pipeline Pump Mk.2', text: 'Replace with a Mk.2 pump', to: '50 m', given: 50});
            }
            const mid = Math.max(1, Math.round(maxLift * 0.9));
            fixes.push({
                id: `add-${id}`,
                pic: name,
                text: `Add a ${mk2 ? 'Mk.2' : 'Mk.1'} pump at ${mid} m`,
                to: `${Math.round(mid + designLift)} m`,
                given: mid + designLift,
                second: mid,
            });
            problems.push({
                id: `lift-${id}`,
                kind: 'lift',
                sev: 'orange',
                ref: null,
                title: 'Head lift too low',
                area,
                fluid,
                pump: name,
                given: Math.round(maxLift * 10) / 10,
                need: Math.round(needM * 10) / 10,
                machine: target?.name ?? 'Machine',
                count: target?.count ?? 1,
                fixes,
            });
        } else if (maxLift === null) {
            // Unknown head lift (e.g. from a save): never report a problem.
            stateLabel = null;
        }

        return {
            id,
            name,
            cls,
            area,
            fluid,
            networkId: p.NetworkID ?? null,
            given: maxLift !== null ? Math.round(maxLift * 10) / 10 : null,
            designLift,
            need: needM !== null ? Math.round(needM * 10) / 10 : null,
            flow: fin(p.IndicatorFlow),
            powered,
            circuit,
            sev,
            label: stateLabel,
        };
    });

    // Pipe Mk.1 limit check: flag a network when its pipes are Mk.1 (300 m³/min) and connected/measured flow exceeds it.
    const checkedFlowNets = new Set();
    for (const pipe of pipes) {
        const limit = fin(pipe.FlowLimit) ?? PIPE_LIMIT(pipe.ClassName);
        if (limit > 300 || checkedFlowNets.has(pipe.NetworkID)) continue;
        const demand = fin(pipe.Demand) ?? fin(pipe.IndicatorFlow);
        if (demand !== null && demand > limit + 1) {
            checkedFlowNets.add(pipe.NetworkID);
            const net = graph.netInfo.get(pipe.NetworkID);
            const target = net ? graph.topEntry(net.consumers) : null;
            const src = net ? graph.topEntry(net.sources) : null;
            const fluid = nameOf(pipe.FluidClass);
            problems.push({
                id: `flow-${pipe.NetworkID ?? pipe.ID}`,
                kind: 'flow',
                sev: 'orange',
                ref: null,
                title: 'Pipe at Mk.1 limit',
                area: areaNameOf(pipe.location, areas),
                fluid,
                given: Math.round(limit),
                need: Math.round(demand),
                source: src?.name ?? 'Extractor',
                machine: target?.name ?? 'Machine',
                count: target?.count ?? 1,
                fixes: [{
                    id: `mk2pipe-${pipe.ID}`,
                    pic: 'Pipeline Mk.2',
                    text: 'Upgrade the pipe to Mk.2',
                    to: '600 m³/min',
                    given: 600,
                }],
            });
        }
    }

    const buffers = rawBuffers.map((b, idx) => {
        const cap = fin(b.Capacity) ?? (/Industrial/i.test(b.ClassName ?? '') ? 2400 : 400);
        // The game lets a buffer hold a little more than its capacity (pipe pressure). Show it as full.
        const now = Math.min(fin(b.Content) ?? 0, cap);
        const fill = source === 'save' ? null : fin(b.FlowFill);
        const drain = source === 'save' ? null : fin(b.FlowDrain);
        const rate = fill !== null && drain !== null ? Math.round((fill - drain) * 10) / 10 : null;
        return {
            id: b.ID ?? `buf-${idx}`,
            name: b.Name ?? (cap >= 1000 ? 'Industrial Fluid Buffer' : 'Fluid Buffer'),
            area: areaNameOf(b.location, areas),
            fluid: nameOf(b.FluidClass),
            now: Math.round(now * 10) / 10,
            cap,
            rate,
            warn: rate !== null && rate < -0.05 && now / -rate < 30,
        };
    });

    const formattedBalance = (Array.isArray(balance) ? balance : [])
        .map((x) => ({
            fluid: x.fluid ?? x.name ?? x.Name,
            made: Math.round((fin(x.made ?? x.CurrentProd) ?? 0) * 10) / 10,
            used: Math.round((fin(x.used ?? x.CurrentConsumed) ?? 0) * 10) / 10,
        }))
        .filter((x) => x.fluid);

    const empty = !pipes.length && !rawBuffers.length && !rawPumps.length;
    return {source, empty, problems, buffers, pumps, balance: formattedBalance, colors};
}

/** Extract minimal pipe/pump/buffer data from a parsed .sav file. Live flow and power stay null. */
export function fluidsFromSaveObjects(objects) {
    if (!Array.isArray(objects)) return null;
    const Pipes = [];
    const Pumps = [];
    const Buffers = [];
    const Connections = [];
    const fluidByNet = new Map();
    // Which network a pipe, pump or tank is in: the save lists the members on the network, not the other way round.
    const netOf = new Map();
    for (const o of objects) {
        const cls = clsOf(o?.typePath) ?? '';
        if (cls === 'FGPipeNetwork') {
            const id = fin(val(o, 'mPipeNetworkID'));
            const f = clsOf(val(o, 'mFluidDescriptor')?.pathName);
            if (id !== null && f) fluidByNet.set(id, f);
            for (const m of id === null ? [] : o.properties?.mFluidIntegrantScriptInterfaces?.values ?? []) {
                netOf.set(String(m?.pathName ?? '').replace(SHORT_PREFIX, '').split('.')[0], id);
            }
        }
    }
    for (const o of objects) {
        const cls = clsOf(o?.typePath) ?? '';
        const id = String(o?.instanceName ?? '').replace(SHORT_PREFIX, '');
        const t = o?.transform?.translation;
        const location = t && Number.isFinite(t.x) ? {x: Math.round(t.x), y: Math.round(t.y), z: Math.round(t.z ?? 0)} : null;
        const network = netOf.get(id) ?? fin(val(o, 'mPipeNetworkID'));
        if (/^Build_Pipeline(?!Pump|Junction|Support)/i.test(cls)) {
            Pipes.push({ID: id, ClassName: cls, location, NetworkID: network, FlowLimit: PIPE_LIMIT(cls), IndicatorFlow: null});
        } else if (/^Build_PipelinePump/i.test(cls)) {
            Pumps.push({ID: id, ClassName: cls, location, NetworkID: network, DesignHeadLift: DESIGN_HEAD_LIFT(cls), MaxHeadLift: null, Powered: null, CircuitID: -1});
        } else if (/^Build_(IndustrialTank|PipeStorageTank)/i.test(cls)) {
            const cap = /Industrial/i.test(cls) ? 2400 : 400;
            Buffers.push({ID: id, ClassName: cls, location, NetworkID: network, Content: fin(val(o, 'mFluidBox')?.value) ?? 0, Capacity: cap, FlowFill: null, FlowDrain: null});
        }
    }
    for (const list of [Pipes, Pumps, Buffers]) {
        for (const x of list) x.FluidClass = fluidByNet.get(x.NetworkID) ?? null;
    }
    return {Fluids: [], Networks: [], Buffers, Pumps, Pipes, Connections};
}

/** Realistic demo payload matching the approved mock-up (used only under --demo). */
export function demoFluids() {
    return analyzeFluids({
        Fluids: [
            {ClassName: 'Desc_Water_C', Name: 'Water', Form: 'Liquid', Color: '#5f9ec9'},
            {ClassName: 'Desc_LiquidOil_C', Name: 'Crude Oil', Form: 'Liquid', Color: '#4a4350'},
            {ClassName: 'Desc_NitrogenGas_C', Name: 'Nitrogen Gas', Form: 'Gas', Color: '#9dc4b5'},
            {ClassName: 'Desc_LiquidFuel_C', Name: 'Fuel', Form: 'Liquid', Color: '#d98f2b'},
            {ClassName: 'Desc_HeavyOilResidue_C', Name: 'Heavy Oil Residue', Form: 'Liquid', Color: '#8b4e8f'},
            {ClassName: 'Desc_AluminaSolution_C', Name: 'Alumina Solution', Form: 'Liquid', Color: '#b8c0c8'},
        ],
        Buffers: [
            {ID: 'b1', Name: 'Fluid Buffer', ClassName: 'Build_PipeStorageTank_C', location: {x: 0, y: 0, z: 0}, FluidClass: 'Desc_Water_C', Content: 140, Capacity: 400, FlowFill: 100, FlowDrain: 120},
            {ID: 'b2', Name: 'Industrial Fluid Buffer', ClassName: 'Build_IndustrialTank_C', location: {x: 50000, y: 0, z: 0}, FluidClass: 'Desc_Water_C', Content: 1980, Capacity: 2400, FlowFill: 90, FlowDrain: 120},
            {ID: 'b3', Name: 'Industrial Fluid Buffer', ClassName: 'Build_IndustrialTank_C', location: {x: 0, y: 50000, z: 0}, FluidClass: 'Desc_LiquidOil_C', Content: 1590, Capacity: 2400, FlowFill: 165, FlowDrain: 120},
            {ID: 'b4', Name: 'Industrial Fluid Buffer', ClassName: 'Build_IndustrialTank_C', location: {x: 50000, y: 50000, z: 0}, FluidClass: 'Desc_NitrogenGas_C', Content: 2160, Capacity: 2400, FlowFill: 100, FlowDrain: 100},
        ],
        Pumps: [
            {ID: 'p1', Name: 'Pipeline Pump Mk.1', ClassName: 'Build_PipelinePump_C', location: {x: 50000, y: 0, z: 0}, NetworkID: 1, FluidClass: 'Desc_Water_C', DesignHeadLift: 20, MaxHeadLift: 0, Powered: false, CircuitID: 7},
            {ID: 'p2', Name: 'Pipeline Pump Mk.1', ClassName: 'Build_PipelinePump_C', location: {x: 0, y: 0, z: 0}, NetworkID: 2, FluidClass: 'Desc_Water_C', DesignHeadLift: 20, MaxHeadLift: 20, Powered: true, CircuitID: 2},
            {ID: 'p3', Name: 'Pipeline Pump Mk.2', ClassName: 'Build_PipelinePumpMk2_C', location: {x: 0, y: 50000, z: 0}, NetworkID: 3, FluidClass: 'Desc_LiquidOil_C', DesignHeadLift: 50, MaxHeadLift: 50, Powered: true, CircuitID: 4},
        ],
        Pipes: [
            {ID: 'pipe1', ClassName: 'Build_Pipeline_C', location: {x: 0, y: 0, z: 0}, NetworkID: 4, FluidClass: 'Desc_Water_C', FlowLimit: 300, Demand: 360},
        ],
        Connections: [
            {Id: 'p2:out', OwnerID: 'p2', OwnerClass: 'Build_PipelinePump_C', Z: 0, Direction: 'Out', NetworkID: 2, ConnectedTo: 'r1:in'},
            {Id: 'r1:in', OwnerID: 'r1', OwnerClass: 'Build_OilRefinery_C', Z: 2600, Direction: 'In', NetworkID: 2, ConnectedTo: 'p2:out'},
            {Id: 'r2:in', OwnerID: 'r2', OwnerClass: 'Build_OilRefinery_C', Z: 2600, Direction: 'In', NetworkID: 2, ConnectedTo: null},
            {Id: 'r3:in', OwnerID: 'r3', OwnerClass: 'Build_OilRefinery_C', Z: 2600, Direction: 'In', NetworkID: 2, ConnectedTo: null},
            {Id: 'p3:out', OwnerID: 'p3', OwnerClass: 'Build_PipelinePumpMk2_C', Z: 0, Direction: 'Out', NetworkID: 3, ConnectedTo: 'r4:in'},
            {Id: 'r4:in', OwnerID: 'r4', OwnerClass: 'Build_OilRefinery_C', Z: 3200, Direction: 'In', NetworkID: 3, ConnectedTo: 'p3:out'},
            {Id: 'we1:out', OwnerID: 'we1', OwnerClass: 'Build_WaterPump_C', Z: 0, Direction: 'Out', NetworkID: 4, ConnectedTo: null},
            {Id: 'cg1:in', OwnerID: 'cg1', OwnerClass: 'Build_GeneratorCoal_C', Z: 0, Direction: 'In', NetworkID: 4, ConnectedTo: null},
        ],
    }, {
        source: 'demo',
        areas: [
            {id: 'oil', name: 'Oil coast', x: 0, y: 0},
            {id: 'alu', name: 'Aluminium basin', x: 50000, y: 0},
            {id: 'isl', name: 'Fuel island', x: 0, y: 50000},
            {id: 'nit', name: 'Nitrogen ridge', x: 50000, y: 50000},
        ],
        balance: [
            {fluid: 'Water', made: 1860, used: 1910},
            {fluid: 'Crude Oil', made: 600, used: 555},
            {fluid: 'Nitrogen Gas', made: 600, used: 600},
            {fluid: 'Fuel', made: 530, used: 530},
            {fluid: 'Heavy Oil Residue', made: 400, used: 400},
            {fluid: 'Alumina Solution', made: 240, used: 240},
        ],
    });
}
