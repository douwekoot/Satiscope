// What a save says about the factory beyond positions: per machine the recipe, clock, productivity over its last
// measurement window and inventories; storage contents; power switches; elevator floors; train station names.
// Pure: takes the parsed save objects (@etothepii/satisfactory-file-parser) and returns plain data with FRM's ids.
// Class and item names stay as the game's class names (Recipe_IngotIron_C, Desc_OreIron_C); turning them into rates
// and display names is the recipe book's job.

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

export function saveFacts(objects) {
    const byName = new Map();
    for (const o of objects) {
        const tp = o.typePath;
        if (tp && (tp.endsWith('FGInventoryComponent') || tp.includes('FloorStop'))) byName.set(o.instanceName, o);
    }
    const ref = (o, k) => byName.get(val(o, k)?.pathName);
    const out = {machines: [], storage: [], switches: [], elevators: [], stations: []};
    const stationAt = new Map();
    for (const o of objects) {
        const cls = clsOf(o.typePath);
        if (!cls?.startsWith('Build_') && !cls?.startsWith('FG')) continue;
        const id = short(o.instanceName);
        const kind = kindOf(cls);
        if (kind) {
            const at = where(o);
            if (!at) continue;
            out.machines.push({
                id, cls, kind, ...at,
                recipe: clsOf(val(o, 'mCurrentRecipe')?.pathName),
                clock: fin(val(o, 'mCurrentPotential')) ?? 1,
                boost: fin(val(o, 'mCurrentProductionBoost')) ?? 1, // Somersloops: more output from the same input
                productivity: productivityOf(o),
                producing: isOn(o, 'mIsProducing'),
                paused: isOn(o, 'mIsProductionPaused'),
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
    for (const s of out.stations) Object.assign(s, stationAt.get(s.id) ?? {});
    return out;
}
