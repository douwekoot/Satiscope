// The machine models for the Map's 3D view, taken from your own installed game by the bundled extractor
// (tools/building-export, published by scripts/build-extractor.js). Runs in the background, only while the game is
// closed, and again after a game or Satiscope update. Without models the 3D view draws its own shapes.
// The models are game art: they stay in %APPDATA%\Satiscope\assets\models and are never shipped or committed.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {cp, mkdir, rename, rm, utimes, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {USER_DIR} from './config.js';
import {findGameDirs} from './deps.js';
import {gameRunning} from './game.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXE = 'BuildingExport.exe';
// Installed: resources/extractor beside resources/app. From source: build/extractor (npm run extractor:build).
const EXE_DIRS = [path.join(ROOT, '..', 'extractor'), path.join(ROOT, 'build', 'extractor')];
const STAMP = 'source.json';
const STALE_LOCK_MS = 30 * 60 * 1000;
const NO_LIBRARY = 3; // the extractor's exit code when it could not download Oodle (tools/shared/OodleNative.cs)
const RETRY_MS = 60 * 60 * 1000;
const MAX_RUN_MS = 20 * 60 * 1000; // a longer run has hung; below STALE_LOCK_MS, so no second one starts beside it

export const findExtractor = () => EXE_DIRS.map((d) => path.join(d, EXE)).find(existsSync) ?? null;
const paksOf = (gameDir) => path.join(gameDir, 'FactoryGame', 'Content', 'Paks');

/** Changes when the game's Paks or Satiscope's version do. */
export function signatureOf(paks, version) {
    const files = readdirSync(paks).filter((f) => /\.(pak|utoc|ucas)$/i.test(f)).sort()
        .map((f) => {
            const s = statSync(path.join(paks, f));
            return `${f}:${s.size}:${Math.floor(s.mtimeMs)}`;
        });
    return createHash('sha256').update([version, ...files].join('\n')).digest('hex');
}

const readJson = (file) => {
    try {
        return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
        return null;
    }
};

const alive = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

/** One extractor at a time: the companion and the autostart watcher both look. */
async function takeLock(file) {
    for (let i = 0; i < 2; i++) {
        try {
            await writeFile(file, String(process.pid), {flag: 'wx'});
            return true;
        } catch {
            try {
                if (Date.now() - statSync(file).mtimeMs < STALE_LOCK_MS && alive(Number(readFileSync(file, 'utf8')))) return false;
            } catch { /* gone or unreadable: take it */
            }
            await rm(file, {force: true});
        }
    }
    return false;
}

/** Runs the extractor at low priority; stops it if the game starts meanwhile or it takes too long. Resolves 'ok', 'failed', 'stopped' or 'offline'. */
function runExtractor({exe, paks, out, lock, isGameRunning, checkMs, maxMs}) {
    return new Promise((resolve) => {
        const child = spawn(exe, [paks, out], {stdio: 'ignore', windowsHide: true});
        // The lock names the extractor itself: it outlives a companion that was ended, and no second one may start.
        if (child.pid) writeFile(lock, String(child.pid)).catch(() => {
        });
        let stopped = false;
        const kill = () => child.kill();
        process.once('exit', kill);
        try {
            os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
        } catch { /* keeps normal priority */
        }
        const timer = setInterval(async () => {
            if (await isGameRunning()) {
                stopped = true;
                child.kill();
            }
        }, checkMs);
        const limit = setTimeout(kill, maxMs); // counts as failed
        const done = (result) => {
            clearInterval(timer);
            clearTimeout(limit);
            process.removeListener('exit', kill);
            resolve(result);
        };
        child.on('error', () => done('failed'));
        child.on('exit', (code) => done(stopped ? 'stopped' : code === 0 ? 'ok' : code === NO_LIBRARY ? 'offline' : 'failed'));
    });
}

/** Puts the finished folder in place of the old one; copies when Windows won't rename (a model is being served). */
async function swapIn(fresh, dir) {
    try {
        await rm(dir, {recursive: true, force: true});
        await rename(fresh, dir);
    } catch {
        await cp(fresh, dir, {recursive: true, force: true});
        await rm(fresh, {recursive: true, force: true});
    }
}

/**
 * Extracts the models when they are missing or out of date. Returns what happened: 'unavailable' (no extractor or
 * game), 'current', 'busy', 'game-running', 'ok', 'failed' (not tried again until the signature changes), 'stopped' or 'offline' (no download; tried again).
 */
