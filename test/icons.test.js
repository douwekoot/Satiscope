import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, readdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {IconStore, fetchWikiIcon, wikiNameOf} from '../src/icons.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake-png-body')]);

test('no FRM folder: icon comes from the new source in the background, written atomically, then served from cache', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'icons-'));
    const cacheDir = path.join(root, 'cache');
    const recipes = {items: new Map([['Desc_OreIron_C', {name: 'Iron Ore'}]])};
    const calls = [];
    const store = new IconStore({
        cacheDir,
        gameDirs: [],
        recipes,
        fetchIcon: async (cls, name) => {
            calls.push([cls, name]);
            return PNG;
        },
    });

    // First request does not block and returns null while background fetch runs
    assert.equal(await store.get('Iron Ore'), null);
    await store.idle();

    // Cached now: served immediately and source is not asked again
    assert.deepEqual(await store.get('Iron Ore'), PNG);
    assert.deepEqual(await store.get('Desc_OreIron_C'), PNG);
    assert.deepEqual(calls, [['Desc_OreIron_C', 'Iron Ore']]);

    // No temp files left behind
    const files = await readdir(cacheDir);
    assert.deepEqual(files, ['Desc_OreIron_C.png']);
    assert.deepEqual(await readFile(path.join(cacheDir, 'Desc_OreIron_C.png')), PNG);
    assert.equal((await store.info()).cached, 1);
});

test('source fails: returns null and does not retry within the wait time, then retries after', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'icons-'));
    let t = 1000;
    let calls = 0;
    let ok = false;
    const recipes = {items: new Map([['Desc_Computer_C', {name: 'Computer'}]])};
    const store = new IconStore({
        cacheDir: path.join(root, 'cache'),
        gameDirs: [],
        recipes,
        missMs: 5000,
        now: () => t,
        fetchIcon: async () => {
            calls++;
            return ok ? PNG : null;
        },
    });

    assert.equal(await store.get('Computer'), null);
    await store.idle();
    assert.equal(calls, 1);

    // Within wait time: no repeat attempt
    t += 4999;
    assert.equal(await store.get('Computer'), null);
    await store.idle();
    assert.equal(calls, 1);

    // After wait time: tries again and caches
    t += 2;
    ok = true;
    assert.equal(await store.get('Computer'), null);
    await store.idle();
    assert.equal(calls, 2);
    assert.deepEqual(await store.get('Computer'), PNG);
});

test('bad names are refused without calling the source', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'icons-'));
    let calls = 0;
    const recipes = {items: new Map([['Desc_OreIron_C', {name: 'Iron Ore'}]])};
    const store = new IconStore({
        cacheDir: path.join(root, 'cache'),
        gameDirs: [],
        recipes,
        fetchIcon: async () => {
            calls++;
            return PNG;
        },
    });

    for (const bad of ['../x', '..\\secret', 'Desc_../x_C', 'http://evil.example/a', 'Nothing', '', null, undefined, 'a'.repeat(100)]) {
        assert.equal(await store.get(bad), null, String(bad));
    }
    await store.idle();
    assert.equal(calls, 0);
    assert.equal(wikiNameOf('../evil'), null);
    assert.equal(wikiNameOf('a/b'), null);
    assert.equal(wikiNameOf('Factory Cart™'), 'Factory_Cart');
});

test('two requests for the same icon start one job, and different icons run one at a time', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'icons-'));
    const recipes = {
        items: new Map([
            ['Desc_OreIron_C', {name: 'Iron Ore'}],
            ['Desc_Computer_C', {name: 'Computer'}],
        ]),
    };
    let active = 0;
    let peak = 0;
    const calls = [];
    const store = new IconStore({
        cacheDir: path.join(root, 'cache'),
        gameDirs: [],
        recipes,
        fetchIcon: async (cls) => {
            active++;
            peak = Math.max(peak, active);
            calls.push(cls);
            await new Promise((r) => setTimeout(r, 15));
            active--;
            return PNG;
        },
    });

    // Two concurrent requests for the same icon + one for another icon
    assert.deepEqual(await Promise.all([store.get('Iron Ore'), store.get('Desc_OreIron_C'), store.get('Computer')]), [null, null, null]);
    await store.idle();

    assert.deepEqual(calls, ['Desc_OreIron_C', 'Desc_Computer_C']);
    assert.equal(peak, 1, 'jobs run one at a time');
    assert.deepEqual(await store.get('Iron Ore'), PNG);
    assert.deepEqual(await store.get('Computer'), PNG);
});

