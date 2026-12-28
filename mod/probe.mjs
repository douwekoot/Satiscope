// First test of a mod without SML. Needs no build tools: the plugin folders it makes hold no code.
//   node mod/probe.mjs empty  <game folder>   add a plugin with no code: is it loaded, is the save marked?
//   node mod/probe.mjs broken <game folder>   add a plugin whose code is missing: does the game still start?
//   node mod/probe.mjs remove <game folder>   take both away again
//   node mod/probe.mjs check  <save.sav>      is this save marked as modded, and did the game load the plugin?
// It only ever creates or deletes its own two folders under FactoryGame/Mods, and refuses while the game runs.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {readSaveHeader} from '../src/saveheader.js';

const NAMES = {empty: 'SatiscopeProbe', broken: 'SatiscopeBrokenProbe'};

function fail(message) {
    console.error(message);
    process.exit(1);
}

function modsDir(game) {
    const dir = path.join(game ?? '', 'FactoryGame');
    if (!game || !existsSync(dir)) fail('Give the Satisfactory install folder (the one that holds FactoryGame).');
    if (process.platform === 'win32' && /FactoryGame/i.test(execFileSync('tasklist', {encoding: 'utf8'}))) {
        fail('The game is running. Close it first.');
    }
    return path.join(dir, 'Mods');
}

const [command, target] = process.argv.slice(2);

if (command === 'empty' || command === 'broken') {
    const mods = modsDir(target);
    const name = NAMES[command];
    const others = existsSync(mods)
        ? readdirSync(mods, {withFileTypes: true}).filter((e) => e.isDirectory() && !Object.values(NAMES).includes(e.name))
        : [];
    if (others.length) console.warn(`Warning: other mods are installed (${others.map((e) => e.name).join(', ')}). Switch them off first, or the result means nothing.`);
    mkdirSync(path.join(mods, name), {recursive: true});
    const plugin = {FileVersion: 3, Version: 1, VersionName: '0.0.1', SemVersion: '0.0.1', FriendlyName: name, CanContainContent: false, RequiredOnRemote: false};
    if (command === 'broken') plugin.Modules = [{Name: name, Type: 'Runtime', LoadingPhase: 'PostDefault'}];
    writeFileSync(path.join(mods, name, `${name}.uplugin`), JSON.stringify(plugin, null, 4));
    console.log(`Added ${path.join(mods, name)}`);
} else if (command === 'remove') {
    const mods = modsDir(target);
    for (const name of Object.values(NAMES)) rmSync(path.join(mods, name), {recursive: true, force: true});
    console.log('Removed the probe plugins.');
} else if (command === 'check') {
    const header = target && await readSaveHeader(target);
    if (!header) fail('Give a .sav file that can be read.');
    console.log(`World: ${header.sessionName}\nMarked as modded: ${header.modded ? 'yes' : 'no'}\nMods in the save: ${header.mods.map((m) => m.reference || m.name).join(', ') || 'none'}`);
    const log = path.join(process.env.LOCALAPPDATA ?? '', 'FactoryGame', 'Saved', 'Logs', 'FactoryGame.log');
    if (existsSync(log)) {
        const lines = readFileSync(log, 'utf8').split('\n').filter((l) => l.includes('Satiscope'));
        console.log(lines.length ? `Game log:\n${lines.slice(0, 10).join('\n')}` : 'The game log does not mention the plugin.');
    }
} else {
    fail('Use: empty|broken|remove <game folder>, or check <save.sav>.');
}
