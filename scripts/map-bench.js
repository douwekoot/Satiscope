// Measures the Map page on a big made-up factory: node scripts/map-bench.js [--machines 4000] [--json out.json] [--shots folder] [--zoom].
// Needs the web build (npm run web:build) and Playwright's Chromium; no game. Compare two builds on the same machine only.
import {mkdirSync, writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {chromium} from '@playwright/test';
import {startCore} from '../src/core.js';
import {bigFetch} from '../test/helpers/bigfactory.js';

const {values: o} = parseArgs({options: {
    machines: {type: 'string', default: '4000'}, port: {type: 'string', default: '8197'}, json: {type: 'string'}, shots: {type: 'string'},
    flow: {type: 'boolean', default: false}, colour: {type: 'boolean', default: false},
    zoom: {type: 'boolean', default: false}, // only the two zoom runs
    profile: {type: 'boolean', default: false}, // also list the functions that took the most time (build with --minify false for readable names)
}});
const port = Number(o.port);
const core = await startCore({
    fetchFn: bigFetch({machines: Number(o.machines)}), demo: true, intervalS: 3600, port, history: {enabled: false},
    log: () => {},
});
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM} : {});
const out = {machines: Number(o.machines)};
try {
    const ctx = await browser.newContext({viewport: {width: 1920, height: 1080}});
    await ctx.addInitScript((mode) => window.location.protocol === 'http:' && localStorage.setItem('sc-map-bg', JSON.stringify(mode)), o.colour ? 'colour' : 'dark');
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    // Time spent in each animation frame callback and each task, and the gap between frames.
    await page.addInitScript(() => {
        const raf = window.requestAnimationFrame.bind(window);
        window.__bench = {on: false, cb: [], gaps: [], last: 0};
        window.requestAnimationFrame = (fn) => raf((t) => {
            const a = performance.now();
            fn(t);
            if (window.__bench.on) window.__bench.cb.push(performance.now() - a);
        });
        const tick = (t) => {
            const b = window.__bench;
            if (b.on && b.last) b.gaps.push(t - b.last);
            b.last = b.on ? t : 0;
            raf(tick);
        };
        raf(tick);
    });
    const cdp = o.profile ? await ctx.newCDPSession(page) : null;
    if (cdp) await cdp.send('Profiler.enable');
    const top = ({profile: p}) => {
        const ms = new Map();
        const byId = new Map(p.nodes.map((n) => [n.id, n]));
        p.samples.forEach((id, i) => {
            const f = byId.get(id).callFrame;
            const k = `${f.functionName || '(anonymous)'}:${f.lineNumber + 1}`;
            ms.set(k, (ms.get(k) || 0) + p.timeDeltas[i] / 1000);
        });
        return [...ms].filter(([k]) => !/^\((idle|program)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ');
    };
    const measure = async (name, act) => {
        await page.waitForTimeout(400);
        await page.evaluate(() => Object.assign(window.__bench, {on: true, cb: [], gaps: [], last: 0}));
        if (cdp) await cdp.send('Profiler.start');
        await act();
        await page.waitForTimeout(250);
        const prof = cdp ? await cdp.send('Profiler.stop') : null;
        out[name] = await page.evaluate(() => {
            const b = window.__bench;
            b.on = false;
            const stat = (list) => {
                const s = [...list].sort((x, y) => x - y);
                const at = (q) => +(s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0).toFixed(1);
                return {n: s.length, median: at(0.5), p95: at(0.95), max: at(1)};
            };
            return {frame: stat(b.cb.filter((x) => x > 0.3)), gap: stat(b.gaps), late: b.gaps.filter((x) => x > 34).length};
        });
        const r = out[name];
        console.log(`${name.padEnd(26)} drawing ms: median ${r.frame.median}, 95% ${r.frame.p95}, max ${r.frame.max} (${r.frame.n})   between frames ms: median ${r.gap.median}, 95% ${r.gap.p95}, max ${r.gap.max}   late frames ${r.late} of ${r.gap.n}`);
        if (prof) console.log(`    ms in: ${top(prof)}`);
    };
    const shot = async (name) => {
        if (!o.shots) return;
        mkdirSync(o.shots, {recursive: true});
        await page.mouse.move(5, 5);
        await page.waitForTimeout(500);
        await page.locator('canvas.bigmap').screenshot({path: `${o.shots}/${name}.png`});
    };
    // The busiest site, so every zoom level has something to draw.
    const live = await (await fetch(`http://127.0.0.1:${port}/api/live`)).json();
    const big = [...live.areas].sort((a, b) => b.machines - a.machines)[0];
    const centre = [(big.box[0] + big.box[2]) / 200, (big.box[1] + big.box[3]) / 200];
    out.areas = live.areas.length;
    const open = async (scale, layers) => {
        await page.goto('about:blank');
        await page.goto(`http://127.0.0.1:${port}/#/dashboard`);
        await page.evaluate(([c, s, l]) => {
            localStorage.setItem('sc-map-view', JSON.stringify({cx: c[0], cy: c[1], scale: s}));
            localStorage.setItem('sc-map-layers-v', '5');
            if (l) localStorage.setItem('sc-map-layers', JSON.stringify(l)); else localStorage.removeItem('sc-map-layers');
        }, [centre, scale, layers]);
        await page.goto('about:blank');
        await page.goto(`http://127.0.0.1:${port}/#/map`);
        await page.waitForSelector('.bigmapwrap[data-band]');
        await page.waitForTimeout(1500);
        const at = await page.evaluate(() => document.querySelector('.bigmapwrap[data-band]').dataset.band);
        const want = scale < 0.45 ? 'overview' : scale < 1.6 ? 'area' : 'detail';
        if (at !== want) throw new Error(`The map opened at ${at}, not ${want}.`);
    };
    const box = () => page.locator('canvas.bigmap').boundingBox();
    const wheel = async (n, dir) => {
        const b = await box();
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        for (let i = 0; i < n; i++) {
            await page.mouse.wheel(0, dir * 100);
            await page.waitForTimeout(30);
        }
    };
    const drag = async (dx, dy) => {
        const b = await box();
        const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
        await page.mouse.move(x, y);
        await page.mouse.down();
        for (let i = 1; i <= 40; i++) await page.mouse.move(x + (dx * i) / 40, y + (dy * i) / 40);
        await page.mouse.up();
    };
    const hover = async () => {
        const b = await box();
        for (let i = 0; i < 60; i++) await page.mouse.move(b.x + b.width * (0.2 + i * 0.01), b.y + b.height * (0.3 + (i % 20) * 0.02));
    };
    const everything = ['nodes', 'poles', 'pipes', 'cables', 'rails', 'belts', 'hypertubes', 'stations', 'storage', 'generators', 'extractors', 'machines', 'vehicles', 'trains', 'areaboxes', 'areas', 'grid', 'players', 'pins', 'drawings', 'collect'];
    for (const [name, scale] of o.zoom ? [] : [['whole', 0.12], ['area', 0.9], ['detail', 1.7], ['close', 4]]) {
        await open(scale, everything);
        await shot(name);
        await measure(`${name}: drag`, () => drag(-700, -300));
        await measure(`${name}: hover`, hover);
        await measure(`${name}: poll`, () => core.poller.pollOnce().then(() => page.waitForTimeout(1200)));
        await measure(`${name}: lines reloaded`, () => page.evaluate(() => fetch('/api/refresh')).then(() => page.waitForTimeout(1500)));
    }
    await open(0.12, everything);
    await measure('zoom in, whole to close', () => wheel(26, -1));
    await measure('zoom out, close to whole', () => wheel(26, 1));
    if (o.json) writeFileSync(o.json, JSON.stringify(out, null, 2));
} finally {
    await browser.close();
    await core.stop();
}
process.exit(0);
