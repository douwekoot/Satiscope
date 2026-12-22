// What to change in the factory: tries faster belts, clock speeds, more machines and other small changes in the simulator
// on a save and ranks them by what the whole factory gains. Reads files only; never contacts the game or FRM. Usage:
//   npm run flow:suggest                       newest save of the configured world
//   npm run flow:suggest -- --save <file.sav>  another save
//     --state <last-state.json>  live data recorded around the save (node purity is not in a save)
//     --docs <en-US.json>        the game's CommunityResources/Docs file, when the game is not installed here
//     --top 12                   how many suggestions
//     --seconds 120              how long it may search
//     --json <file>              write the whole result
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {newestSave} from '../src/save.js';
import {saveObjects} from '../src/model.js';
import {loadConfig} from '../src/config.js';
import {loadRecipeBook, readRecipeBook} from '../src/recipes.js';
import {lastStateFile, loadLastState, loadWorldState} from '../src/laststate.js';
import {flowGraph} from '../src/flowgraph.js';
import {suggestFlow} from '../src/flowsuggest.js';
import {adviceText} from '../src/flowadvice.js';

const {values: opts} = parseArgs({
    options: {
        save: {type: 'string'}, state: {type: 'string'}, docs: {type: 'string'}, json: {type: 'string'},
        top: {type: 'string', default: '12'}, seconds: {type: 'string', default: '120'},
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
if (state) book.learnLayers(state.live);
const model = flowGraph(saveObjects(save), book);
const advice = suggestFlow(model, book, {budgetMs: Number(opts.seconds) * 1000, keep: Number(opts.top)});
const areaOf = (n) => (state?.live?.areas ?? []).find((a) => a.box && n.x >= a.box[0] && n.x <= a.box[2] && n.y >= a.box[1] && n.y <= a.box[3])?.name;
console.log(`\n${world ?? 'World without a name'}: ${adviceText(advice, model, book, {areaOf})}`);
if (opts.json) {
    await writeFile(opts.json, JSON.stringify(advice, null, 1));
    console.log(`\nWrote ${opts.json}`);
}
