// Installs/removes a hidden launcher for the watcher in the current user's Startup folder (Linux: an XDG autostart entry).
// npm run autostart:install [-- <watcher args>]   e.g. -- --session "My World" -- --interval 60
// npm run autostart:uninstall
import {writeFileSync, rmSync, existsSync} from 'node:fs';
import {spawn, execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {removeGuard, syncGuard} from '../src/guardservice.js';
import {describe, syncMod} from '../src/modinstall.js';
import {installLoginEntry, removeLoginEntry, stopWatchers as stopLinuxWatchers} from '../src/loginentry.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const startup = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
const target = path.join(startup, 'Satiscope.vbs');
const legacy = path.join(startup, 'Satisfactory companion.vbs'); // launcher from before the rename
const [cmd, ...watcherArgs] = process.argv.slice(2);

// Ends running watchers (node.exe running src/autostart.js); their companion follows.
function stopWatchers() {
    const ps = "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | " +
        "Where-Object { $_.CommandLine -like '*src*autostart.js*' } | " +
        'ForEach-Object { Stop-Process -Id $_.ProcessId -Force; $_.ProcessId }';
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
        encoding: 'utf8',
        windowsHide: true
    }).trim();
    if (out) console.log(`Stopped running watcher(s): ${out.split(/\s+/).join(', ')}`);
}

const q = (s) => `""${s}""`; // VBScript: "" inside a string literal is one quote
if (process.platform === 'linux' && !process.env.APPDATA && (cmd === 'install' || cmd === 'uninstall')) {
    const watcher = [process.execPath, path.join(ROOT, 'src', 'autostart.js'), ...watcherArgs];
    stopLinuxWatchers();
    if (cmd === 'install') {
        console.log(`Installed: ${installLoginEntry(watcher)}`);
        spawn(watcher[0], watcher.slice(1), {detached: true, stdio: 'ignore'}).unref();
        console.log('Watcher started. Log: logs/autostart.log');
        if (syncGuard({enable: true}) === 'no-systemd') console.log('No systemd user session: Satiscope\'s game mod stays out.');
    } else {
        console.log(`Removed: ${removeLoginEntry()}`);
        removeGuard();
        describe(await syncMod({wanted: false})).forEach((line) => console.log(line));
    }
} else if (cmd === 'install') {
    if (!existsSync(startup)) throw new Error(`Startup folder not found: ${startup}`);
    const line = [q(process.execPath), q(path.join(ROOT, 'src', 'autostart.js')), ...watcherArgs.map(q)].join(' ');
    // Window style 0 = hidden, False = don't wait.
    const vbs = `' Starts the Satiscope watcher hidden. Remove with: npm run autostart:uninstall\r\n` +
        `CreateObject("WScript.Shell").Run "${line}", 0, False\r\n`;
    stopWatchers();
    rmSync(legacy, {force: true});
    writeFileSync(target, `\uFEFF${vbs}`, 'utf16le'); // Windows Script Host reads UTF-8 as ANSI, which breaks accents in a path
    console.log(`Installed: ${target}`);
    // Start it now too, so it works without logging off.
    spawn('wscript.exe', [target], {detached: true, stdio: 'ignore', windowsHide: true}).unref();
    console.log('Watcher started. Log: logs/autostart.log');
} else if (cmd === 'uninstall') {
    rmSync(target, {force: true});
    rmSync(legacy, {force: true});
    console.log(`Removed: ${target}`);
    stopWatchers();
    describe(await syncMod({wanted: false})).forEach((line) => console.log(line)); // nothing would guard it now
} else {
    console.log('usage: node scripts/autostart.js install|uninstall [watcher args]');
}
