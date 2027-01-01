import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MARKER, launcherBusy, lookForMods, modDirOf, readPackage, startsWithWindows, syncMod, unfittedBuilds, updatePending} from '../src/modinstall.js';
import {downloadedPackageDirs, fetchSignedMod} from '../src/modfetch.js';
import {generateKeyPairSync} from 'node:crypto';
import {bundleMod, packMod} from '../scripts/pack-mod.js';
import {fetchMod} from '../scripts/fetch-mod.js';

const put = (file, text) => {
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, text);
};

/** A fake Alpakit folder, packed, and a fake game install. */
function setup({build = 100, target = 'FactoryGameSteam'} = {}) {
    const root = mkdtempSync(path.join(os.tmpdir(), 'mod-'));
    const game = path.join(root, 'steamapps', 'common', 'Satisfactory');
    const setBuild = (n) => put(path.join(game, 'Engine', 'Binaries', 'Win64', `${target}-Win64-Shipping.version`), JSON.stringify({Changelist: n}));
    setBuild(build);
    const pack = (version, gameBuild, code = `dll ${version}`) => {
        const from = path.join(root, 'alpakit');
        rmSync(from, {recursive: true, force: true});
        put(path.join(from, 'Foreman.uplugin'), JSON.stringify({VersionName: version}));
        for (const t of ['FactoryGameSteam', 'FactoryGameEGS']) {
            put(path.join(from, 'Binaries', 'Win64', `${t}-Foreman-Win64-Shipping.dll`), code);
            put(path.join(from, 'Binaries', 'Win64', `${t}-Foreman-Win64-Shipping.pdb`), 'debug');
            put(path.join(from, 'Binaries', 'Win64', `${t}-Win64-Shipping.modules`), '{}');
        }
        const out = path.join(root, 'package', version);
        packMod(from, out, gameBuild);
        return readPackage([out]);
    };
    const dir = modDirOf(game);
    const uplugin = path.join(dir, 'Foreman.uplugin');
    const dll = path.join(dir, 'Binaries', 'Win64', `${target}-Foreman-Win64-Shipping.dll`);
    const sync = async (more) => (await syncMod({
        gameDirs: [game], dataDir: path.join(root, 'data'), isGameRunning: async () => false, isBusy: () => false, ...more,
    }))[0].result;
    return {root, game, dir, uplugin, dll, setBuild, pack, sync};
}

test('installs without the debug files, then leaves it', async () => {
    for (const target of ['FactoryGameSteam', 'FactoryGameEGS']) {
        const s = setup({target});
        const pkg = s.pack('1.0.0', 100);
        assert.equal(await s.sync({pkg}), 'installed');
        assert.ok(existsSync(s.uplugin) && existsSync(s.dll));
        assert.ok(!existsSync(s.dll.replace(/dll$/, 'pdb')));
        assert.equal(await s.sync({pkg}), 'current');
    }
});

test('updates, repairs a missing file and never goes back a version', async () => {
    const s = setup();
    const old = s.pack('1.0.0', 100);
    await s.sync({pkg: old});
    const next = s.pack('1.1.0', 100);
    assert.equal(await s.sync({pkg: next}), 'updated');
    assert.equal(readFileSync(s.dll, 'utf8'), 'dll 1.1.0');
    assert.equal(await s.sync({pkg: old}), 'current');
    rmSync(s.dll);
    assert.equal(await s.sync({pkg: next}), 'updated');
    assert.ok(existsSync(s.dll));
});

test('takes the mod out when the game is another build, and puts the new one in', async () => {
    const s = setup();
    const old = s.pack('1.0.0', 100);
    await s.sync({pkg: old});
    s.setBuild(101);
    assert.equal(await s.sync({pkg: old}), 'removed');
    assert.ok(!existsSync(s.dir));
    assert.equal(await s.sync({pkg: old}), 'none');
    assert.equal(await s.sync({pkg: s.pack('1.0.1', 101)}), 'installed');
    // an older Satiscope beside this one does not take a fitting mod out
    assert.equal(await s.sync({pkg: old}), 'current');
    assert.equal(await s.sync({pkg: null}), 'current');
});

test('waits while the game runs or the launcher is busy', async () => {
    const s = setup();
    const pkg = s.pack('1.0.0', 100);
    assert.equal(await s.sync({pkg, isGameRunning: async () => true}), 'waiting');
    assert.equal(await s.sync({pkg, isBusy: () => true}), 'waiting');
    assert.ok(!existsSync(s.dir));
    // the game starting during the copy leaves a folder it does not load
    let asked = 0;
    assert.equal(await s.sync({pkg, isGameRunning: async () => ++asked > 1}), 'waiting');
    assert.ok(!existsSync(s.uplugin));
    assert.equal(await s.sync({pkg}), 'updated');
    assert.ok(existsSync(s.uplugin));
});

