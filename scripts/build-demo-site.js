// `npm run demo:site`: the public demo as static files in dist/demo-site, for any static host (GitHub Pages).
// It is the app built with web/demo/shim.js plus demo-data.json, recorded from a --demo companion started here.
// The game art (copyright Coffee Stain Studios) is added to the built site only, never to the repo: the world map and
// images from the wiki (scripts/fetch-map.js), and building models if `npm run buildings:extract` has run here.
// No settings or files of this machine otherwise; the build fails if a local path ends up in the data.
import {cp, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'demo-site');
const PORT = Number(process.env.DEMO_SITE_PORT) || 8197;
const BASE = `http://127.0.0.1:${PORT}`;

// Nothing of this machine's Satiscope (settings, plugins, map image) may be read into the recording.
const home = os.homedir();
// The one thing taken from the real settings folder: extracted building models.
const models = process.env.APPDATA ? path.join(process.env.APPDATA, 'Satiscope', 'assets', 'models') : null;
const temp = await mkdtemp(path.join(os.tmpdir(), 'demo-site-'));
process.env.APPDATA = temp;
const {startCore} = await import('../src/core.js');
const {METRICS} = await import('../src/history.js');
const {recordSeries} = await import('../web/demo/series.js');
const {build} = await import('vite');
const {fetchResourceIcons, fetchWorldMap, RESOURCE_ICONS} = await import('./fetch-map.js');

// The app asks for its art at the site root; the demo sits in a folder, so these become relative.
const PATHS = [
    ["'/assets/", "'./assets/"],
    ['`/assets/', '`./assets/'],
    ["new Worker('/ink.js')", "new Worker('./ink.js')"],
    // Item icons: the companion serves them from the game install, the site from the wiki's images.
    ['`/api/icon/${encodeURIComponent(name)}`', "`./assets/icons/${encodeURIComponent(name.replaceAll(' ', '_'))}.png`"],
];

await build({
    configFile: path.join(ROOT, 'web', 'vite.config.js'),
    base: './', // works under any folder, such as GitHub Pages' /<repo>/
    build: {outDir: OUT, emptyOutDir: true},
    plugins: [{
        name: 'demo-shim',
        enforce: 'pre',
        // Counts visits to the online demo (docs/website.md). The app itself has no such thing.
        transformIndexHtml: () => [{
            tag: 'script', injectTo: 'head',
            attrs: {defer: true, src: '/count.js', 'data-goatcounter': 'https://satiscope.goatcounter.com/count', 'data-goatcounter-settings': '{"path":"/demo/"}'},
        }],
        // The error screen's picture is a frame from another game: the public site shows the logo there instead.
        resolveId(source) {
            if (source === 'node:zlib') return '\0no-zlib'; // src/sftplan.js; the page inflates with the browser's own
            return source === '../error.gif' ? path.join(ROOT, 'web', 'logo.svg') : null;
        },
        load(id) {
            return id === '\0no-zlib' ? 'export const inflateSync = null;' : null;
        },
        transform(code, id) {
            const file = id.replace(/\\/g, '/');
            if (!file.includes('/web/src/')) return null;
            let out = PATHS.reduce((c, [from, to]) => c.replaceAll(from, to), code);
            if (file.endsWith('/web/src/main.jsx')) out = `import '../demo/shim.js';\n${out}`;
            return out === code ? null : {code: out, map: null};
        },
    }],
});

