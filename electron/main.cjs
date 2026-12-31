// Desktop app for the factory map: runs the companion (src/index.js) behind an Electron window.
// Usage: npm run app -- [companion flags]   (--port picks the server port; default: "port" in the settings
// file, see src/config.js, else 8091)
// If a companion already answers on the port it is reused and left running when the window closes;
// one this app started is stopped with it.
// --attach (app only, used by the autostart watcher): never start a companion. Wait for one, open the window
// without taking focus from the game, and quit when that companion stops answering.
// --watch [watcher flags] (the installer's Startup shortcut): run the autostart watcher (src/autostart.js) through
// this binary as Node, detached, and exit. No window.
// Alerts: the app listens to the companion's alert events and shows each batch as a Windows toast (window and tray
// mode alike; not while the map window has focus). Clicking a toast opens the map on the problem.
// "app": false in the settings: no window. The map opens in the default browser and a tray icon stays while this
// app runs the companion (attached: the tray icon offers the map instead of opening anything over the game).
// Security: the renderer is sandboxed (contextIsolation, no nodeIntegration, sandbox, no preload). Only pages on
// http://127.0.0.1:<port> load in the app; http(s) links elsewhere open in the default browser. A friend's factory comes
// from a satiscope:// link, which the installer registers. The companion reads it; its page is never loaded here. The app never
// reads the FRM token; the companion stays bound to 127.0.0.1.
'use strict';
const {app, BrowserWindow, Menu, Tray, Notification, shell, dialog, screen, session, globalShortcut} = require('electron');
const {toastFor, SseParser} = require('./notify.cjs');
const {cornerPosition, circleRects} = require('./overlaywin.cjs');
const {quitCommand} = require('./quitscript.cjs');
const {restartWhenNotSharing} = require('./devrestart.cjs');
const {linkIn} = require('./friendlink.cjs');
const {spawn} = require('node:child_process');
const {parseArgs} = require('node:util');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const ROOT = path.join(__dirname, '..');
const LINUX = process.platform === 'linux';
const APPIMAGE = LINUX && app.isPackaged ? process.env.APPIMAGE : undefined;
const source = (file) => import(pathToFileURL(path.join(ROOT, 'src', file)).href);
const loginEntry = () => source('loginentry.js');
const guardService = () => source('guardservice.js'); // our game mod's systemd user service

// The AppImage's launcher adds --no-sandbox where the system forbids user namespaces. Never run that way.
if (LINUX && app.isPackaged && app.commandLine.hasSwitch('no-sandbox')) {
    dialog.showErrorBox('Satiscope', 'This system does not allow the sandbox Satiscope needs (unprivileged user namespaces).');
    process.exit(1);
}

if (process.argv.includes('--watch')) {
    const rest = process.argv.slice(process.argv.indexOf('--watch') + 1);
    const child = spawn(process.execPath, [path.join(ROOT, 'src', 'autostart.js'), ...rest], {
        cwd: ROOT,
        env: {...process.env, ELECTRON_RUN_AS_NODE: '1'},
        detached: !LINUX,
        stdio: LINUX ? 'inherit' : 'ignore',
        windowsHide: true,
    });
    if (!LINUX) {
        child.unref();
        process.exit(0);
    }
    // An AppImage is unmounted when its first process ends, so this one stays as long as the watcher does.
    app.disableHardwareAcceleration();
    app.on('will-quit', () => child.kill());
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill());
    child.on('exit', (code) => process.exit(code ?? 0));
    return;
}

// Linux: `Satiscope.AppImage --autostart on|off` (the Windows installer does this with a Startup shortcut).
const autostartAt = process.argv.indexOf('--autostart');
if (autostartAt > 0 && APPIMAGE) {
    const on = process.argv[autostartAt + 1] !== 'off';
    Promise.all([loginEntry(), guardService(), source('modinstall.js')]).then(async ([entry, guard, mod]) => {
        entry.stopWatchers();
        console.log(on ? `Installed: ${entry.installLoginEntry([APPIMAGE, '--watch'])}` : `Removed: ${entry.removeLoginEntry()}`);
        if (on) spawn(APPIMAGE, ['--watch'], {detached: true, stdio: 'ignore'}).unref();
        if (guard.syncGuard({appImage: APPIMAGE, enable: on}) === 'no-systemd') {
            console.log('No systemd user session: Satiscope\'s game mod stays out.');
        }
        if (!on) mod.describe(await mod.syncMod({wanted: false})).forEach((line) => console.log(line));
        app.exit(0);
    }).catch((e) => {
        console.error(e.message);
        app.exit(1);
    });
    return;
}

