// Fallback when the game isn't running: build map layers from the newest autosave/save.
// Uses @etothepii/satisfactory-file-parser (optional dependency, loaded on demand).
import {readdir, stat, readFile} from 'node:fs/promises';
import {readdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {STEAM_APP_ID, steamLibraryDirs} from './deps.js';
import {Worker} from 'node:worker_threads';
import {flattenHeights, flattenPath} from './geometry.js';
import {saveFacts} from './savefacts.js';
import {progressionFromSaveObjects} from './progression.js';
import {inventoryFromSaveObjects} from './inventory.js';
import {fluidsFromSaveObjects} from './fluids.js';

// On Linux and Steam Deck the game runs under Proton, which keeps its Windows folders beside the Steam library.
const PROTON_SAVES = `steamapps/compatdata/${STEAM_APP_ID}/pfx/drive_c/users/steamuser/AppData/Local/FactoryGame/Saved/SaveGames`;

export function defaultSaveDir(env = process.env, platform = process.platform) {
    const base = env.LOCALAPPDATA;
    if (base) return path.join(base, 'FactoryGame', 'Saved', 'SaveGames');
    if (platform !== 'linux') return null;
    // A game moved between libraries can leave an old prefix behind: take the folder changed last.
    const found = steamLibraryDirs(env, null, platform).map((lib) => path.join(lib, PROTON_SAVES))
        .flatMap((dir) => {
            try {
                const changed = [dir, ...readdirSync(dir).map((n) => path.join(dir, n))].map((p) => statSync(p).mtimeMs);
                return [{dir, time: Math.max(...changed)}];
            } catch {
                return [];
            }
        });
    return found.sort((a, b) => b.time - a.time)[0]?.dir ?? null;
}

// Game-wide files that sit next to the world saves but aren't worlds (e.g. the dedicated-server list).
const NOT_WORLD = /^ServerManager/i;

/** World .sav files under dir (searches one level of <id> subfolders), newest first. Optional name prefix filter. */
export async function saveFiles(dir = defaultSaveDir(), prefix = '') {
    if (!dir) throw new Error('No save folder found; pass --save-dir');
    const files = [];
    const scan = async (d, depth) => {
        for (const e of await readdir(d, {withFileTypes: true}).catch(() => [])) {
            const p = path.join(d, e.name);
            if (e.isDirectory() && depth > 0) await scan(p, depth - 1);
            else if (e.isFile() && e.name.endsWith('.sav') && e.name.startsWith(prefix) && !NOT_WORLD.test(e.name)) {
                const st = await stat(p).catch(() => null); // deleted since readdir
                if (st) files.push({file: p, time: st.mtimeMs});
            }
        }
    };
    await scan(dir, 1);
    if (!files.length) throw new Error(`no .sav files found in ${dir}`);
    return files.sort((a, b) => b.time - a.time);
}

/** Newest world .sav (by mtime). */
export async function newestSave(dir = defaultSaveDir(), prefix = '') {
    return (await saveFiles(dir, prefix))[0];
}

// ---- classification by class path (stable across save versions) ----
const LINE_CLASSES = [
    [/Build_ConveyorBelt/i, 'belts'],
    [/Build_ConveyorLift/i, 'belts'],
    [/Build_Pipeline(?!Pump|Junction|Support)/i, 'pipes'],
    [/Build_RailroadTrack/i, 'rails'],
    [/Build_PipeHyper(?!Start|Support|Junction)/i, 'hypertubes'],
];
const POINT_CLASSES = [
    [/Build_PowerPole|Build_PowerTower|Build_PowerPoleWall/i, 'powerPoles'],
    [/Build_PipeHyperStart/i, 'hyperEntrances'],
    [/Build_Storage(Container|Integrated|Player)|Build_IndustrialTank|Build_PipeStorageTank/i, 'storage'],
    [/Build_TrainStation/i, 'stations'],
    [/Build_Generator/i, 'generators'],
    [/Build_Miner|Build_OilPump|Build_WaterPump|Build_FrackingExtractor/i, 'extractors'],
    [/Build_(Smelter|Foundry|Constructor|Assembler|Manufacturer|OilRefinery|Packager|Blender|HadronCollider|QuantumEncoder|Converter)/i, 'factories'],
    [/BP_Locomotive/i, 'trains'], // BP_Train_C is the logical train; the locomotive carries the position
    [/Char_Player/i, 'players'],
];

const className = (typePath) => {
    const s = String(typePath || '');
    const i = s.lastIndexOf('.');
    return i >= 0 ? s.slice(i + 1) : s;
};
// Readable name from the class: Build_SmelterMk1_C -> Smelter Mk1
// Matches FRM's names where it matters for the machine filter (Constructor, Refinery, Train).
const RENAME = {
    'Oil Refinery': 'Refinery', Locomotive: 'Train',
    Miner: 'Miner Mk.1', 'Miner Mk2': 'Miner Mk.2', 'Miner Mk3': 'Miner Mk.3',
    'Generator Coal': 'Coal-Powered Generator', 'Generator Fuel': 'Fuel-Powered Generator',
    'Generator Geo Thermal': 'Geothermal Generator', 'Generator Nuclear': 'Nuclear Power Plant',
    'Generator Biomass': 'Biomass Burner', 'Generator Integrated Biomass': 'Biomass Burner',
    'Oil Pump': 'Oil Extractor', 'Water Pump': 'Water Extractor', 'Fracking Extractor': 'Resource Well Extractor',
};
export const niceName = (cls) => {
    const n = cls.replace(/^(Build_|BP_|Char_)/, '').replace(/_C$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ Mk1$/, '');
    return RENAME[n] ?? n;
};

// Rotate a local vector by the actor's quaternion (x, y, z, w). Identity when missing.
function rotate(v, q) {
    if (!q || !Number.isFinite(q.w)) return v;
    const {x: qx, y: qy, z: qz, w: qw} = q;
    const tx = 2 * (qy * v.z - qz * v.y);
    const ty = 2 * (qz * v.x - qx * v.z);
    const tz = 2 * (qx * v.y - qy * v.x);
    return {
        x: v.x + qw * tx + (qy * tz - qz * ty),
        y: v.y + qw * ty + (qz * tx - qx * tz),
        z: v.z + qw * tz + (qx * ty - qy * tx)
    };
}

function translation(o) {
    const t = o?.transform?.translation;
    return t && Number.isFinite(t.x) ? t : null;
}

// mSplineData: array of structs with a Location (relative to the actor). Walk defensively: the parser's
// property shapes changed between versions, so look for any {x,y,z} named Location.
function splinePoints(o) {
    const prop = o?.properties?.mSplineData;
    const values = prop?.values ?? prop?.value?.values ?? (Array.isArray(prop) ? prop : null);
    if (!Array.isArray(values)) return null;
    const origin = translation(o) || {x: 0, y: 0};
    const q = o?.transform?.rotation;
    const pts = [];
    for (const v of values) {
        const loc = findVec(v, 'Location', 4);
        if (!loc) continue;
        const w = rotate({x: loc.x, y: loc.y, z: loc.z ?? 0}, q);
        pts.push({x: origin.x + w.x, y: origin.y + w.y, z: (translation(o)?.z ?? 0) + w.z});
    }
    return pts.length >= 2 ? pts : null;
}

/** One belt, pipe or lift as a flat [x, y, ...] line in cm; a lift goes straight up, so it is one point. */
export function linePath(o) {
    const pts = splinePoints(o);
    if (pts) return flattenPath(pts);
    const t = translation(o);
    return t ? [Math.round(t.x), Math.round(t.y)] : [];
}

/** The height in cm of each point linePath returns: along a spline, or the foot of a lift (one point, straight up). */
export function lineHeights(o) {
    const pts = splinePoints(o);
    if (pts) return flattenHeights(pts);
    const t = translation(o);
    return t ? [Math.round(t.z ?? 0)] : null;
}

// Power lines: mWireInstances[].properties.Locations holds the two absolute end points.
function wirePoints(o) {
    const inst = o?.properties?.mWireInstances?.values;
    const locs = Array.isArray(inst) ? inst[0]?.properties?.Locations : null;
    if (!Array.isArray(locs) || locs.length < 2) return null;
    const pts = locs.map((l) => l?.value).filter((v) => v && Number.isFinite(v.x));
    return pts.length >= 2 ? pts : null;
}

function findVec(v, key, depth) {
    if (!v || typeof v !== 'object' || depth < 0) return null;
    if (key in v) {
        const c = v[key];
        const vec = c?.value?.x !== undefined ? c.value : c?.x !== undefined ? c : findXYZ(c, 3);
        if (vec) return vec;
    }
    for (const k of Object.keys(v)) {
        const r = findVec(v[k], key, depth - 1);
        if (r) return r;
    }
    return null;
}

function findXYZ(v, depth) {
    if (!v || typeof v !== 'object' || depth < 0) return null;
    if (Number.isFinite(v.x) && Number.isFinite(v.y)) return v;
    for (const k of Object.keys(v)) {
        const r = findXYZ(v[k], depth - 1);
        if (r) return r;
    }
    return null;
}

/** Turns parsed save objects into { static, live } layers in the same shape as geometry.js. */
export function layersFromObjects(objects) {
    const st = {
        belts: [],
        pipes: [],
        rails: [],
        hypertubes: [],
        powerLines: [],
        powerPoles: [],
        resourceNodes: [],
        collectibles: [],
        hyperEntrances: []
    };
    const live = {factories: [], extractors: [], generators: [], storage: [], stations: [], trains: [], players: []};
    for (const o of objects) {
        const cls = className(o.typePath);
        const t = translation(o);
        // FRM's ids (Build_ConveyorBeltMk1_C_123), so saved networks, pins and tasks find the same thing in a save.
        const id = String(o.instanceName ?? '').replace(/^Persistent_Level:PersistentLevel\./, '');
        if (/Build_PowerLine/i.test(cls)) {
            const pts = wirePoints(o);
            if (pts) st.powerLines.push({
                id,
                name: 'Power Line',
                path: flattenPath(pts),
                z: [Math.round(pts[0].z ?? 0), Math.round(pts[pts.length - 1].z ?? 0)]
            });
            continue;
        }
        const line = LINE_CLASSES.find(([re]) => re.test(cls));
        if (line) {
            const pts = splinePoints(o);
            if (pts) st[line[1]].push({id, name: niceName(cls), path: flattenPath(pts)});
            continue;
        }
        if (!t) continue;
        const pt = POINT_CLASSES.find(([re]) => re.test(cls));
        if (!pt) continue;
        const item = {id, name: niceName(cls), x: Math.round(t.x), y: Math.round(t.y)};
        const key = pt[1];
        if (key === 'powerPoles') item.z = Math.round(t.z ?? 0);
        if (key in st) st[key].push(item);
        else {
            if (['factories', 'extractors', 'generators'].includes(key)) Object.assign(item, {
                kind: item.name,
                state: 'off'
            });
            live[key].push(item);
        }
    }
    return {static: st, live};
}

/** Reads and parses one save file. Takes seconds for a large factory: the companion runs it in src/saveworker.js. */
export async function parseSave(file, time) {
    const {Parser} = await import('@etothepii/satisfactory-file-parser');
    const buf = await readFile(file);
    const save = Parser.ParseSave(path.basename(file, '.sav'), new Uint8Array(buf).buffer);
    const levels = Array.isArray(save.levels) ? save.levels : Object.values(save.levels || {});
    const objects = levels.flatMap((l) => l?.objects || []);
    return {
        file, time,
        header: {sessionName: save.header?.sessionName ?? null, saveName: save.header?.saveName ?? null},
        ...layersFromObjects(objects),
        wires: wireNetsFromObjects(objects),
        facts: saveFacts(objects),
        progression: progressionFromSaveObjects(objects),
        inventory: inventoryFromSaveObjects(objects),
        fluids: fluidsFromSaveObjects(objects),
    };
}

// Off the server's thread: parsing here would stall every page and the polling for as long as it takes.
function parseInWorker(file, time) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./saveworker.js', import.meta.url), {workerData: {file, time}});
        worker.once('message', (m) => (m.error ? reject(new Error(m.error)) : resolve(m.value)));
        worker.once('error', reject);
        worker.once('exit', (code) => reject(new Error(`reading the save stopped (${code})`))); // no-op after an answer
    });
}

