// Entry point: poll FRM, print a summary plus rule-based tips per cycle.
// Usage: npm start -- [--interval 30] [--host http://127.0.0.1:8080] [--history 10] [--once]
// Map (steps 4-5):
//   --port 8091        local web server on 127.0.0.1 (app at /, old map at /map, tip feed at /tips). --no-serve disables it.
//   --open             open the map in the default browser.
//   --save-dir <dir>   where to look for .sav files when the game isn't running (default: LOCALAPPDATA).
// --demo: replay the recorded FRM data in test/fixtures (no game, any OS); no save fallback. See src/demo.js.
// --demo-alerts (with --demo): a looping script of problems (fuse, batteries, derailed train, full storage), each lasting two polls,
//   with every alert kind on and no cooldown, to try the Windows toasts.
// --config <file>: settings file (default: companion.config.json, then %APPDATA%\Satiscope\config.json).
//   Flags override the file; see src/config.js and companion.config.example.json.

import { parseArgs } from 'node:util';
import { Poller } from './poller.js';
import { DEFAULT_HOST } from './frm.js';
import { analyze, formatSummary, healthOf } from './analysis.js';
import { TipEngine } from './tips.js';
import { AlertEngine } from './alerts.js';
import { CompanionServer } from './server.js';
import { loadSaveLayers } from './save.js';
import { loadConfig, settingsFile } from './config.js';
import { spawn } from 'node:child_process';

const { values: opts } = parseArgs({
  options: {
    config: { type: 'string' },
    host: { type: 'string' },
    interval: { type: 'string' },
    history: { type: 'string', default: '10' },
    once: { type: 'boolean', default: false },
    port: { type: 'string' },
    'no-serve': { type: 'boolean', default: false },
    open: { type: 'boolean', default: false },
    'save-dir': { type: 'string' },
    demo: { type: 'boolean', default: false },
    'demo-alerts': { type: 'boolean', default: false },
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
opts.host ??= cfg.host || DEFAULT_HOST;
opts.interval ??= String(cfg.interval);
opts.port ??= String(cfg.port);
opts['save-dir'] ??= cfg.saveDir || undefined;

const intervalS = Number(opts.interval);
if (!(intervalS >= 5)) {
  console.error('--interval must be a number of seconds >= 5');
  process.exit(1);
}


// Loaded only for --demo: packaged builds leave out test/fixtures, which demo.js reads.
let fetchFn; // undefined: the real FRM client
if (opts.demo) {
  try {
    fetchFn = (await import('./demo.js')).createDemoFetch({ alerts: opts['demo-alerts'], stepMs: 2 * intervalS * 1000 });
  } catch {
    console.error('--demo needs the recorded data in test/fixtures (run it from the source checkout).');
    process.exit(1);
  }
}
if (opts.demo) console.log('Demo mode: replaying recorded FRM data, not the game.');
if (opts['demo-alerts'] && !opts.demo) {
  console.error('--demo-alerts needs --demo.');
  process.exit(1);
}
if (opts['demo-alerts']) console.log(`Demo alerts: a new problem every ${4 * intervalS} s, each lasting two polls.`);

// Persistence thresholds are time-based so they don't depend on --interval:
// a machine must be idle/unpowered for ~1 min, a train stopped for ~2 min (waiting at a signal is normal).
const tips = new TipEngine({
  idlePolls: Math.max(2, Math.ceil(60 / intervalS)),
  trainPolls: Math.max(3, Math.ceil(120 / intervalS)),
});

// Windows toasts (shown by the desktop app). Demo alerts: every kind on, each scripted problem fires every loop.
const alerts = new AlertEngine(opts['demo-alerts']
  ? { ...cfg.alerts, enabled: true, fuse: true, batteryLow: true, batteryEmpty: true, derailed: true, storageFull: true, clearMin: 0, quietHours: null }
  : cfg.alerts);

// ---- local server (map + tip feed) ----
const port = Number(opts.port);
const serveOn = !opts['no-serve'] && !opts.once;
let server = null;
if (serveOn) {
  server = new CompanionServer({
    port,
    frmHost: opts.host,
    areaOpts: cfg.areas,
    alertEngine: alerts,
    settingsFile: opts.demo ? null : settingsFile(cfg), // demo: panel changes last until the companion stops
    fetchFn,
    loadSave: opts.demo ? null : () => loadSaveLayers({ dir: opts['save-dir'] }),
  });
  try {
    await server.listen();
    server.warm(); // map layers (FRM, or the newest save) start loading before the first page asks for them
    console.log(`App: http://127.0.0.1:${port}/   Old map: http://127.0.0.1:${port}/map   Tip feed: http://127.0.0.1:${port}/tips`);
  } catch (e) {
    console.error(`Could not start the local server on 127.0.0.1:${port} (${e.code || e.message}). Use --port or --no-serve.`);
    process.exit(1);
  }
  if (opts.open) spawn('cmd.exe', ['/c', 'start', '', `http://127.0.0.1:${port}/`], { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
}

const poller = new Poller({
  host: opts.host,
  intervalMs: intervalS * 1000,
  historySize: Number(opts.history) || 10,
  fetchFn,
});

const ts = () => new Date().toLocaleTimeString();

poller.on('online', () => {
  console.log(`[${ts()}] Connected to ${opts.demo ? 'the demo data' : `FRM at ${opts.host}`}`);
  server?.setOnline(true);
});
poller.on('offline', (err) => {
  server?.setOnline(false);
  console.log(`[${ts()}] FRM unreachable (${err.message}). Is the game running and did you run "/frm http start"?`);
  if (opts.once) {
    poller.stop();
    process.exit(0);
  }
});
poller.on('retry', ({ delayMs }) => console.log(`[${ts()}] Retrying in ${Math.round(delayMs / 1000)} s`));

poller.on('snapshot', (snap, history) => {
  const summary = analyze(history);
  const text = formatSummary(summary);
  console.log(`[${ts()}] poll ${snap.durationMs} ms | history ${history.length}`);
  console.log(text);
  for (const [e, msg] of Object.entries(snap.errors)) console.log(`  ! ${e}: ${msg}`);
  // Paused game: data is frozen, so trains look stuck and nothing changes. Show the summary, no tips.
  const session = [].concat(snap.data.getSessionInfo ?? [])[0];
  const health = healthOf(summary, { paused: !!session?.IsPaused, world: session?.SessionName ?? null });
  const raised = alerts.update(summary, { paused: !!session?.IsPaused });
  for (const a of raised) console.log(`  alert: ${a.title}${a.reminder ? ' (still)' : ''}`);
  server?.addAlerts(raised);
  if (session?.IsPaused) {
    console.log('  (game paused: tips on hold)');
    server?.updateSnapshot(snap, `${text}\n(game paused)`, health);
    if (opts.once) { poller.stop(); process.exit(0); }
    return;
  }
  const fresh = tips.update(summary);
  for (const tip of fresh) console.log(`  tip: ${tip.text}`);
  server?.updateSnapshot(snap, text, health);
  server?.addTips(fresh);
  if (opts.once) {
    poller.stop();
    process.exit(0);
  }
});

process.on('SIGINT', () => {
  poller.stop();
  server?.close();
  console.log('\nStopped.');
  process.exit(0);
});

poller.start();