app.setName('Satiscope'); // userData folder: %APPDATA%/Satiscope (same for dev and packaged runs)
if (process.env.SATISCOPE_USER_DATA) app.setPath('userData', process.env.SATISCOPE_USER_DATA); // tests: a second instance with its own window state and single-instance lock

// --live (the "Satiscope (dev)" Start menu shortcut, see fixDevShortcut): what `npm run app` does in the project folder,
// without a console window. A Satiscope that already runs comes to the front instead.
if (process.argv.includes('--live') && !app.isPackaged) {
    if (app.requestSingleInstanceLock()) {
        app.releaseSingleInstanceLock();
        fs.mkdirSync(app.getPath('userData'), {recursive: true});
        const log = fs.openSync(path.join(app.getPath('userData'), 'dev-live.log'), 'w');
        spawn(process.execPath, [path.join(ROOT, 'scripts', 'dev-app.js')], {
            cwd: ROOT,
            env: {...process.env, ELECTRON_RUN_AS_NODE: '1'},
            detached: true,
            stdio: ['ignore', log, log],
            windowsHide: true,
        }).unref();
    }
    process.exit(0);
}
const INK = '#10151c';
const TITLE = 'Satiscope';
const ICON = path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png');
// A run from source has its own id, so its shortcuts never decide the installed app's taskbar icon.
const APP_ID = app.isPackaged ? 'local.satiscope' : 'local.satiscope.dev';

// Windows draws a taskbar button with the icon of the Start menu shortcut that carries the window's app id. From
// source, Electron makes such a shortcut itself (for toasts) with its own logo: give it ours. It is named after
// electron.exe: "Satiscope (dev).lnk" once scripts/dev-name.js has renamed that, "Electron.lnk" before. The shortcut
// as Electron makes it opens a bare Electron, so it also gets the arguments that start the live app (--live, above).
// Electron leaves a shortcut alone while its target, folder and ids match; the arguments aren't checked.
function fixDevShortcut() {
    if (app.isPackaged || process.platform !== 'win32') return;
    const programs = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const ours = (name) => {
        const lnk = path.join(programs, name);
        try {
            return shell.readShortcutLink(lnk).target.toLowerCase() === process.execPath.toLowerCase() ? lnk : null;
        } catch {
            return null; // no such shortcut
        }
    };
    const renamed = ours('Satiscope (dev).lnk');
    const old = ours('Electron.lnk');
    try {
        if (renamed && old) fs.rmSync(old); // two shortcuts with one id: the old name could still win
        const lnk = renamed || old;
        if (lnk) shell.writeShortcutLink(lnk, 'update', {appUserModelId: APP_ID, icon: ICON, iconIndex: 0, args: `"${ROOT}" --live`});
    } catch { /* locked or read-only */
    }
}

// Everything after `electron .` except --attach is for the companion. Only --port is read here (to know where to look).
// --updated comes from the installer's "Run Satiscope" after an update; it isn't a companion flag.
const rawArgs = process.argv.slice(app.isPackaged ? 1 : 2).filter((a) => a !== '.' && a !== '--updated' && a !== '--' && !/^satiscope:/i.test(a));
const startLink = linkIn(process.argv); // opened from a friend link; never logged, it holds their key
const ATTACH = rawArgs.includes('--attach');
const userArgs = rawArgs.filter((a) => a !== '--attach');
const companionArgs = userArgs;
const {values} = parseArgs({
    args: companionArgs,
    strict: false,
    options: {port: {type: 'string'}, config: {type: 'string'}}
});

// %APPDATA%\Satiscope, or ~/.config/Satiscope on Linux (userDir in src/config.js).
function userFolder() {
    const base = process.env.APPDATA || (LINUX && (process.env.XDG_CONFIG_HOME || (process.env.HOME && path.join(process.env.HOME, '.config'))));
    return base ? path.join(base, 'Satiscope') : null;
}

// Settings file (same lookup as src/config.js), for the port when no --port is given and for "app".
function readConfig() {
    const explicit = values.config || process.env.SATISCOPE_CONFIG;
    const files = explicit ? [path.resolve(explicit)]
        : [path.join(ROOT, 'companion.config.json'), userFolder() && path.join(userFolder(), 'config.json')].filter(Boolean);
    for (const f of files) {
        try {
            return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')) || {};
        } catch { /* next */
        }
    }
    return {};
}

