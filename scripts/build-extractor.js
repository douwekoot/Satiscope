// Publishes the model extractor (tools/building-export) as one self-contained exe into build/extractor, with the
// licences of everything in it. The installer ships that folder, so users need neither the source nor .NET.
// Needs the .NET 10 SDK on the machine that builds. npm run extractor:build
import {spawnSync} from 'node:child_process';
import {existsSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.join(root, 'tools', 'building-export');
const out = path.join(root, 'build', 'extractor');

rmSync(out, {recursive: true, force: true});
// The exe carries the same numeric product version as the app and the installer (scripts/build-installer.js).
const {version} = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const m = /^(\d+\.\d+\.\d+)(?:-[a-z]+\.?(\d+))?/i.exec(version);
const numeric = m ? `${m[1]}.${m[2] ?? 0}` : '0.0.0.0';
const run = spawnSync('dotnet', ['publish', project, '-c', 'Release', '-r', 'win-x64', '--self-contained',
    '-p:PublishSingleFile=true', '-p:IncludeNativeLibrariesForSelfExtract=true', '-p:DebugType=none',
    '-p:Product=Satiscope', `-p:Version=${numeric}`, '-p:IncludeSourceRevisionInInformationalVersion=false', '-o', out], {stdio: 'inherit'});
if (run.error) {
    console.error('Could not run dotnet. Install the .NET 10 SDK, then try again.');
    process.exit(1);
}
if (run.status !== 0) process.exit(run.status ?? 1);

// Each package's own licence file, else its declared licence and copyright line.
const assets = JSON.parse(readFileSync(path.join(project, 'obj', 'project.assets.json'), 'utf8'));
const folders = Object.keys(assets.packageFolders);
const libraries = Object.entries(assets.libraries).filter(([, v]) => v.type === 'package')
    .filter(([name]) => !/^(SixLabors\.ImageSharp|OodleSharp)\//.test(name)) // left out of the exe (BuildingExport.csproj)
    .map(([name, v]) => [name, v.path]);
const dotnet = Object.values(assets.project.frameworks)[0].downloadDependencies
    ?.find((d) => d.name === 'Microsoft.NETCore.App.Runtime.win-x64');
if (dotnet) {
    const v = dotnet.version.match(/[\d.]+[\w.-]*/)[0];
    libraries.push([`${dotnet.name}/${v}`, `${dotnet.name}/${v}`.toLowerCase()]);
}
const tag = (xml, name) => xml.match(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`))?.[1]?.trim() ?? '';
const text = ['Third-party software in BuildingExport.exe.'];
for (const [name, rel] of libraries.sort()) {
    const dir = folders.map((f) => path.join(f, rel)).find(existsSync);
    if (!dir) throw new Error(`Package folder not found: ${name}`);
    const files = readdirSync(dir);
    const spec = files.find((f) => f.endsWith('.nuspec'));
    const xml = spec ? readFileSync(path.join(dir, spec), 'utf8') : '';
    const own = files.filter((f) => /^(license|notice|third-?party-?notices)(\.(txt|md))?$/i.test(f));
    text.push(`\n${'='.repeat(80)}\n${name}\nLicence: ${tag(xml, 'license') || tag(xml, 'licenseUrl')}\n${tag(xml, 'copyright') || `Authors: ${tag(xml, 'authors')}`}`);
    for (const f of own) text.push(readFileSync(path.join(dir, f), 'utf8').trim());
}
for (const f of readdirSync(path.join(project, 'licences')).sort()) {
    text.push(`\n${'='.repeat(80)}\n${f.replace('.txt', '')}\n\n${readFileSync(path.join(project, 'licences', f), 'utf8').trim()}`);
}
writeFileSync(path.join(out, 'THIRD-PARTY-LICENSES.txt'), `${text.join('\n')}\n`);
console.log(`Extractor: ${out}`);
