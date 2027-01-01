// What a save says about the factory beyond positions: per machine the recipe, clock, productivity over its last
// measurement window and inventories; storage contents; power switches; elevator floors; train station names.
// Pure: takes the parsed save objects (@etothepii/satisfactory-file-parser) and returns plain data with FRM's ids.
// Class and item names stay as the game's class names (Recipe_IngotIron_C, Desc_OreIron_C); turning them into rates
// and display names is the recipe book's job.

import {Union, gridCauses} from './powercause.js';

const SHORT = /^Persistent_Level:PersistentLevel\./;
const short = (p) => String(p ?? '').replace(SHORT, '');
const clsOf = (path) => {
    if (!path) return null;
    const s = String(path);
    const i = s.lastIndexOf('.');
    return (i >= 0 ? s.slice(i + 1) : s) || null;
};
const val = (o, k) => o?.properties?.[k]?.value;
/**
 * An on/off setting. The parser (4.1.2) reads every one of the current save format as false: it compares the flag bit
 * 0x10 with 1. The tag's flags hold the real value; older formats come without flags and are read right.
 */
export const isOn = (o, k) => {
    const p = o?.properties?.[k];
    return p?.value === true || ((p?.flags ?? 0) & 0x10) !== 0;
};
const vals = (o, k) => o?.properties?.[k]?.values;
const fin = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

const FACTORY = /^Build_(Smelter|Foundry|Constructor|Assembler|Manufacturer|OilRefinery|Packager|Blender|HadronCollider|QuantumEncoder|Converter)/i;
const EXTRACTOR = /^Build_(Miner|OilPump|WaterPump|FrackingExtractor)/i;
const GENERATOR = /^Build_Generator/i;
const STORAGE = /^Build_(Storage(Container|Integrated|Player)|IndustrialTank|PipeStorageTank)/i;
const SWITCH = /^Build_(Priority)?PowerSwitch/i;
const AUGMENTER = /^Build_AlienPowerBuilding_C$/;
// The share of its whole grid an Alien Power Augmenter adds: 10%, and 20% more while it burns Alien Power Matrix.
const AUGMENTER_BOOST = 0.1;
const MATRIX_BOOST = 0.2;

function kindOf(cls) {
    if (FACTORY.test(cls)) return 'factory';
    if (EXTRACTOR.test(cls)) return 'extractor';
    if (GENERATOR.test(cls)) return 'generator';
    return null;
}

const where = (o) => {
    const t = o?.transform?.translation;
    return t && Number.isFinite(t.x) ? {x: Math.round(t.x), y: Math.round(t.y), z: Math.round(t.z ?? 0)} : null;
};

/** [{ item: 'Desc_OreIron_C', n }] from an FGInventoryComponent, one entry per slot (empty slots: item null, n 0). */
export function stacksOf(inv) {
    const list = vals(inv, 'mInventoryStacks');
    if (!Array.isArray(list)) return [];
    return list.map((s) => {
        const item = clsOf(s?.properties?.Item?.value?.itemReference?.pathName);
        const n = fin(s?.properties?.NumItems?.value) ?? 0;
        return {item: n > 0 ? item : null, n};
    });
}

/** Share of the last measurement window the machine spent producing (0..1), or null when the save has none. */
export function productivityOf(o) {
    const last = fin(val(o, 'mLastProductivityMeasurementDuration'));
    if (last > 0) return Math.min(1, (fin(val(o, 'mLastProductivityMeasurementProduceDuration')) ?? 0) / last);
    const cur = fin(val(o, 'mCurrentProductivityMeasurementDuration'));
    if (cur > 0) return Math.min(1, (fin(val(o, 'mCurrentProductivityMeasurementProduceDuration')) ?? 0) / cur);
    return null;
}

/**
 * Which buildings have power, from the save's circuits: { has(id), gridOf(id), cause(id) } (cause: src/powercause.js,
 * null when powered). Closed power switches join circuits. Null when the save lists no circuits. Fuses are not worked out.
 * Also circuitOf(id) and switchSides(id) (the game's circuit numbers) and grids: per set of joined circuits
 * { id, circuits, capacityMW, batteries, storedMWh, loads: [{ id, cls, mw, clock, boost, paused }] }. A load's mw is what
 * it drew when the game saved.
 */
