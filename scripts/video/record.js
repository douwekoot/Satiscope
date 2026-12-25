// `npm run video`: films the launch video from the built demo site (npm run demo:site) into dist/video.
// The scenes are in scenes.js. Each is filmed frame by frame with the page's clock stopped in between, so the result is
// the same on a slow machine. Every scene is a file of its own; the last step joins them, so one scene can be redone.
//   --only Map,Doctor   film these scenes again and join them with the ones already in dist/video. A new, renamed or
//                       moved scene changes the strip of the others: film them all.
//   --fps 60            frames per second (15 is enough for a quick look)
//   --stills            save a few pictures per scene instead of filming
//   --sound             put the music and sound effects (sound.js) under the pictures already filmed again
// Needs ffmpeg on the PATH and Playwright's Chromium (PLAYWRIGHT_CHROMIUM: another one). Nothing is published.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from '@playwright/test';
import {scenes} from './scenes.js';
import {BEAT, RATE, TRACK, soundtrack} from './sound.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const DEMO = path.join(ROOT, 'dist', 'demo-site');
const OUT = path.join(ROOT, 'dist', 'video');
const START = new Date('2027-01-08T20:12:00+01:00'); // what the clock on the page says; the demo data moves along
const VIEW = {width: 1920, height: 952}; // the app's part of the picture, above the strip
const APP = {width: 1440, height: 714}; // the app's window
const CUT_MS = 420; // tiles closing or opening

const {values: args} = parseArgs({options: {only: {type: 'string'}, fps: {type: 'string', default: '60'}, stills: {type: 'boolean', default: false}, sound: {type: 'boolean', default: false}}});
const FPS = Number(args.fps);
const STEP = 1000 / FPS;

