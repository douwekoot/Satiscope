// Linux and Steam Deck: the systemd user service that looks after our game mod (src/modguard.js). The XDG autostart
// entry (src/loginentry.js) only runs in a desktop session; a user service also runs in the Deck's Game Mode.
// Before every start and after every stop it runs a small shell script that takes the mod out, so a Satiscope that
// was deleted, moved or can't start never leaves an old mod behind.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {userDir} from './config.js';
import {loginEntryOn} from './loginentry.js';
import {FOLDER_LIST, MARKER, UPLUGIN, availablePackages} from './modinstall.js';

export const GUARD_UNIT = 'satiscope-guard.service';
const CLEANUP = 'mod-out.sh';
const GUARD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'modguard.js');

// Only the .uplugin goes: without it the game loads nothing. Only where our marker is, never through a link.
export const cleanupScript = () => `#!/bin/sh
# Takes Satiscope's mod out of the folders listed in $1. Written by Satiscope (src/guardservice.js).
[ -f "$1" ] || exit 0
while IFS= read -r dir; do
    if [ ! -L "$dir" ] && [ -f "$dir/${MARKER}" ]; then rm -f -- "$dir/${UPLUGIN}"; fi
done < "$1"
exit 0
`;

/** What runs modguard.js: from source Node itself, from an AppImage the AppImage as Node (its inside moves each start). */
export const guardCommand = (appImage) => appImage
    ? {
        argv: [appImage, '-e', "const p=require('node:path');import(require('node:url').pathToFileURL(p.join(p.dirname(process.execPath),'resources','app','src','modguard.js')).href)"],
        env: {ELECTRON_RUN_AS_NODE: '1'},
    }
    : {argv: [process.execPath, GUARD], env: {}};

// A quoted word of a unit file: C-style escapes, and % starts a specifier. ':' on the Exec lines keeps $ as it is.
const word = (s) => `"${String(s).replace(/[\\"]/g, '\\$&').replace(/%/g, '%%')}"`;

export function guardUnit({argv, env = {}}, script, list) {
    if ([...argv, ...Object.values(env), script, list].some((s) => /[\r\n]/.test(s))) throw new Error('A line break cannot go in a service file');
    const cleanup = `-:/bin/sh ${word(script)} ${word(list)}`;
    return ['[Unit]', 'Description=Satiscope game mod guard', 'StartLimitIntervalSec=0', '',
        '[Service]',
        ...Object.entries({...env, SATISCOPE_GUARD: '1'}).map(([k, v]) => `Environment=${word(`${k}=${v}`)}`),
        `ExecStartPre=${cleanup}`, `ExecStart=:${argv.map(word).join(' ')}`, `ExecStopPost=${cleanup}`,
        'Restart=always', 'RestartSec=30', 'Nice=10', '',
        '[Install]', 'WantedBy=default.target', ''].join('\n');
}

export function guardUnitFile(env = process.env) {
    const base = env.XDG_CONFIG_HOME || (env.HOME && path.join(env.HOME, '.config'));
    return base ? path.join(base, 'systemd', 'user', GUARD_UNIT) : null;
}

const systemctl = (...args) => execFileSync('systemctl', ['--user', ...args], {stdio: 'ignore', timeout: 20000});

const read = (file) => {
    try {
        return readFileSync(file, 'utf8');
    } catch {
        return null;
    }
};

/**
 * Writes the service and starts it. A service that is already there is only brought up to date: switched off stays off,
 * unless `enable` (the user just switched autostart on). False without a systemd user session: the mod then stays out.
 */
export function installGuard(command, {env = process.env, run = systemctl, enable = false} = {}) {
    const unit = guardUnitFile(env);
    const data = userDir(env, 'linux');
    if (!unit || !data) return false;
    const script = path.join(data, CLEANUP);
    // The service gets the user manager's environment, which may not have a shell's own config folder.
    const extra = env.XDG_CONFIG_HOME ? {XDG_CONFIG_HOME: env.XDG_CONFIG_HOME} : {};
    const text = guardUnit({argv: command.argv, env: {...command.env, ...extra}}, script, path.join(data, FOLDER_LIST));
    const had = read(unit);
    // Also when the service stays as it is: a new version's script, or one that was deleted.
    mkdirSync(data, {recursive: true});
    if (read(script) !== cleanupScript()) writeFileSync(script, cleanupScript());
    if (had === text && !enable) return true;
    mkdirSync(path.dirname(unit), {recursive: true});
    writeFileSync(unit, text);
    try {
        run('daemon-reload');
        if (had === null || enable) run('enable', GUARD_UNIT);
        run(had === null || enable ? 'restart' : 'try-restart', GUARD_UNIT);
        return true;
    } catch {
        removeGuard({env, run});
        return false;
    }
}

/**
 * Makes the service follow the autostart switch. `enable`: the user just switched it on. 'on', 'off', 'no-mod' (this
 * build ships no mod, so there is nothing to guard) or 'no-systemd'.
 */
export function syncGuard({appImage, enable = false, env = process.env, run = systemctl,
    packages = availablePackages(userDir(env, 'linux'))} = {}) {
    if (!loginEntryOn(env, !!appImage)) {
        removeGuard({env, run});
        return 'off';
    }
    if (!packages.length) return 'no-mod';
    return installGuard(guardCommand(appImage), {env, run, enable}) ? 'on' : 'no-systemd';
}

/** Stops and removes the service; stopping it takes the mod out. */
export function removeGuard({env = process.env, run = systemctl} = {}) {
    const unit = guardUnitFile(env);
    if (!unit || !existsSync(unit)) return false;
    try {
        run('disable', '--now', GUARD_UNIT);
    } catch { /* no user session: nothing runs */
    }
    rmSync(unit, {force: true});
    try {
        run('daemon-reload');
    } catch { /* as above */
    }
    return true;
}
