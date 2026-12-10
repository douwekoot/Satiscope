// Last known game state: the newest live layers, written to disk while the game runs and read back when the
// companion starts without a game, so the app shows what the factory looked like when you last played.
// One small JSON file (USER_DIR/last-state.json); a missing or unreadable file just means there is nothing to show.
import {existsSync, readFileSync} from 'node:fs';
import {copyFile, mkdir, rename, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {USER_DIR, ROOT} from './config.js';

const VERSION = 1;

export const lastStateFile = () => path.join(USER_DIR ?? ROOT, 'last-state.json');

/** { time, world, live, health, summaryText } or null. */
export function loadLastState(file = lastStateFile()) {
    try {
        const d = JSON.parse(readFileSync(file, 'utf8'));
        if (d?.v !== VERSION || !d.live || !Number.isFinite(d.time)) return null;
        return d;
    } catch {
        return null;
    }
}

/** The state file of one world, beside the main file: last-states/<name>-<hash>.json. */
export function worldStateFile(file, world) {
    const safe = world.replace(/[^\w .-]+/g, '_').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 60) || 'world';
    const hash = createHash('sha1').update(world).digest('hex').slice(0, 8);
    return path.join(path.dirname(file), 'last-states', `${safe}-${hash}.json`);
}

/** The newest state known of one world: its own file, or the main file when that names it. */
export function loadWorldState(file, world) {
    return [loadLastState(worldStateFile(file, world)), loadLastState(file)]
        .filter((s) => s && s.world === world)
        .sort((a, b) => b.time - a.time)[0] ?? null;
}

// Atomic write (temp file, then rename), so a crash mid-write never leaves half a file.
async function write(file, text) {
    await mkdir(path.dirname(file), {recursive: true});
    const tmp = `${file}.tmp`;
    await writeFile(tmp, text);
    await rename(tmp, file);
}

/** Writes the main file (the world last played) and that world's own file. The file from before worlds is copied once. */
export async function saveLastState(state, file = lastStateFile()) {
    const text = JSON.stringify({v: VERSION, ...state});
    const copy = file.replace(/(\.json)?$/, '.pre-worlds.json');
    if (existsSync(file) && !existsSync(copy)) await copyFile(file, copy);
    await write(file, text);
    if (state.world) await write(worldStateFile(file, state.world), text);
}

export async function deleteWorldState(file, world) {
    await rm(worldStateFile(file, world), {force: true});
    if (loadLastState(file)?.world === world) await rm(file, {force: true});
}
