import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {findGameDirs, regFolder, steamLibraries, withFrmAutostart, withFrmPushCycle, AUTOSTART_KEY, PUSH_CYCLE_KEY} from '../src/deps.js';

test('deps: Steam library paths come out of libraryfolders.vdf unescaped', () => {
    const vdf = '"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"E:\\\\SteamLibrary"\n\t}\n}';
    assert.deepEqual(steamLibraries(vdf), ['C:\\Program Files (x86)\\Steam', 'E:\\SteamLibrary']);
});

test('deps: FRM autostart is added to an existing mIntValues list, CRLF kept', () => {
    const ini = '[/Script/FactoryGame.FGGameUserSettings]\r\nmIntValues=(("r.VSync", 1),("sg.EffectsQuality", 2))\r\nmFloatValues=\r\n';
    const out = withFrmAutostart(ini);
    assert.equal(out, `[/Script/FactoryGame.FGGameUserSettings]\r\nmIntValues=(("r.VSync", 1),("sg.EffectsQuality", 2),("${AUTOSTART_KEY}", 1))\r\nmFloatValues=\r\n`);
});

test('deps: FRM autostart that is off is switched on; on already gives null', () => {
    const off = `mIntValues=(("a", 3),("${AUTOSTART_KEY}", 0))\n`;
    assert.equal(withFrmAutostart(off), `mIntValues=(("a", 3),("${AUTOSTART_KEY}", 1))\n`);
    assert.equal(withFrmAutostart(withFrmAutostart(off)), null);
});

test('deps: an empty mIntValues line, a bare section, or no section at all get the entry', () => {
    const entry = `("${AUTOSTART_KEY}", 1)`;
    assert.equal(withFrmAutostart('mIntValues=\n'), `mIntValues=(${entry})\n`);
    assert.equal(withFrmAutostart('[/Script/FactoryGame.FGGameUserSettings]\n[Other]\n'),
        `[/Script/FactoryGame.FGGameUserSettings]\nmIntValues=(${entry})\n[Other]\n`);
    assert.equal(withFrmAutostart('[Other]\n'), `[Other]\n[/Script/FactoryGame.FGGameUserSettings]\nmIntValues=(${entry})\n`);
});

test('deps: FRM push cycle is added to mStringValues beside the token, which stays as it was', () => {
    const ini = '[/Script/FactoryGame.FGGameUserSettings]\r\nmIntValues=(("a", 1))\r\nmStringValues=(("FicsitRemoteMonitoring.uWS.AuthenticationToken", "secret"))\r\n';
    const out = withFrmPushCycle(ini);
    assert.equal(out, `[/Script/FactoryGame.FGGameUserSettings]\r\nmIntValues=(("a", 1))\r\nmStringValues=(("FicsitRemoteMonitoring.uWS.AuthenticationToken", "secret"),("${PUSH_CYCLE_KEY}", "1.0"))\r\n`);
    assert.equal(withFrmPushCycle(out), null);
    assert.equal(withFrmPushCycle(out, 2), out.replace('"1.0"', '"2.0"'));
    assert.equal(withFrmPushCycle('[/Script/FactoryGame.FGGameUserSettings]\n'),
        `[/Script/FactoryGame.FGGameUserSettings]\nmStringValues=(("${PUSH_CYCLE_KEY}", "1.0"))\n`);
});

test('deps: the Steam folder comes out of the registry answer', () => {
    assert.equal(regFolder('\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    SteamPath    REG_SZ    d:/my games/steam\r\n\r\n'), 'd:\\my games\\steam');
    assert.equal(regFolder('\r\nERROR: not found\r\n'), null);
});

test('deps: the game is found when Steam itself is outside Program Files', (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'steam-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const steam = path.join(dir, 'Steam');
    const game = path.join(steam, 'steamapps', 'common', 'Satisfactory');
    mkdirSync(path.join(game, 'FactoryGame'), {recursive: true});
    writeFileSync(path.join(steam, 'steamapps', 'appmanifest_526870.acf'), '"installdir" "Satisfactory"');
    const env = {ProgramFiles: path.join(dir, 'Program Files')};
    assert.deepEqual(findGameDirs(env), []);
    assert.deepEqual(findGameDirs(env, steam), [game]);
    assert.deepEqual(findGameDirs({ProgramFiles: dir}, steam.toLowerCase()), [game], 'the same folder counts once');
});
