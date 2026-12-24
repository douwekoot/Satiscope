// Small repairs on a COPY of a save. The first one: move a stuck player character to the HUB.
//
// The save parser was not written for perfect round trips, so every repair proves itself on the save it is given:
// 1. writing the parsed save back unchanged must give the same uncompressed body, byte for byte, else nothing is written;
// 2. the repaired body must differ from the original only in the 12 bytes of one position, and read back as that position.
// The source is only read. The repaired save is a new file, never an overwrite, and the original is copied first.
import {readFile, writeFile, copyFile, mkdir, stat, link, rename, rm} from 'node:fs/promises';
import path from 'node:path';

const PLAYER = /\.Char_Player_C$/;
const HUB = /\.Build_TradingPost_C$/;
const LIFT_CM = 500; // put the player this far above the HUB, so they land on it rather than inside it
const POSITION_BYTES = 12; // three floats

const objectsOf = (save) => Object.values(save.levels || {}).flatMap((l) => l?.objects || []);
const shortId = (o) => String(o.instanceName).replace(/^Persistent_Level:PersistentLevel\./, '');
const metres = ({x, y, z}) => ({x: Math.round(x / 100), y: Math.round(y / 100), z: Math.round(z / 100)});

async function parser() {
    return (await import('@etothepii/satisfactory-file-parser')).Parser;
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

/** The player characters in the save and the HUB, positions in metres. A save has no readable player names. */
export function playersOf(save) {
    const objects = objectsOf(save);
    const hub = objects.find((o) => HUB.test(o.typePath));
    return {
        hub: hub ? metres(hub.transform.translation) : null,
        players: objects.filter((o) => PLAYER.test(o.typePath)).map((o) => ({id: shortId(o), ...metres(o.transform.translation)}))
    };
}

async function loadChecked(srcFile) {
    const name = path.basename(srcFile, '.sav');
    const {save, body} = await parse(name, await readFile(srcFile));
    const unchanged = await writeSave(save);
    if (bodyDiff(body, unchanged.body).count !== 0) {
        throw new Error('this save cannot be rewritten without changing it, so it is not safe to repair');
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

    const out = await writeSave(save);
    const diff = bodyDiff(body, out.body);
    if (diff.span > POSITION_BYTES) throw new Error('the repaired save differs in more than the player position, so it was not kept');
    const read = await parse(name, out.bytes);
    const at = objectsOf(read.save).find((o) => PLAYER.test(o.typePath) && shortId(o) === playerId)?.transform.translation;
    if (!at || at.x !== target.x || at.y !== target.y || at.z !== target.z) {
        throw new Error('the repaired save does not read back with the new position, so it was not kept');
    }

    await mkdir(outDir, {recursive: true});
    await mkdir(backupDir, {recursive: true});
    const backup = path.join(backupDir, `${name} (before repair ${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}).sav`);
    await copyFile(srcFile, backup);
    const file = await freeName(outDir, name);
    await writeWhole(file, out.bytes);
    return {file, backup, from, to: metres(target)};
}

/** The players and HUB of a save file. Only reads it: the slow rewrite check is left to the repair itself. */
export async function inspectSave(srcFile) {
    return playersOf((await parse(path.basename(srcFile, '.sav'), await readFile(srcFile))).save);
}
