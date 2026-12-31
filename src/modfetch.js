// Downloads a newer build of our game mod after a game update, so players don't wait for a new Satiscope.
// The bundle goes into the game as code, so it is only taken when it is signed with the owner's Ed25519 key
// (scripts/mod-key.js). Without a public key here nothing is ever downloaded. Design: docs/satiscope-mod.md.
import {createHash, verify} from 'node:crypto';
import {existsSync, readdirSync} from 'node:fs';
import {mkdir, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';

/** The owner's public key (PEM), as `npm run mod:key` prints it. */
export const MOD_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA9TUhrR+WKRXcbRYEhuF23u208DL3VVoDC/0ln3EdAuU=
-----END PUBLIC KEY-----
`;
// Fixed on purpose: the settings file's updates.repo must not decide where game code comes from.
const RELEASES = 'https://api.github.com/repos/douwekoot/Satiscope/releases?per_page=100';
const TAG = /^mod-(\d+\.\d+\.\d+)-(\d+)$/;
const MAX_BYTES = 30e6;
const RETRY_MS = 60 * 60 * 1000;
const tried = new Map(); // build -> when it was last looked for

export const downloadedDir = (dataDir) => path.join(dataDir, 'mod');
export function downloadedPackageDirs(dataDir) {
    if (!dataDir) return [];
    try {
        return readdirSync(downloadedDir(dataDir)).filter((n) => /^\d+-\d+\.\d+\.\d+$/.test(n))
            .map((n) => path.join(downloadedDir(dataDir), n));
    } catch {
        return [];
    }
}

const newestFirst = (a, b) => b.version.localeCompare(a.version, undefined, {numeric: true});

async function download(url, fetchFn, max) {
    const res = await fetchFn(url, {headers: {'User-Agent': 'satiscope-mod'}, signal: AbortSignal.timeout(60000)});
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    if (Number(res.headers.get('content-length')) > max) throw new Error(`${url} is too large`);
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > max) throw new Error(`${url} is too large`);
    return data;
}

/**
 * Looks for the newest signed mod for `build` and unpacks it into dataDir/mod. Resolves 'off' (no key), 'waiting'
 * (looked less than an hour ago), 'none' or 'fetched'. Throws on a download that can't be trusted.
 */
export async function fetchSignedMod({build, dataDir, publicKey = MOD_PUBLIC_KEY, fetchFn = fetch, now = Date.now()}) {
    if (!publicKey || !dataDir) return 'off';
    if (now - (tried.get(build) ?? -Infinity) < RETRY_MS) return 'waiting';
    tried.set(build, now);
    const releases = JSON.parse((await download(RELEASES, fetchFn, MAX_BYTES)).toString('utf8'));
    const found = releases.filter((r) => !r.draft).flatMap((r) => {
        const [, version, gameBuild] = TAG.exec(r.tag_name ?? '') ?? [];
        if (Number(gameBuild) !== build) return [];
        const name = `SatiscopeLink-${version}-${build}.json`;
        const asset = (n) => r.assets?.find((a) => a.name === n)?.browser_download_url;
        return asset(name) && asset(`${name}.sig`) ? [{version, url: asset(name), sigUrl: asset(`${name}.sig`)}] : [];
    }).sort(newestFirst)[0];
    if (!found) return 'none';
    const out = path.join(downloadedDir(dataDir), `${build}-${found.version}`);
    if (existsSync(out)) return 'none'; // had it, and it did not fit

    const data = await download(found.url, fetchFn, MAX_BYTES);
    const signature = await download(found.sigUrl, fetchFn, 1024);
    if (!verify(null, data, publicKey, signature)) throw new Error(`${found.url} is not signed with Satiscope's key`);
    const {files: contents, ...manifest} = JSON.parse(data.toString('utf8'));
    // The signed bytes name the version and build, so an old bundle can't be served under a newer tag.
    if (manifest.gameBuild !== build || manifest.modVersion !== found.version) throw new Error(`${found.url} is for another version or game build`);

    const {PACKAGE_FILE, MARKER} = await import('./modinstall.js');
    const tmp = `${out}.${process.pid}.tmp`;
    await rm(tmp, {recursive: true, force: true});
    try {
        const files = {};
        for (const [file, base64] of Object.entries(contents ?? {})) {
            if (!PACKAGE_FILE.test(file)) throw new Error(`${file} does not belong in the mod`);
            const content = Buffer.from(base64, 'base64');
            files[file] = createHash('sha256').update(content).digest('hex');
            await mkdir(path.dirname(path.join(tmp, file)), {recursive: true});
            await writeFile(path.join(tmp, file), content);
        }
        manifest.files = files;
        await writeFile(path.join(tmp, MARKER), JSON.stringify(manifest, null, 2));
        await rename(tmp, out);
    } finally {
        await rm(tmp, {recursive: true, force: true});
    }
    return 'fetched';
}
