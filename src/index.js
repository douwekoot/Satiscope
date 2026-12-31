// Entry point: poll FRM, print a summary plus rule-based tips per cycle.
// Usage: npm start -- [--interval 30] [--host http://127.0.0.1:8080] [--history 10] [--once] [--no-push]
// Map (steps 4-5):
//   --port 8091        local web server on 127.0.0.1 (app at /). --no-serve disables it.
//   --open             open the map in the default browser.
//   --save-dir <dir>   where to look for .sav files when the game isn't running (default: the game's save folder, on Linux its Proton one).
// --compare: read every endpoint from our mod and from FRM, list what differs (compare-report.json beside the settings, or
//   --compare-out <file>), then stop. For work on the mod. It starts the companion itself, so it never runs beside one.
// --demo: replay the recorded FRM data in test/fixtures (no game, any OS); no save fallback. See src/demo.js.
// --demo-menu (with --demo): simulate the game running at its main menu, where FRM is unreachable.
// --demo-alerts (with --demo): a looping script of problems (fuse, batteries, derailed train, full storage), each lasting two polls,
//   with every alert kind on and no cooldown, to try the Windows toasts.
// --headless: core only, for a service or a phone/browser client: no per-poll summary on the console, no --open, no window
//   (everything stays in the HTTP API, see docs/client-api.md). The polling, alerts, tips and history live in src/core.js.
// --config <file>: settings file (default: companion.config.json, then %APPDATA%\Satiscope\config.json).
//   Flags override the file; see src/config.js and companion.config.example.json.

import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {spawn} from 'node:child_process';
import {DEFAULT_HOST} from './frm.js';
import {loadConfig, settingsFile, ROOT, USER_DIR} from './config.js';
import {formatReport} from './compare.js';
import {startCore} from './core.js';

const {values: opts} = parseArgs({
    options: {
        config: {type: 'string'},
        host: {type: 'string'},
        interval: {type: 'string'},
        history: {type: 'string', default: '10'},
        once: {type: 'boolean', default: false},
        port: {type: 'string'},
        'no-serve': {type: 'boolean', default: false},
        open: {type: 'boolean', default: false},
        headless: {type: 'boolean', default: false},
        'save-dir': {type: 'string'},
        demo: {type: 'boolean', default: false},
        'demo-menu': {type: 'boolean', default: false},
        'demo-alerts': {type: 'boolean', default: false},
        'demo-update': {type: 'boolean', default: false},
        'demo-board': {type: 'boolean', default: false}, // the shared Work board in memory (the browser tests of sharing); without it --demo keeps Work in the browser
        'no-push': {type: 'boolean', default: false}, // kept: push is off unless the config key push is true
        push: {type: 'boolean', default: false}, // turn on FRM's WebSocket push for this run (crashes FRM before the fix for issue 337)
        compare: {type: 'boolean', default: false},
        'compare-out': {type: 'string'},
    },
});

let cfg;
try {
    cfg = loadConfig(opts.config);
} catch (e) {
    console.error(e.message);
    process.exit(1);
}
if (cfg.file) console.log(`Settings: ${cfg.file}`);
// Before the defaults are filled in: the configured port is what keeps a second companion (and its FRM requests) out.
if (opts.compare && (opts.once || opts['no-serve'] || opts.port || opts.demo || opts.push)) {
    console.error('--compare cannot be combined with --once, --no-serve, --port, --push or --demo.');
    process.exit(1);
}
opts.host ??= cfg.host || DEFAULT_HOST;
opts.interval ??= String(cfg.interval);
opts.port ??= String(cfg.port);
opts['save-dir'] ??= cfg.saveDir || undefined;

const intervalS = Number(opts.interval);
if (!(intervalS >= 5)) {
    console.error('--interval must be a number of seconds >= 5');
    process.exit(1);
}
if ((opts['demo-alerts'] || opts['demo-update'] || opts['demo-board']) && !opts.demo) {
    console.error('--demo-alerts, --demo-update and --demo-board need --demo.');
    process.exit(1);
}
if (opts['demo-menu'] && !opts.demo) {
    console.error('--demo-menu needs --demo.');
    process.exit(1);
}
if (opts['demo-menu'] && opts['demo-alerts']) {
    console.error('--demo-menu cannot be combined with --demo-alerts.');
    process.exit(1);
}
if (opts.headless && opts['no-serve']) {
    console.error('--headless serves the API for its clients; it cannot be combined with --no-serve.');
    process.exit(1);
}

const port = Number(opts.port);
let core;
try {
    core = await startCore({
        host: opts.host,
        intervalS,
        push: !opts['no-push'] && (opts.push || cfg.push === true),
        historySize: opts.history,
        port,
        serve: !opts['no-serve'],
        once: opts.once,
        saveDir: opts['save-dir'],
        gameMod: cfg.gameMod,
        areas: cfg.areas,
        areaEdits: cfg.areaEdits,
        dedicated: cfg.server,
        floorNames: cfg.floorNames,
        alerts: cfg.alerts,
        history: cfg.history,
        forecast: cfg.forecast,
        overlay: cfg.overlay,
        backups: cfg.backups,
        share: cfg.share,
        updates: cfg.updates,
        plugins: cfg.plugins,
        settingsFile: settingsFile(cfg),
        demo: opts.demo,
        demoMenu: opts['demo-menu'],
        demoAlerts: opts['demo-alerts'],
        demoUpdate: opts['demo-update'],
        demoBoard: opts['demo-board'],
        printSummary: !opts.headless && !opts.compare,
        log: (line) => console.log(line),
        onStop: () => shutdown(),
    });
} catch (e) {
    console.error(e.message);
    process.exit(1);
}
if (core.server) {
    console.log(`App: http://127.0.0.1:${port}/   API: http://127.0.0.1:${port}/api/status`);
    if (opts.open && !opts.headless) spawn('cmd.exe', ['/c', 'start', '', `http://127.0.0.1:${port}/`], {
        windowsHide: true,
        detached: true,
        stdio: 'ignore'
    }).unref();
}

if (opts.compare) {
    const file = path.resolve(opts['compare-out'] ?? path.join(USER_DIR ?? ROOT, 'compare-report.json'));
    let failed = false;
    try {
        const report = await core.compare();
        writeFileSync(file, JSON.stringify(report, null, 2));
        console.log(formatReport(report).join('\n'));
        console.log(`Every difference: ${file}`);
    } catch (e) {
        failed = true;
        console.error(`Could not compare (${e.message}). The game must be running with both our mod and FRM.`);
    }
    await core.stop();
    process.exit(failed ? 1 : 0);
}

if (opts.once) {
    await core.finished;
    await core.stop();
    process.exit(0);
}

async function shutdown() {
    await core.stop();
    console.log('\nStopped.');
    process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Started by the desktop app: stop when the app is gone, however it ended (Task Manager included).
const parentPid = Number(process.env.SATISCOPE_PARENT_PID);
if (parentPid > 0) {
    setInterval(() => {
        try {
            process.kill(parentPid, 0);
        } catch (e) {
            if (e.code === 'ESRCH') shutdown();
        }
    }, 2000).unref();
}
