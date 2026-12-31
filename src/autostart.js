// Background watcher: starts the companion when the game has a given world loaded, stops it otherwise.
// Usage: node src/autostart.js [--session <world>] [--host http://127.0.0.1:8080] [--check 15] [--no-app] [--config <file>]
//                              [-- <companion args>]
// With each companion start it also opens the desktop map app (Electron, `--attach`), which closes by itself
// when the companion stops (with "app": false in the settings it shows a tray icon instead of a window).
// --no-app: companion only.
// --session: only start for this world (save session name); default: "world" in companion.config.json, else any world.
// Started hidden at Windows logon by `npm run autostart:install` (see scripts/autostart.js), or by the installer's
// Startup shortcut `Satiscope.exe --watch` (see electron/main.cjs).
import {spawn, execFile} from 'node:child_process';
import {createRequire} from 'node:module';
import {parseArgs} from 'node:util';
import {appendFileSync, mkdirSync, renameSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {fetchEndpoint, DEFAULT_HOST} from './frm.js';
import {loadConfig, USER_DIR} from './config.js';
import {loadedWorld, WindowRule} from './watchsession.js';
import {watchModels} from './gamemodels.js';
import {watchMod} from './modinstall.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Installed app (Satiscope.exe --watch runs this file through Electron as Node): the install folder may not be
// writable, so logs go to the user folder.
const PACKAGED = !!process.versions.electron;
const LOG_MAX = 5e6; // companion.log above this starts a new file
const GAME_EXE = /^FactoryGame.*-Win64-Shipping\.exe$/i;

const {values: opts, positionals} = parseArgs({
    allowPositionals: true,
    options: {
        session: {type: 'string'},
        host: {type: 'string'},
        config: {type: 'string'},
        check: {type: 'string', default: '15'},
        'no-app': {type: 'boolean', default: false},
    },
});
const cfg = loadConfig(opts.config);
opts.session ??= cfg.world || null;
opts.host ??= cfg.host || DEFAULT_HOST;
// The companion reads the same settings file; pass it on when it was given explicitly.
const companionArgs = opts.config && !positionals.includes('--config') ? ['--config', opts.config, ...positionals] : positionals;
const checkMs = Math.max(5, Number(opts.check) || 15) * 1000;

const logDir = PACKAGED && USER_DIR ? path.join(USER_DIR, 'logs') : path.join(ROOT, 'logs');
mkdirSync(logDir, {recursive: true});
const logFile = path.join(logDir, 'autostart.log');
const log = (msg) => {
    const line = `[${new Date().toISOString()}] ${msg}\n`;
    try {
        appendFileSync(logFile, line);
    } catch { /* ignore */
    }
    process.stdout.write(line);
};

export function gameRunning() {
    return new Promise((resolve) => {
        execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], {windowsHide: true, maxBuffer: 8 * 1024 * 1024}, (err, out) => {
            if (err) return resolve(false);
            resolve(String(out).split(/\r?\n/).some((l) => GAME_EXE.test(l.split(',')[0]?.replace(/"/g, '') ?? '')));
        });
    });
}

/** Loaded world name, or null when FRM is not answering. Only while no companion runs (src/watchsession.js). */
export async function currentSession(host) {
    try {
        const s = await fetchEndpoint('getSessionInfo', {host, timeoutMs: 5000});
        return (Array.isArray(s) ? s[0] : s)?.SessionName ?? null;
    } catch {
        return null;
    }
}

let child = null;
let appChild = null; // the map app this watcher opened; while it lives, never open a second one (a second Electron start only flashes the taskbar)
let missStreak = 0;
let lastState = '';
const windowRule = new WindowRule();
let failures = 0; // companion runs that ended in the first seconds (port taken, bad settings): back off instead of restarting every check
let nextStartAt = 0;

const portOf = () => {
    const i = companionArgs.indexOf('--port');
    return i >= 0 ? companionArgs[i + 1] : String(cfg.port);
};

function startCompanion(openWindow) {
    const out = path.join(logDir, 'companion.log');
    try {
        if (statSync(out).size > LOG_MAX) renameSync(out, path.join(logDir, 'companion.old.log'));
    } catch { /* no log yet */
    }
    // --headless keeps each poll's summary out of the log; it would also switch off --open and refuse --no-serve.
    const quiet = companionArgs.includes('--open') || companionArgs.includes('--no-serve') ? [] : ['--headless'];
    const args = [path.join(ROOT, 'src', 'index.js'), '--host', opts.host, ...quiet, ...companionArgs];
    const startedAt = Date.now();
    child = spawn(process.execPath, args, {cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
    const write = (d) => {
        try {
            appendFileSync(out, d);
        } catch { /* ignore */
        }
    };
    child.stdout.on('data', write);
    child.stderr.on('data', write);
    child.on('exit', (code) => {
        child = null;
        if (Date.now() - startedAt < 60000 && code !== null) {
            failures++;
            const wait = Math.min(15000 * 2 ** failures, 300000);
            nextStartAt = Date.now() + wait;
            log(`companion exited at once (code ${code}); trying again in ${Math.round(wait / 1000)} s (see companion.log)`);
        } else {
            failures = 0;
            log(`companion exited (code ${code})`);
        }
    });
    log(`started companion: ${companionArgs.join(' ')}`);
    if (!opts['no-app'] && openWindow) openApp();
}

function maybeStart(openWindow) {
    if (Date.now() < nextStartAt) return;
    startCompanion(openWindow);
}

// How to start the map app: the installed Satiscope.exe itself, else the Electron binary from the electron
// devDependency (plus the project folder), or null when it isn't installed.
function appCommand() {
    if (PACKAGED) return {exe: process.execPath, args: []};
    try {
        return {exe: createRequire(import.meta.url)('electron'), args: [ROOT]};
    } catch {
        return null;
    }
}

/** Opens the map app attached to the companion (it waits for the server and quits when the companion stops). */
function openApp() {
    const cmd = appCommand();
    if (!cmd) return log('map app not opened: electron is not installed (npm install)');
    if (appChild) return; // already open
    const port = portOf();
    const env = {...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const app = spawn(cmd.exe, [...cmd.args, '--attach', '--port', String(port)], {
        cwd: ROOT,
        env,
        detached: true,
        stdio: 'ignore'
    });
    appChild = app;
    app.on('error', (e) => {
        appChild = null;
        log(`map app failed to start: ${e.message}`);
    });
    app.on('exit', () => {
        appChild = null;
    });
    app.unref();
    log('opened the map app');
}

function stopCompanion(reason) {
    if (!child) return;
    log(`stopping companion: ${reason}`);
    child.kill();
}

function state(s) {
    if (s !== lastState) log(s);
    lastState = s;
}

async function tick() {
    if (!(await gameRunning())) {
        missStreak = 0;
        windowRule.reset();
        state('waiting for the game');
        return stopCompanion('game closed');
    }
    const {session, companion} = await loadedWorld({port: portOf(), ownChild: !!child, askFrm: () => currentSession(opts.host)});
    if (session && (!opts.session || session === opts.session)) {
        missStreak = 0;
        state(`world ${session} loaded`);
        if (!child) {
            if (companion) {
                windowRule.seen(session);
                state(`world ${session} loaded, a companion already runs on port ${portOf()}: using it`);
            } else maybeStart(windowRule.opens(session));
        }
    } else if (session) {
        windowRule.reset();
        state(`other world loaded (${session})`);
        stopCompanion(`world changed to ${session}`);
    } else {
        // FRM silent while the game runs: loading screen, main menu, or "/frm http start" not run yet.
        // Give it ~2 minutes before stopping a running companion (it rides out short gaps itself).
        missStreak++;
        state('game running, FRM not answering (main menu, loading, or run "/frm http start")');
        if (child && missStreak * checkMs >= 120000) stopCompanion('FRM silent for 2 minutes');
    }
}

async function loop() {
    try {
        await tick();
    } catch (e) {
        log(`watcher error: ${e?.message ?? e}`);
    }
    setTimeout(loop, checkMs);
}

process.on('SIGINT', () => {
    stopCompanion('watcher stopped');
    process.exit(0);
});
process.on('SIGTERM', () => {
    stopCompanion('watcher stopped');
    process.exit(0);
});
log(`watcher started (${opts.session ? `world "${opts.session}"` : 'any world'}, every ${checkMs / 1000} s)`);
loop();
watchModels({log}); // the 3D map's machine models, while the game is closed
watchMod({enabled: cfg.gameMod !== false, fetch: cfg.updates?.enabled !== false, log}); // our mod in the game, out again after a game update
