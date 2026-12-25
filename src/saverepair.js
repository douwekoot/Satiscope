// Small repairs on a COPY of a save: move a stuck player character to the HUB, or remove a ghost player.
//
// The save parser was not written for perfect round trips, so every repair proves itself on the save it is given:
// 1. writing the parsed save back unchanged must give the same uncompressed body, byte for byte, else nothing is written;
// 2. a move must differ from the original only in the 12 bytes of one position, and read back as that position;
//    a removal must leave no name of a removed object anywhere in the body, and every other object as it was.
// The source is only read. The repaired save is a new file, never an overwrite, and the original is copied first.
import {readFile, writeFile, copyFile, mkdir, stat, link, rename, rm} from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {stacksOf} from './savefacts.js';

const PLAYER = /\.Char_Player_C$/;
const HUB = /\.Build_TradingPost_C$/;
const PLAYER_STATE = /\.BP_PlayerState_C$/;
const LIFT_CM = 500; // put the player this far above the HUB, so they land on it rather than inside it
const POSITION_BYTES = 12; // three floats

const objectsOf = (save) => Object.values(save.levels || {}).flatMap((l) => l?.objects || []);
const shortId = (o) => String(o.instanceName).replace(/^Persistent_Level:PersistentLevel\./, '');
const metres = ({x, y, z}) => ({x: Math.round(x / 100), y: Math.round(y / 100), z: Math.round(z / 100)});

// A text can hold an empty string two ways: no bytes, or one zero byte (FicsIt-Wiremod signs do the latter). The parser
// reads both as '' and writes the first, so such a save never rewrites byte for byte. Note which strings had the zero
// byte, by their place in the text, and write those back the same way.
function keepEmptyStrings(TextProperty) {
    const {ReadValue, SerializeValue} = TextProperty;
    let reading = false, writing = false; // texts nest: only the outermost one counts its strings
    TextProperty.ReadValue = (reader) => {
        if (reading) return ReadValue(reader);
        const terminated = [];
        let n = 0;
        reading = true;
        reader.readString = function () {
            const start = this.getBufferPosition();
            const s = Object.getPrototypeOf(this).readString.call(this);
            if (s === '' && this.getBufferPosition() - start === 5) terminated.push(n);
            n++;
            return s;
        };
        try {
            const value = ReadValue(reader);
            if (terminated.length) value.emptyTerminated = terminated;
            return value;
        } finally {
            delete reader.readString;
            reading = false;
        }
    };
    TextProperty.SerializeValue = (writer, value) => {
        if (writing || !value.emptyTerminated) return SerializeValue(writer, value);
        let n = 0;
        writing = true;
        writer.writeString = function (s) {
            if (s === '' && value.emptyTerminated.includes(n++)) {
                this.writeInt32(1);
                this.writeByte(0);
                return;
            }
            if (s !== '') n++;
            Object.getPrototypeOf(this).writeString.call(this, s);
        };
        try {
            SerializeValue(writer, value);
        } finally {
            delete writer.writeString;
            writing = false;
        }
    };
    // The parser's own Serialize calls its SerializeValue directly, not through this object.
    TextProperty.Serialize = (writer, property) => TextProperty.SerializeValue(writer, property.value);
}

let library;

async function parser() {
    library ??= import('@etothepii/satisfactory-file-parser').then((lib) => {
        keepEmptyStrings(lib.TextProperty);
        return lib.Parser;
    });
    return library;
}

async function parse(name, bytes) {
    const Parser = await parser();
    let body;
    const save = Parser.ParseSave(name, new Uint8Array(bytes).buffer, {
        throwErrors: true, // without this the parser drops objects it cannot read, and a write would lose them
        onDecompressedSaveBody: (b) => { body = Buffer.from(b.slice(0)); }
    });
    return {save, body};
}

/** A parsed save as file bytes, plus the uncompressed body that went into them. */
export async function writeSave(save) {
    const Parser = await parser();
    let head, body;
    const chunks = [];
    Parser.WriteSave(save, (h) => { head = h; }, (c) => { chunks.push(c); },
        {onBinaryBeforeCompressing: (b) => { body = Buffer.from(b.slice(0)); }});
    return {bytes: Buffer.concat([head, ...chunks].map((c) => Buffer.from(c))), body};
}