export function savePower(objects) {
    const circuitOf = new Map(); // building -> [circuit]
    const feeders = [];
    const switchObjects = [];
    const numberOf = new Map(); // circuit object -> the game's circuit number
    const infos = []; // [owner, MW drawn, MW made]
    const batteries = new Map(); // id -> stored MWh
    const augmenters = []; // [id, share of the grid it adds]
    const buildings = new Map(); // id -> object
    for (const o of objects) {
        const cls = clsOf(o.typePath) ?? '';
        const id = short(o.instanceName);
        if (cls.startsWith('Build_')) buildings.set(id, o);
        if (cls === 'FGPowerCircuit') {
            numberOf.set(id, fin(val(o, 'mCircuitID')) ?? numberOf.size);
            for (const c of vals(o, 'mComponents') ?? []) {
                const b = short(c?.pathName);
                const at = b.slice(0, b.lastIndexOf('.'));
                (circuitOf.get(at) ?? circuitOf.set(at, []).get(at)).push(id);
            }
        } else if (cls === 'FGPowerInfoComponent') {
            const owner = id.slice(0, id.lastIndexOf('.'));
            const made = (fin(val(o, 'mBaseProduction')) ?? 0) + (fin(val(o, 'mDynamicProductionCapacity')) ?? 0);
            infos.push([owner, fin(val(o, 'mTargetConsumption')) ?? 0, made]);
            if (made > 0) feeders.push(owner);
        } else if (/^Build_PowerStorage/i.test(cls)) {
            feeders.push(id);
            batteries.set(id, fin(val(o, 'mPowerStore')) ?? 0);
        } else if (AUGMENTER.test(cls)) {
            // The game clears the fuel class once the last Matrix has burned. A paused one still boosts.
            augmenters.push([id, AUGMENTER_BOOST + (val(o, 'mCurrentFuelClass')?.pathName ? MATRIX_BOOST : 0)]);
        } else if (SWITCH.test(cls)) switchObjects.push(o);
    }
    if (!circuitOf.size) return null;
    const switches = switchObjects.map((o) => {
        const [a, b] = circuitOf.get(short(o.instanceName)) ?? [];
        return {a, b, on: isOn(o, 'mIsSwitchOn'), name: String(val(o, 'mBuildingTag') ?? '')};
    });
    const why = gridCauses(switches, feeders.flatMap((id) => circuitOf.get(id) ?? []));
    const cause = (id) => {
        const own = circuitOf.get(id);
        if (!own) return {why: 'wire'};
        const causes = own.map(why);
        return causes.includes(null) ? null : causes.find((c) => c.why === 'switch') ?? causes[0];
    };
    const joined = new Union();
    for (const s of switches) if (s.on && s.a != null && s.b != null) joined.join(s.a, s.b);
    const byRoot = new Map();
    for (const [c, n] of numberOf) {
        const root = joined.find(c);
        const g = byRoot.get(root) ?? byRoot.set(root, {id: n, circuits: [], capacityMW: 0, batteries: 0, storedMWh: 0, loads: []}).get(root);
        g.id = Math.min(g.id, n);
        g.circuits.push(n);
    }
    const gridAt = (id) => {
        const c = circuitOf.get(id)?.[0];
        return c == null ? null : byRoot.get(joined.find(c));
    };
    for (const [id, stored] of batteries) {
        const g = gridAt(id);
        if (g) Object.assign(g, {batteries: g.batteries + 1, storedMWh: g.storedMWh + stored});
    }
    for (const [id, mw, made] of infos) {
        const g = gridAt(id);
        if (!g) continue;
        g.capacityMW += made;
        const o = buildings.get(id);
        if (mw > 0 || (o && kindOf(clsOf(o.typePath)) !== 'generator')) g.loads.push({
            id,
            cls: o ? clsOf(o.typePath) : null,
            mw,
            clock: fin(val(o, 'mCurrentPotential')) ?? 1,
            boost: fin(val(o, 'mCurrentProductionBoost')) ?? 1,
            paused: isOn(o, 'mIsProductionPaused'),
        });
    }
    // The boosts of a grid add up and count over everything made on it, the Augmenters' own 500 MW included. The save
    // holds the unboosted figures.
    const boosts = new Map(); // grid -> summed share
    for (const [id, share] of augmenters) {
        const g = gridAt(id);
        if (g) boosts.set(g, (boosts.get(g) ?? 0) + share);
    }
    for (const [g, share] of boosts) g.capacityMW *= 1 + share;
    const circuit = (id) => numberOf.get(circuitOf.get(id)?.[0]) ?? null;
    return {
        grids: [...byRoot.values()],
        circuitOf: circuit,
        gridNumber: (id) => gridAt(id)?.id ?? null,
        // How much each building feeds in right now, in MW.
        madeBy: new Map(infos.filter(([, , made]) => made > 0).map(([id, , made]) => [id, made])),
        switchSides: (id) => (circuitOf.get(id) ?? []).map((c) => numberOf.get(c)),
        has: (id) => !cause(id),
        gridOf: (id) => circuitOf.get(id)?.[0] ?? null,
        cause,
    };
}

