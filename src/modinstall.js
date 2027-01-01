// Puts our own game mod, Foreman (github.com/douwekoot/Foreman), into Satisfactory for Steam and Epic, and takes it out again.
// Design and reasons: docs/satiscope-mod.md, "Automatic install".
//
// A plugin whose code doesn't fit the game stops the game from starting, so:
// - the mod is only put in when the installed game is the build the package was made for;
// - only while something takes a stale mod out again: on Windows the autostart watcher, so only while Satiscope
//   starts with Windows; on Linux the guard service (src/guardservice.js), which alone puts the mod in;
// - the game only loads a folder that holds a .uplugin file, so that file is written last and removed first;
// - as soon as Steam or Epic has an update waiting the mod comes out, before the new game lands.
// Only a folder with our marker file is ever changed: a copy put there by hand is left alone.
// Usage: node src/modinstall.js --remove   (the uninstaller and `npm run autostart:uninstall`)
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, lstatSync, readdirSync, readFileSync, watch} from 'node:fs';
import {copyFile, mkdir, readFile, rename, rm, rmdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {USER_DIR} from './config.js';
import {STEAM_APP_ID, findGameDirs} from './deps.js';
import {gameRunning} from './game.js';
import {takeLock} from './gamemodels.js';
import {downloadedPackageDirs, fetchSignedMod} from './modfetch.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MOD_REF = 'Foreman';
// The mod's name before 2.0. A copy of ours under it would fight Foreman for the port.
const OLD_REF = 'SatiscopeLink';
export const MARKER = 'satiscope-mod.json';
export const UPLUGIN = `${MOD_REF}.uplugin`;
/** Every mod folder we may have written, one a line, in the data folder. The Linux guard's clean-up script reads it. */
export const FOLDER_LIST = 'mod-folders.txt';
// Installed: resources/mod beside resources/app. From source: build/mod (npm run mod:pack).
const PACKAGE_DIRS = [path.join(ROOT, '..', 'mod', MOD_REF), path.join(ROOT, 'build', 'mod', MOD_REF)];
export const PACKAGE_FILE = /^(Foreman\.uplugin|Binaries\/Win64\/[\w.-]+\.(dll|modules))$/;
// The client's two builds. A dedicated server has neither and gets no mod.
export const LAUNCHER_BUILDS = ['FactoryGameSteam', 'FactoryGameEGS'];

const readJson = (file) => {
    try {
        return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
    } catch {
        return null;
    }
};
export const sha256Of = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
export const modDirOf = (gameDir) => path.join(gameDir, 'FactoryGame', 'Mods', MOD_REF);

/** True when the files hold everything the game needs for this launcher. */
export const hasBuildFor = (files, target) => ['.dll', '.modules']
    .every((ext) => files.some((f) => f.startsWith(`Binaries/Win64/${target}-`) && f.endsWith(ext)));

/** Every complete package in `dirs`. */
export function readPackages(dirs) {
    return dirs.flatMap((dir) => {
        const manifest = readJson(path.join(dir, MARKER));
        const files = Object.keys(manifest?.files ?? {});
        return Number.isInteger(manifest?.gameBuild) && files.includes(UPLUGIN)
            && files.every((f) => PACKAGE_FILE.test(f) && existsSync(path.join(dir, f))) ? [{dir, manifest}] : [];
    });
}

/** The package that ships with Satiscope, or null (none, or not complete). */
export const readPackage = (dirs = PACKAGE_DIRS) => readPackages(dirs)[0] ?? null;

const fitsGame = (pkg, game) => !!pkg && !!game && pkg.manifest.gameBuild === game.build
    && hasBuildFor(Object.keys(pkg.manifest.files), game.target);

/** { target, build } of the installed game, or null (a dedicated server, or unreadable). */
export function gameBuildOf(gameDir) {
    for (const target of LAUNCHER_BUILDS) {
        const v = readJson(path.join(gameDir, 'Engine', 'Binaries', 'Win64', `${target}-Win64-Shipping.version`));
        if (Number.isInteger(v?.Changelist)) return {target, build: v.Changelist};
    }
    return null;
}

// Steam's StateFlags bits for an update: required, running, paused, started. Not 64 or 8192 (the game runs).
const STEAM_UPDATE = 2 | 256 | 512 | 1024;

const steamManifest = (gameDir) => {
    try {
        return readFileSync(path.join(path.resolve(gameDir, '..', '..'), `appmanifest_${STEAM_APP_ID}.acf`), 'utf8');
    } catch {
        return null; // not a Steam install
    }
};
const acfValue = (acf, key) => acf.match(new RegExp(`"${key}"\\s+"(\\d+)"`))?.[1];
const epicManifests = (env) => env.ProgramData && path.join(env.ProgramData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');

function epicIncomplete(gameDir, env) {
    try {
        const epic = epicManifests(env);
        const same = (a) => a && path.resolve(a).toLowerCase() === path.resolve(gameDir).toLowerCase();
        return readdirSync(epic).filter((n) => n.endsWith('.item'))
            .map((n) => readJson(path.join(epic, n)))
            .some((m) => same(m?.InstallLocation) && m.bIsIncompleteInstall === true);
    } catch {
        return false;
    }
}

/** True while Steam or Epic still has something to download or finish for the game. */
export function launcherBusy(gameDir, env = process.env) {
    const acf = steamManifest(gameDir);
    if (acf !== null) return acfValue(acf, 'StateFlags') !== '4'; // 4 = installed, nothing pending
    return epicIncomplete(gameDir, env);
}

/** True when an update of the game is waiting or under way: our mod has to be out before it lands. */
export function updatePending(gameDir, env = process.env) {
    const acf = steamManifest(gameDir);
    if (acf === null) return epicIncomplete(gameDir, env);
    const target = acfValue(acf, 'TargetBuildID');
    return (Number(acfValue(acf, 'StateFlags')) & STEAM_UPDATE) !== 0
        || (!!Number(target) && target !== acfValue(acf, 'buildid'));
}

/** True when Windows starts Satiscope at logon: the installer's shortcut or `npm run autostart:install`. */
export function startsWithWindows(env = process.env, query = startupApproval) {
    if (!env.APPDATA) return false;
    const startup = path.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
    return ['Satiscope.lnk', 'Satiscope.vbs'].some((name) => existsSync(path.join(startup, name)) && !isSwitchedOff(query(name)));
}

/** `reg query` output for a Startup entry's on/off switch in Task Manager, or '' when it was never touched. */
function startupApproval(name) {
    try {
        return execFileSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder', '/v', name],
            {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true});
    } catch {
        return '';
    }
}

// The value's first byte is odd when the entry is switched off.
const isSwitchedOff = (out) => parseInt(String(out).match(/REG_BINARY\s+([0-9A-F]{2})/i)?.[1] ?? '00', 16) % 2 === 1;

/** What is in the game's Mods folder under our name: null (nothing), {foreign} (not ours) or {marker, active, whole}. */
function installedIn(gameDir) {
    const dir = modDirOf(gameDir);
    let stat;
    try {
        stat = lstatSync(dir);
    } catch {
        return null;
    }
    if (!stat.isDirectory()) return {foreign: true}; // a link to a developer's copy, or a file
    const marker = readJson(path.join(dir, MARKER));
    if (!marker) return readdirSync(dir).some((f) => f !== `${MARKER}.tmp`) ? {foreign: true} : null;
    return {
        marker,
        active: existsSync(path.join(dir, UPLUGIN)),
        whole: Object.keys(marker.files ?? {}).every((f) => existsSync(path.join(dir, f))),
    };
}

async function remember(dataDir, dir) {
    const file = path.join(dataDir, FOLDER_LIST);
    const known = (await readFile(file, 'utf8').catch(() => '')).split('\n').filter(Boolean);
    if (!known.includes(dir)) await writeFile(file, `${[...known, dir].join('\n')}\n`);
}

/** Takes our mod out. Removing the .uplugin is what counts; the rest can fail while the game holds the DLL. */
async function takeOut(gameDir, ref = MOD_REF) {
    const dir = path.join(gameDir, 'FactoryGame', 'Mods', ref);
    const uplugin = `${ref}.uplugin`;
    await rm(path.join(dir, uplugin), {force: true});
    try {
        await rm(path.join(dir, `${uplugin}.tmp`), {force: true});
        await rm(path.join(dir, 'Binaries'), {recursive: true, force: true});
        await rm(path.join(dir, `${MARKER}.tmp`), {force: true});
        await rm(path.join(dir, MARKER), {force: true}); // last: the folder stays ours until the code is gone
        await rmdir(dir);
    } catch { /* tried again next time */
    }
}

/** Copies the package in. `ready` is asked right before the .uplugin makes it count. */
async function putIn(gameDir, pkg, ready) {
    const dir = modDirOf(gameDir);
    const marker = path.join(dir, MARKER);
    await rm(path.join(dir, UPLUGIN), {force: true});
    await mkdir(dir, {recursive: true});
    await writeFile(`${marker}.tmp`, JSON.stringify(pkg.manifest, null, 2));
    await rename(`${marker}.tmp`, marker);
    await rm(path.join(dir, 'Binaries'), {recursive: true, force: true});
    const copy = async (file, to) => {
        await mkdir(path.dirname(to), {recursive: true});
        await copyFile(path.join(pkg.dir, file), to);
        if (sha256Of(to) !== pkg.manifest.files[file]) throw new Error(`${file} does not match the package's checksum`);
    };
    for (const file of Object.keys(pkg.manifest.files)) {
        if (file !== UPLUGIN) await copy(file, path.join(dir, file));
    }
    await copy(UPLUGIN, path.join(dir, `${UPLUGIN}.tmp`));
    if (!(await ready())) return false;
    await rename(path.join(dir, `${UPLUGIN}.tmp`), path.join(dir, UPLUGIN));
    return true;
}

const numbers = (v) => String(v ?? '').split('.').map((n) => Number.parseInt(n, 10) || 0);
const newer = (a, b) => {
    const [x, y] = [numbers(a), numbers(b)];
    for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
    return false;
};

async function syncOne(gameDir, {pkgs, wanted, isGameRunning, isBusy, isPending}) {
    if (existsSync(path.join(gameDir, 'FactoryGame', 'Mods', OLD_REF, MARKER))) await takeOut(gameDir, OLD_REF);
    const found = installedIn(gameDir);
    if (found?.foreign) return 'foreign';
    if (!wanted) {
        if (!found) return 'none';
        await takeOut(gameDir);
        return 'removed';
    }
    if (isPending(gameDir)) {
        if (!found) return 'waiting';
        await takeOut(gameDir);
        return 'removed';
    }
    const game = gameBuildOf(gameDir);
    const works = !!found?.active && found.whole && found.marker.gameBuild === game?.build;
    // The newest of the packages made for this build.
    const pkg = pkgs.filter((p) => fitsGame(p, game))
        .reduce((best, p) => (!best || newer(p.manifest.modVersion, best.manifest.modVersion) ? p : best), null);
    if (pkg) {
        const same = works && JSON.stringify(found.marker.files) === JSON.stringify(pkg.manifest.files);
        if (same || (works && newer(found.marker.modVersion, pkg.manifest.modVersion))) return 'current';
        const ready = async () => !(await isGameRunning()) && !isBusy(gameDir) && !isPending(gameDir)
            && gameBuildOf(gameDir)?.build === game.build;
        if (!(await ready())) return 'waiting';
        if (!(await putIn(gameDir, pkg, ready))) return 'waiting';
        return found ? 'updated' : 'installed';
    }
    if (works) return 'current';
    if (!found) return 'none';
    await takeOut(gameDir);
    return 'removed';
}

/** What ships with Satiscope, and what it downloaded since (src/modfetch.js). */
export const availablePackages = (dataDir = USER_DIR) => readPackages([...PACKAGE_DIRS, ...downloadedPackageDirs(dataDir)]);

/** Game builds that no package fits, so a newer mod is worth looking for. */
export const unfittedBuilds = (gameDirs, pkgs) => [...new Set(gameDirs.map(gameBuildOf)
    .filter((g) => g && !pkgs.some((p) => fitsGame(p, g))).map((g) => g.build))];

/**
 * Brings every installed game in line. `wanted` false takes our mod out. Returns [{gameDir, result}] with 'installed',
 * 'updated', 'current', 'removed', 'waiting' (game running or the launcher busy), 'none', 'foreign' or 'failed', or
 * null when another Satiscope process is at it.
 */
export async function syncMod({
                                  wanted = true,
                                  gameDirs = findGameDirs(),
                                  pkg,
                                  pkgs = pkg === undefined ? availablePackages() : [pkg],
                                  isPending = updatePending,
                                  isGameRunning = () => gameRunning(true), // unknown counts as running
                                  isBusy = launcherBusy,
                                  dataDir = USER_DIR,
                              } = {}) {
    if (!dataDir) return [];
    await mkdir(dataDir, {recursive: true});
    const lock = path.join(dataDir, 'mod.lock');
    if (!(await takeLock(lock))) return null;
    try {
        const results = [];
        for (const gameDir of gameDirs) {
            try {
                if (wanted) await remember(dataDir, modDirOf(gameDir)); // before anything can go in
                results.push({gameDir, result: await syncOne(gameDir, {pkgs, wanted, isGameRunning, isBusy, isPending})});
            } catch (e) {
                results.push({gameDir, result: 'failed', error: e.message});
            }
        }
        return results;
    } finally {
        await rm(lock, {force: true});
    }
}

const SAYS = {
    installed: 'Added Satiscope\'s mod to the game',
    updated: 'Updated Satiscope\'s mod in the game',
    removed: 'Took Satiscope\'s mod out of the game',
    foreign: 'Left the mod folder alone, Satiscope did not make it',
    failed: 'Could not change Satiscope\'s mod in the game',
};

/** Log lines for the results that changed something or need a look. */
export const describe = (results) => (results ?? []).filter((r) => SAYS[r.result])
    .map((r) => `${SAYS[r.result]}: ${modDirOf(r.gameDir)}${r.error ? ` (${r.error})` : ''}`);

/** Calls `changed` when Steam or Epic writes its record of the game. Only the launchers' folders are watched. */
export function watchLaunchers(changed, {gameDirs = findGameDirs(), env = process.env} = {}) {
    const epic = epicManifests(env);
    const folders = [...gameDirs.filter((d) => steamManifest(d) !== null).map((d) => [path.resolve(d, '..', '..'), `appmanifest_${STEAM_APP_ID}.acf`]),
        ...(epic && existsSync(epic) ? [[epic, '.item']] : [])];
    const watchers = folders.flatMap(([dir, suffix]) => {
        try {
            const w = watch(dir, {persistent: false}, (event, file) => {
                if (!file || String(file).endsWith(suffix)) changed();
            });
            w.on('error', () => w.close()); // the regular look goes on
            return [w];
        } catch {
            return [];
        }
    });
    return () => watchers.forEach((w) => w.close());
}

/**
 * Downloads a newer mod for each game no package fits. `mayFetch` (a boolean, or a function that answers now) is asked
 * before every download, so switching the update check off holds at once. Resolves the builds that were fetched.
 */
export async function lookForMods({mayFetch, gameDirs, pkgs = availablePackages(), dataDir = USER_DIR, fetchMod = fetchSignedMod}) {
    const fetched = [];
    if (!dataDir) return fetched;
    for (const build of unfittedBuilds(gameDirs, pkgs)) {
        if (!(typeof mayFetch === 'function' ? mayFetch() : mayFetch)) break;
        if (await fetchMod({build, dataDir}) === 'fetched') fetched.push(build);
    }
    return fetched;
}

/**
 * Looks now and then while this process runs, and at once when a launcher changes the game. `enabled` is the settings
 * file's "gameMod", `fetch` its "updates.enabled" (look for a newer mod after a game update; see lookForMods). `guarded` says whether
 * something would take a stale mod out again. Without it this does nothing outside Windows: on Linux only the guard
 * service (src/modguard.js) may touch the mod.
 */
export function watchMod({
                             enabled = true, fetch: mayFetch = true, log, delayMs = 2000, everyMs = 15 * 1000,
                             guarded = process.platform === 'win32' ? startsWithWindows : null,
                         } = {}) {
    if (!guarded) return () => {
    };
    let timer;
    let soon;
    let unwatch;
    let running = false;
    let again = false;
    let stopped = false;
    let said = '';
    const later = (ms) => {
        clearTimeout(timer);
        if (!stopped) timer = setTimeout(tick, ms).unref();
    };
    const tick = async () => {
        if (running) {
            again = true;
            return;
        }
        running = true;
        again = false;
        let results = [];
        try {
            const wanted = enabled && guarded();
            const gameDirs = findGameDirs();
            results = await syncMod({wanted, gameDirs});
            const lines = describe(results).join('\n');
            if (results && lines !== said) {
                if (lines) log?.(lines);
                said = lines;
            }
            unwatch ??= gameDirs.length ? watchLaunchers(() => {
                clearTimeout(soon);
                soon = setTimeout(tick, 250).unref();
            }, {gameDirs}) : undefined;
            if (wanted) {
                for (const build of await lookForMods({mayFetch, gameDirs})) {
                    log?.(`Downloaded Satiscope's mod for game build ${build}`);
                    again = true;
                }
            }
        } catch (e) {
            log?.(`Satiscope's mod: ${e.message}`);
        }
        running = false;
        // Another process held the lock: look again shortly, or a launcher's change goes unhandled.
        later(results === null ? 1000 : again ? 0 : everyMs);
    };
    later(delayMs);
    return () => {
        stopped = true;
        clearTimeout(timer);
        clearTimeout(soon);
        unwatch?.();
    };
}

// By name, not by full path: through a linked folder the two spellings differ, and nothing would be removed.
if (path.basename(process.argv[1] ?? '') === 'modinstall.js' && process.argv.includes('--remove')) {
    const results = await syncMod({wanted: false});
    describe(results).forEach((line) => console.log(line));
    if (!results || results.some((r) => r.result === 'failed')) process.exitCode = 1;
}