const CFG = readConfig();
const PORT = Number(values.port) || Number(CFG.port) || 8091;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const USE_WINDOW = CFG.app !== false;

let companion = null; // child process, only when this app started it
let win = null;
let tray = null; // browser mode, and window mode once the map is up

// ---- companion ----
function getStatus(timeoutMs = 1500) {
    return new Promise((resolve) => {
        const req = http.get(`${ORIGIN}/api/status`, {timeout: timeoutMs}, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (d) => (body += d));
            res.on('end', () => {
                try {
                    const s = JSON.parse(body);
                    resolve(res.statusCode === 200 && s && typeof s === 'object' && 'online' in s ? s : null);
                } catch {
                    resolve(null);
                }
            });
        });
        req.on('timeout', () => req.destroy());
        req.on('error', () => resolve(null));
    });
}

// A demo companion shows recorded data and a live one the game: never mix them up (e.g. the installed app finding a
// leftover `npm run demo` on the same port).
function wantedMode() {
    return userArgs.includes('--demo') ? 'demo' : 'live';
}

function modeOf(status) {
    return status.mode ?? 'live'; // companions from before this check do not report a mode
}

function checkMode(status) {
    const has = modeOf(status);
    if (has !== wantedMode()) {
        throw new Error(`A ${has} companion is already running on port ${PORT}, but this app needs a ${wantedMode()} one. Stop it (or use another --port) and start Satiscope again.`);
    }
}

// Ask the companion on the port to stop (POST /api/stop, same guard as the settings), then wait until the port is free.
function askToStop() {
    return new Promise((resolve) => {
        const req = http.request(`${ORIGIN}/api/stop`, {
            method: 'POST',
            timeout: 3000,
            headers: {'Content-Type': 'application/json', Origin: ORIGIN},
        }, (res) => {
            res.resume();
            resolve(res.statusCode === 200);
        });
        req.on('timeout', () => req.destroy());
        req.on('error', () => resolve(false));
        req.end('{}');
    });
}

async function waitUntilGone(ms = 10000) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
        if (!(await getStatus(1000))) return true;
        await new Promise((r) => setTimeout(r, 200));
    }
    return false;
}