/** How many bytes differ between two bodies, and the span from the first to the last of them. */
export function bodyDiff(a, b) {
    if (a.length !== b.length) return {count: Infinity, span: Infinity};
    let first = -1, last = -1, count = 0;
    for (let i = 0; i < a.length; i++) {
        if (a[i] === b[i]) continue;
        if (first < 0) first = i;
        last = i;
        count++;
    }
    return {count, span: count ? last - first + 1 : 0};
}

// 'Desc_IronPlate_C' -> 'Iron Plate'
const itemLabel = (cls) => cls.replace(/^(Desc|BP_ItemDescriptor|BP_EquipmentDescriptor|BP_EqDesc)_?/, '').replace(/_C$/, '')
    .replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();

/** What a player carries, over all their inventories: `{total, top}`, `top` the three largest as `[{name, n}]`. */
function carried(objects, player) {
    const sums = new Map();
    for (const o of objects) {
        if (o.parentEntityName !== player.instanceName) continue;
        for (const s of stacksOf(o)) if (s.item) sums.set(s.item, (sums.get(s.item) || 0) + s.n);
    }
    const all = [...sums].sort((a, b) => b[1] - a[1]);
    return {total: all.reduce((sum, [, n]) => sum + n, 0), top: all.slice(0, 3).map(([cls, n]) => ({name: itemLabel(cls), n}))};
}

/** The player characters in the save and the HUB, positions in metres. A save has no readable player names. */
export function playersOf(save) {
    const objects = objectsOf(save);
    const hub = objects.find((o) => HUB.test(o.typePath));
    return {
        hub: hub ? metres(hub.transform.translation) : null,
        players: objects.filter((o) => PLAYER.test(o.typePath))
            .map((o) => ({id: shortId(o), ...metres(o.transform.translation), items: carried(objects, o)}))
    };
}

/** Reads a save for changing a copy: every object read, and written back unchanged it gives the same body, else it throws. */
export async function loadChecked(srcFile) {
    const name = path.basename(srcFile, '.sav');
    const {save, body} = await parse(name, await readFile(srcFile));
    const unchanged = await writeSave(save);
    if (bodyDiff(body, unchanged.body).count !== 0) {
        throw new Error('this save cannot be rewritten without changing it, so it is not safe to change');
    }
    return {name, save, body};
}

async function freeName(dir, base) {
    for (let n = 1; ; n++) {
        const file = path.join(dir, `${base} (${n === 1 ? 'repaired' : `repaired ${n}`}).sav`);
        try { await stat(file); } catch { return file; }
    }
}

// The save appears under its own name only once it is complete: the game and Satiscope read every .sav in that folder.
async function writeWhole(file, bytes) {
    const tmp = `${file}.tmp`;
    try {
        await writeFile(tmp, bytes);
        try {
            await link(tmp, file); // unlike a rename, this never replaces a file
        } catch (e) {
            if (e.code === 'EEXIST' || await stat(file).catch(() => null)) throw e;
            await rename(tmp, file); // a drive without hard links
        }
    } finally {
        await rm(tmp, {force: true});
    }
}

/**
 * Write a copy of `srcFile` in which the player `playerId` stands on the HUB. Returns `{file, backup, from, to}`
 * (metres) or throws, having written nothing.
 */
export async function movePlayerToHub({srcFile, playerId, outDir, backupDir = outDir}) {
    const {name, save, body} = await loadChecked(srcFile);
    const objects = objectsOf(save);
    const player = objects.find((o) => PLAYER.test(o.typePath) && shortId(o) === playerId);
    if (!player) throw new Error(`no player ${playerId} in this save`);
    const hub = objects.find((o) => HUB.test(o.typePath));
    if (!hub) throw new Error('this save has no HUB to move the player to');
    const from = metres(player.transform.translation);
    const {x, y, z} = hub.transform.translation;
    const target = {x, y, z: Math.fround(z + LIFT_CM)};
    player.transform.translation = target;

    const file = await freeName(outDir, name);
    save.header.saveName &&= path.basename(file, '.sav');
    const out = await writeSave(save);
    const diff = bodyDiff(body, out.body);
    if (diff.span > POSITION_BYTES) throw new Error('the repaired save differs in more than the player position, so it was not kept');
    const read = await parse(name, out.bytes);
    const at = objectsOf(read.save).find((o) => PLAYER.test(o.typePath) && shortId(o) === playerId)?.transform.translation;
    if (!at || at.x !== target.x || at.y !== target.y || at.z !== target.z) {
        throw new Error('the repaired save does not read back with the new position, so it was not kept');
    }

    return {...await keep({srcFile, name, file, bytes: out.bytes, backupDir}), from, to: metres(target)};
}