// demoAlerts: the script of problems (fuse, battery, derailment, full storage), recorded once round and replayed.
const core = await startCore({demo: true, demoAlerts: true, port: PORT, intervalS: 1, pluginsDir: path.join(temp, 'plugins')});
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
    // One round of the followed world, a frame a second. The page plays them slower (shim.js).
    const frames = [];
    for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const frame = {at: Date.now(), alerts: await get('/api/alerts')};
        for (const p of ['status', 'live', 'tips', 'doctor', 'forecast']) frame[p] = await get(`/api/${p}`, null);
        frames.push(frame);
    }

    const common = {};
    for (const p of ['alerts', 'settings', 'backups', 'share', 'server', 'server/factory', 'server/local', 'plugins', 'system/cloudflared', 'history/info']) {
        const d = await get(`/api/${p}`, null);
        if (d !== null) common[p] = d;
    }
    const to = Date.now();
    // The server's factory is read on the first ask and ready a moment later.
    for (let i = 0; i < 30 && ['none', 'reading'].includes(common['server/factory']?.status); i++) {
        await new Promise((r) => setTimeout(r, 200));
        common['server/factory'] = await get('/api/server/factory');
    }
    common.server = await get('/api/server'); // now with the factory in it
    common['server/advanced'] = await get('/api/server/advanced');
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
    const series = await recordSeries((a, b, step) => get(`/api/history?from=${a}&to=${b}&step=${step}`), common['history/info'].oldest, to);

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
    // What the buttons answer: the demo companion is asked once, the page repeats its answer.
    const post = async (p, body = {}) => {
        const r = await fetch(`${BASE}${p}`, {method: 'POST', headers: {'Content-Type': 'application/json', Origin: BASE}, body: JSON.stringify(body)});
        return {status: r.status, body: await r.json().catch(() => ({}))};
    };
    await view(null);
    const actions = {};
    actions['/api/backups/now'] = await post('/api/backups/now');
    const copy = common.backups?.items?.[0];
    if (copy) actions['/api/backups/restore'] = await post('/api/backups/restore', {save: copy.save, file: copy.file});
    for (const a of ['save', 'backup', 'refresh']) actions[`/api/server/${a}`] = await post(`/api/server/${a}`);
    for (const s of common.repair?.saves ?? []) {
        const detail = common[`repair?save=${encodeURIComponent(s.id)}`];
        if (detail?.players?.length) actions['/api/repair'] ??= await post('/api/repair', {save: s.id, player: detail.players[0].id});
    }
    // The Multiplayer page with its Cloudflare plugin installed (the demo's installer only pretends).
    const check = (await post('/api/system/cloudflared/check')).body;
    await post('/api/system/cloudflared/install', {version: check.latest.version});
    common['system/cloudflared'] = await get('/api/system/cloudflared');
    const share = {off: await get('/api/share')};
    common.share = share.off;
    share.on = (await post('/api/share/start')).body;
    share.invite = (await post('/api/share/invite', {name: 'Alex', scope: 'board'})).body;
    share.discord = (await post('/api/share/discord', {url: 'https://discord.com/api/webhooks/1/demo'})).body.discord;
    await post('/api/share/discord', {url: null});
    await post('/api/share/stop');
    for (const s of [share.off, share.on]) if (s.tunnel) s.tunnel.found = true; // the pretend install has no file to find
    data = {frames, actions, share, capturedAt: Date.now(), followed, metrics: METRICS, common, worlds, series, serverHistory, log, items, recap};
} finally {
    await core.stop();
}

// Game art, into the built site only.
const assets = path.join(OUT, 'assets');
await cp(path.join(ROOT, 'public', 'ink.js'), path.join(OUT, 'ink.js'));
await fetchWorldMap(path.join(assets, 'world-map.jpg'));
const res = await fetchResourceIcons(path.join(assets, 'res'));
const items = [...new Set(Object.keys(data.items).map((k) => k.split('|')[0].replaceAll(' ', '_')))];
const icons = await fetchResourceIcons(path.join(assets, 'icons'), items);
let hasModels = false;
if (models) await cp(models, path.join(assets, 'models'), {recursive: true}).then(() => (hasModels = true), () => {
});
console.log(`Game art: world map, ${res} of ${RESOURCE_ICONS.length} resource images, ${icons} of ${items.length} item icons, ${hasModels ? '' : 'no '}building models.`);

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
    const art = full === path.join(assets, 'world-map.jpg') || [path.join(assets, 'res'), path.join(assets, 'icons'), path.join(assets, 'models')].some((d) => full.startsWith(d + path.sep));
    if (/\.(jpe?g|png|webp|gif|sav|sqlite)$/i.test(file.name) && !art) problems.push(`unexpected file ${file.name}`);
    if (!/\.(js|json|css|html|svg)$/.test(file.name)) continue;
    const body = await readFile(full, 'utf8');
    for (const b of bad) if (typeof b === 'string' ? body.includes(b) : b.test(body)) problems.push(`${file.name} contains ${b}`);
}
if (problems.length) throw new Error(`Demo site not safe to publish:\n${problems.join('\n')}`);
console.log(`Demo site in ${path.relative(ROOT, OUT)} (${Object.keys(data.worlds).length} worlds).`);
process.exit(0);
