// FRM responses -> compact 2D map layers (world units, x east, y south, as in the game).
// Shared by the live map (FRM) and the save fallback (save.js builds the same shapes).
import {burnOf} from './fuel.js';
import {namedTrains} from './trainnames.js';

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r = (n) => Math.round(num(n));

// FRM sometimes returns nested arrays as JSON strings.
export function parseMaybe(v) {
    if (typeof v !== 'string') return v;
    try {
        return JSON.parse(v);
    } catch {
        return undefined;
    }
}

// Spline points -> flat [x0,y0,x1,y1,...], dropping points closer than minStep to the previous one.
export function flattenPath(points, minStep = 200) {
    const out = [];
    let px = null;
    let py = null;
    const pts = arr(points);
    pts.forEach((p, i) => {
        if (!p) return;
        const x = r(p.x);
        const y = r(p.y);
        const last = i === pts.length - 1;
        if (px !== null && !last && Math.hypot(x - px, y - py) < minStep) return;
        out.push(x, y);
        px = x;
        py = y;
    });
    return out;
}

/** The height (cm) of every point flattenPath keeps, in the same order, so a flat path can be lifted into 3D. */
export function flattenHeights(points, minStep = 200) {
    const out = [];
    let px = null;
    let py = null;
    const pts = arr(points);
    pts.forEach((p, i) => {
        if (!p) return;
        const x = r(p.x);
        const y = r(p.y);
        const last = i === pts.length - 1;
        if (px !== null && !last && Math.hypot(x - px, y - py) < minStep) return;
        out.push(r(p.z ?? 0));
        px = x;
        py = y;
    });
    return out;
}

function lineOf(e) {
    const spline = parseMaybe(e.SplineData);
    if (Array.isArray(spline) && spline.length >= 2) return flattenPath(spline);
    if (e.location0 && e.location1) return [r(e.location0.x), r(e.location0.y), r(e.location1.x), r(e.location1.y)];
    return null;
}

const lines = (list, extra = () => ({})) =>
    arr(list)
        .filter((e) => e && typeof e === 'object')
        .map((e) => ({id: e.ID, name: e.Name, path: lineOf(e), ...extra(e)}))
        .filter((e) => e.path && e.path.length >= 4);

const point = (e, extra = {}) => ({id: e.ID, name: e.Name, x: r(e.location?.x), y: r(e.location?.y), ...extra});
const points = (list, extra = () => ({})) =>
    arr(list)
        .filter((e) => e && typeof e === 'object' && e.location)
        .map((e) => point(e, extra(e)));

/** Static layers: change rarely, fetched on start and every few minutes. */
export function staticLayers(d = {}) {
    return {
        belts: lines(d.getBelts, (e) => ({ipm: num(e.ItemsPerMinute) || undefined})),
        pipes: lines(d.getPipes),
        rails: lines(d.getTrainRails),
        hypertubes: lines(d.getHypertube),
        powerLines: lines(d.getCables, (e) => (e.location0 && e.location1 ? {z: [r(e.location0.z), r(e.location1.z)]} : {})),
        powerPoles: points(d.getPowerPoles, (e) => ({z: r(e.location?.z)})),
        resourceNodes: points(d.getResourceNode, (e) => ({
            purity: e.Purity,
            form: e.ResourceForm,
            type: e.Name || e.ClassName, // FRM: Name is the resource ("Iron Ore"); NodeType is only "Node" or a fracking kind
            nodeType: e.NodeType,
            exploited: !!e.Exploited,
        })),
        hyperEntrances: points(d.getHyperEntrance),
        collectibles: collectibles(d),
    };
}

