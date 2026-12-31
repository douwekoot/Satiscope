// Start at login on Linux and Steam Deck: an XDG autostart entry that runs the autostart watcher (src/autostart.js).
// Desktop sessions only: the Steam Deck's Game Mode does not read these entries.
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const WATCHER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'autostart.js');

export function loginEntryFile(env = process.env) {
    const base = env.XDG_CONFIG_HOME || (env.HOME && path.join(env.HOME, '.config'));
    return base ? path.join(base, 'autostart', 'satiscope.desktop') : null;
}

// One argument of an Exec line. Desktop Entry spec: quote it, escape " ` $ and \ for the quoting, then double every
// backslash for the string value; % starts a field code.
const quoteArg = (arg) => `"${String(arg).replace(/["`$\\]/g, '\\$&').replace(/\\/g, '\\\\').replace(/%/g, '%%')}"`;

export const desktopEntry = (argv) => ['[Desktop Entry]', 'Type=Application', 'Name=Satiscope',
    'Comment=Starts Satiscope with Satisfactory', `Exec=${argv.map(quoteArg).join(' ')}`, 'Terminal=false', ''].join('\n');

const read = (file) => {
    try {
        return readFileSync(file, 'utf8');
    } catch {
        return null;
    }
};

export function installLoginEntry(argv, env = process.env) {
    const file = loginEntryFile(env);
    if (!file) throw new Error('HOME is not set');
    if (argv.some((a) => /[\r\n]/.test(a))) throw new Error('A line break cannot go in an autostart entry');
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, desktopEntry(argv));
    return file;
}

/** True while our entry is there and not switched off; `appImage`: only an entry an AppImage wrote. */
export function loginEntryOn(env = process.env, appImage = false) {
    const file = loginEntryFile(env);
    const text = file && read(file);
    return !!text && !/^Hidden=true$/m.test(text) && (!appImage || /^Exec=.*"--watch"$/m.test(text));
}

export function removeLoginEntry(env = process.env) {
    const file = loginEntryFile(env);
    if (file) rmSync(file, {force: true});
    return file;
}

/** An AppImage that was moved or renamed: point its own entry at where it is now. An entry switched off stays. */
export function refreshLoginEntry(appImage, env = process.env) {
    const file = loginEntryFile(env);
    if (!appImage || !file || !existsSync(file)) return false;
    const text = read(file);
    const exec = text?.match(/^Exec=.*"--watch"$/m)?.[0];
    const now = desktopEntry([appImage, '--watch']).match(/^Exec=.*$/m)[0];
    if (!exec || exec === now) return false;
    writeFileSync(file, text.replace(exec, () => now));
    return true;
}

// The watcher of this install. An AppImage is mounted at a new place on every start, so any mounted one counts.
const isWatcher = (arg) => arg === WATCHER || /\/\.mount_[^/]+\/resources\/app\/src\/autostart\.js$/.test(arg);

/** Ends running watchers (their companion follows); returns their pids. */
export function stopWatchers({procDir = '/proc', kill = process.kill.bind(process)} = {}) {
    return readdirSync(procDir).filter((n) => /^\d+$/.test(n)).map(Number).filter((pid) => {
        if (pid === process.pid) return false;
        try {
            if (!readFileSync(path.join(procDir, String(pid), 'cmdline'), 'utf8').split('\0').some(isWatcher)) return false;
            kill(pid, 'SIGTERM');
            return true;
        } catch {
            return false; // gone, or another user's
        }
    });
}
