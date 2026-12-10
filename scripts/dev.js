// Development mode: builds the new app once, keeps rebuilding public/app on every change in web/, and runs the
// companion next to it. Refresh the page (F5) to see an edit; the companion serves the newest build from disk on
// every request. Arguments go to the companion: `npm run dev` (your game), `npm run dev:demo` (recorded data),
// `npm run dev -- --port 8192`.
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const config = path.join(root, 'web', 'vite.config.js');
const args = process.argv.slice(2);

const first = spawnSync(process.execPath, [vite, 'build', '--config', config], {cwd: root, stdio: 'inherit'});
if (first.status !== 0) process.exit(first.status ?? 1);

const watcher = spawn(process.execPath, [vite, 'build', '--watch', '--config', config], {cwd: root, stdio: 'inherit'});
const companion = spawn(process.execPath, [path.join(root, 'src', 'index.js'), ...args], {cwd: root, stdio: 'inherit'});

let stopping = false;
const stop = (code = 0) => {
    if (stopping) return;
    stopping = true;
    watcher.kill();
    companion.kill();
    process.exit(code);
};
companion.on('exit', (code) => stop(code ?? 0));
watcher.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
