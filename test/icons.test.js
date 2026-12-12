import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {IconStore} from '../src/icons.js';

test('IconStore copies an icon from the FRM folder once and serves it from the cache', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'icons-'));
    const game = path.join(root, 'game');
    const dir = path.join(game, 'FactoryGame', 'Mods', 'FicsitRemoteMonitoring', 'Icons');
    await mkdir(dir, {recursive: true});
    await writeFile(path.join(dir, 'Desc_IronPlate_C.png'), 'png');
    const recipes = {items: new Map([['Desc_IronPlate_C', {name: 'Iron Plate'}]])};
    const store = new IconStore({cacheDir: path.join(root, 'cache'), gameDirs: [game], recipes});
    assert.equal(String(await store.get('Iron Plate')), 'png');
    assert.equal(await readFile(path.join(root, 'cache', 'Desc_IronPlate_C.png'), 'utf8'), 'png');
    assert.equal(String(await store.get('Desc_IronPlate_C')), 'png');
    assert.equal(await store.get('Nothing'), null);
    assert.equal(await store.get('../x'), null);
    assert.equal((await store.info()).cached, 1);
});
