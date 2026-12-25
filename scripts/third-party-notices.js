// Writes THIRD-PARTY-NOTICES.txt: the licences of everything the installer ships besides Satiscope's own code
// (the model extractor writes its own, scripts/build-extractor.js). Run after adding or updating a library:
// node scripts/third-party-notices.js
import {existsSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const pkg = json(path.join(root, 'package.json'));
// devDependencies whose code or files end up in the built web app (public/app).
const BUNDLED = ['react', 'react-dom', 'antd', '@ant-design/icons', '@tabler/icons', 'dayjs',
    '@fontsource/roboto', '@fontsource-variable/roboto-flex'];

// Where Node would find `name` from the package in `from`.
function find(name, from) {
    for (let dir = from; ; dir = path.dirname(dir)) {
        const d = path.join(dir, 'node_modules', name);
        if (existsSync(path.join(d, 'package.json'))) return d;
        if (dir === root) return null;
    }
}

const seen = new Map();

function add(name, from) {
    const dir = find(name, from);
    if (!dir || name.startsWith('@types/')) return;
    const p = json(path.join(dir, 'package.json'));
    const key = `${p.name} ${p.version}`;
    if (seen.has(key)) return;
    seen.set(key, {p, dir});
    for (const d of Object.keys(p.dependencies ?? {})) add(d, dir);
}

for (const name of [...Object.keys(pkg.dependencies), ...BUNDLED.filter((n) => pkg.devDependencies[n])]) add(name, root);

const out = [`Third-party software in Satiscope.

Satiscope itself is MIT licensed (see LICENSE). Electron, Chromium and Node.js, which the desktop app runs on,
carry their notices in LICENSE.electron.txt and LICENSES.chromium.html next to Satiscope.exe. The model extractor
carries its own in resources/extractor/THIRD-PARTY-LICENSES.txt. The Archivo font's licence is in
public/fonts/OFL.txt.`];
// MIT packages that publish no licence file: the standard text with their author.
const mit = readFileSync(path.join(root, 'LICENSE'), 'utf8').split('\n').slice(4).join('\n').trim();
for (const [key, {p, dir}] of [...seen].sort(([a], [b]) => a.localeCompare(b))) {
    const files = readdirSync(dir).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f)).sort();
    out.push(`${'='.repeat(80)}\n${key}\nLicence: ${p.license}`);
    if (files.length) out.push(...files.map((f) => readFileSync(path.join(dir, f), 'utf8').trim()));
    else if (p.license === 'MIT') out.push(`Copyright (c) ${p.author?.name ?? p.author ?? `the ${p.name} authors`}\n\n${mit}`);
    else throw new Error(`${key}: no licence file, licence ${p.license}`);
}
writeFileSync(path.join(root, 'THIRD-PARTY-NOTICES.txt'), `${out.join('\n\n').replaceAll('\r\n', '\n')}\n`);
console.log(`THIRD-PARTY-NOTICES.txt: ${seen.size} packages.`);
