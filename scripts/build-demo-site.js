// `npm run demo:site`: the public demo as static files in dist/demo-site, for any static host (GitHub Pages).
// It is the app built with web/demo/shim.js plus demo-data.json, recorded from a --demo companion started here.
// No game art, no settings or files of this machine; the build fails if a local path ends up in the data.
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'demo-site');
const PORT = Number(process.env.DEMO_SITE_PORT) || 8197;
const BASE = `http://127.0.0.1:${PORT}`;

// Nothing of this machine's Satiscope (settings, plugins, map image) may be read into the recording.
const home = os.homedir();
const temp = await mkdtemp(path.join(os.tmpdir(), 'demo-site-'));
process.env.APPDATA = temp;
const {startCore} = await import('../src/core.js');
const {METRICS} = await import('../src/history.js');
const {build} = await import('vite');

await build({
    configFile: path.join(ROOT, 'web', 'vite.config.js'),
    base: './', // works under any folder, such as GitHub Pages' /<repo>/
    build: {outDir: OUT, emptyOutDir: true},
    plugins: [{
        name: 'demo-shim',
        enforce: 'pre',
        // The error screen's picture is a frame from another game: the public site shows the logo there instead.
        resolveId(source) {
            return source === '../error.gif' ? path.join(ROOT, 'web', 'logo.svg') : null;
        },
        transform(code, id) {
            if (!id.replace(/\\/g, '/').endsWith('/web/src/main.jsx')) return null;
            return {code: `import '../demo/shim.js';\n${code}`, map: null};
        },
    }],
});

const core = await startCore({demo: true, port: PORT, intervalS: 1, pluginsDir: path.join(temp, 'plugins')});
let data;
try {
    const get = async (p, fallback) => {
        const r = await fetch(`${BASE}${p}`);
        if (r.ok) return r.json();
        if (fallback !== undefined) return fallback;
        throw new Error(`${p}: ${r.status}`);
    };
    const view = (world) => fetch(`${BASE}/api/worlds/view`, {method: 'POST', headers: {'Content-Type': 'application/json', Origin: BASE}, body: JSON.stringify({world})});
    for (let i = 0; i < 50 && !(await get('/api/live')).factories; i++) await new Promise((r) => setTimeout(r, 200));
    await new Promise((r) => setTimeout(r, 3000)); // a few polls, so the doctor and forecast have answered

    const common = {};
    for (const p of ['alerts', 'settings', 'backups', 'share', 'server', 'server/factory', 'server/local', 'plugins', 'system/cloudflared', 'history/info']) {
        const d = await get(`/api/${p}`, null);
        if (d !== null) common[p] = d;
    }
    const to = Date.now();
    common['history/sessions'] = await get('/api/history/sessions?limit=100');
    const log = {};
    for (const what of ['events', 'trains']) log[what] = await get(`/api/history/${what}?from=0`);
    // Item history at the three ranges of web/src/itemhistory.jsx, and one week's recap either way.
    const items = {};
    for (const {name} of (await get('/api/resources')).items) {
        for (const [hours, step] of [[1, 300], [24, 900], [168, 3600]]) {
            items[`${name}|${step}`] = await get(`/api/history/items?item=${encodeURIComponent(name)}&from=${to - hours * 3600000}&to=${to}&step=${step}`);
        }
    }
    const recap = {};
    for (const compare of ['window', 'session']) recap[compare] = await get(`/api/history/recap?from=${to - 7 * 86400000}&to=${to}&compare=${compare}`);
    const repair = await get('/api/repair', null);
    if (repair) {
        common.repair = repair;
        for (const s of repair.saves ?? []) common[`repair?save=${encodeURIComponent(s.id)}`] = await get(`/api/repair?save=${encodeURIComponent(s.id)}`, {error: 'Not available in the online demo'});
    }
    const serverHistory = {};
    for (const range of ['3h', '24h', '7d']) serverHistory[range] = await get(`/api/server/history?range=${range}`);
    const series = await get(`/api/history?from=${to - 3 * 86400000}&to=${to}&step=60`);

    const overview = await get('/api/worlds');
    common.worlds = overview;
    const followed = (await get('/api/status')).world.followed;
    const worlds = {};
    const names = [followed, ...(overview.worlds ?? overview).map((w) => w.name).filter((n) => n !== followed)];
    for (const name of names) {
        if (!(await view(name === followed ? null : name)).ok) continue; // a placeholder such as a joined game
        worlds[name] = {
            status: await get('/api/status'),
            live: await get('/api/live'),
            static: await get('/api/static'),
            tips: await get('/api/tips'),
        };
        for (const p of ['doctor', 'forecast', 'flow']) {
            const d = await get(`/api/${p}`, null);
            if (d !== null) worlds[name][p] = d;
        }
        for (let i = 0; i < 60; i++) { // the simulator answers { running: true } until it is done
            const d = await get('/api/suggest', null);
            if (d === null) break;
            if (!d.running) {
                worlds[name].suggest = d;
                break;
            }
            await new Promise((r) => setTimeout(r, 500));
        }
    }
    data = {capturedAt: Date.now(), followed, metrics: METRICS, common, worlds, series, serverHistory, log, items, recap};
} finally {
    await core.stop();
}

// Local paths out, then check that none is left.
let text = JSON.stringify(data);
const esc = (s) => JSON.stringify(s).slice(1, -1);
const local = [temp, ROOT, home].filter((s) => s.length > 3);
for (const s of local) text = text.replaceAll(esc(s), 'demo');
await writeFile(path.join(OUT, 'demo-data.json'), text);
await writeFile(path.join(OUT, '.nojekyll'), '');
await rm(temp, {recursive: true, force: true});

const problems = [];
const bad = [...local, /[A-Z]:\\\\Users\\\\/, /\/(home|Users)\/[a-z]/i, /ghp_|github_pat_/];
for (const file of await readdir(OUT, {recursive: true, withFileTypes: true})) {
    if (!file.isFile()) continue;
    const full = path.join(file.parentPath, file.name);
    if (/\.(jpe?g|png|webp|gif|sav|sqlite)$/i.test(file.name)) problems.push(`unexpected file ${file.name}`);
    if (!/\.(js|json|css|html|svg)$/.test(file.name)) continue;
    const body = await readFile(full, 'utf8');
    for (const b of bad) if (typeof b === 'string' ? body.includes(b) : b.test(body)) problems.push(`${file.name} contains ${b}`);
}
if (problems.length) throw new Error(`Demo site not safe to publish:\n${problems.join('\n')}`);
console.log(`Demo site in ${path.relative(ROOT, OUT)} (${Object.keys(data.worlds).length} worlds).`);
process.exit(0);
