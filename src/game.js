// The game itself: is it running, and how to start it (Steam or Epic). Used by the "Play Satisfactory" button.
// Starting goes through the launcher's own URL (the same as its "Play" button), never the game's exe.
import {execFile, spawn} from 'node:child_process';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {STEAM_APP_ID, findGameDirs} from './deps.js';

const GAME_EXE = /^FactoryGame.*-Win64-Shipping\.exe$/i;

/** `unknown` is the answer when the process list cannot be read (default false; a guard passes true to stay safe). */
export function gameRunning(unknown = false) {
    return new Promise((resolve) => {
        execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], {windowsHide: true, maxBuffer: 8 * 1024 * 1024}, (err, out) => {
            if (err) return resolve(unknown);
            resolve(String(out).split(/\r?\n/).some((l) => GAME_EXE.test(l.split(',')[0]?.replace(/"/g, '') ?? '')));
        });
    });
}

/** { kind: 'steam' | 'epic', uri } for the installed game, or null (not found: the button is not offered). */
export function gameLauncher(env = process.env) {
    try {
        const dirs = findGameDirs(env);
        if (dirs.some((d) => /steamapps/i.test(d))) return {kind: 'steam', uri: `steam://rungameid/${STEAM_APP_ID}`};
        const epic = env.ProgramData && path.join(env.ProgramData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
        if (epic && dirs.length) {
            for (const f of readdirSync(epic).filter((n) => n.endsWith('.item'))) {
                try {
                    const m = JSON.parse(readFileSync(path.join(epic, f), 'utf8'));
                    if (/satisfactory/i.test(m.DisplayName || '') && /^[\w-]+$/.test(m.AppName || '')) return {
                        kind: 'epic',
                        uri: `com.epicgames.launcher://apps/${m.AppName}?action=launch&silent=true`
                    };
                } catch { /* unreadable manifest */
                }
            }
        }
    } catch { /* nothing found */
    }
    return null;
}

/** Opens the launcher URL like a double click would. */
export function launchGame(launcher = gameLauncher()) {
    if (!launcher) throw new Error('Satisfactory was not found on this PC.');
    spawn('cmd.exe', ['/c', 'start', '', launcher.uri], {detached: true, stdio: 'ignore', windowsHide: true}).unref();
    return launcher.kind;
}

/** Stops the running Satisfactory processes (force, with children). Resolves false when the game is not running. */
export async function quitGame() {
    const processes = await new Promise((resolve) => {
        execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], {windowsHide: true, maxBuffer: 8 * 1024 * 1024}, (err, out) => {
            if (err) return resolve([]);
            resolve(String(out).split(/\r?\n/)
                .map((l) => l.split(',')[0]?.replace(/"/g, ''))
                .filter((name) => name && GAME_EXE.test(name)));
        });
    });
    if (!processes.length) return false;
    await Promise.all(processes.map((name) => new Promise((resolve, reject) => {
        execFile('taskkill.exe', ['/IM', name, '/T', '/F'], {windowsHide: true}, (err) => {
            if (err) return reject(err);
            resolve();
        });
    })));
    return true;
}
