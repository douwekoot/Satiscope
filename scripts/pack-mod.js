// Makes the mod package Satiscope ships from Alpakit's output: only what the game loads, no debug files.
// Usage: npm run mod:pack -- <unpacked SatiscopeLink-Windows folder> --build <game changelist the mod was built for>
// Writes build/mod/SatiscopeLink with a manifest of checksums, the same files as one file in dist/mod to upload, and
// mod/release.json, which names that upload. Release builds download it (scripts/fetch-mod.js, docs/satiscope-mod.md).
import {createHash, sign} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {USER_DIR} from '../src/config.js';
import {LAUNCHER_BUILDS, MARKER, MOD_REF, PACKAGE_FILE, UPLUGIN, hasBuildFor, sha256Of} from '../src/modinstall.js';

/** Copies the allowed files of `from` into `to` and returns the manifest. */
export function packMod(from, to, gameBuild) {
    if (!Number.isInteger(gameBuild) || gameBuild <= 0) throw new Error('--build must be the game\'s changelist number');
    const files = readdirSync(from, {recursive: true}).map((f) => String(f).replaceAll('\\', '/'))
        .filter((f) => PACKAGE_FILE.test(f)).sort();
    if (!files.includes(UPLUGIN)) throw new Error(`no ${UPLUGIN} in ${from}`);
    const missing = LAUNCHER_BUILDS.filter((t) => !hasBuildFor(files, t));
    if (missing.length) throw new Error(`no .dll and .modules for ${missing.join(' and ')} in ${from}`);
    rmSync(to, {recursive: true, force: true});
    const manifest = {
        modVersion: JSON.parse(readFileSync(path.join(from, UPLUGIN), 'utf8').replace(/^﻿/, '')).VersionName,
        gameBuild,
        files: {},
    };
    for (const file of files) {
        const out = path.join(to, file);
        mkdirSync(path.dirname(out), {recursive: true});
        copyFileSync(path.join(from, file), out);
        manifest.files[file] = sha256Of(out);
    }
    writeFileSync(path.join(to, MARKER), JSON.stringify(manifest, null, 2));
    return manifest;
}

/**
 * Writes the packed folder as one file into `dist` and the pin that names its upload. With the signing key
 * (scripts/mod-key.js) it also writes `<file>.sig`, which installed copies need to download it. Returns {tag, file}.
 */
export function bundleMod(packed, manifest, dist, pinFile, privateKey = null) {
    const tag = `mod-${manifest.modVersion}-${manifest.gameBuild}`; // not "v…": that would start the installer workflow
    const name = `${MOD_REF}-${manifest.modVersion}-${manifest.gameBuild}.json`;
    const data = JSON.stringify({
        ...manifest,
        files: Object.fromEntries(Object.keys(manifest.files).map((f) => [f, readFileSync(path.join(packed, f)).toString('base64')])),
    });
    mkdirSync(dist, {recursive: true});
    writeFileSync(path.join(dist, name), data);
    if (privateKey) writeFileSync(path.join(dist, `${name}.sig`), sign(null, Buffer.from(data), privateKey));
    writeFileSync(pinFile, `${JSON.stringify({
        url: `https://github.com/douwekoot/Satiscope/releases/download/${tag}/${name}`,
        sha256: createHash('sha256').update(data).digest('hex'),
        ...manifest,
    }, null, 2)}\n`);
    return {tag, file: path.join(dist, name)};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const {values, positionals} = parseArgs({allowPositionals: true, options: {build: {type: 'string'}}});
    if (positionals.length !== 1) throw new Error('usage: npm run mod:pack -- <folder> --build <changelist>');
    const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
    const out = path.join(root, 'build', 'mod', MOD_REF);
    const manifest = packMod(path.resolve(positionals[0]), out, Number(values.build));
    const keyFile = USER_DIR && path.join(USER_DIR, 'mod-signing.key');
    const key = keyFile && existsSync(keyFile) ? readFileSync(keyFile, 'utf8') : null;
    const {tag, file} = bundleMod(out, manifest, path.join(root, 'dist', 'mod'), path.join(root, 'mod', 'release.json'), key);
    console.log(`Mod ${manifest.modVersion} for game build ${manifest.gameBuild}: ${Object.keys(manifest.files).length} files in ${out}`);
    console.log(`To release it: upload ${file}${key ? ` and ${file}.sig` : ''} to a GitHub pre-release tagged ${tag}, then commit mod/release.json.`);
}
