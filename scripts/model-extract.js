// Write public/models/<slug>/as-built.json for one or more areas: exact placement from a save, state and rates
// from a /api/live copy. Usage:
//   npm run model:extract -- rotor-factory [quickwire-factory …]   (slugs of area names; --list shows them)
// Sources: by default the newest save + the running companion (--live URL). Or pass a copy taken earlier,
// for example before tearing a factory down: --save <file.sav>  --live-file <live.json> (a saved /api/live response).
//   --pad 16 (metres around the area box)
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {newestSave} from '../src/save.js';
import {extractArea, saveObjects, slugOf} from '../src/model.js';
import {loadConfig} from '../src/config.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const {values: opts, positionals} = parseArgs({
    allowPositionals: true,
    options: {
        live: {type: 'string', default: 'http://127.0.0.1:8091'},
        'live-file': {type: 'string'},
        save: {type: 'string'},
        pad: {type: 'string', default: '16'},
        list: {type: 'boolean', default: false},
    },
});

const cfg = loadConfig();
const liveFile = opts['live-file'];
let live;
if (liveFile) {
    live = JSON.parse(await readFile(liveFile, 'utf8').catch(() => {
        console.error(`Could not read ${liveFile}.`);
        process.exit(1);
    }));
} else {
    const res = await fetch(`${opts.live}/api/live`).catch((e) => ({ok: false, statusText: e.message}));
    if (!res.ok) {
        console.error(`Could not read ${opts.live}/api/live (${res.statusText}). Start the companion first: npm start`);
        process.exit(1);
    }
    live = await res.json();
}
const areas = (live.areas || []).filter((a) => a.role === 'production');
if (opts.list || !positionals.length) {
    for (const a of areas) console.log(`${slugOf(a.name).padEnd(34)} ${a.id.padEnd(4)} ${a.factories} machines${a.hub ? '  (hub)' : ''}`);
    process.exit(positionals.length ? 0 : 1);
}
const wanted = positionals.map((s) => {
    const a = areas.find((x) => slugOf(x.name) === s || x.id === s);
    if (!a) {
        console.error(`No production area "${s}". Run with --list.`);
        process.exit(1);
    }
    return a;
});

const file = opts.save || (await newestSave(cfg.saveDir || undefined, cfg.world || '')).file;
console.log(`Parsing ${path.basename(file)} …`);
const {Parser} = await import('@etothepii/satisfactory-file-parser');
const save = Parser.ParseSave(path.basename(file, '.sav'), new Uint8Array(await readFile(file)).buffer);
const objects = saveObjects(save);

for (const a of wanted) {
    const model = extractArea(objects, a, live, {padCm: Number(opts.pad) * 100});
    model.source = {save: path.basename(file), extracted: new Date().toISOString()};
    const dir = path.join(ROOT, 'public', 'models', model.slug);
    await mkdir(dir, {recursive: true});
    await writeFile(path.join(dir, 'as-built.json'), JSON.stringify(model));
    console.log(`${model.slug}: ${JSON.stringify(model.counts)}, ${model.lines.length} belts/pipes, ${model.size.map((n) => Math.round(n)).join(' × ')} m`);
}