/** What a world collectible is, from FRM's Name and ClassName (BP_Crystal_C, _mk2, _mk3; BP_WAT1_C, BP_WAT2_C). */
export function collectKind(e) {
    const s = `${e?.Name || ''} ${e?.ClassName || ''}`.toLowerCase();
    if (/purple|crystal_mk3/.test(s)) return 'slugPurple';
    if (/yellow|crystal_mk2/.test(s)) return 'slugYellow';
    if (/slug|crystal/.test(s)) return 'slugBlue';
    if (/somersloop|wat1/.test(s)) return 'somersloop';
    if (/mercer|wat2/.test(s)) return 'mercer';
    return null;
}

// Power slugs (getPowerSlug), Mercer Spheres and Somersloops (getArtifacts) and drop pods (getDropPod).
// Picked-up slugs and artifacts leave the world; drop pods stay and carry Opened and Looted.
function collectibles(d) {
    const z = (e) => ({z: r(e.location?.z)});
    const found = [...arr(d.getPowerSlug), ...arr(d.getArtifacts)]
        .filter((e) => e && typeof e === 'object' && e.location && collectKind(e))
        .map((e) => point(e, {kind: collectKind(e), ...z(e)}));
    const pods = points(d.getDropPod, (e) => {
        const need = e.RequiredItem && e.RequiredItem.Name && num(e.RequiredItem.Amount) > 0
            ? {item: e.RequiredItem.Name, amount: r(e.RequiredItem.Amount)} : null;
        return {
            kind: 'dropPod', ...z(e),
            name: 'Drop pod',
            opened: !!e.Opened,
            looted: !!e.Looted,
            ...(need ? {need} : {}),
            ...(num(e.RequiredPower) > 0 ? {powerMw: r(e.RequiredPower)} : {}),
        };
    });
    return [...found, ...pods];
}

// Machine state for the map, matching analysis.js: producing | paused | blocked | idle | unpowered | off.
function machineState(m) {
    const pi = m.PowerInfo;
    if (m.NoPower || (pi && (pi.CircuitID === -1 || pi.CircuitGroupID === -1))) return 'unpowered';
    if (m.IsPaused) return 'paused';
    if (m.IsProducing || num(m.Productivity) > 0) return 'producing';
    if (!m.IsConfigured) return 'off';
    const out = arr(m.OutputInventory);
    return out.some((i) => i && num(i.MaxAmount) > 0 && num(i.Amount) >= num(i.MaxAmount)) ? 'blocked' : 'idle';
}

const invText = (inv) =>
    arr(parseMaybe(inv))
        .filter((i) => i && num(i.Amount) > 0)
        .map((i) => `${i.Name} ${r(i.Amount)}`)
        .slice(0, 8);

// Height, power and item flow per machine: used by areas.js (rebuild plan) and the details entry.
const names = (list) => arr(parseMaybe(list)).map((i) => i?.Name).filter(Boolean);
const machineExtra = (m) => ({
    z: Math.round(num(m.location?.z)),
    circuit: Number.isFinite(Number(m.PowerInfo?.CircuitID)) ? Number(m.PowerInfo.CircuitID) : undefined,
    mw: Math.round(num(m.PowerInfo?.PowerConsumed) * 10) / 10,
    maxMw: Math.round(num(m.PowerInfo?.MaxPowerConsumed) * 10) / 10,
    outputs: names(m.production),
    ...(machineState(m) === 'unpowered' ? {noPower: m.NoPower ?? {why: 'wire'}} : {}),
});

