// Fallback when the game isn't running: build map layers from the newest autosave/save.
// Uses @etothepii/satisfactory-file-parser (optional dependency, loaded on demand).
import { readdir, stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { flattenPath } from './geometry.js';

export function defaultSaveDir() {
  const base = process.env.LOCALAPPDATA;
  return base ? path.join(base, 'FactoryGame', 'Saved', 'SaveGames') : null;
}

// Game-wide files that sit next to the world saves but aren't worlds (e.g. the dedicated-server list).
const NOT_WORLD = /^ServerManager/i;

/** World .sav files under dir (searches one level of <id> subfolders), newest first. Optional name prefix filter. */
export async function saveFiles(dir = defaultSaveDir(), prefix = '') {
  if (!dir) throw new Error('LOCALAPPDATA not set; pass --save-dir');
  const files = [];
  const scan = async (d, depth) => {
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth > 0) await scan(p, depth - 1);
      else if (e.isFile() && e.name.endsWith('.sav') && e.name.startsWith(prefix) && !NOT_WORLD.test(e.name)) {
        files.push({ file: p, time: (await stat(p)).mtimeMs });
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

const className = (typePath) => String(typePath || '').split('.').pop();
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
const niceName = (cls) => {
  const n = cls.replace(/^(Build_|BP_|Char_)/, '').replace(/_C$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ Mk1$/, '');
  return RENAME[n] ?? n;
};

// Rotate a local vector by the actor's quaternion (x, y, z, w). Identity when missing.
function rotate(v, q) {
  if (!q || !Number.isFinite(q.w)) return v;
  const { x: qx, y: qy, z: qz, w: qw } = q;
  const tx = 2 * (qy * v.z - qz * v.y);
  const ty = 2 * (qz * v.x - qx * v.z);
  const tz = 2 * (qx * v.y - qy * v.x);
  return { x: v.x + qw * tx + (qy * tz - qz * ty), y: v.y + qw * ty + (qz * tx - qx * tz), z: v.z + qw * tz + (qx * ty - qy * tx) };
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
  const origin = translation(o) || { x: 0, y: 0 };
  const q = o?.transform?.rotation;
  const pts = [];
  for (const v of values) {
    const loc = findVec(v, 'Location', 4);
    if (!loc) continue;
    const w = rotate({ x: loc.x, y: loc.y, z: loc.z ?? 0 }, q);
    pts.push({ x: origin.x + w.x, y: origin.y + w.y });
  }
  return pts.length >= 2 ? pts : null;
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
  const st = { belts: [], pipes: [], rails: [], hypertubes: [], powerLines: [], powerPoles: [], resourceNodes: [], hyperEntrances: [] };
  const live = { factories: [], extractors: [], generators: [], storage: [], stations: [], trains: [], players: [] };
  for (const o of objects) {
    const cls = className(o.typePath);
    const t = translation(o);
    const id = o.instanceName;
    if (/Build_PowerLine/i.test(cls)) {
      const pts = wirePoints(o);
      if (pts) st.powerLines.push({ id, name: 'Power Line', path: flattenPath(pts), z: [Math.round(pts[0].z ?? 0), Math.round(pts[pts.length - 1].z ?? 0)] });
      continue;
    }
    const line = LINE_CLASSES.find(([re]) => re.test(cls));
    if (line) {
      const pts = splinePoints(o);
      if (pts) st[line[1]].push({ id, name: niceName(cls), path: flattenPath(pts) });
      continue;
    }
    if (!t) continue;
    const pt = POINT_CLASSES.find(([re]) => re.test(cls));
    if (!pt) continue;
    const item = { id, name: niceName(cls), x: Math.round(t.x), y: Math.round(t.y) };
    const key = pt[1];
    if (key in st) st[key].push(item);
    else {
      if (['factories', 'extractors', 'generators'].includes(key)) Object.assign(item, { kind: item.name, state: 'off' });
      live[key].push(item);
    }
  }
  return { static: st, live };
}

/** Parse the newest save and return map layers. Throws a helpful error if the parser isn't installed. */
export async function loadSaveLayers({ dir, prefix = '' } = {}) {
  let Parser;
  try {
    ({ Parser } = await import('@etothepii/satisfactory-file-parser'));
  } catch {
    throw new Error('save fallback needs: npm install @etothepii/satisfactory-file-parser');
  }
  // Try the newest few: a save being written, or one from another game version, shouldn't blank the map.
  const errors = [];
  for (const { file, time } of (await saveFiles(dir, prefix)).slice(0, 3)) {
    try {
      const buf = await readFile(file);
      const save = Parser.ParseSave(path.basename(file, '.sav'), new Uint8Array(buf).buffer);
      const levels = Array.isArray(save.levels) ? save.levels : Object.values(save.levels || {});
      const objects = levels.flatMap((l) => l?.objects || []);
      return { ...layersFromObjects(objects), file, time };
    } catch (e) {
      errors.push(`${path.basename(file)}: ${e?.message ?? e}`);
    }
  }
  throw new Error(`could not read a save (${errors.join('; ')})`);
}