// A companion of the wrong kind holds the port (e.g. a leftover `npm run demo` when the installed app starts): offer to
// close it so this app can start its own. Returns true when the port is free.
async function offerToReplace(status) {
    const has = modeOf(status);
    const want = wantedMode();
    const {response} = await dialog.showMessageBox({
        type: 'question',
        title: TITLE,
        message: `A ${has} companion is already running on port ${PORT}.`,
        detail: `This app shows the ${want === 'live' ? 'game' : 'demo data'}. Close the ${has} companion and start a ${want} one?`,
        buttons: [`Close it and start ${want}`, 'Cancel'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
    });
    if (response !== 0) return false;
    if (!(await askToStop()) || !(await waitUntilGone())) {
        throw new Error(`The ${has} companion on port ${PORT} did not stop. Close it yourself (or use another --port) and start Satiscope again.`);
    }
    return true;
}

function startCompanion() {
    // Electron's own binary runs plain Node with ELECTRON_RUN_AS_NODE, so no separate node.exe is needed.
    const child = spawn(process.execPath, [path.join(ROOT, 'src', 'index.js'), ...companionArgs], {
        cwd: ROOT,
        env: {...process.env, ELECTRON_RUN_AS_NODE: '1', SATISCOPE_PARENT_PID: String(process.pid)},
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => process.stdout.write(d));
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.on('exit', (code) => {
        if (companion === child) companion = null;
        console.log(`[app] companion exited (code ${code})`);
    });
    return child;
}

function stopCompanion() {
    if (!companion) return;
    companion.kill();
    companion = null;
}

// --attach: wait up to 2 min for the watcher's companion, then follow it.
async function attachCompanion() {
    const deadline = Date.now() + 120000;
    let found;
    while (!(found = await getStatus(1000))) {
        if (Date.now() > deadline) throw new Error(`No companion answered on ${ORIGIN} within 2 minutes.`);
        await new Promise((r) => setTimeout(r, 1000));
    }
    checkMode(found);
    console.log(`[app] attached to the companion on ${ORIGIN}`);
}

function followCompanion() {
    let misses = 0;
    const check = async () => {
        misses = (await getStatus(2000)) ? 0 : misses + 1;
        if (misses >= 3) {
            console.log('[app] companion stopped; closing');
            return app.quit();
        }
        setTimeout(check, 5000);
    };
    setTimeout(check, 5000);
}

async function ensureCompanion() {
    if (ATTACH) return attachCompanion();
    const running = await getStatus();
    if (running && modeOf(running) !== wantedMode()) {
        if (!(await offerToReplace(running))) checkMode(running); // cancelled: the same error as before
    } else if (running) {
        console.log(`[app] reusing the companion already running on ${ORIGIN}`);
        return;
    }
    companion = startCompanion();
    const child = companion;
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
        if (child.exitCode !== null) {
            // Another one (the autostart watcher's) may have taken the port just before ours: use that.
            const other = await getStatus(5000);
            if (other) return checkMode(other);
            throw new Error(`The companion stopped while starting (code ${child.exitCode}). Is port ${PORT} taken?`);
        }
        if (await getStatus(1000)) return;
        await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`The companion did not answer on ${ORIGIN} within 30 s.`);
}

// ---- live reload (from source only) ----
// A rebuilt web app (public/app, written by `vite build --watch`, see scripts/dev-app.js) reloads the window; a change
// in src/ restarts the companion when this app started it, then reloads. While sharing is on that restart waits.
async function sharingOn() {
    const res = await fetch(`${ORIGIN}/api/share`, {signal: AbortSignal.timeout(2000)});
    if (!res.ok) return false;
    const d = await res.json();
    return d.on === true || d.sharing?.length > 0; // any world
}

function watchSource() {
    if (app.isPackaged) return;
    let timer = null;
    let restart = false;
    const reload = () => { if (win && !win.isDestroyed()) win.webContents.reloadIgnoringCache(); };
    const restartCompanion = () => {
        if (quitting) return;
        if (!companion) return reload();
        console.log('[app] source changed, restarting the companion');
        const old = companion;
        companion = null;
        old.once('exit', async () => {
            companion = startCompanion();
            const child = companion;
            for (let i = 0; i < 300 && child.exitCode === null; i++) {
                if (await getStatus(1000)) break;
                await new Promise((r) => setTimeout(r, 100));
            }
            reload();
        });
        old.kill();
    };
    const askRestart = restartWhenNotSharing({sharing: sharingOn, restart: restartCompanion, log: (m) => console.log(`[app] ${m}`)});
    const fire = () => {
        timer = null;
        const doRestart = restart;
        restart = false;
        if (doRestart && companion) askRestart();
        else reload();
    };
    const hit = (isSrc) => (_e, name) => {
        if (isSrc && !/\.(js|json)$/.test(String(name || ''))) return;
        if (isSrc) restart = true;
        clearTimeout(timer);
        timer = setTimeout(fire, 400);
    };
    for (const [dir, isSrc] of [['public', false], ['src', true]]) {
        try { fs.watch(path.join(ROOT, dir), {recursive: true}, hit(isSrc)); } catch { /* not watchable */ }
    }
}

// ---- window state ----
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function loadBounds() {
    try {
        const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
        const area = screen.getDisplayMatching(s.bounds).workArea;
        const visible = s.bounds.x < area.x + area.width - 50 && s.bounds.x + s.bounds.width > area.x + 50 &&
            s.bounds.y >= area.y - 10 && s.bounds.y < area.y + area.height - 50;
        return visible ? s : null;
    } catch {
        return null;
    }
}

function saveBounds(w) {
    try {
        fs.mkdirSync(path.dirname(stateFile()), {recursive: true});
        fs.writeFileSync(stateFile(), JSON.stringify({bounds: w.getNormalBounds(), maximized: w.isMaximized()}));
    } catch { /* not fatal */
    }
}

// ---- security ----
const isLocal = (url) => {
    try {
        return new URL(url).origin === ORIGIN;
    } catch {
        return false;
    }
};
const openOutside = (url) => {
    try {
        if (['http:', 'https:'].includes(new URL(url).protocol)) shell.openExternal(url);
    } catch { /* ignore malformed */
    }
};
const WEB_PREFS = {contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false};

function harden(contents) {
    contents.on('will-navigate', (e, url) => {
        // The app's own caption buttons: /__window/minimize | maximize | close. Never a real page.
        const act = isLocal(url) && /^\/__window\/(minimize|maximize|close)$/.exec(new URL(url).pathname)?.[1];
        if (act) {
            e.preventDefault();
            const w = BrowserWindow.fromWebContents(contents);
            if (!w) return;
            if (act === 'minimize') w.minimize();
            else if (act === 'maximize') (w.isMaximized() ? w.unmaximize() : w.maximize());
            else w.close();
            return;
        }
        // The app page's answer to a question or message about a friend's factory (web/src/sharedview.jsx).
        const [, answer, asked] = (isLocal(url) && /^\/__window\/(addshared|dismiss)(?:\/([\w-]{16}))?$/.exec(new URL(url).pathname)) || [];
        if (answer) {
            e.preventDefault();
            if (contents !== win?.webContents) return;
            if (answer === 'addshared') addShared(asked);
            else dismissShared();
            return;
        }
        if (isLocal(url)) return;
        e.preventDefault();
        openOutside(url);
    });
    contents.on('will-redirect', (e, url) => {
        if (!isLocal(url)) e.preventDefault();
    });
    contents.on('will-attach-webview', (e) => e.preventDefault());
    // Links to the app's own address with target=_blank open as app windows; anything else goes to the browser.
    contents.setWindowOpenHandler(({url}) => {
        if (isLocal(url)) {
            return {
                action: 'allow',
                overrideBrowserWindowOptions: {
                    backgroundColor: INK,
                    icon: ICON,
                    autoHideMenuBar: true,
                    webPreferences: WEB_PREFS
                },
            };
        }
        openOutside(url);
        return {action: 'deny'};
    });
    // Developer shortcuts while running from source.
    if (!app.isPackaged) {
        contents.on('before-input-event', (e, input) => {
            if (input.type !== 'keyDown') return;
            const k = input.key.toLowerCase();
            if (k === 'f5' || (input.control && k === 'r')) {
                contents.reload();
                e.preventDefault();
            }
            if (k === 'f12' || (input.control && input.shift && k === 'i')) {
                contents.toggleDevTools();
                e.preventDefault();
            }
        });
    }
}

// ---- factories friends share (src/friendfactories.js keeps and reads them; one shows as the world shared:<id>) ----
// What the app's own page has to ask or say about it. It only goes from here to the page (web/src/sharedview.jsx). The
// page answers through /__window/ (harden above). The link holds the friend's key, so it stays here, in pending.
const ui = {ask: null, notice: null};
let pending = null; // {id, link}: waits for the answer to ui.ask

function sendShared() {
    if (!win) return;
    // While a page loads this waits for it, and did-finish-load sends it again.
    win.webContents.executeJavaScript(`window.satiscopeShared = ${JSON.stringify(ui)}; window.dispatchEvent(new Event('satiscope-shared')); 0`).catch(() => {});
}

function pushShared(patch) {
    Object.assign(ui, patch);
    sendShared();
}

async function tellShared(message, detail) {
    if (win) return pushShared({ask: null, notice: {message, detail}});
    await dialog.showMessageBox({type: 'info', title: TITLE, message, detail, buttons: ['OK'], noLink: true});
}

/** POST to the companion's own API, as its page would. It may have to ask the link service and the host first. */
async function askCompanion(route, body) {
    const r = await fetch(`${ORIGIN}/api/${route}`, {
        method: 'POST', headers: {'Content-Type': 'application/json', Origin: ORIGIN}, body: JSON.stringify(body), signal: AbortSignal.timeout(60000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Something went wrong');
    return d;
}

/** Switch to a friend's factory, as picking it in the world switcher does. */
async function openShared(id) {
    try {
        if (ui.notice) pushShared({notice: null}); // an earlier message
        await askCompanion('worlds/view', {world: `shared:${id}`});
        if (!win) openInBrowser();
    } catch (e) {
        await tellShared('Could not open the shared factory', e.message);
    }
}

let asking = false; // any website can open satiscope:// links: one question at a time
async function handleLink(link) {
    if (!link || asking) return;
    asking = true;
    try {
        const f = await askCompanion('friend-factories/preview', {link});
        if (!f.known) {
            if (win) {
                pending = {id: f.id, link};
                return pushShared({notice: null, ask: {id: f.id, host: f.host}}); // addShared or dismissShared goes on from here
            }
            const {response} = await dialog.showMessageBox({
                type: 'question', title: TITLE, noLink: true, defaultId: 1, cancelId: 1,
                message: 'Add this shared factory?',
                detail: `It is shared from ${f.host}. Add it only if you know who sent the link.`,
                buttons: ['Add and open', 'Cancel'],
            });
            if (response !== 0) return;
            await askCompanion('friend-factories/add', {link});
        }
        await openShared(f.id);
    } catch (e) {
        await tellShared('Could not add the shared factory', e.message);
    } finally {
        if (!pending) asking = false;
    }
}

/** Add and open: only for the factory the question is about. */
async function addShared(id) {
    if (!pending || pending.id !== id) return;
    const {link} = pending;
    pending = null;
    try {
        await askCompanion('friend-factories/add', {link});
        await openShared(id);
    } catch (e) {
        await tellShared('Could not add the shared factory', e.message);
    } finally {
        asking = false;
        pushShared({ask: null});
    }
}

function dismissShared() {
    if (!ui.ask) return pushShared({notice: null});
    if (!pending) return; // already being added
    pending = null;
    asking = false;
    pushShared({ask: null});
}

// ---- alerts: Windows toasts ----
const toasts = new Set(); // shown toasts, kept referenced so their click still arrives
let quitting = false;

function openTarget(hash) {
    // #show=<alert> becomes the app's map route, which hands the alert on to the map page
    const url = `${ORIGIN}/${hash.replace(/^#show=/, '#/map?show=')}`;
    if (!win) return shell.openExternal(url); // browser mode
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    win.loadURL(url); // same page: only the hash changes
}

function showAlerts(list) {
    // Only a window with focus shows the alert alone. Autostart opens it behind the game, where its own notification
    // (web/src/App.jsx) is not seen until you switch back.
    if (win && win.isVisible() && win.isFocused()) return;
    const t = toastFor(list);
    if (!t) return;
    const n = new Notification({title: t.title, body: t.body, icon: ICON});
    toasts.add(n);
    n.on('click', () => {
        toasts.delete(n);
        openTarget(t.hash);
    });
    n.on('close', () => toasts.delete(n));
    n.show();
}

function listenForAlerts() {
    if (!Notification.isSupported()) return;
    let timer = null;
    const retry = () => {
        if (timer || quitting) return;
        timer = setTimeout(() => {
            timer = null;
            connect();
        }, 5000);
    };
    const connect = () => {
        const req = http.get(`${ORIGIN}/api/events?only=alerts`, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                return retry();
            }
            const parser = new SseParser((event, data) => event === 'alerts' && showAlerts(data));
            res.setEncoding('utf8');
            res.on('data', (d) => parser.push(d));
            res.on('end', retry);
            res.on('error', retry);
        });
        req.on('error', retry);
    };
    connect();
}

// ---- minimap overlay ----
// A second, small window above the game: the map centred on the player (#/overlay, web/src/pages/Overlay.jsx). It is a
// separate window of this app and never touches the game. It shows over borderless and windowed fullscreen, not over
// exclusive fullscreen. Options live in the companion's settings (key overlay); this follows them over SSE `settings`.
let overlay = null; // BrowserWindow
let overlayOpts = null; // the options last read
let overlayKey = null; // the hotkey registered now

function apiJson(method, pathname, body) {
    return new Promise((resolve) => {
        const data = body ? JSON.stringify(body) : null;
        const req = http.request(`${ORIGIN}${pathname}`, {
            method,
            timeout: 3000,
            headers: data ? {'Content-Type': 'application/json', Origin: ORIGIN, 'Content-Length': Buffer.byteLength(data)} : {},
        }, (res) => {
            let text = '';
            res.setEncoding('utf8');
            res.on('data', (d) => (text += d));
            res.on('end', () => {
                try {
                    resolve(JSON.parse(text));
                } catch {
                    resolve(null);
                }
            });
        });
        req.on('error', () => resolve(null));
        req.on('timeout', () => req.destroy());
        if (data) req.write(data);
        req.end();
    });
}

const closeOverlay = () => {
    if (overlay && !overlay.isDestroyed()) overlay.destroy();
    overlay = null;
};

function placeOverlay(o) {
    const d = o.monitor === 'primary' ? screen.getPrimaryDisplay() : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const pos = cornerPosition(d.workArea, o.size, o.corner);
    overlay.setBounds({...pos, width: o.size, height: o.size});
}

function applyOverlay(o) {
    overlayOpts = o;
    // Hotkey: shows or hides the overlay through the companion's setting, so the Settings page follows.
    if (o.hotkey !== overlayKey) {
        if (overlayKey) globalShortcut.unregister(overlayKey);
        overlayKey = null;
        try {
            if (globalShortcut.register(o.hotkey, () => apiJson('POST', '/api/settings', {overlay: {enabled: !overlayOpts?.enabled}}))) overlayKey = o.hotkey;
            else console.log(`[app] overlay hotkey ${o.hotkey} is taken by another program`);
        } catch (e) {
            console.log(`[app] overlay hotkey: ${e.message}`);
        }
    }
    if (!o.enabled) return closeOverlay();
    if (!overlay || overlay.isDestroyed()) {
        overlay = new BrowserWindow({
            width: o.size, height: o.size, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
            resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
            skipTaskbar: true, focusable: false, hasShadow: false, icon: ICON, webPreferences: WEB_PREFS,
        });
        overlay.setAlwaysOnTop(true, 'screen-saver'); // above a borderless fullscreen game
        overlay.once('ready-to-show', () => overlay && overlay.showInactive());
        overlay.on('closed', () => {
            overlay = null;
        });
        overlay.loadURL(`${ORIGIN}/#/overlay`);
    }
    placeOverlay(o);
    overlay.setOpacity(o.opacity / 100);
    overlay.setIgnoreMouseEvents(!!o.clickThrough);
    overlay.setShape(o.shape === 'round' ? circleRects(o.size) : []);
}

function watchOverlay() {
    const read = () => apiJson('GET', '/api/settings').then((d) => d?.overlay && applyOverlay(d.overlay));
    read();
    let timer = null;
    const retry = () => {
        if (timer || quitting) return;
        timer = setTimeout(() => {
            timer = null;
            connect();
        }, 5000);
    };
    const connect = () => {
        const req = http.get(`${ORIGIN}/api/events?only=settings`, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                return retry();
            }
            read();
            const parser = new SseParser((event, data) => event === 'settings' && data?.overlay && applyOverlay(data.overlay));
            res.setEncoding('utf8');
            res.on('data', (d) => parser.push(d));
            res.on('end', retry);
            res.on('error', retry);
        });
        req.on('error', retry);
    };
    connect();
}

