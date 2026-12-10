// Put Satiscope pins on the in-game map: writes a COPY of a save with the pins as map markers (src/ingamepins.js).
//   node scripts/pins-to-save.js <pins.json> [--save <file.sav>] [--out <dir>]
// <pins.json> is the Map page's pin export. Without --save the newest world save is used. The copy goes to --out
// (default %APPDATA%/Satiscope/ingame-pins) with an untouched backup of the source; copy it into the game's save folder
// yourself (game closed) and load it. The original save and the running game are never touched.
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {writePinsSave} from '../src/ingamepins.js';
import {newestSave} from '../src/save.js';
import {USER_DIR} from '../src/config.js';

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const pinsFile = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--save' && args[i - 1] !== '--out');
if (!pinsFile) { console.error('usage: node scripts/pins-to-save.js <pins.json> [--save file.sav] [--out dir]'); process.exit(2); }
const j = JSON.parse(await readFile(pinsFile, 'utf8'));
const pins = Array.isArray(j) ? j : j.pins;
let src = flag('--save');
if (!src) {
    const dir = undefined; // default save folder
    src = (await newestSave(dir))?.file;
}
if (!src) { console.error('no save found, pass --save'); process.exit(1); }
const out = flag('--out') || path.join(USER_DIR || '.', 'ingame-pins');
const r = await writePinsSave({srcFile: src, pins, outDir: out});
console.log(`Wrote ${r.file}\nBackup of the source: ${r.backup}\nAdded ${r.added} markers, replaced ${r.removed} of ours, ${r.kept} others untouched, ${r.skipped} pins skipped.`);
