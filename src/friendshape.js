// What a friend's companion answers, rebuilt to the shape this one makes itself (src/friendworld.js). It comes from
// somebody else's computer, so nothing of it is trusted: only the layers known here, lists that are lists, entries that
// are objects with an id, numbers where the map draws, and limits on length and depth. Nothing here throws.
import {METRICS} from './metrics.js';
import {BOARD_KEYS, valueOk} from './boardlimits.js';

const MAX_LIST = 100000;
const MAX_KEYS = 5000;
const MAX_STRING = 2000;
const MAX_DEPTH = 10;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const time = (v) => (isNum(v) && v > 0 && v < 8.64e15 ? v : null); // what a Date can hold
export const text = (v, max = MAX_STRING) => (typeof v === 'string' ? v.slice(0, max) : null);

/** Any JSON value within the limits, without keys that reach a prototype. */
function plain(v, depth = 0) {
    if (typeof v === 'string') return v.slice(0, MAX_STRING);
    if (v === null || typeof v !== 'object') return v;
    if (depth >= MAX_DEPTH) return null;
    if (Array.isArray(v)) return v.slice(0, MAX_LIST).map((x) => plain(x, depth + 1));
    const out = {};
    for (const k of Object.keys(v).slice(0, MAX_KEYS)) if (!UNSAFE.has(k) && k.length <= 200) out[k] = plain(v[k], depth + 1);
    return out;
}

// Shapes. [shape]: a list; an object: a record whose named fields have that shape; SCALAR: no list or object.
// FILL: named fields that are missing (all of them, or the ones listed) are added empty, because the pages always read them.
const SCALAR = 'scalar';
const PAIRS = [[SCALAR]];
const FILL = Symbol('fill');
const REC = {};
const OBJ = {[FILL]: true}; // an object even when none was given

// Fields that mean the same wherever they are: a wrong type becomes 0 or ''.
const NUMBERS = new Set(('x y z z0 z1 rot speed mw maxMw peakMw genMw capMw powerMw productivity load used use slots made makeMax useMax '
    + 'perMin amount max count number heightM producing blocked storages storageEmpty storageStale starved hp fuelPct next total moving '
    + 'usedMW capacityMW productionMW peakMW stuckSec ipm coupons toNext percent circuit clock fuelAmount fuelPerMin fuelRate inPerMin outPerMin '
    + 'transferRate maxTransferRate roundTripSec rate maxRate').split(' '));
const STRINGS = new Set(['id', 'name', 'kind', 'recipe', 'state', 'role', 'key', 'title', 'to', 'status', 'text', 'item', 'where', 'stopName', 'areaName']);

function shaped(v, shape, depth = 0) {
    if (shape === SCALAR) return typeof v === 'object' ? null : plain(v);
    if (Array.isArray(shape)) {
        const list = Array.isArray(v) ? v.slice(0, MAX_LIST) : [];
        const of = shape[0];
        if (of === SCALAR) return list.filter((x) => x !== null && typeof x !== 'object').map((x) => plain(x));
        return list.filter((x) => (Array.isArray(of) ? Array.isArray(x) : isObject(x))).map((x) => shaped(x, of, depth + 1));
    }
    if (!isObject(v) && !shape[FILL]) return null;
    const out = {};
    const from = isObject(v) ? v : {};
    for (const k of Object.keys(from).slice(0, MAX_KEYS)) {
        if (UNSAFE.has(k) || k.length > 200) continue;
        const x = from[k];
        if (Object.hasOwn(shape, k)) out[k] = shaped(x, shape[k], depth + 1);
        else if (NUMBERS.has(k)) out[k] = x === null || isNum(x) ? x : k === 'use' ? text(x) : 0; // storage has a `use` in words
        else if (STRINGS.has(k)) out[k] = x === null || typeof x === 'string' ? plain(x) : '';
        else out[k] = plain(x, depth + 1);
    }
    const fill = shape[FILL] === true ? Object.keys(shape) : shape[FILL] ?? [];
    for (const k of fill) if (!(k in out)) out[k] = shaped(undefined, shape[k], depth + 1);
    return out;
}

