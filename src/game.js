// The game itself: is it running, and how to start it (Steam or Epic). Used by the "Play Satisfactory" button.
// Starting goes through the launcher's own URL (the same as its "Play" button), never the game's exe.
import {execFile, spawn} from 'node:child_process';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {STEAM_APP_ID, findGameDirs} from './deps.js';

const GAME_EXE = /^FactoryGame.*-Win64-Shipping\.exe$/i;

/**
 * The game's processes as [{name, pid}], or null when they can't be listed. On Linux the game runs under Proton, so
 * its process is found by the Windows path it was started with.
 */
export function gameProcesses({platform = process.platform, procDir = '/proc'} = {}) {
    if (platform === 'linux') {
        try {
            return Promise.resolve(readdirSync(procDir).filter((n) => /^\d+$/.test(n)).flatMap((n) => {
                try {
                    const [exe] = readFileSync(path.join(procDir, n, 'cmdline'), 'utf8').split('\0');
                    const name = exe.split(/[\\/]/).pop();
                    return GAME_EXE.test(name) ? [{name, pid: Number(n)}] : [];
                } catch {
                    return []; // gone, or another user's
                }
            }));
        } catch {
            return Promise.resolve(null);
        }
    }
    return new Promise((resolve) => {
        execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], {windowsHide: true, maxBuffer: 8 * 1024 * 1024}, (err, out) => {
            if (err) return resolve(null);
            resolve(String(out).split(/\r?\n/)
                .map((l) => l.split(',').map((c) => c.replace(/"/g, '')))
                .filter(([name]) => GAME_EXE.test(name ?? ''))
                .map(([name, pid]) => ({name, pid: Number(pid)})));
        });
    });
}

/** `unknown` is the answer when the process list cannot be read (default false; a guard passes true to stay safe). */
export async function gameRunning(unknown = false, options) {
    const processes = await gameProcesses(options);
    return processes === null ? unknown : processes.length > 0;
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
export function launchGame(launcher = gameLauncher(), platform = process.platform) {
    if (!launcher) throw new Error('Satisfactory was not found on this PC.');
    const [cmd, args] = platform === 'linux' ? ['xdg-open', [launcher.uri]] : ['cmd.exe', ['/c', 'start', '', launcher.uri]];
    const child = spawn(cmd, args, {detached: true, stdio: 'ignore', windowsHide: true});
    child.on('error', () => {}); // no opener: the button then does nothing rather than end the companion
    child.unref();
    return launcher.kind;
}

/** Stops the running Satisfactory processes (force, with children). Resolves false when the game is not running. */
export async function quitGame({platform = process.platform, procDir, kill = process.kill.bind(process)} = {}) {
    const processes = await gameProcesses({platform, procDir}) ?? [];
    if (!processes.length) return false;
    if (platform === 'linux') {
        for (const {pid} of processes) kill(pid, 'SIGKILL');
        return true;
    }
    await Promise.all(processes.map(({name}) => new Promise((resolve, reject) => {
        execFile('taskkill.exe', ['/IM', name, '/T', '/F'], {windowsHide: true}, (err) => {
            if (err) return reject(err);
            resolve();
        });
    })));
    return true;
}