test('a damaged package never becomes a mod the game loads', async () => {
    const s = setup();
    const pkg = s.pack('1.0.0', 100);
    writeFileSync(path.join(pkg.dir, 'Binaries', 'Win64', 'FactoryGameSteam-Foreman-Win64-Shipping.dll'), 'cut off');
    assert.equal(await s.sync({pkg}), 'failed');
    assert.ok(!existsSync(s.uplugin));
});

test('removes it when unwanted, also while the game runs', async () => {
    const s = setup();
    const pkg = s.pack('1.0.0', 100);
    await s.sync({pkg});
    assert.equal(await s.sync({pkg, wanted: false, isGameRunning: async () => true}), 'removed');
    assert.ok(!existsSync(s.dir));
    assert.equal(await s.sync({pkg, wanted: false}), 'none');
});

test('takes out its own copy under the old name, and only its own', async () => {
    const s = setup();
    const old = path.join(path.dirname(s.dir), 'SatiscopeLink');
    const uplugin = path.join(old, 'SatiscopeLink.uplugin');
    put(uplugin, 'by hand');
    await s.sync({pkg: null});
    assert.ok(existsSync(uplugin));
    put(path.join(old, MARKER), '{}');
    await s.sync({pkg: null});
    assert.ok(!existsSync(old));
});

test('leaves a folder it did not make alone', async () => {
    const s = setup();
    const pkg = s.pack('1.0.0', 100);
    put(s.uplugin, 'by hand');
    assert.equal(await s.sync({pkg}), 'foreign');
    assert.equal(await s.sync({pkg, wanted: false}), 'foreign');
    assert.equal(readFileSync(s.uplugin, 'utf8'), 'by hand');
});

test('leaves a linked developer folder alone', {skip: process.platform === 'win32'}, async () => {
    const s = setup();
    const mine = path.join(s.root, 'dev');
    put(path.join(mine, MARKER), '{}');
    mkdirSync(path.dirname(s.dir), {recursive: true});
    symlinkSync(mine, s.dir);
    assert.equal(await s.sync({pkg: null, wanted: false}), 'foreign');
    assert.ok(existsSync(path.join(mine, MARKER)));
});

test('no package and no game files: nothing happens', async () => {
    const s = setup();
    assert.equal(readPackage([path.join(s.root, 'nothing')]), null);
    assert.equal(await s.sync({pkg: null}), 'none');
    assert.ok(!existsSync(s.dir));
    assert.throws(() => packMod(s.root, path.join(s.root, 'out'), 100), /uplugin/);
});

// Never on Windows: the script looks for the game through Steam's registry key and would reach a real install.
test('the uninstaller\'s command takes the mod out', {skip: process.platform === 'win32'}, async () => {
    const s = setup();
    await s.sync({pkg: s.pack('1.0.0', 100)});
    const steam = path.join(s.root, 'pf', 'Steam', 'steamapps');
    put(path.join(steam, 'libraryfolders.vdf'), `"path" "${s.root}"`);
    put(path.join(s.root, 'steamapps', 'appmanifest_526870.acf'), '"installdir" "Satisfactory"');
    mkdirSync(path.join(s.game, 'FactoryGame'), {recursive: true});
    const script = fileURLToPath(new URL('../src/modinstall.js', import.meta.url));
    const r = spawnSync(process.execPath, [script, '--remove'], {env: {APPDATA: s.root, 'ProgramFiles(x86)': path.join(s.root, 'pf')}, encoding: 'utf8'});
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!existsSync(s.dir), r.stdout);
});

test('reads whether Steam still has an update waiting', () => {
    const s = setup();
    const acf = path.join(s.root, 'steamapps', 'appmanifest_526870.acf');
    put(acf, '"AppState"\n{\n\t"StateFlags"\t\t"4"\n}');
    assert.equal(launcherBusy(s.game, {}), false);
    put(acf, '"AppState"\n{\n\t"StateFlags"\t\t"6"\n}');
    assert.equal(launcherBusy(s.game, {}), true);
});

test('knows whether Windows starts Satiscope', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'startup-'));
    const env = {APPDATA: root};
    assert.equal(startsWithWindows(env, () => ''), false);
    put(path.join(root, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Satiscope.lnk'), '');
    assert.equal(startsWithWindows(env, () => ''), true);
    assert.equal(startsWithWindows(env, () => '    Satiscope.lnk    REG_BINARY    020000000000000000000000'), true);
    assert.equal(startsWithWindows(env, () => '    Satiscope.lnk    REG_BINARY    030000006A1B2C3D4E5F6071'), false);
});

