// Worker thread of src/flowrun.js: parses one save and runs the factory simulator or its suggestions on it (seconds for a large factory, so
// never on the companion's own thread). Reads the save file only. Posts { json } or { error }.
import {readFile} from 'node:fs/promises';
import {parentPort, workerData} from 'node:worker_threads';
import {viewSuggest} from './flowadvice.js';
import {flowGraph} from './flowgraph.js';
import {suggestFlow} from './flowsuggest.js';
import {flowView} from './flowview.js';
import {saveObjects} from './model.js';
import {RecipeBook} from './recipes.js';

try {
    const {file, time, world, book, task, areas} = workerData;
    const {Parser} = await import('@etothepii/satisfactory-file-parser');
    const buf = await readFile(file);
    const save = Parser.ParseSave('save', new Uint8Array(buf).buffer);
    const recipes = Object.assign(new RecipeBook(), book);
    let view;
    if (task === 'suggest') {
        const model = flowGraph(saveObjects(save), recipes);
        view = viewSuggest(suggestFlow(model, recipes), model, recipes, {areas});
    } else view = flowView(saveObjects(save), recipes);
    parentPort.postMessage({json: JSON.stringify({world: save.header?.sessionName ?? world ?? null, saved: time, ...view})});
} catch (e) {
    parentPort.postMessage({error: e?.message ?? String(e)});
}
