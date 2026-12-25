// `npm run app`: builds the new app, keeps rebuilding public/app on every change in web/, and runs the Electron app,
// which reloads its window when public/ changes and restarts its companion when src/ changes (electron/main.cjs).
// Arguments go to the app: `npm run app -- --port 8192`. `npm run app:once` starts Electron without any watching.
import {spawn, spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const config = path.join(root, 'web', 'vite.config.js');
const electron = createRequire(import.meta.url)('electron');

spawnSync(process.execPath, [path.join(root, 'scripts', 'dev-name.js')], {cwd: root, stdio: 'inherit'});

const first = spawnSync(process.execPath, [vite, 'build', '--config', config], {cwd: root, stdio: 'inherit'});
if (first.status !== 0) process.exit(first.status ?? 1);

const watcher = spawn(process.execPath, [vite, 'build', '--watch', '--config', config], {cwd: root, stdio: 'inherit'});
// Started from the Start menu shortcut, this script runs on Electron's own Node: the app must not inherit that.
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;
const app = spawn(electron, ['.', ...process.argv.slice(2)], {cwd: root, env, stdio: 'inherit'});

const stop = (code = 0) => {
    watcher.kill();
    app.kill();
    process.exit(code);
};
app.on('exit', (code) => stop(code ?? 0));
watcher.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
