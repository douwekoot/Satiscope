// Adds GitHub's download numbers to GoatCounter, so visits and downloads stand on one private page (docs/website.md).
// GitHub only gives a total per file. Each run sends what was added since the last one, so GoatCounter gets a history.
// Run daily by .github/workflows/downloads.yml. Needs GOATCOUNTER_TOKEN; GOATCOUNTER_URL is for tests.
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {API} from '../site/releases.js';

const HITS = 500; // the most GoatCounter takes at once
const START = '2026-12-01T00:00:00Z'; // before the first release

/** The totals to keep in GoatCounter: [{path, title, total}]. `answer` is GitHub's list of releases. */
export function downloads(answer) {
    return answer.filter((r) => !r.draft).flatMap((r) => {
        const version = r.tag_name.replace(/^v/, '');
        const count = (name) => r.assets.find((a) => a.name === name)?.download_count ?? 0;
        const setup = `Satiscope-Setup-${version}.exe`;
        // The app downloads the checksum with every update. Hardly anyone else does.
        const updates = Math.min(count(`${setup}.sha256`), count(setup));
        return [
            {path: `download-button-${version}`, title: `${version}: Download button on the website or docs`, total: count('Satiscope-Setup.exe')},
            {path: `download-update-${version}`, title: `${version}: update from inside the app (estimate)`, total: updates},
            {path: `download-other-${version}`, title: `${version}: Releases page or GitHub (estimate)`, total: count(setup) - updates},
        ];
    });
}

/**
 * What GoatCounter still misses, as events. `known` is a Map of path to the number it has.
 * GoatCounter counts visitors, so each download needs a session of its own to count.
 */
export const missing = (wanted, known) => wanted.flatMap(({path, title, total}) =>
    Array.from({length: Math.max(0, total - (known.get(path) ?? 0))}, () => ({path, title, event: true, session: randomUUID()})));

/**
 * GoatCounter answers 404 to the first request a key makes in 24 hours, and the next one works. 429 is more than 4 a second.
 * It has done nothing with the request in either case, so asking again adds nothing twice.
 */
export async function json(url, options) {
    let r;
    for (let i = 0; i < 3; i++) {
        if (i) await new Promise((done) => setTimeout(done, 1500));
        r = await fetch(url, {...options, signal: AbortSignal.timeout(30000)});
        if (r.status !== 404 && r.status !== 429) break;
    }
    if (!r.ok) throw new Error(`${new URL(url).pathname}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
    return r.json();
}

/** One run. Returns how many downloads were added. */
export async function run({site, token, github = API, githubToken}) {
    const wanted = downloads(await json(github, {headers: githubToken ? {Authorization: `Bearer ${githubToken}`} : {}}));
    const headers = {'Content-Type': 'application/json', Authorization: `Bearer ${token}`};
    const known = new Map();
    const end = new Date(Date.now() + 86400000).toISOString();
    for (let i = 0; i < wanted.length; i += 50) {
        // One parameter with commas: GoatCounter reads only the first when it is repeated.
        const paths = wanted.slice(i, i + 50).map((w) => w.path).join(',');
        const query = new URLSearchParams({start: START, end, limit: '100', path_by_name: 'true', include_paths: paths});
        for (const h of (await json(`${site}/api/v0/stats/hits?${query}`, {headers})).hits ?? []) known.set(h.path, h.count);
    }
    const events = missing(wanted, known);
    for (let i = 0; i < events.length; i += HITS) {
        await json(`${site}/api/v0/count`, {method: 'POST', headers, body: JSON.stringify({hits: events.slice(i, i + HITS)})});
    }
    return events.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const {GOATCOUNTER_TOKEN: token, GOATCOUNTER_URL: site = 'https://satiscope.goatcounter.com', GITHUB_TOKEN: githubToken} = process.env;
    if (!token) console.log('No GOATCOUNTER_TOKEN, so nothing to do.');
    else console.log(`${await run({site, token, githubToken})} new downloads added.`);
}