// Copy the original aside, then write the repaired save under a new name.
async function keep({srcFile, name, file, bytes, backupDir}) {
    await mkdir(path.dirname(file), {recursive: true});
    await mkdir(backupDir, {recursive: true});
    const backup = path.join(backupDir, `${name} (before repair ${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}).sav`);
    await copyFile(srcFile, backup);
    await writeWhole(file, bytes);
    return {file, backup};
}

// Everything that belongs to the player: the character, its player state, the equipment attached to the character, and
// the components of all of those, however deep.
function belongings(objects, player) {
    const owners = new Set([player.instanceName]);
    for (const o of objects) {
        if (PLAYER_STATE.test(o.typePath) && o.properties?.mOwnedPawn?.value?.pathName === player.instanceName) owners.add(o.instanceName);
        if (o.parentObject?.pathName === player.instanceName) owners.add(o.instanceName);
    }
    for (let size = 0; size !== owners.size;) {
        size = owners.size;
        for (const o of objects) if (owners.has(o.parentEntityName)) owners.add(o.instanceName);
    }
    return new Set(objects.filter((o) => owners.has(o.instanceName)));
}

// The game keeps lists about players: who is in the game, what each one built, who opened the calendar. Take the removed
// player out of every list and map that names them. Anything else that points to them stays, and refuses the removal.
function unlist(value, names) {
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) return;
    if (Array.isArray(value)) {
        if (typeof value[0] !== 'object') return;
        const theirs = (v) => names.has(v?.pathName) || (Array.isArray(v) && names.has(v[0]?.pathName));
        for (let i = value.length - 1; i >= 0; i--) {
            if (theirs(value[i])) value.splice(i, 1);
            else unlist(value[i], names);
        }
        return;
    }
    for (const v of Object.values(value)) unlist(v, names);
}

// The class of the first object that mentions `name`, for the refusal.
function holderOf(objects, name) {
    const quoted = JSON.stringify(name);
    const o = objects.find((x) => JSON.stringify(x, (k, v) => (typeof v === 'bigint' ? String(v) : v)).includes(quoted));
    return o ? String(o.typePath).split('.').pop() : 'data Satiscope cannot read';
}

/**
 * Write a copy of `srcFile` without the player `playerId`: their character, equipment, inventories and player state,
 * and their entries in the game's per-player lists. Refuses when anything that stays still points to one of those. Returns `{file, backup, removed}` or throws, having
 * written nothing.
 */
export async function removePlayer({srcFile, playerId, outDir, backupDir = outDir}) {
    const {name, save} = await loadChecked(srcFile);
    const objects = objectsOf(save);
    const players = objects.filter((o) => PLAYER.test(o.typePath));
    const player = players.find((o) => shortId(o) === playerId);
    if (!player) throw new Error(`no player ${playerId} in this save`);
    if (players.length < 2) throw new Error('this is the only player in the save, so it cannot be removed');

    const gone = belongings(objects, player);
    for (const level of Object.values(save.levels)) {
        if (level?.objects) level.objects = level.objects.filter((o) => !gone.has(o));
    }
    const kept = objectsOf(save);
    const names = new Set([...gone].map((o) => o.instanceName));
    for (const o of kept) unlist(o, names);

    const file = await freeName(outDir, name);
    save.header.saveName &&= path.basename(file, '.sav');
    const out = await writeSave(save);
    // Names are written with a closing zero byte, so this also finds references in data the parser leaves as raw bytes.
    for (const o of gone) {
        if (out.body.includes(`${o.instanceName}\0`)) {
            throw new Error(`${holderOf(kept, o.instanceName)} still points to this player, so nothing was removed`);
        }
    }
    const read = objectsOf((await parse(name, out.bytes)).save);
    if (read.length !== kept.length || !read.every((o, i) => isDeepStrictEqual(o, kept[i]))) {
        throw new Error('the repaired save does not read back as expected, so it was not kept');
    }
    return {...await keep({srcFile, name, file, bytes: out.bytes, backupDir}), removed: gone.size};
}

/** The players and HUB of a save file. Only reads it: the slow rewrite check is left to the repair itself. */
export async function inspectSave(srcFile) {
    return playersOf((await parse(path.basename(srcFile, '.sav'), await readFile(srcFile))).save);
}
