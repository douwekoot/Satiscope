// `npm run website`: satiscope.app as static files in dist/website, which is site/ with the published GitHub releases
// written into the Releases page. `-- --serve` shows it at http://127.0.0.1:8141/. The demo is built apart (build-demo-site.js).
import {createHash} from 'node:crypto';
import {cp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {API, HEADERS, html, releases, stamp} from '../site/releases.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'website');

/** The published releases, or none when GitHub doesn't answer: the page then asks again in the browser. */
async function fetchReleases() {
    const get = (more) => fetch(API, {headers: {...HEADERS, ...more}, signal: AbortSignal.timeout(15000)});
    try {
        const token = process.env.GITHUB_TOKEN; // optional, for more requests an hour
        let r = await get(token ? {Authorization: `Bearer ${token}`} : {});
        if (r.status === 401) r = await get({}); // a token of something else
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await r.json();
    } catch (e) {
        console.warn(`No releases from GitHub (${e.message}). The Releases page loads them in the browser.`);
        return [];
    }
}

/** site/releases.html with the versions in GitHub's answer. Without versions it keeps its line that says where they are. */
export function releasesPage(page, answer) {
    const list = releases(answer);
    if (!list.length) return page;
    const box = /<div class="releases" data-stamp="">[^]*?<\/div>/;
    if (!box.test(page)) throw new Error('site/releases.html has no empty list of releases');
    const attr = stamp(list).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return page.replace(box, () => `<div class="releases" data-stamp="${attr}">\n${html(list)}\n</div>`);
}

async function build() {
    await rm(OUT, {recursive: true, force: true});
    await cp(path.join(ROOT, 'site'), OUT, {recursive: true});
    const [page, css, js] = await Promise.all(['releases.html', 'releases.css', 'releases.js'].map((f) => readFile(path.join(OUT, f), 'utf8')));
    // The addresses change with the contents, so a saved copy never meets a newer page.
    const v = createHash('sha256').update(css + js).digest('hex').slice(0, 8);
    const fresh = page.replace('releases.css"', `releases.css?v=${v}"`).replace("releases.js'", `releases.js?v=${v}'`);
    await writeFile(path.join(OUT, 'releases.html'), releasesPage(fresh, await fetchReleases()));
    console.log(`Website in ${path.relative(ROOT, OUT)}`);
}

/** Shows the built files as GitHub Pages does: /releases is releases.html. */
function serve(port = 8141) {
    const types = {html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2'};
    createServer(async (req, res) => {
        const at = path.join(OUT, path.normalize(new URL(req.url, 'http://x').pathname));
        const file = at.endsWith(path.sep) ? `${at}index.html` : path.extname(at) ? at : `${at}.html`;
        const body = file.startsWith(OUT + path.sep) && await readFile(file).catch(() => null);
        res.writeHead(body ? 200 : 404, {'Content-Type': types[path.extname(file).slice(1)] ?? 'text/plain', 'Cache-Control': 'no-store'});
        res.end(body || 'Not found');
    }).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/releases`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await build();
    if (process.argv.includes('--serve')) serve();
}
