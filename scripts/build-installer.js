// Builds the Windows installer: electron-builder packs the unpacked app (dist/win-unpacked), then Inno Setup
// compiles build/satiscope.iss into dist/Satiscope-Setup-<version>.exe. Run through `npm run app:installer`.
// ISCC is found through the ISCC env var, PATH, or the usual Inno Setup folders.
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const {version} = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

// 0.1.0-alpha.1 -> numeric 0.1.0.1 for the exe's version resource (prerelease number as 4th part).
function numeric(v) {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-[a-z]+\.?(\d+))?/i.exec(v);
    return m ? `${m[1]}.${m[2]}.${m[3]}.${m[4] ?? 0}` : '0.0.0.0';
}

function findIscc() {
    if (process.env.ISCC && existsSync(process.env.ISCC)) return process.env.ISCC;
    const where = spawnSync('where', ['ISCC'], {encoding: 'utf8'});
    if (where.status === 0) return where.stdout.split(/\r?\n/)[0].trim();
    const bases = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')];
    for (const base of bases.filter(Boolean)) {
        for (const dir of ['Inno Setup 7', 'Inno Setup 6']) {
            const f = path.join(base, dir, 'ISCC.exe');
            if (existsSync(f)) return f;
        }
    }
    throw new Error('Inno Setup (ISCC.exe) not found. Install it (winget install JRSoftware.InnoSetup) or set the ISCC environment variable.');
}

function run(cmd, args) {
    const r = spawnSync(cmd, args, {cwd: root, stdio: 'inherit', shell: false});
    if (r.status !== 0) throw new Error(`${path.basename(cmd)} failed (${r.status ?? r.error?.message})`);
}

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
if (!process.argv.includes('--skip-pack')) {
    const r = spawnSync(npx, ['electron-builder', '--win', 'dir', '--publish', 'never'], {cwd: root, stdio: 'inherit', shell: true});
    if (r.status !== 0) throw new Error('electron-builder failed');
}
run(findIscc(), [`/DAppVersion=${version}`, `/DAppVersionNumeric=${numeric(version)}`, path.join(root, 'build', 'satiscope.iss')]);
console.log(`\nInstaller: dist/Satiscope-Setup-${version}.exe`);