const TYPES = {'.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2'};
async function serve() {
    const server = createServer(async (req, res) => {
        const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        const [root, rel] = url === '/stage.html' ? [HERE, 'stage.html'] : url.startsWith('/site/') ? [path.join(ROOT, 'site'), url.slice(6)] : [DEMO, url === '/' ? 'index.html' : url.slice(1)];
        const file = path.join(root, rel);
        const body = file.startsWith(root + path.sep) ? await readFile(file).catch(() => null) : null;
        res.writeHead(body ? 200 : 404, {'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream'});
        res.end(body);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
}

function ffmpeg(params) {
    const p = spawn('ffmpeg', ['-v', 'error', '-y', ...params], {stdio: ['pipe', 'inherit', 'inherit']});
    const done = new Promise((resolve, reject) => {
        p.on('error', reject);
        p.on('exit', (code) => (code ? reject(new Error(`ffmpeg stopped with ${code}`)) : resolve()));
    });
    return {stdin: p.stdin, done};
}

const ease = (t) => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// CSS transitions run on the browser's own clock: hold each one and move it along with ours.
const stepAnimations = (ms) => {
    for (const a of document.getAnimations()) {
        if (a.filmed === undefined) {
            if (a.playState !== 'running') continue;
            a.filmed = 0;
            a.pause();
        }
        a.filmed += ms;
        const end = a.effect?.getComputedTiming().endTime ?? 0;
        if (a.filmed >= end) a.finish();
        else a.currentTime = a.filmed;
    }
};

class Operator {
    constructor(page, scene, write) {
        this.page = page;
        this.write = write;
        this.app = page.frameLocator('#app');
        this.full = scene.strip === false;
        this.size = this.full ? {width: 1920, height: 1080} : VIEW;
        this.window = this.full ? {width: 1280, height: 720} : APP;
        this.base = this.size.width / this.window.width;
        this.cam = {x: 0, y: 0, s: this.base};
        this.mouse = null;
        this.tweens = new Set();
        this.time = 0;
        this.events = []; // what makes a sound: [ms, kind, length]
        this.owed = 0;
    }

    async frame() {
        this.time += STEP;
        for (const t of this.tweens) {
            const p = clamp((this.time - t.from) / t.ms, 0, 1);
            if (p > 0 || !t.ms) t.run(ease(p));
            if (p === 1) this.tweens.delete(t);
        }
        const at = this.mouse && this.screen(this.mouse);
        await this.page.evaluate(([c, m]) => {
            window.stage.camera(c.x, c.y, c.s);
            if (m) window.stage.cursor(m.x, m.y, true);
        }, [this.cam, at]);
        if (at) await this.page.mouse.move(at.x, at.y);
        // Whole milliseconds only, without drifting from the frame rate.
        this.owed += STEP;
        const ms = Math.floor(this.owed);
        this.owed -= ms;
        await this.page.clock.runFor(ms);
        for (const f of this.page.frames()) await f.evaluate(stepAnimations, ms);
        if (!this.silent) await this.write();
    }

    // Lets time pass without filming.
    async skip(ms) {
        this.silent = true;
        await this.hold(ms);
        this.silent = false;
    }

    sound(kind, ms) {
        this.events.push([Math.round(this.time), kind, ms]);
    }

    // Shows moment `i` of the recorded round of problems (scripts/build-demo-site.js): 0 all quiet, 1 a fuse trips,
    // 5 batteries drain, 13 a train derails, 17 storage full. Nothing else moves the round on.
    async replay(i) {
        if (i === 1) this.sound('fuse');
        if (!this.full) await this.app.locator('body').evaluate((_, n) => { window.demoReplay.stop(); window.demoReplay.go(n); }, i);
    }

    async hold(ms) {
        const end = this.time + ms;
        while (this.time < end - 1e-6) await this.frame();
    }

    tween(ms, run, wait = 0) {
        this.tweens.add({from: this.time + wait, ms, run});
    }

    screen({x, y}) {
        return {x: (x - this.cam.x) * this.cam.s, y: (y - this.cam.y) * this.cam.s};
    }

    // The middle of a target, in app pixels.
    async find(target) {
        if (typeof target?.x === 'number') return target;
        const el = typeof target === 'string' ? this.app.locator(target).first() : target;
        const r = await el.evaluate((e) => {
            const b = e.getBoundingClientRect();
            return {x: b.x + b.width / 2, y: b.y + b.height / 2};
        }, undefined, {timeout: 5000});
        return r;
    }

    async move(target, ms = 700) {
        const to = await this.find(target);
        this.mouse ??= {x: this.window.width * .62, y: this.window.height * .8};
        const from = {...this.mouse};
        this.tween(ms, (p) => { this.mouse = {x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p}; });
        await this.hold(ms);
    }

    async click(target, ms) {
        if (target) await this.move(target, ms);
        this.sound('click');
        await this.page.mouse.down();
        await this.hold(70);
        await this.page.mouse.up();
        await this.hold(70);
    }

    async drag(dx, dy, ms) {
        await this.page.mouse.down();
        await this.move({x: this.mouse.x + dx, y: this.mouse.y + dy}, ms);
        await this.page.mouse.up();
    }

    async wheel(steps, ms) {
        const n = Math.abs(steps);
        this.sound('zoom', ms);
        for (let i = 0; i < n; i++) {
            await this.page.mouse.wheel(0, Math.sign(steps) * 40);
            await this.hold(ms / n);
        }
    }

    // Moves the camera until `target` is in the middle, `zoom` times closer than the whole window. null: the whole window.
    // Runs beside what follows; it does not wait.
    async look(target, {zoom = 1, ms = 1000, wait = 0} = {}) {
        const c = target ? await this.find(target) : {x: this.window.width / 2, y: this.window.height / 2};
        const s = this.base * (target ? zoom : 1);
        const w = this.size.width / s, h = this.size.height / s;
        const to = {x: clamp(c.x - w / 2, 0, this.window.width - w), y: clamp(c.y - h / 2, 0, this.window.height - h), s};
        let from;
        this.tween(ms, (p) => {
            from ??= {...this.cam};
            const k = from.s * (to.s / from.s) ** p;
            // Pan in step with the zoom, so the target runs in a straight line.
            const q = Math.abs(to.s - from.s) < 1e-6 ? p : (1 / from.s - 1 / k) / (1 / from.s - 1 / to.s);
            this.cam = {x: from.x + (to.x - from.x) * q, y: from.y + (to.y - from.y) * q, s: k};
        }, wait);
    }
}

async function film(browser, base, scene, index) {
    const names = scenes.filter((s) => s.strip !== false).map((s) => s.name);
    const context = await browser.newContext({viewport: {width: 1920, height: 1080}, locale: 'en-GB', timezoneId: 'Europe/Amsterdam', colorScheme: 'dark'});
    // The canvases draw at twice their size, so they stay sharp when the camera comes closer.
    await context.addInitScript((n) => Object.defineProperty(window, 'devicePixelRatio', {get: () => n}), scene.sharp ?? 2);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cdp = await context.newCDPSession(page);
    await page.clock.install({time: START});
    await page.goto(`${base}/stage.html`);

    let sink = null, count = 0;
    const shoot = async () => Buffer.from((await cdp.send('Page.captureScreenshot', {format: 'jpeg', quality: 96, optimizeForSpeed: true})).data, 'base64');
    const s = new Operator(page, scene, async () => {
        count++;
        if (args.stills) {
            if (count % (FPS * .75) < 1) await writeFile(path.join(OUT, 'stills', `${index}-${scene.name}-${String(Math.round(s.time)).padStart(5, '0')}.jpg`), await shoot());
        } else if (!sink.stdin.write(await shoot())) await once(sink.stdin, 'drain');
    });
    await page.evaluate((o) => window.stage.setup(o), {
        full: s.full, ...s.window, scale: s.base, title: scene.title, names, current: scene.name,
        src: scene.page.startsWith('#') ? `/index.html${scene.page}` : scene.page,
    });
    await s.app.locator(scene.ready).first().waitFor({timeout: 30_000});
    await page.waitForTimeout(2500); // images, lazy chunks, the map's worker
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000));
    await s.replay(0);
    await scene.prepare?.(s);
    await s.skip(600);
    await page.waitForTimeout(300);
    s.time = 0;
    s.events = [];

    const file = path.join(OUT, `${scene.name}.mp4`);
    if (!args.stills) sink = ffmpeg(['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p', '-g', String(FPS), file]);
    const cover = (p, out) => page.evaluate(([a, b]) => window.stage.cover(a, b), [p, out]);
    const wipe = async (out) => {
        const n = Math.round(CUT_MS / STEP);
        for (let i = 1; i <= n; i++) {
            await cover(out ? 1 - i / n : i / n, out);
            await s.frame();
        }
    };
    const tiles = (i) => page.evaluate(([pal, seed]) => window.stage.tiles(pal, seed), [scenes[i].cover ?? 'teal', i]);
    if (index > 0) {
        await tiles(index - 1);
        await cover(1, true);
        await wipe(true);
    }
    await scene.film(s);
    // Whole half bars, to the nearest frame, so every cut falls on a beat of the music.
    const last = index === scenes.length - 1, half = BEAT * 2;
    const closing = last ? 0 : Math.round(CUT_MS / STEP) * STEP;
    await s.hold(Math.round(Math.ceil((s.time + closing) / half - 1e-3) * half / STEP) * STEP - closing - s.time);
    if (!last) {
        await tiles(index);
        await wipe(false);
    }
    if (sink) {
        sink.stdin.end();
        await sink.done;
        await writeFile(path.join(OUT, `${scene.name}.json`), JSON.stringify({name: scene.name, ms: s.time, events: s.events}));
    }
    await context.close();
    if (errors.length) throw new Error(`${scene.name}: the page reported ${errors.join('; ')}`);
    console.log(`${scene.name}: ${(s.time / 1000).toFixed(1)} s`);
}

