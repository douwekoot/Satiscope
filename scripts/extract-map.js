// Extracts the in-game world map (8192 x 8192) from the installed game's own files into the HD map image.
// Needs the .NET 10 SDK (https://dotnet.microsoft.com/download/dotnet/10.0). Game art: stays local, never committed.
// npm run map:extract [-- <game folder>]   output: %APPDATA%\Satiscope\assets\world-map-hd.jpg
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findGameDirs} from '../src/deps.js';
import {USER_DIR} from '../src/config.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const game = process.argv[2] || findGameDirs()[0];
if (!game) {
    console.error('Satisfactory not found. Pass the game folder: npm run map:extract -- "<folder>"');
    process.exit(1);
}
const paks = path.join(game, 'FactoryGame', 'Content', 'Paks');
if (!existsSync(paks)) {
    console.error(`No Paks folder in ${game}`);
    process.exit(1);
}
const out = path.join(USER_DIR, 'assets', 'world-map-hd.jpg');
const run = spawnSync('dotnet', ['run', '-c', 'Release', '--project', path.join(root, 'tools', 'map-extract'), '--', paks, out], {stdio: 'inherit'});
if (run.error) {
    console.error('Could not run dotnet. Install the .NET 10 SDK, then try again.');
    process.exit(1);
}
process.exit(run.status ?? 1);
