// Optional settings file, so the companion fits any world and install without editing code.
// Looked up in this order (first one found wins):
//   1. --config <file>  (or the SATISCOPE_CONFIG environment variable)
//   2. companion.config.json in the project folder
//   3. %APPDATA%\Satiscope\config.json  (works for the packaged app too)
// Every key is optional; command-line flags override the file. See companion.config.example.json.
import {readFileSync, existsSync, writeFileSync, mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {OVERLAY_DEFAULTS} from './overlay.js';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULTS = {
    world: null, // autostart: only start for this world (session name); null = any world
    gameMod: true, // put Satiscope's mod in the game while Satiscope starts with Windows (src/modinstall.js); false takes it out
    host: 'http://127.0.0.1:8080', // Ficsit Remote Monitoring web server
    port: 8091, // local map server (always bound to 127.0.0.1)
    interval: 10, // seconds between polls (a poll takes ~100 ms on localhost); with push, the spacing of the short history
    push: false, // off until an FRM release has the fix for issue 337 (docs/decisions.md); true: FRM's WebSocket pushes each cycle (uWS.PushCycle) instead of polling, HTTP polling stays as the fallback
    saveDir: null, // where .sav files live; null = %LOCALAPPDATA%\FactoryGame\Saved\SaveGames
    app: true, // desktop app: the map in its own window; false = in the default browser (tray icon instead of a window)
    areas: {}, // Work layer options, see src/areas.js DEFAULTS
    alerts: {}, // Windows toasts: on/off per kind, quiet hours, reminders; see src/alerts.js ALERT_DEFAULTS
    history: {enabled: true, retentionDays: 30, sampleSeconds: 60}, // saved metrics for graphs (src/history.js); retentionDays 0 = off
    forecast: {windowMin: 60, watchMinutes: 240, warnMinutes: 60}, // power outlook thresholds (src/forecast.js)
    server: {}, // dedicated server: host, port, fingerprint, backups, alerts; see src/serverwatch.js SERVER_DEFAULTS
    updates: {}, // update check and install: enabled, auto, repo, checkHours, channel; see src/updater.js UPDATE_DEFAULTS
    share: {}, // sharing with friends: port, autoOffHours, showInventory, expiryDays, cloudflared; see src/share.js SHARE_DEFAULTS
    backups: {}, // local save backups: enabled, intervalMin, keep, dir; see src/backups.js BACKUP_DEFAULTS
    plugins: {}, // plugins: checkList (fetch the curated list), items per plugin id (enabled, granted, settings); see src/plugins/host.js
};

/** %APPDATA%\Satiscope on Windows; $XDG_CONFIG_HOME/Satiscope or ~/.config/Satiscope on Linux, where Electron puts it too. */
export function userDir(env = process.env, platform = process.platform) {
    if (env.APPDATA) return path.join(env.APPDATA, 'Satiscope');
    if (platform !== 'linux') return null;
    const base = env.XDG_CONFIG_HOME || (env.HOME && path.join(env.HOME, '.config'));
    return base ? path.join(base, 'Satiscope') : null;
}

// Per-user folder: settings file, window state, and the world map image the installer downloads.
export const USER_DIR = userDir();

export function configPaths(explicit = process.env.SATISCOPE_CONFIG) {
    if (explicit) return [path.resolve(explicit)];
    const list = [path.join(ROOT, 'companion.config.json')];
    if (USER_DIR) list.push(path.join(USER_DIR, 'config.json'));
    return list;
}

/** Settings merged over DEFAULTS, plus `file` (the file used, or null). Throws on unreadable JSON. */
export function loadConfig(explicit) {
    const paths = configPaths(explicit);
    const file = paths.find((p) => existsSync(p)) ?? null;
    if (explicit && !file) throw new Error(`Config file not found: ${paths[0]}`);
    let raw = {};
    if (file) {
        try {
            raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
        } catch (e) {
            throw new Error(`Could not read ${file}: ${e.message}`);
        }
    }
    return {
        ...DEFAULTS, ...raw,
        areas: {...DEFAULTS.areas, ...(raw.areas || {})},
        alerts: {...DEFAULTS.alerts, ...(raw.alerts || {})},
        history: {...DEFAULTS.history, ...(raw.history || {})},
        forecast: {...DEFAULTS.forecast, ...(raw.forecast || {})},
        overlay: {...OVERLAY_DEFAULTS, ...(raw.overlay || {})},
        backups: {...DEFAULTS.backups, ...(raw.backups || {})},
        updates: {...DEFAULTS.updates, ...(raw.updates || {})},
        server: {...DEFAULTS.server, ...(raw.server || {})},
        share: {...DEFAULTS.share, ...(raw.share || {})},
        plugins: {...DEFAULTS.plugins, ...(raw.plugins || {})},
        file
    };
}

/** Where settings changed in the app are saved: the file in use, else %APPDATA%\\Satiscope\\config.json (null without a per-user folder). */
export function settingsFile(cfg) {
    return cfg?.file ?? (USER_DIR ? path.join(USER_DIR, 'config.json') : null);
}

/** Set one top-level key in a settings file, keeping every other key as it is. */
export function saveSetting(file, key, value) {
    let raw = {};
    if (existsSync(file)) raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) || {};
    raw[key] = value;
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
}

/** Where the saved history lives: %APPDATA%\Satiscope\history.sqlite, else history.sqlite in the project folder (gitignored). */
export function historyFile() {
    return path.join(USER_DIR ?? ROOT, 'history.sqlite');
}