// ---- browser mode ("app": false) ----
const openInBrowser = () => shell.openExternal(`${ORIGIN}/`);

// Stops every Satiscope process of this install: the window, the companion and the autostart watcher (they are all
// Satiscope.exe). Ending only the window from the taskbar leaves the watcher and companion running.
function quitEverything() {
    if (LINUX) {
        loginEntry().then(({stopWatchers}) => stopWatchers()).finally(() => app.quit());
        return;
    }
    const cmd = quitCommand({exe: process.execPath, root: ROOT});
    try {
        spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', cmd], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true
        }).unref();
    } catch { /* fall back to a plain quit */
    }
    app.quit();
}

// Window mode: a tray icon with a way to quit everything, since closing the window leaves the watcher running.
function createWindowTray() {
    if (tray) return;
    tray = new Tray(ICON);
    tray.setToolTip(TITLE);
    const show = () => {
        if (!win) return;
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
    };
    tray.setContextMenu(Menu.buildFromTemplate([
        {label: `Open ${TITLE}`, click: show},
        {type: 'separator'},
        {label: `Quit ${TITLE} completely`, click: quitEverything},
    ]));
    tray.on('click', show);
}

function createTray(ownCompanion) {
    tray = new Tray(ICON);
    tray.setToolTip(`${TITLE}: map at ${ORIGIN}`);
    tray.setContextMenu(Menu.buildFromTemplate([
        {label: 'Open map in browser', click: openInBrowser},
        {type: 'separator'},
        {label: ownCompanion ? `Quit ${TITLE}` : 'Hide this icon', click: () => app.quit()},
        ...(ownCompanion ? [] : [{label: `Quit ${TITLE} completely`, click: quitEverything}]),
    ]));
    tray.on('click', openInBrowser);
    tray.on('balloon-click', openInBrowser);
}

