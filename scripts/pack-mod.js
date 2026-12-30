// Makes the mod package Satiscope ships from Alpakit's output: only what the game loads, no debug files.
// Usage: npm run mod:pack -- <unpacked SatiscopeLink-Windows folder> --build <game changelist the mod was built for>
// Writes build/mod/SatiscopeLink with a manifest of checksums. `npm run app:installer` ships it (docs/satiscope-mod.md).
import {copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const {values, positionals} = parseArgs({allowPositionals: true, options: {build: {type: 'string'}}});
    if (positionals.length !== 1) throw new Error('usage: npm run mod:pack -- <folder> --build <changelist>');
    const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
    const out = path.join(root, 'build', 'mod', MOD_REF);
    const manifest = packMod(path.resolve(positionals[0]), out, Number(values.build));
    console.log(`Mod ${manifest.modVersion} for game build ${manifest.gameBuild}: ${Object.keys(manifest.files).length} files in ${out}`);
}