const STACKS = [REC]; // [{name, amount}]
const MACHINE = {inputs: [SCALAR], outputs: [SCALAR], rates: {out: PAIRS, in: PAIRS, [FILL]: true}, noPower: REC};
const LIVE = {
    items: [REC],
    factories: [{...MACHINE, [FILL]: ['inputs', 'outputs', 'rates']}],
    extractors: [MACHINE],
    generators: [{burn: PAIRS, waste: PAIRS, noPower: REC}],
    storage: [{contents: [SCALAR], stock: PAIRS}],
    switches: [REC],
    stations: [{contents: [SCALAR], cargo: STACKS}],
    trains: [{route: [SCALAR], cargo: STACKS}],
    players: [{inv: STACKS}],
    vehicles: [{stops: [SCALAR], cargo: STACKS}],
    dronePorts: [{input: STACKS, output: STACKS}],
    truckStations: [{cargo: STACKS}],
    lines: [{out: PAIRS, in: PAIRS}],
    fullLines: [{out: PAIRS, in: PAIRS}],
    areas: [{
        box: [SCALAR], extractorIds: [SCALAR], counts: OBJ, genKinds: OBJ, circuits: [SCALAR], lifts: [REC], makes: [SCALAR], takes: [SCALAR],
        machines: SCALAR, factories: SCALAR, generators: SCALAR, switches: SCALAR, storage: OBJ,
        floors: [{items: [REC], takes: [REC], box: [SCALAR], ids: [SCALAR], [FILL]: true}],
        levels: [{ids: [SCALAR], [FILL]: true}],
        flows: {recipes: [REC], out: [REC], in: [REC], [FILL]: true},
        tasks: [{needs: [REC]}],
        [FILL]: true,
    }],
};
// Lists the map draws or the pages key by id.
const POINTS = new Set(['factories', 'extractors', 'generators', 'storage', 'switches', 'stations', 'trains', 'players', 'vehicles', 'dronePorts',
    'truckStations', 'areas', 'powerPoles', 'resourceNodes', 'hyperEntrances', 'collectibles']);
const PATHS = new Set(['belts', 'pipes', 'rails', 'hypertubes', 'powerLines']);
const OPTIONAL = new Set(['lines', 'fullLines']); // older companions send none: the pages then work them out

const DOCTOR = {
    diagnoses: [{machines: [REC], facts: PAIRS, fixes: PAIRS, chain: [REC], coverLabel: [SCALAR]}],
    filling: [REC], pendingKeys: [SCALAR], [FILL]: true,
};
const STATIC = {
    belts: [{path: [SCALAR]}], pipes: [{path: [SCALAR]}], rails: [{path: [SCALAR]}], hypertubes: [{path: [SCALAR]}],
    powerLines: [{path: [SCALAR], z: [SCALAR]}],
    powerPoles: [REC], resourceNodes: [REC], hyperEntrances: [REC], collectibles: [{need: REC}],
};

const usable = (name) => (e) => {
    if (!isObject(e)) return false;
    if (POINTS.has(name)) return typeof e.id === 'string' && e.id !== '' && isNum(e.x) && isNum(e.y);
    if (PATHS.has(name)) return typeof e.id === 'string' && Array.isArray(e.path) && e.path.length >= 4 && e.path.every(isNum) && (e.z == null || (Array.isArray(e.z) && e.z.every(isNum)));
    return name !== 'items' || (typeof e.name === 'string' && e.name !== '');
};
const layers = (d, shapes) => {
    const out = {};
    for (const [k, shape] of Object.entries(shapes)) {
        if (OPTIONAL.has(k) && !Array.isArray(d[k])) continue;
        out[k] = shaped(Array.isArray(d[k]) ? d[k].filter(usable(k)) : [], shape);
    }
    return out;
};

/** /api/live, with `world` as this companion calls it; null when the host has no world open. */
export function cleanLive(d, world) {
    if (!isObject(d) || !Array.isArray(d.factories)) return null;
    const live = layers(d, LIVE);
    if (isObject(d.sink)) live.sink = shaped(d.sink, {series: [SCALAR], [FILL]: true});
    else live.sink = null;
    live.plugins = {heard: [], problems: []}; // a friend's plugins say nothing here
    live.storageWatchMin = isNum(d.storageWatchMin) ? d.storageWatchMin : 0;
    live.world = world;
    live.stock = shaped(d.stock, {outposts: [{makes: [REC], [FILL]: true}], stockFloor: SCALAR, hub: SCALAR, floor: SCALAR, [FILL]: true});
    live.phases = shaped(d.phases, PAIRS).slice(0, 20);
    if (isObject(d.doctor)) live.doctor = shaped(d.doctor, DOCTOR);
    return live;
}