/**
 * Parse the newest readable save once and keep what the companion needs from it: map layers, power wiring, the
 * factory facts (src/savefacts.js) and the header. Cached by file and mtime, so the map layers, the wiring and the save
 * source share one parse, and an unchanged save is not parsed again. Tries the newest few: a save being written, or one
 * from another game version, shouldn't blank the map.
 * Returns { file, time, header, static, live, wires, facts }. Throws a helpful error if the parser isn't installed.
 */
const parsed = new Map(); // file|mtime -> promise of the value, the last few: switching worlds goes back and forth
export async function readNewestSave({dir, prefix = '', files = null} = {}) {
    try {
        import.meta.resolve('@etothepii/satisfactory-file-parser');
    } catch {
        throw new Error('save fallback needs: npm install @etothepii/satisfactory-file-parser');
    }
    const errors = [];
    for (const {file, time} of (files ?? await saveFiles(dir, prefix)).slice(0, 3)) {
        const key = `${file}|${time}`;
        let job = parsed.get(key);
        if (!job) {
            parsed.set(key, job = parseInWorker(file, time));
            if (parsed.size > 3) parsed.delete(parsed.keys().next().value);
        }
        try {
            return await job;
        } catch (e) {
            if (parsed.get(key) === job) parsed.delete(key);
            errors.push(`${path.basename(file)}: ${e?.message ?? e}`);
        }
    }
    throw new Error(`could not read a save (${errors.join('; ')})`);
}