export function saveFacts(objects) {
    const byName = new Map();
    for (const o of objects) {
        const tp = o.typePath;
        if (tp && (tp.endsWith('FGInventoryComponent') || tp.includes('FloorStop'))) byName.set(o.instanceName, o);
    }
    const ref = (o, k) => byName.get(val(o, k)?.pathName);
    const out = {machines: [], storage: [], switches: [], elevators: [], stations: []};
    const stationAt = new Map();
    const power = savePower(objects);
    for (const o of objects) {
        const cls = clsOf(o.typePath);
        if (!cls?.startsWith('Build_') && !cls?.startsWith('FG')) continue;
        const id = short(o.instanceName);
        const kind = kindOf(cls);
        if (kind) {
            const at = where(o);
            if (!at) continue;
            const paused = isOn(o, 'mIsProductionPaused');
            const producing = isOn(o, 'mIsProducing');
            // A Resource Well Extractor is powered through its pressurizer.
            const noPower = kind === 'generator' || paused || producing || /^Build_FrackingExtractor/i.test(cls) ? null : power?.cause(id);
            const circuit = power?.circuitOf(id);
            out.machines.push({
                id, cls, kind, ...at,
                ...(circuit != null ? {circuit, grid: power.gridNumber(id)} : {}),
                ...(circuit != null && kind === 'generator' ? {madeMW: power.madeBy.get(id) ?? 0} : {}),
                ...(noPower ? {noPower} : {}),
                recipe: clsOf(val(o, 'mCurrentRecipe')?.pathName),
                clock: fin(val(o, 'mCurrentPotential')) ?? 1,
                boost: fin(val(o, 'mCurrentProductionBoost')) ?? 1, // Somersloops: more output from the same input
                productivity: productivityOf(o),
                producing,
                paused,
                fuel: clsOf(val(o, 'mCurrentFuelClass')?.pathName),
                input: stacksOf(ref(o, 'mInputInventory') ?? ref(o, 'mFuelInventory')),
                output: stacksOf(ref(o, 'mOutputInventory')),
            });
        } else if (STORAGE.test(cls)) {
            const at = where(o);
            if (!at) continue;
            out.storage.push({id, cls, ...at, stacks: stacksOf(ref(o, 'mStorageInventory'))});
        } else if (SWITCH.test(cls)) {
            const at = where(o);
            if (!at) continue;
            out.switches.push({
                id, cls, ...at,
                tag: String(val(o, 'mBuildingTag') ?? ''),
                on: isOn(o, 'mIsSwitchOn'),
                priority: /Priority/i.test(cls) ? fin(val(o, 'mPriority')) ?? 0 : null,
                sides: power?.switchSides(id) ?? [],
            });
        } else if (/^Build_Elevator_C$/.test(cls)) {
            const at = where(o);
            if (!at) continue;
            const stops = (vals(o, 'mFloorStopInfos') || []).map((s) => {
                const stop = byName.get(s?.properties?.FloorStop?.value?.pathName);
                return {name: String(s?.properties?.FloorName?.value ?? ''), z: where(stop)?.z ?? null};
            }).filter((s) => s.z !== null).sort((a, b) => a.z - b.z);
            if (stops.length) out.elevators.push({id, ...at, stops});
        } else if (/^Build_TrainStation_C$/.test(cls)) {
            const p = where(o);
            if (p) stationAt.set(id, p);
        } else if (cls === 'FGTrainStationIdentifier') {
            const station = short(val(o, 'mStation')?.pathName);
            const name = val(o, 'mStationName');
            if (station) out.stations.push({id: station, name: String(name?.value ?? name ?? '')});
        }
    }
    out.grids = power?.grids ?? [];
    for (const s of out.stations) Object.assign(s, stationAt.get(s.id) ?? {});
    return out;
}
