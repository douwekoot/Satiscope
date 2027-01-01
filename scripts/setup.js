// Setup step of the Windows installer (build/satiscope.iss runs it through Satiscope.exe as Node after copying
// the files). Also usable from source: node scripts/setup.js [options]
//   --app 1|0          desktop app (map in its own window) or the default browser          -> "app"
//   --world <name>     autostart only for this world; empty = any (or SATISCOPE_SETUP_WORLD) -> "world"
//   --frm-port <n>     FRM web server port                                                  -> "host"
//   --port <n>         local map port                                                       -> "port"
//   --frm              install the FRM mod when it's missing (Satisfactory Mod Manager too, if needed)
//   --frm-autostart    switch on FRM's web server autostart in the game's settings
//   --frm-push         no longer changes anything: push stays off until an FRM release fixes issue 337
//   --map              download the world map image to %APPDATA%\Satiscope\assets
//   --firewall         block the FRM port inbound (asks for administrator permission)
//   --progress         also print a line per step for the installer's window: "@begin|<step>" when it starts and
//                      "@ok|<step>|", "@todo|<step>|<title>|<detail>" or "@warn|<step>|<title>|<detail>" when it ends.
//                      When FRM waits in the Mod Manager, its "@todo" line goes on with the link that opens it there and
//                      the folders the mod can land in, so the installer sees when it is added
//   --config <file>    settings file to write (default %APPDATA%\Satiscope\config.json)
// Only the keys given are changed; the rest of the settings file stays. A failed step is reported and the next
// one still runs, so the installer never fails on an optional extra. Log: %APPDATA%\Satiscope\logs\setup.log.
import {
    readFileSync,
    writeFileSync,
    mkdirSync,
    existsSync,
    appendFileSync,
    copyFileSync,
    createWriteStream
} from 'node:fs';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {parseArgs} from 'node:util';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {USER_DIR} from '../src/config.js';
import {
    findGameDirs, frmFolder, frmInstalledIn, smmInstalled, withFrmAutostart,
    FRM_INSTALL_URI, SMM_RELEASE_API, SMM_SETUP_ASSET, SMM_SIGNER,
} from '../src/deps.js';
import {describe, startsWithWindows, syncMod} from '../src/modinstall.js';
import {fetchWorldMap, fetchResourceIcons, RESOURCE_ICONS} from './fetch-map.js';

const {values: opts} = parseArgs({
    options: {
        app: {type: 'string'},
        world: {type: 'string'},
        'frm-port': {type: 'string'},
        port: {type: 'string'},
        frm: {type: 'boolean', default: false},
        'frm-autostart': {type: 'boolean', default: false},
        'frm-push': {type: 'boolean', default: false},
        map: {type: 'boolean', default: false},
        firewall: {type: 'boolean', default: false},
        progress: {type: 'boolean', default: false},
        config: {type: 'string'},
    },
});
if (!USER_DIR) throw new Error('APPDATA is not set');
const UA = {'User-Agent': 'satiscope-setup'};

const logFile = path.join(USER_DIR, 'logs', 'setup.log');
mkdirSync(path.dirname(logFile), {recursive: true});
const log = (msg) => {
    console.log(msg);
    try {
        appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
    } catch { /* ignore */
    }
};
const ps = (script) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true
}).trim();
const psLit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const portOf = (v, fallback) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 && n < 65536 ? n : fallback;
};

// The installer's window shows these lines, so they are plain ASCII without "|". A step returns nothing when it went
// well, todo() when the player has something left to do and warn() when its part is missing.
const say = (...parts) => {
    if (opts.progress) console.log(`@${parts.map((p) => String(p).replace(/[|\r\n]/g, ' ')).join('|')}`);
};
const todo = (title, detail, more = []) => ({kind: 'todo', title, detail, more});
const warn = (title, detail) => ({kind: 'warn', title, detail});

async function step(id, name, fn, failed) {
    say('begin', id);
    let result;
    try {
        result = await fn();
    } catch (e) {
        log(`${name}: ${e?.message ?? e}`);
        result = failed;
    }
    say(result?.kind ?? 'ok', id, result?.title ?? '', result?.detail ?? '', ...(result?.more ?? []));
}