test('FRM folder still works as fallback (classic Mods and GameFeatures paths)', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'icons-'));
    const game1 = path.join(root, 'game1');
    const dir1 = path.join(game1, 'FactoryGame', 'Mods', 'FicsitRemoteMonitoring', 'Icons');
    await mkdir(dir1, {recursive: true});
    await writeFile(path.join(dir1, 'Desc_IronPlate_C.png'), PNG);

    const game2 = path.join(root, 'game2');
    const dir2 = path.join(game2, 'FactoryGame', 'Mods', 'GameFeatures', 'FicsitRemoteMonitoring', 'Icons');
    await mkdir(dir2, {recursive: true});
    await writeFile(path.join(dir2, 'Desc_Cable_C.png'), PNG);

    const recipes = {
        items: new Map([
            ['Desc_IronPlate_C', {name: 'Iron Plate'}],
            ['Desc_Cable_C', {name: 'Cable'}],
        ]),
    };
    const store = new IconStore({
        cacheDir: path.join(root, 'cache'),
        gameDirs: [game1, game2],
        recipes,
        fetchIcon: async () => null, // wiki unavailable/miss -> falls back to FRM
    });

    assert.equal(await store.get('Iron Plate'), null);
    assert.equal(await store.get('Cable'), null);
    await store.idle();

    assert.deepEqual(await store.get('Iron Plate'), PNG);
    assert.deepEqual(await store.get('Cable'), PNG);
    assert.equal((await store.info()).cached, 2);
});

test('new items added after a game update are picked up without restarting the store', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'icons-'));
    const items = new Map([['Desc_OreIron_C', {name: 'Iron Ore'}]]);
    const store = new IconStore({
        cacheDir: path.join(root, 'cache'),
        gameDirs: [],
        recipes: {items},
        fetchIcon: async () => PNG,
    });
    assert.equal(await store.get('New Alloy'), null);
    await store.idle();

    // Simulate updated game docs adding a new item
    items.set('Desc_NewAlloy_C', {name: 'New Alloy'});
    assert.equal(await store.get('New Alloy'), null);
    await store.idle();
    assert.deepEqual(await store.get('New Alloy'), PNG);
});

test('fetchWikiIcon validates PNG bytes and sends generic User-Agent', async () => {
    let seenUrl = null;
    let seenUa = null;
    const ok = await fetchWikiIcon('Desc_OreIron_C', 'Iron Ore', {
        fetchFn: async (url, opts) => {
            seenUrl = url;
            seenUa = opts?.headers?.['User-Agent'];
            return {ok: true, arrayBuffer: async () => PNG};
        },
    });
    assert.equal(seenUrl, 'https://satisfactory.wiki.gg/images/Iron_Ore.png');
    assert.equal(seenUa, 'Satiscope');
    assert.deepEqual(ok, PNG);

    const notPng = await fetchWikiIcon('Desc_OreIron_C', 'Iron Ore', {
        fetchFn: async () => ({ok: true, arrayBuffer: async () => Buffer.from('<html>404</html>')}),
    });
    assert.equal(notPng, null);
});

test('a building is found by its name too, under the class its icon file has', () => {
    const icons = new IconStore({recipes: {items: new Map(), buildings: new Map([['Build_PipelinePump_C', {name: 'Pipeline Pump Mk.1'}]])}});
    assert.equal(icons.classOf('Pipeline Pump Mk.1'), 'Desc_PipelinePump_C');
    assert.equal(icons.displayNameOf('Desc_PipelinePump_C'), 'Pipeline Pump Mk.1');
});
