// Last known game state: the newest live layers, written to disk while the game runs and read back when the
// companion starts without a game, so the app shows what the factory looked like when you last played.
// One small JSON file (USER_DIR/last-state.json); a missing or unreadable file just means there is nothing to show.
import {readFileSync} from 'node:fs';
import {mkdir, rename, writeFile} from 'node:fs/promises';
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

/** Atomic write (temp file, then rename), so a crash mid-write never leaves half a file. */
export async function saveLastState(state, file = lastStateFile()) {
    await mkdir(path.dirname(file), {recursive: true});
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify({v: VERSION, ...state}));
    await rename(tmp, file);
}