// ---- Satiscope's own mod ----
// Right away, not only when the watcher first looks: switching "start with the game" off stops the watcher, and the
// mod may not stay without it. No line in the installer's window.
async function gameMod() {
    try {
        let cfg = {};
        try {
            cfg = JSON.parse(readFileSync(path.join(USER_DIR, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
        } catch { /* defaults */
        }
        describe(await syncMod({wanted: cfg.gameMod !== false && startsWithWindows()})).forEach(log);
    } catch (e) {
        log(`Satiscope's mod: ${e.message}`);
    }
}

// ---- settings ----
// A host on another PC, set by hand, stays: the installer only asks for the port.
function withPort(host, port) {
    try {
        const url = new URL(host);
        if (/^https?:$/.test(url.protocol)) {
            url.port = port;
            return url.href.replace(/\/$/, '');
        }
    } catch { /* none yet, or not an address */
    }
    return `http://127.0.0.1:${port}`;
}

function writeSettings() {
    const file = opts.config ? path.resolve(opts.config) : path.join(USER_DIR, 'config.json');
    let cfg = {};
    try {
        cfg = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
    } catch (e) {
        if (e.code !== 'ENOENT') { // unreadable or broken: keep a copy before it is replaced
            try {
                copyFileSync(file, `${file}.broken-${Date.now()}`);
                log(`Settings file could not be read, copy kept: ${file}.broken-*`);
            } catch { /* nothing to copy */
            }
        }
    }
    const world = opts.world ?? process.env.SATISCOPE_SETUP_WORLD;
    if (opts.app !== undefined) cfg.app = opts.app !== '0';
    if (world !== undefined) cfg.world = world.trim() || null;
    if (opts['frm-port']) cfg.host = withPort(cfg.host, portOf(opts['frm-port'], 8080));
    if (opts.port) cfg.port = portOf(opts.port, 8091);
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, `${JSON.stringify(cfg, null, 2)}\n`);
    log(`Settings saved: ${file}`);
}

// ---- FRM through Satisfactory Mod Manager ----
async function installSmm() {
    const rel = await (await fetch(SMM_RELEASE_API, {headers: UA})).json();
    const asset = rel.assets?.find((a) => a.name === SMM_SETUP_ASSET);
    if (!asset) throw new Error(`no ${SMM_SETUP_ASSET} in the latest Mod Manager release`);
    const file = path.join(tmpdir(), `satiscope-${Date.now()}-${SMM_SETUP_ASSET}`);
    log(`Downloading Satisfactory Mod Manager ${rel.tag_name}…`);
    const res = await fetch(asset.browser_download_url, {headers: UA});
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
    // Run it only when it is exactly the published file and signed by the Mod Manager's signer.
    const want = String(asset.digest || '').replace(/^sha256:/, '');
    const got = createHash('sha256').update(readFileSync(file)).digest('hex');
    if (want && want !== got) throw new Error('the download does not match the release checksum; not run');
    const sig = ps(`$s = Get-AuthenticodeSignature -LiteralPath ${psLit(file)}; "$($s.Status)|$($s.SignerCertificate.Subject)"`);
    const [status, subject] = sig.split('|');
    if (status !== 'Valid' || !SMM_SIGNER.test(subject)) throw new Error(`the download isn't validly signed (${status}); not run`);
    log('Running the Mod Manager installer…');
    spawnSync(file, [], {stdio: 'ignore'});
}

const FRM_MISSING = warn('Ficsit Remote Monitoring isn\'t installed', 'Satisfactory Mod Manager wasn\'t installed. Run this installer again to add the mod.');

async function ensureFrm() {
    const games = findGameDirs();
    if (!games.length) {
        log('Satisfactory not found (Steam or Epic). Install FRM later with Satisfactory Mod Manager.');
        return warn('Ficsit Remote Monitoring isn\'t installed', 'Satisfactory wasn\'t found on this PC. Install the game, then run this installer again.');
    }
    if (games.some(frmInstalledIn)) {
        log('FRM mod: installed.');
        return undefined;
    }
    if (!smmInstalled()) await installSmm();
    if (!smmInstalled()) {
        log('Satisfactory Mod Manager is not installed; install FRM with it later (https://smm.ficsit.app/).');
        return FRM_MISSING;
    }
    // The Mod Manager asks to confirm, then installs FRM (and the mod loader) into the game's profile.
    // Not explorer.exe: when the smmanager:// handler is not registered yet, Explorer opens the Documents folder instead.
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', FRM_INSTALL_URI], {detached: true, stdio: 'ignore'}).unref();
    log('FRM mod: opened in Satisfactory Mod Manager. Click Install there.');
    return todo('Click Install in Satisfactory Mod Manager', 'That adds Ficsit Remote Monitoring to the game.',
        [FRM_INSTALL_URI, ...games.map(frmFolder)]);
}

function gameRunning() {
    try {
        return /FactoryGame/i.test(execFileSync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
            encoding: 'utf8',
            windowsHide: true
        }));
    } catch {
        return false;
    }
}

