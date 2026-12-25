// Map pins into the game's own map: Satiscope pins become map markers in a COPY of a save.
//
// Why a save copy: FRM cannot write map markers (getMapMarkers is read only; createPing makes a short-lived ping), and
// the game only reads markers from a save when a world loads. So this writes a new .sav (never the original) whose
// FGMapManager `mMapMarkers` list holds the pins; load that copy to see them on the in-game map.
//
// Rules: the source save is only read. Only markers in our own category (`PIN_CATEGORY`) are ever added, replaced or
// removed, so markers you placed in the game stay untouched and running this again updates its own markers.
// The pure part (`markersFromPins`, `applyMarkers`) takes a parsed save; `writePinsSave` does the file work.
import {writeFile, copyFile, mkdir, stat} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {loadChecked} from './saverepair.js';

export const PIN_CATEGORY = 'Satiscope';
const MAX_NAME = 60;

// Game icon ids seen in real saves (357 factory, 350 flag, 339 iron ore, 351 factory group, 661 warning stamp).
// Which glyph each id draws was read off the saves, not the game files: unverified, easy to change here.
const KIND_ICON = {Note: 350, 'To build': 357, Resource: 339, Danger: 661, Base: 351};
// Linear colours (the game stores LinearColor): orange for attention kinds, a neutral grey otherwise.
const ORANGE = {r: 0.8, g: 0.2, b: 0, a: 1};
const GREY = {r: 0.13, g: 0.13, b: 0.14, a: 1};

const prop = (type, name, tag, value, extra = {}) => ({
    type, name, propertyTagType: {name: tag, children: []}, value, ...extra
});
const structTag = (name, pkg) => ({name: 'StructProperty', children: [{name, children: [{name: pkg, children: []}]}]});
const enumTag = (name) => ({
    name: 'EnumProperty',
    children: [{name, children: [{name: '/Script/FactoryGame', children: []}]}, {name: 'ByteProperty', children: []}]
});

/** Random 128 bit id as the parser stores a Guid: four unsigned 32 bit numbers. */
const newGuid = () => [...new Uint32Array(randomBytes(16).buffer.slice(0, 16))];

/**
 * Pins to marker specs. A pin is `{id, x, y, title, note, kind, shape?}` with x, y in metres. Drawings (a shape) and pins
 * without a usable position are skipped. Returns `{markers: [{name, x, y, z, icon, stamp, color}], skipped}`.
 */
export function markersFromPins(pins) {
    const markers = [];
    let skipped = 0;
    for (const p of Array.isArray(pins) ? pins : []) {
        const x = Number(p?.x), y = Number(p?.y);
        const name = String(p?.title ?? '').trim().slice(0, MAX_NAME);
        if (p?.shape || !name || !Number.isFinite(x) || !Number.isFinite(y)) { skipped++; continue; }
        const kind = KIND_ICON[p.kind] ? p.kind : 'Note';
        markers.push({
            name, x: Math.round(x * 100), y: Math.round(y * 100), z: 0, icon: KIND_ICON[kind],
            stamp: kind === 'Danger', color: kind === 'Note' || kind === 'Resource' ? GREY : ORANGE
        });
    }
    return {markers, skipped};
}

/** One marker as the parser's struct (the shape every marker in a real save has, read off a save 2026-12-09). */
function markerStruct(m) {
    const num = (n, v) => prop('DoubleProperty', n, 'DoubleProperty', v);
    return {
        type: 'MapMarker',
        properties: {
            markerGuid: prop('StructProperty', 'markerGuid', null, newGuid(), {flags: 8, propertyTagType: structTag('Guid', '/Script/CoreUObject')}),
            Location: {
                type: 'StructProperty', name: 'Location', propertyTagType: structTag('Vector_NetQuantize', '/Script/Engine'),
                value: {type: 'Vector_NetQuantize', properties: {X: num('X', m.x), Y: num('Y', m.y), Z: num('Z', m.z ?? 0)}}
            },
            Name: prop('StrProperty', 'Name', 'StrProperty', m.name),
            CategoryName: prop('StrProperty', 'CategoryName', 'StrProperty', PIN_CATEGORY),
            MapMarkerType: {
                type: 'EnumProperty', name: 'MapMarkerType', propertyTagType: enumTag('ERepresentationType'),
                value: {value: m.stamp ? 'ERepresentationType::RT_Stamp' : 'ERepresentationType::RT_MapMarker'}
            },
            IconID: prop('IntProperty', 'IconID', 'IntProperty', m.icon),
            Color: prop('StructProperty', 'Color', null, {...m.color}, {flags: 8, propertyTagType: structTag('LinearColor', '/Script/CoreUObject')}),
            Scale: prop('FloatProperty', 'Scale', 'FloatProperty', 1),
            CompassViewDistance: {
                type: 'EnumProperty', name: 'CompassViewDistance', propertyTagType: enumTag('ECompassViewDistance'),
                value: {value: m.stamp ? 'ECompassViewDistance::CVD_Off' : 'ECompassViewDistance::CVD_Near'}
            },
            lastEditedBy: prop('StructProperty', 'lastEditedBy', null, {serviceProvider: 6, playerInfoTableIndex: 0}, {flags: 8, propertyTagType: structTag('PlayerInfoHandle', '/Script/FactoryGame')})
        }
    };
}