async function browserMode() {
    try {
        await ensureCompanion();
    } catch (e) {
        stopCompanion();
        if (ATTACH) console.log(`[app] ${e.message}`);
        else dialog.showErrorBox(TITLE, e.message);
        app.quit();
        return;
    }
    if (ATTACH) {
        // Started with the game: offer the map without opening anything over it.
        createTray(false);
        tray.displayBalloon({title: TITLE, content: 'Map ready, click to open'});
        listenForAlerts();
        followCompanion();
        return;
    }
    if (startLink) await handleLink(startLink);
    else openInBrowser();
    if (companion) {
        createTray(true);
        listenForAlerts();
    } // keep the companion this app started until Quit
    else app.quit(); // another process runs it (autostart); the browser tab was all that was asked for
}

// ---- app ----
function createWindow() {
    const saved = loadBounds();
    win = new BrowserWindow({
        title: TITLE,
        icon: ICON,
        width: 1400,
        height: 900,
        minWidth: 720,
        minHeight: 480,
        ...(saved?.bounds ?? {}),
        show: false,
        backgroundColor: INK, // no white flash before the map paints
        autoHideMenuBar: true,
        // No native frame: the app draws its own title bar and caption buttons (web/src/main.jsx, #titlebar), which ask
        // for minimise, maximise and close through /__window/<action> (harden() below catches it).
        frame: false,
        webPreferences: WEB_PREFS,
    });
    if (saved?.maximized) win.maximize();
    win.on('page-title-updated', (e) => e.preventDefault());
    // Opened by autostart while the game runs: show it without taking focus from the game.
    win.once('ready-to-show', () => (ATTACH ? win.showInactive() : win.show()));
    win.webContents.on('did-finish-load', sendShared);
    win.on('close', () => saveBounds(win));
    win.on('closed', () => {
        win = null;
        app.quit(); // model windows go with the map
    });
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.setAppUserModelId(APP_ID);
    app.on('second-instance', (_e, argv) => {
        const link = linkIn(argv);
        if (!USE_WINDOW) return link ? handleLink(link) : openInBrowser();
        if (!win) return;
        if (win.isMinimized()) win.restore();
        win.focus();
        handleLink(link);
    });
    app.on('web-contents-created', (_e, contents) => harden(contents));
    app.whenReady().then(async () => {
        Menu.setApplicationMenu(null);
        fixDevShortcut();
        // A moved or renamed AppImage: point the autostart entry and the mod's service at this one.
        if (APPIMAGE) {
            loginEntry().then(({refreshLoginEntry}) => refreshLoginEntry(APPIMAGE))
                .then(guardService).then(({syncGuard}) => syncGuard({appImage: APPIMAGE})).catch(() => {});
        }
        // The map needs no camera, microphone, notifications or the like. The one exception is writing to the clipboard
        // (the Copy buttons), for the app's own page only: not for frames inside it, such as plugin pages.
        const copying = (permission, url, mainFrame) => {
            try {
                return permission === 'clipboard-sanitized-write' && mainFrame === true && new URL(url).origin === `http://127.0.0.1:${PORT}`;
            } catch {
                return false;
            }
        };
        session.defaultSession.setPermissionRequestHandler((_wc, perm, cb, details) => cb(copying(perm, details?.requestingUrl, details?.isMainFrame)));
        session.defaultSession.setPermissionCheckHandler((_wc, perm, origin, details) => copying(perm, details?.requestingUrl || origin, details?.isMainFrame));
        if (!USE_WINDOW) return browserMode();
        // Started by hand: build the (hidden) window while the companion starts, so the map loads the moment it answers.
        // Attached: no window until the companion is there, since it may take minutes.
        if (!ATTACH) createWindow();
        try {
            await ensureCompanion();
        } catch (e) {
            stopCompanion();
            if (ATTACH) console.log(`[app] ${e.message}`); // no dialog over the game
            else dialog.showErrorBox(TITLE, e.message);
            app.quit();
            return;
        }
        if (ATTACH) createWindow();
        if (!win) return; // closed while the companion started
        win.loadURL(`${ORIGIN}/`);
        listenForAlerts();
        watchOverlay();
        watchSource();
        createWindowTray();
        handleLink(startLink);
        if (ATTACH) followCompanion();
    });
    // Closing the map closes the app (and the companion, if this app started it).
    app.on('window-all-closed', () => app.quit());
    app.on('will-quit', () => {
        quitting = true;
        globalShortcut.unregisterAll();
        stopCompanion();
    });
    process.on('exit', stopCompanion);
}
