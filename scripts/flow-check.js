// Compare the factory simulator with a save: predicted speed of every machine against the productivity the game
// measured and saved. Reads files only (save, game docs, last known state); never contacts the game or FRM. Usage:
//   npm run flow:check                       newest save of the configured world
//   npm run flow:check -- --save <file.sav>  another save
//     --state <last-state.json>  live data recorded around the save (node purity is not in a save)
//     --docs <en-US.json>        the game's CommunityResources/Docs file, when the game is not installed here
//     --top 15                   how many misses to list
//     --why <machine id>         follow one machine to the cause
//     --json <file>              write every machine, belt and gap for a closer look
import {readFile, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {newestSave} from '../src/save.js';
import {saveObjects} from '../src/model.js';
import {loadConfig} from '../src/config.js';
import {loadRecipeBook, readRecipeBook} from '../src/recipes.js';
import {lastStateFile, loadLastState, loadWorldState} from '../src/laststate.js';
import {checkFlow} from '../src/flowreport.js';

const {values: opts} = parseArgs({
    options: {
        save: {type: 'string'}, state: {type: 'string'}, docs: {type: 'string'}, json: {type: 'string'}, why: {type: 'string'},
        top: {type: 'string', default: '15'},
    },
});
const stop = (text) => {
    console.error(text);
    process.exit(1);
};
const cfg = loadConfig();
const file = opts.save ?? (await newestSave(cfg.saveDir || undefined, cfg.world || '').catch(() => stop('No save found. Pass one with --save.'))).file;
const book = await (opts.docs ? readRecipeBook(opts.docs) : loadRecipeBook()).catch((e) => stop(`Could not read ${opts.docs}: ${e.message}`));
if (!book.recipes.size) stop('No recipes found. Pass the game\'s CommunityResources/Docs/en-US.json with --docs.');

console.log(`Reading ${path.basename(file)} …`);
const {Parser} = await import('@etothepii/satisfactory-file-parser');
const save = Parser.ParseSave(path.basename(file, '.sav'), new Uint8Array(await readFile(file).catch((e) => stop(`Could not read the save: ${e.message}`))).buffer);
const world = save.header?.sessionName ?? null;
const state = opts.state ? loadLastState(opts.state) : world && loadWorldState(lastStateFile(), world);
if (opts.state && !state) stop(`Could not read ${opts.state}.`);
// A copied file gets a new date, so the time the game wrote goes first.
const saved = Number(save.header?.saveDateTime) || (await stat(file)).mtimeMs;
const {text, model, result, score} = checkFlow(saveObjects(save), book, {world, saved, state, top: Number(opts.top), why: opts.why ?? null});
console.log(`\n${text}`);
if (opts.json) {
    const runs = model.edges.map((e) => ({id: e.id, from: e.from, to: e.to, cap: e.cap, seen: e.seen, ...result.flows.get(e.id)}));
    await writeFile(opts.json, JSON.stringify({report: model.report, settled: result.settled, groups: score.groups, belts: score.belts, rows: score.rows, runs}, null, 1));
    console.log(`\nWrote ${opts.json}`);
}