const objectsOf = (save) => (Array.isArray(save.levels) ? save.levels : Object.values(save.levels || {})).flatMap((l) => l?.objects || []);
const categoryOf = (m) => m?.properties?.CategoryName?.value;

/**
 * Put markers into a parsed save (changes it in memory): drops the markers of our own category, then adds `markers`.
 * Returns `{added, removed, kept}` (`kept` = markers of other categories, untouched) or throws if the save has no map
 * manager with a marker list.
 */
export function applyMarkers(save, markers) {
    const mgr = objectsOf(save).find((o) => /FGMapManager|MapManager$/.test(o.typePath || '') || /\.MapManager$/.test(o.instanceName || ''));
    const list = mgr?.properties?.mMapMarkers;
    if (!list || !Array.isArray(list.values)) throw new Error('this save has no map marker list to add to');
    const before = list.values.length;
    list.values = list.values.filter((m) => categoryOf(m) !== PIN_CATEGORY);
    const kept = list.values.length;
    list.values.push(...markers.map(markerStruct));
    return {added: markers.length, removed: before - kept, kept};
}

/** A name for the copy that doesn't exist yet in `dir`: "<save> (pins).sav", then "(pins 2)" and so on. */
async function freeName(dir, base) {
    for (let n = 1; ; n++) {
        const file = path.join(dir, `${base} (${n === 1 ? 'pins' : `pins ${n}`}).sav`);
        try { await stat(file); } catch { return file; }
    }
}

/**
 * Write a copy of `srcFile` whose map markers hold the pins. The original is never written. The copy goes to `outDir`
 * (a new file, never an overwrite); `backupDir` also gets an untouched copy of the source first, so the pre-change save
 * is kept next to the result. Before the copy is accepted it is parsed again and must hold every marker.
 * Returns `{file, backup, added, removed, kept, skipped}`.
 */
export async function writePinsSave({srcFile, pins, outDir, backupDir = outDir}) {
    const {Parser} = await import('@etothepii/satisfactory-file-parser');
    const {markers, skipped} = markersFromPins(pins);
    if (!markers.length) throw new Error('no pins to put on the in-game map (drawings and unnamed pins are skipped)');
    const {name, save} = await loadChecked(srcFile); // refuses a save with an object the parser cannot read: the copy would lose it
    const result = applyMarkers(save, markers);
    let head;
    const chunks = [];
    Parser.WriteSave(save, (h) => { head = h; }, (c) => { chunks.push(c); });
    const out = Buffer.concat([Buffer.from(head), ...chunks.map((c) => Buffer.from(c))]);
    const check = Parser.ParseSave(name, new Uint8Array(out).buffer, {throwErrors: true});
    const mgr = objectsOf(check).find((o) => /\.MapManager$/.test(o.instanceName || ''));
    const ours = (mgr?.properties?.mMapMarkers?.values || []).filter((m) => categoryOf(m) === PIN_CATEGORY).length;
    if (ours !== markers.length) throw new Error(`the written copy holds ${ours} of ${markers.length} markers, so it was not kept`);
    await mkdir(outDir, {recursive: true});
    await mkdir(backupDir, {recursive: true});
    const backup = path.join(backupDir, `${name} (original ${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}).sav`);
    await copyFile(srcFile, backup);
    const file = await freeName(outDir, name);
    await writeFile(file, out, {flag: 'wx'});
    return {file, backup, ...result, skipped};
}