// One FRM entry in the game's GameUserSettings.ini; nothing else in the file is read out or changed (it holds the FRM
// token). The original file is backed up once per run, before the first change.
let iniBackedUp = false;

function frmSetting(label, edit, done, manual) {
    const local = process.env.LOCALAPPDATA;
    const ini = local && path.join(local, 'FactoryGame', 'Saved', 'Config', 'Windows', 'GameUserSettings.ini');
    if (!ini || !existsSync(ini)) {
        log(`${label}: start the game once, then ${manual}`);
        return todo('Turn on FRM\'s web server', 'Start the game once, then turn it on in Options, Mods, Ficsit Remote Monitoring.');
    }
    if (gameRunning()) {
        log(`${label}: not changed while the game runs (it would overwrite it). ${manual[0].toUpperCase()}${manual.slice(1)}`);
        return todo('Turn on FRM\'s web server', 'The game is running, so turn it on there in Options, Mods, Ficsit Remote Monitoring.');
    }
    const next = edit(readFileSync(ini, 'utf8'));
    if (!next) {
        log(`${label}: already ${done}.`);
        return undefined;
    }
    if (!iniBackedUp) copyFileSync(ini, `${ini}.satiscope-backup`);
    iniBackedUp = true;
    writeFileSync(ini, next);
    log(`${label}: ${done} (the game settings were backed up next to GameUserSettings.ini).`);
    return undefined;
}

const frmAutostart = () => frmSetting('FRM autostart', withFrmAutostart, 'on',
    'turn it on in Options → Mods → Ficsit Remote Monitoring.');
// ---- extras ----
async function worldMap() {
    const out = path.join(USER_DIR, 'assets', 'world-map.jpg');
    if (!existsSync(out)) {
        const size = await fetchWorldMap(out);
        log(`World map: saved ${(size / 1e6).toFixed(1)} MB.`);
    } else log('World map: already downloaded.');
    const res = path.join(USER_DIR, 'assets', 'res');
    // One by one: an install from before an icon was added to the list has the rest already.
    const missing = RESOURCE_ICONS.filter((name) => !existsSync(path.join(res, `${name}.png`)));
    if (missing.length) log(`Resource icons: saved ${await fetchResourceIcons(res, missing)}.`);
}

function firewall() {
    const port = portOf(opts['frm-port'], 8080);
    const name = `Block FRM ${port} inbound`;
    if (ps(`if (Get-NetFirewallRule -DisplayName ${psLit(name)} -ErrorAction SilentlyContinue) { 'yes' }`) === 'yes') {
        return log(`Firewall: "${name}" already exists.`);
    }
    const rule = `New-NetFirewallRule -DisplayName ${psLit(name)} -Direction Inbound -Protocol TCP -LocalPort ${port} -Action Block -ErrorAction Stop`;
    // Elevated child (UAC prompt); declining it or a rule that could not be made throws, which step() reports.
    ps(`$ErrorActionPreference = 'Stop'; $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',${psLit(rule)}; exit $p.ExitCode`);
    log(`Firewall: "${name}" added.`);
}

await step('settings', 'Settings', writeSettings,
    warn('Your choices weren\'t saved', 'Satiscope uses its defaults. You can change them in Settings.'));
if (!opts.config) await gameMod(); // a settings file of its own is a test or a second setup: the game stays as is
if (opts.frm) await step('frm', 'FRM mod', ensureFrm, FRM_MISSING);
if (opts['frm-autostart']) {
    await step('web', 'FRM autostart', frmAutostart,
        warn('FRM\'s web server isn\'t on', 'Turn it on in the game, in Options, Mods, Ficsit Remote Monitoring.'));
}
if (opts['frm-push']) log('FRM push cycle: left as it is, push waits for the FRM fix (issue 337).');
if (opts.map) {
    await step('map', 'World map', worldMap,
        warn('The world map wasn\'t downloaded', 'The map has a plain background until you run this installer again.'));
}
if (opts.firewall) {
    await step('firewall', 'Firewall', firewall,
        warn('FRM\'s port isn\'t blocked', 'Windows didn\'t add the firewall rule. Run this installer again to block it.'));
}
