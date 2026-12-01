import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, utimes, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {saveFiles, newestSave, loadSaveLayers} from '../src/save.js';

// Layout of %LOCALAPPDATA%\FactoryGame\Saved\SaveGames: world saves in a <steam id> folder, game-wide files at the top.
async function saveDir() {
    const dir = await mkdtemp(path.join(tmpdir(), 'saves-'));
    const id = path.join(dir, '76561190000000000');
    await mkdir(id);
    const put = async (p, secondsAgo, body = 'x') => {
        await writeFile(p, body);
        const t = new Date(Date.now() - secondsAgo * 1000);
        await utimes(p, t, t);
    };
    await put(path.join(id, 'World_autosave_0.sav'), 300);
    await put(path.join(id, 'World_autosave_1.sav'), 60);
    await put(path.join(id, 'Other.sav'), 120);
    await put(path.join(dir, 'ServerManager_V2.sav'), 1); // newest, but not a world
    return dir;
}

test('saveFiles skips the server list and sorts world saves newest first', async () => {
    const dir = await saveDir();
    try {
        const names = (await saveFiles(dir)).map((f) => path.basename(f.file));
        assert.deepEqual(names, ['World_autosave_1.sav', 'Other.sav', 'World_autosave_0.sav']);
        assert.equal(path.basename((await newestSave(dir, 'World')).file), 'World_autosave_1.sav');
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
});

test('loadSaveLayers names every save it tried when none parses', async () => {
    const dir = await saveDir();
    try {
        await assert.rejects(loadSaveLayers({dir}), (e) => {
            assert.match(e.message, /could not read a save/);
            assert.match(e.message, /World_autosave_1\.sav/);
            assert.doesNotMatch(e.message, /ServerManager/);
            return true;
        });
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
});
