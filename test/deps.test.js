import test from 'node:test';
import assert from 'node:assert/strict';
import {steamLibraries, withFrmAutostart, AUTOSTART_KEY} from '../src/deps.js';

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