export async function updateModels({
                                       exe = findExtractor(),
                                       gameDir = null,
                                       assets = USER_DIR && path.join(USER_DIR, 'assets'),
                                       version = readJson(path.join(ROOT, 'package.json'))?.version,
                                       isGameRunning = () => gameRunning(true), // unknown counts as running
                                       checkMs = 5000,
                                       maxMs = MAX_RUN_MS,
                                       log = () => {
                                       },
                                   } = {}) {
    if (!exe || !assets) return 'unavailable';
    const game = gameDir ?? findGameDirs()[0];
    if (!game || !existsSync(paksOf(game))) return 'unavailable';
    const paks = paksOf(game);
    const sig = signatureOf(paks, version);
    const dir = path.join(assets, 'models');
    const failedFile = path.join(assets, 'models-failed.json');
    const current = () => (readJson(path.join(dir, STAMP))?.signature === sig && existsSync(path.join(dir, 'index.json')))
        || readJson(failedFile)?.signature === sig;
    if (current()) return 'current';
    if (await isGameRunning()) return 'game-running';
    await mkdir(assets, {recursive: true});
    const lock = path.join(assets, 'models.lock');
    if (!(await takeLock(lock))) return 'busy';
    const fresh = path.join(assets, 'models.new');
    try {
        if (current()) return 'current';
        await rm(fresh, {recursive: true, force: true});
        log('Getting the machine models from your game for the 3D map.');
        let result = await runExtractor({exe, paks, out: fresh, lock, isGameRunning, checkMs, maxMs});
        if (result === 'ok' && !existsSync(path.join(fresh, 'index.json'))) result = 'failed';
        if (result === 'ok') {
            await writeFile(path.join(fresh, STAMP), JSON.stringify({signature: sig}));
            await swapIn(fresh, dir);
            await rm(failedFile, {force: true});
            log('Machine models ready.');
        } else if (result === 'offline') {
            log('Could not download the library that reads the game files. Satiscope tries again later.');
        } else if (result === 'failed') {
            await writeFile(failedFile, JSON.stringify({signature: sig}));
            log('Could not get the machine models; the 3D map draws its own shapes.');
        }
        return result;
    } finally {
        await rm(fresh, {recursive: true, force: true});
        await rm(lock, {force: true});
    }
}

/**
 * The waiter: a process of its own that stays until the game closes and then extracts, so someone who only has
 * Satiscope open while playing gets the models too. One at a time; ends as soon as there is nothing left to wait for.
 */
export async function waitForModels({
                                        assets = USER_DIR && path.join(USER_DIR, 'assets'),
                                        everyMs = 60 * 1000,
                                        update = () => updateModels(),
                                    } = {}) {
    if (!assets) return 'unavailable';
    await mkdir(assets, {recursive: true});
    const lock = path.join(assets, 'models-wait.lock');
    if (!(await takeLock(lock))) return 'busy';
    try {
        for (; ;) {
            const result = await update();
            if (!['game-running', 'stopped', 'busy'].includes(result)) return result;
            await utimes(lock, new Date(), new Date()).catch(() => {
            }); // a long play session must not make the lock look stale
            await new Promise((r) => setTimeout(r, everyMs));
        }
    } finally {
        await rm(lock, {force: true});
    }
}

/** Starts the waiter detached, so closing Satiscope leaves it waiting. */
function startWaiter() {
    spawn(process.execPath, [fileURLToPath(import.meta.url), '--wait'], {
        cwd: os.tmpdir(), // not the install folder, which an update replaces
        env: {...process.env, ELECTRON_RUN_AS_NODE: '1'},
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
    }).on('error', () => {
    }).unref();
}

/** Looks now and then while this process runs: soon after start, then every `everyMs`. Windows only. */
export function watchModels({log, delayMs = 30 * 1000, everyMs = 60 * 1000} = {}) {
    if (process.platform !== 'win32') return () => {
    };
    let timer;
    let stopped = false;
    let waiting = false;
    const tick = async () => {
        let next = everyMs;
        try {
            const result = await updateModels({log});
            if (result === 'offline') next = RETRY_MS;
            if (result === 'game-running' && !waiting) {
                startWaiter();
                waiting = true;
            }
        } catch (e) {
            log?.(`Machine models: ${e.message}`);
        }
        if (!stopped) timer = setTimeout(tick, next).unref();
    };
    timer = setTimeout(tick, delayMs).unref();
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--wait')) {
    await waitForModels();
}
