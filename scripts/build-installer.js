// Builds the Windows installer: electron-builder packs the unpacked app (dist/win-unpacked), then Inno Setup
// compiles build/satiscope.iss into dist/Satiscope-Setup-<version>.exe. Run through `npm run app:installer`.
// ISCC is found through the ISCC env var, PATH, or the usual Inno Setup folders.
import {spawnSync} from 'node:child_process';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const {version} = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

// Signed release builds (.github/workflows/release.yml) stop twice to have files signed:
//   --prepare-signing <dir>  pack the app and write the unsigned uninstaller into <dir>
//   --signed <dir>           compile the installer from the packed app and the signed uninstaller in <dir>
function dirAfter(flag) {
    const i = process.argv.indexOf(flag);
    return i < 0 ? null : path.resolve(root, process.argv[i + 1]);
}

const prepare = dirAfter('--prepare-signing');
const signDir = prepare ?? dirAfter('--signed');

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

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
if (!process.argv.includes('--skip-pack') && !process.argv.includes('--signed')) {
    // The exe carries the same numeric product version as the installer and the model extractor.
    const r = spawnSync(npx, ['electron-builder', '--win', 'dir', '--publish', 'never',
        `-c.extraMetadata.shortVersionWindows=${numeric(version)}`], {cwd: root, stdio: 'inherit', shell: true});
    if (r.status !== 0) throw new Error('electron-builder failed');
}

const defines = [`/DAppVersion=${version}`, `/DAppVersionNumeric=${numeric(version)}`];
if (signDir) defines.push(`/DSignDir=${signDir}`);
const iscc = findIscc();
const compiled = spawnSync(iscc, [...defines, path.join(root, 'build', 'satiscope.iss')], {cwd: root, stdio: 'inherit'});
if (prepare) {
    // Without a signing tool Inno writes the uninstaller to sign and stops with an error. That is the expected end here.
    if (!existsSync(prepare) || !readdirSync(prepare).some((f) => f.endsWith('.e32'))) throw new Error('Inno Setup wrote no uninstaller to sign');
    console.log(`\nUninstaller to sign is in ${path.relative(root, prepare)}. The error above is expected.`);
} else {
    if (compiled.status !== 0) throw new Error(`${path.basename(iscc)} failed (${compiled.status ?? compiled.error?.message})`);
    console.log(`\nInstaller: dist/Satiscope-Setup-${version}.exe`);
}