test('a build downloads the named mod file and checks it', async () => {
    const s = setup();
    const out = path.join(s.root, 'build');
    const pinFile = path.join(s.root, 'release.json');
    const get = (data, status = 200) => async () => new Response(data, {status});
    assert.equal(await fetchMod({pinFile, out, fetchFn: get('')}), 'none');

    const packed = s.pack('1.0.0', 100);
    const {tag, file} = bundleMod(packed.dir, packed.manifest, path.join(s.root, 'dist'), pinFile);
    assert.equal(tag, 'v1.0.0-100');
    const good = readFileSync(file);
    await assert.rejects(fetchMod({pinFile, out, fetchFn: get('', 404)}), /HTTP 404/);
    await assert.rejects(fetchMod({pinFile, out, fetchFn: get('something else')}), /checksum/);
    assert.equal(readPackage([out]), null);
    assert.equal(await fetchMod({pinFile, out, fetchFn: get(good)}), 'fetched');
    assert.deepEqual(readPackage([out]).manifest, packed.manifest);
    assert.equal(await fetchMod({pinFile, out, fetchFn: get('', 500)}), 'current');
});

test('takes the mod out as soon as an update is waiting, and puts it back after', async () => {
    const s = setup();
    const pkg = s.pack('1.0.0', 100);
    const acf = path.join(s.root, 'steamapps', 'appmanifest_526870.acf');
    const state = (flags, more = '') => put(acf, `"AppState"\n{\n\t"StateFlags"\t\t"${flags}"\n\t"buildid"\t\t"7"\n${more}}`);
    state(4);
    assert.equal(await s.sync({pkg, isBusy: launcherBusy}), 'installed');
    for (const [flags, more] of [[6], [1026], [4, '\t"TargetBuildID"\t\t"8"\n']]) {
        state(flags, more);
        assert.equal(updatePending(s.game, {}), true);
        assert.equal(await s.sync({pkg}), 'removed');
        assert.ok(!existsSync(s.uplugin));
        assert.equal(await s.sync({pkg}), 'waiting');
        state(4, '\t"TargetBuildID"\t\t"7"\n');
        assert.equal(await s.sync({pkg, isBusy: launcherBusy}), 'installed');
    }
    for (const flags of [4, 68, 8196]) { // the game runs
        state(flags);
        assert.equal(updatePending(s.game, {}), false);
    }
});

test('picks the newest package made for the game\'s build', async () => {
    const s = setup();
    const pkgs = [s.pack('1.0.0', 100), s.pack('1.1.0', 101), s.pack('1.2.0', 100)];
    assert.equal(await s.sync({pkgs}), 'installed');
    assert.equal(JSON.parse(readFileSync(path.join(s.dir, MARKER))).modVersion, '1.2.0');
    s.setBuild(101);
    assert.equal(await s.sync({pkgs}), 'updated');
    assert.deepEqual(unfittedBuilds([s.game], pkgs), []);
    s.setBuild(102);
    assert.deepEqual(unfittedBuilds([s.game], pkgs), [102]);
});

test('downloads a newer mod only when it is signed', async () => {
    const s = setup();
    const {privateKey, publicKey} = generateKeyPairSync('ed25519');
    const packed = s.pack('1.3.0', 100);
    const dist = path.join(s.root, 'dist');
    const {tag, file} = bundleMod(packed.dir, packed.manifest, dist, path.join(s.root, 'release.json'), privateKey);
    const name = path.basename(file);
    const releases = [{tag_name: tag, assets: [name, `${name}.sig`].map((n) => ({name: n, browser_download_url: `https://x/${n}`}))}];
    const serve = (bundle = readFileSync(file)) => async (url) => new Response(url.startsWith('https://api.') ? JSON.stringify(releases)
        : url.endsWith('.sig') ? readFileSync(`${file}.sig`) : bundle);
    const dataDir = path.join(s.root, 'data');
    let now = 0;
    const get = (more) => fetchSignedMod({build: 100, dataDir, publicKey, fetchFn: serve(), now: now += 4e6, ...more});

    assert.equal(await get({publicKey: null}), 'off');
    await assert.rejects(get({fetchFn: serve('{"files":{}}')}), /not signed/);
    await assert.rejects(get({publicKey: generateKeyPairSync('ed25519').publicKey}), /not signed/);
    assert.equal(await get({build: 101}), 'none');
    assert.deepEqual(downloadedPackageDirs(dataDir), []);
    assert.equal(await get(), 'fetched');
    assert.deepEqual(readPackage(downloadedPackageDirs(dataDir)).manifest, packed.manifest);
    assert.equal(await get({now}), 'waiting');
});

test('switching the update check off stops mod downloads without a restart', async () => {
    const s = setup({build: 102});
    let on = true;
    const asked = [];
    const look = () => lookForMods({
        mayFetch: () => on, gameDirs: [s.game], pkgs: [], dataDir: s.root,
        fetchMod: async ({build}) => (asked.push(build), 'fetched'),
    });
    assert.deepEqual(await look(), [102]);
    on = false;
    assert.deepEqual(await look(), []);
    assert.deepEqual(asked, [102]);
});