/** `health` of /api/status. */
export function cleanHealth(h, world) {
    const from = isObject(h) ? h : {};
    return {
        world,
        paused: from.paused === true,
        power: isObject(from.power) ? {usedMW: 0, capacityMW: 0, peakMW: 0, fuse: false, ...shaped(from.power, {circuits: [{circuits: [SCALAR], [FILL]: true}], [FILL]: true})} : null,
        items: shaped(from.items, [REC]).filter((i) => i.name),
        short: shaped(from.short, [REC]).filter((i) => i.name),
        trains: isObject(from.trains) ? {total: 0, moving: 0, ...shaped(from.trains, {derailed: [SCALAR], stuck: [SCALAR], [FILL]: true})} : null,
        storageFull: isNum(from.storageFull) ? from.storageFull : 0,
        storageNew: shaped(from.storageNew, [SCALAR]),
        storageFullIds: shaped(from.storageFullIds, [SCALAR]),
    };
}

/** /api/status as far as it is used: is the game live, and else from when the data is. */
export function cleanStatus(d) {
    const s = isObject(d) ? d : {};
    const last = isObject(s.last) ? s.last : null;
    const save = isObject(s.save) ? s.save : null;
    const online = s.online === true;
    return {
        health: s.health,
        world: text(s.health?.world ?? last?.world ?? save?.world, 200),
        from: online ? 'live' : last ? 'last' : 'save',
        time: online ? null : time((last ?? save)?.time),
    };
}

export const cleanStatic = (d) => layers(isObject(d) ? d : {}, STATIC);

/** Plugin findings in /api/live, for a friend who may see them. */
export const cleanPlugins = (d) => shaped(d, {heard: [SCALAR], problems: [REC], [FILL]: true});

/** Alerts or tips: a list of flat records. A list of words stays; anything else nested is left out. */
export const cleanNotes = (d) => (Array.isArray(d) ? d.slice(0, 200).filter(isObject).map((o) => Object.fromEntries(Object.entries(o)
    .filter(([k, v]) => !UNSAFE.has(k) && k.length <= 100 && (v === null || typeof v !== 'object' || (Array.isArray(v) && v.every((x) => typeof x !== 'object'))))
    .map(([k, v]) => [k, plain(v)]))) : []);

export function cleanHistory(d) {
    const s = isObject(d) ? d : {};
    const num = (v) => (isNum(v) ? v : 0);
    const t = shaped(s.t, [SCALAR]).filter(isNum).slice(0, 20000);
    const series = {};
    for (const [k, how] of Object.entries(METRICS)) {
        const list = isObject(s.series) && Array.isArray(s.series[k]) ? s.series[k] : null;
        if (list) series[k] = t.map((_, i) => (isNum(list[i]) ? list[i] : how === 'top' ? text(list[i], 200) : null));
    }
    return {from: num(s.from), to: num(s.to), stepSeconds: num(s.stepSeconds), t, series};
}

export function cleanHistoryInfo(d) {
    const s = isObject(d) ? d : {};
    const num = (v) => (isNum(v) ? v : null);
    return {
        enabled: s.enabled === true, active: s.active === true, retentionDays: num(s.retentionDays), sampleSeconds: num(s.sampleSeconds) ?? 60,
        samples: num(s.samples) ?? 0, oldest: time(s.oldest), newest: time(s.newest), sizeBytes: null, storage: 'file', metrics: Object.keys(METRICS),
    };
}

export const cleanForecast = (d) => {
    const f = shaped(d, {power: OBJ, battery: OBJ, notes: [SCALAR], [FILL]: true});
    return {at: time(f.at), power: f.power, battery: f.battery, notes: f.notes.map(String).slice(0, 20)};
};

/** Board stores: {name: {rev, value}}, or {name: {rev}} when `values` is false. Null when it is no board answer. */
export function cleanBoardKeys(keys, values = true) {
    if (!isObject(keys)) return null;
    const out = {};
    for (const name of BOARD_KEYS) {
        const e = Object.hasOwn(keys, name) ? keys[name] : null;
        if (!isObject(e) || !Number.isSafeInteger(e.rev) || e.rev < 0) continue;
        if (!values) out[name] = {rev: e.rev};
        else if (e.value === null) out[name] = {rev: e.rev, value: null}; // refused, and the store does not exist yet
        else if (valueOk(name, e.value)) out[name] = {rev: e.rev, value: plain(e.value)};
    }
    return out;
}
