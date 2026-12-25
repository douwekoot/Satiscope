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

// Writes and the Clear cache delete run one after another, so a write already on its way cannot bring a file back.
let queue = Promise.resolve();
const queued = (job) => (queue = queue.catch(() => {}).then(job));

// Atomic write (temp file, then rename), so a crash mid-write never leaves half a file.
async function write(file, text) {
    await mkdir(path.dirname(file), {recursive: true});
    const tmp = `${file}.tmp`;
    await writeFile(tmp, text);
    await rename(tmp, file);
}

/** Writes the main file (the world last played) and that world's own file. The file from before worlds is copied once. */
export function saveLastState(state, file = lastStateFile()) {
    const text = JSON.stringify({v: VERSION, ...state});
    return queued(async () => {
        const copy = preWorldsFile(file);
        if (existsSync(file) && !existsSync(copy)) await copyFile(file, copy);
        await write(file, text);
        if (state.world) await write(worldStateFile(file, state.world), text);
    });
}

const preWorldsFile = (file) => file.replace(/(\.json)?$/, '.pre-worlds.json');
const staticCacheFile = (file, world) => worldStateFile(file, world).replace(/\.json$/, '.static.json');

/** One world's map data that only FRM has (raw answers of STATIC_KEPT), or null. */
export function loadStaticCache(file, world) {
    try {
        const d = JSON.parse(readFileSync(staticCacheFile(file, world), 'utf8'));
        return d?.v === VERSION && d.world === world ? d.raw : null;
    } catch {
        return null;
    }
}

export function saveStaticCache(file, world, raw) {
    const text = JSON.stringify({v: VERSION, world, raw});
    return queued(() => write(staticCacheFile(file, world), text));
}

/** Settings > Cache: every saved state and map cache. History, settings, tasks and backups live elsewhere. */
export function clearLastStates(file = lastStateFile()) {
    return queued(async () => {
        for (const f of [file, preWorldsFile(file)]) await rm(f, {force: true});
        await rm(path.join(path.dirname(file), 'last-states'), {recursive: true, force: true});
    });
}

export function deleteWorldState(file, world) {
    return queued(async () => {
        await rm(worldStateFile(file, world), {force: true});
        await rm(staticCacheFile(file, world), {force: true});
        if (loadLastState(file)?.world === world) await rm(file, {force: true});
    });
}
