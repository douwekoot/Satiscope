// Linux and Steam Deck: where Steam, the game, its saves and its process are. Fake folders, any OS but Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, symlinkSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {userDir} from '../src/config.js';
import {findGameDirs, steamLibraryDirs} from '../src/deps.js';
import {gameRunning, quitGame} from '../src/game.js';
import {defaultSaveDir} from '../src/save.js';

const skip = process.platform === 'win32';
const put = (file, text = '') => {
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, text);
};

test('the settings folder follows XDG', () => {
    assert.equal(userDir({HOME: '/home/a'}, 'linux'), path.join('/home/a', '.config', 'Satiscope'));
    assert.equal(userDir({HOME: '/home/a', XDG_CONFIG_HOME: '/cfg'}, 'linux'), path.join('/cfg', 'Satiscope'));
    assert.equal(userDir({HOME: '/home/a'}, 'darwin'), null);
});

test('finds the game and its Proton saves in another library, also with a Flatpak Steam', {skip}, () => {
    for (const root of ['.local/share/Steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam']) {
        const home = mkdtempSync(path.join(os.tmpdir(), 'deck-'));
        const card = path.join(home, 'card');
        put(path.join(home, root, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders"\n{\n"1"\n{\n"path"\t\t"${card}"\n}\n}`);
        put(path.join(card, 'steamapps', 'appmanifest_526870.acf'), '"AppState"\n{\n"installdir"\t\t"Satisfactory"\n}');
        const game = path.join(card, 'steamapps', 'common', 'Satisfactory');
        mkdirSync(path.join(game, 'FactoryGame'), {recursive: true});
        const saves = path.join(card, 'steamapps', 'compatdata', '526870', 'pfx', 'drive_c', 'users', 'steamuser',
            'AppData', 'Local', 'FactoryGame', 'Saved', 'SaveGames');
        mkdirSync(saves, {recursive: true});
        mkdirSync(path.join(home, '.steam'), {recursive: true});
        symlinkSync(path.join(home, root), path.join(home, '.steam', 'steam'));
        const env = {HOME: home};
        assert.equal(steamLibraryDirs(env, null, 'linux').filter((d) => d.endsWith('Steam')).length, new Set(steamLibraryDirs(env, null, 'linux').filter((d) => d.endsWith('Steam'))).size);
        assert.deepEqual(findGameDirs(env, null, 'linux'), [game]);
        assert.equal(defaultSaveDir(env, 'linux'), saves);
    }
    assert.equal(defaultSaveDir({HOME: '/nowhere'}, 'linux'), null);
});

test('sees the game running under Proton, and only the game', {skip}, async () => {
    const procDir = mkdtempSync(path.join(os.tmpdir(), 'proc-'));
    const options = {platform: 'linux', procDir};
    const exe = 'Z:\\lib\\Satisfactory\\FactoryGame\\Binaries\\Win64\\FactoryGameSteam-Win64-Shipping.exe';
    put(path.join(procDir, '10', 'cmdline'), `/usr/bin/reaper\0${exe}\0`);
    assert.equal(await gameRunning(true, options), false);
    put(path.join(procDir, '11', 'cmdline'), `${exe}\0FactoryGame\0`);
    assert.equal(await gameRunning(false, options), true);
    const killed = [];
    assert.equal(await quitGame({...options, kill: (pid, signal) => killed.push([pid, signal])}), true);
    assert.deepEqual(killed, [[11, 'SIGKILL']]);
    assert.equal(await gameRunning(true, {platform: 'linux', procDir: path.join(procDir, 'none')}), true);
});