/** Live layers: refreshed each poll. */
export function liveLayers(d = {}) {
    return {
        // The game's own item table (FRM getProdStats): per minute now and at full speed, generators' fuel and water included.
        items: arr(d.getProdStats).filter((p) => p?.Name).map((p) => ({
            name: p.Name, made: num(p.CurrentProd), makeMax: num(p.MaxProd), used: num(p.CurrentConsumed), useMax: num(p.MaxConsumed),
        })),
        factories: points(d.getFactory, (m) => ({
            kind: m.Name,
            recipe: m.Recipe,
            state: machineState(m),
            productivity: Math.round(num(m.Productivity)),
            speed: Math.round(num(m.ManuSpeed)),
            ...machineExtra(m),
            inputs: names(m.ingredients),
            // Full-speed rates at the current clock (per min): the rebuild list sums these per area.
            rates: {
                out: arr(parseMaybe(m.production)).filter((p) => p?.Name).map((p) => [p.Name, Math.round(num(p.MaxProd) * 100) / 100]),
                in: arr(parseMaybe(m.ingredients)).filter((p) => p?.Name).map((p) => [p.Name, Math.round(num(p.MaxConsumed) * 100) / 100]),
            },
        })),
        extractors: points(d.getExtractor, (m) => ({
            kind: m.Name,
            recipe: m.Recipe,
            state: machineState(m),
            productivity: Math.round(num(m.Productivity)),
            speed: Math.round(num(m.ManuSpeed)),
            shards: num(m.PowerShards),
            rate: Math.round(arr(parseMaybe(m.production)).reduce((a, p) => a + num(p?.CurrentProd), 0) * 10) / 10,
            maxRate: Math.round(arr(parseMaybe(m.production)).reduce((a, p) => a + num(p?.MaxProd), 0) * 10) / 10,
            ...machineExtra(m),
        })),
        generators: points(d.getGenerators, (g) => ({
            kind: g.Name,
            load: Math.round(num(g.LoadPercentage)),
            capMw: Math.round(num(g.ProductionCapacity)),
            z: Math.round(num(g.location?.z)),
            circuit: Number.isFinite(Number(g.PowerInfo?.CircuitID)) ? Number(g.PowerInfo.CircuitID) : undefined,
            state: num(g.LoadPercentage) > 0 ? 'producing' : 'idle',
            // What it burns (and the waste it makes) per minute: [name, now, at full power]. A save brings its own (savesource.js).
            ...(g.Burned ? {burn: g.Burned, waste: []} : burnOf(g)),
        })),
        storage: points(d.getStorageInv, (s) => ({
            z: Math.round(num(s.location?.z)),
            slots: num(s.Slots),
            used: num(s.SlotsUsed),
            contents: invText(s.Inventory),
            // Every stack as [name, amount]: the resource totals add these up.
            stock: arr(parseMaybe(s.Inventory)).filter((i) => i?.Name && num(i.Amount) > 0).map((i) => [i.Name, num(i.Amount)]),
        })),
        // Power switches: the two sides (Primary and Secondary circuit) of a switch are separate networks until it is on.
        switches: points(d.getSwitches, (s) => ({
            name: s.SwitchTag || s.Name,
            priority: num(s.Priority) >= 0 || /priority/i.test(`${s.ClassName || ''} ${s.Name || ''}`),
            priorityNo: num(s.Priority) >= 0 ? num(s.Priority) : null,
            on: !!s.IsOn,
            sideA: Number.isFinite(Number(s.Primary)) ? Number(s.Primary) : null,
            sideB: Number.isFinite(Number(s.Secondary)) ? Number(s.Secondary) : null,
        })),
        stations: points(d.getTrainStation, (s) => ({contents: []})),
        trains: points(namedTrains(d.getTrains), (t) => ({
            to: t.TrainStation,
            speed: Math.round(num(t.ForwardSpeed)),
            derailed: !!(t.Derailed || t.PendingDerail),
            docked: !!t.Docking && t.Docking !== 'TDS_None',
            manual: /manual/i.test(t.Status || ''),
            route: arr(t.TimeTable).map((s) => String(s?.StationName ?? '')).filter(Boolean),
        })),
        players: points(d.getPlayer, (p) => ({
            online: !!p.Online, hp: num(p.PlayerHP), rot: num(p.location?.rotation),
            dead: !!p.Dead, speed: Math.round(num(p.Speed)),
            // Carried items: friends get them only when the host ticks Show inventories (src/share.js drops `inv` otherwise).
            inv: arr(p.Inventory).filter((i) => i && i.Name && num(i.Amount) > 0).map((i) => ({name: String(i.Name), amount: num(i.Amount)})),
        })),
    };
}
