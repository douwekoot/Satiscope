// Exports the machine models of the installed game (glTF, one per building class) for the Map's 3D view.
// Needs the .NET 10 SDK (https://dotnet.microsoft.com/download/dotnet/10.0). Game art: stays local, never committed.
// npm run buildings:extract [-- <game folder>] [-- --list | --dump Build_Name | --only <regex>]
// output: %APPDATA%\Satiscope\assets\models\*.glb and index.json (the companion serves them to the Map)
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findGameDirs} from '../src/deps.js';
import {USER_DIR} from '../src/config.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rest = process.argv.slice(2);
const folder = rest[0] && !rest[0].startsWith('--') ? rest.shift() : null;
const game = folder || findGameDirs()[0];
if (!game) {
    console.error('Satisfactory not found. Pass the game folder: npm run buildings:extract -- "<folder>"');
    process.exit(1);
}
const paks = path.join(game, 'FactoryGame', 'Content', 'Paks');
if (!existsSync(paks)) {
    console.error(`No Paks folder in ${game}`);
    process.exit(1);
}
const out = path.join(USER_DIR, 'assets', 'models');
const run = spawnSync('dotnet', ['run', '-c', 'Release', '--project', path.join(root, 'tools', 'building-export'), '--', paks, out, ...rest], {stdio: 'inherit'});
if (run.error) {
    console.error('Could not run dotnet. Install the .NET 10 SDK, then try again.');
    process.exit(1);
}
process.exit(run.status ?? 1);