/** Map layers from the newest save: { static, live, file, time } (and the rest of readNewestSave). */
export async function loadSaveLayers(opts = {}) {
    return readNewestSave(opts);
}

/**
 * Which power lines are really wired together, read from the newest save.
 * Returns { file, time, wires: { <line id>: { n, s? } } }: `n` is the network number (lines sharing a connector, or two connectors
 * of one building such as a double outlet or a Power Tower Platform, share it; the two sides of a power switch do not), `s` is
 * [end0, end1] where an end that sits on a switch is [switch id, side 0|1, priority 0|1] and any other end is 0.
 * The ids are the ones FRM uses (`Build_PowerLine_C_<n>`), so a line FRM knows but the save does not simply has no entry.
 */
export function wireNetsFromObjects(objects) {
    const short = (p) => String(p).replace(/^Persistent_Level:PersistentLevel\./, '');
    const comps = objects.filter((o) => /FGPowerConnectionComponent/.test(o.typePath));
    const parent = new Map();
    const find = (a) => {
        let r = a;
        while (parent.get(r) !== r) r = parent.get(r);
        while (parent.get(a) !== r) {
            const n = parent.get(a);
            parent.set(a, r);
            a = n;
        }
        return r;
    };
    const union = (a, b) => {
        const x = find(a);
        const y = find(b);
        if (x !== y) parent.set(x, y);
    };
    const ends = new Map(); // wire -> [component, component]
    const byBuilding = new Map();
    for (const c of comps) {
        const name = short(c.instanceName);
        parent.set(name, name);
        const b = name.split('.')[0];
        (byBuilding.get(b) || byBuilding.set(b, []).get(b)).push(name);
        for (const w of c.properties?.mWires?.values || []) {
            if (!w?.pathName) continue;
            const k = short(w.pathName);
            (ends.get(k) || ends.set(k, []).get(k)).push(name);
        }
    }
    for (const [b, cs] of byBuilding) if (!/PowerSwitch/.test(b)) for (let i = 1; i < cs.length; i++) union(cs[0], cs[i]);
    for (const e of ends.values()) if (e.length === 2) union(e[0], e[1]);
    const swEnd = (c) => {
        const [b, conn] = c.split('.');
        if (!/PowerSwitch/.test(b)) return 0;
        return [b, /2$/.test(conn) ? 1 : 0, /PriorityPowerSwitch/.test(b) ? 1 : 0];
    };
    const num = new Map();
    const wires = {};
    for (const [w, e] of ends) {
        if (e.length !== 2) continue;
        const r = find(e[0]);
        if (!num.has(r)) num.set(r, num.size);
        const s = [swEnd(e[0]), swEnd(e[1])];
        wires[w] = s[0] || s[1] ? {n: num.get(r), s} : {n: num.get(r)};
    }
    return wires;
}


/** Power wiring from the newest save (see wireNetsFromObjects): { file, time, wires }, or null if nothing could be read. */
export async function loadWireNets(opts = {}) {
    try {
        const {file, time, wires} = await readNewestSave(opts);
        return {file, time, wires};
    } catch {
        return null;
    }
}