if (!existsSync(path.join(DEMO, 'index.html'))) throw new Error('Run npm run demo:site first.');
const only = args.only?.split(',').map((n) => n.trim().toLowerCase());
const unknown = only?.filter((n) => !scenes.some((s) => s.name.toLowerCase() === n));
if (unknown?.length) throw new Error(`No scene named ${unknown.join(', ')}. There is ${scenes.map((s) => s.name).join(', ')}.`);
await mkdir(path.join(OUT, 'stills'), {recursive: true});
const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const todo = args.sound ? [] : scenes.map((s, i) => [s, i]).filter(([s]) => !only || only.includes(s.name.toLowerCase()));
try {
    // Filming keeps one core busy per scene, plus the encoder.
    await Promise.all(Array.from({length: Math.min(todo.length, Math.max(1, os.availableParallelism() - 1))}, async () => {
        const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM} : {});
        try {
            for (let next = todo.shift(); next; next = todo.shift()) await film(browser, base, ...next);
        } finally {
            await browser.close();
        }
    }));
} finally {
    server.close();
}
if (!args.stills) {
    const list = path.join(OUT, 'scenes.txt');
    await writeFile(list, scenes.map((s) => `file '${s.name}.mp4'\n`).join(''));
    const silent = path.join(OUT, 'silent.mp4'), wav = path.join(OUT, 'sound.wav'), video = path.join(OUT, 'satiscope.mp4');
    if (!args.sound) await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-pix_fmt', 'yuv420p', silent]).done;
    const music = path.join(OUT, 'music.f32');
    await ffmpeg(['-i', path.join(HERE, TRACK.file), '-f', 'f32le', '-ac', '2', '-ar', String(RATE), music]).done;
    const raw = await readFile(music);
    const cuts = await Promise.all(scenes.map(async (s) => JSON.parse(await readFile(path.join(OUT, `${s.name}.json`), 'utf8'))));
    await writeFile(wav, soundtrack(cuts, new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)));
    await ffmpeg(['-i', silent, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', video]).done;
    console.log(`${path.relative(ROOT, video)}: ${((await stat(video)).size / 1048576).toFixed(1)} MB`);
}
