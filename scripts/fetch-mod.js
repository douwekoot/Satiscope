// Puts the mod package into build/mod before a build of the app. The built mod isn't in git: it is one file on its own
// GitHub release, and mod/release.json names it with its checksum (written by `npm run mod:pack`).
// Without mod/release.json the app ships without the mod. With it, a build fails when the file can't be had as named.
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MARKER, MOD_REF, PACKAGE_FILE, readPackage, sha256Of} from '../src/modinstall.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** 'none' (no pin), 'current' (`out` already holds it) or 'fetched'. Throws when it can't be had as named. */
export async function fetchMod({
                                   pinFile = path.join(root, 'mod', 'release.json'),
                                   out = path.join(root, 'build', 'mod', MOD_REF),
                                   fetchFn = fetch,
                               } = {}) {
    let text;
    try {
        text = readFileSync(pinFile, 'utf8');
    } catch (e) {
        if (e.code === 'ENOENT') return 'none';
        throw e;
    }
    const {url, sha256: want, ...manifest} = JSON.parse(text);
    const files = Object.keys(manifest.files ?? {});
    if (!url || !want || !files.length || !files.every((f) => PACKAGE_FILE.test(f))) throw new Error(`${pinFile} is not a mod release`);

    const local = readPackage([out]);
    if (local && JSON.stringify(local.manifest) === JSON.stringify(manifest)
        && files.every((f) => sha256Of(path.join(out, f)) === manifest.files[f])) return 'current';

    const res = await fetchFn(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const data = Buffer.from(await res.arrayBuffer());
    if (sha256(data) !== want) throw new Error(`${url} does not match the checksum in ${pinFile}`);
    const bundle = JSON.parse(data.toString('utf8'));
    rmSync(out, {recursive: true, force: true});
    for (const file of files) {
        const content = Buffer.from(bundle.files?.[file] ?? '', 'base64');
        if (sha256(content) !== manifest.files[file]) throw new Error(`${file} in the download does not match ${pinFile}`);
        mkdirSync(path.dirname(path.join(out, file)), {recursive: true});
        writeFileSync(path.join(out, file), content);
    }
    writeFileSync(path.join(out, MARKER), JSON.stringify(manifest, null, 2)); // last: without it there is no package
    return 'fetched';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const result = await fetchMod();
    console.log({none: 'Game mod: none named, building without it.', current: 'Game mod: already in build/mod.', fetched: 'Game mod: downloaded.'}[result]);
}
