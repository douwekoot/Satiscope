// Draws the pictures of the installer (build/installer/img/*.png): the isometric line drawings, the ticks and radio
// buttons and the small state icons. Run `npm run app:installer-art` after changing something here; the images are
// committed, because the installer build has no browser. They are drawn at twice their size on the installer's ground
// colour, and Inno Setup scales them to the screen. The logo comes from web/logo.svg (scripts/app-icon.js).
import {mkdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build', 'installer', 'img');
const GROUND = '#1a1a1c';
const LINE = '#d4d4d4';

// Fills of a box: top, left side, right side.
const GREY = ['#46464b', '#303034', '#28282c'];
const LIGHT = ['#6b6b70', '#55555a', '#46464b'];
const DARK = ['#28282c', '#202023', '#1a1a1c'];
const NEW = ['#ff8a2b', '#ff6f00', '#d95e00'];
const ORE = ['#b9cbe2', '#8fa8c8', '#6f87a6'];

const n = (v) => v.toFixed(1);
const rect = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const label = (x, y, text, fill = '#f5f5f5', anchor = 'start') =>
    `<text x="${x}" y="${y}" font-size="19" font-weight="700" fill="${fill}" text-anchor="${anchor}">${text}</text>`;
const logoPaths = readFileSync(path.join(ROOT, 'web', 'logo.svg'), 'utf8').match(/<path [^>]*\/>/g).join('');
const logo = (x, y, size) => `<g transform="translate(${x} ${y}) scale(${size / 16})" shape-rendering="crispEdges">${logoPaths}</g>`;

// One unit is 40 px; x runs down to the right, y down to the left, z up. Later shapes cover earlier ones.
class Drawing {
    out = '';
    box2d = [Infinity, Infinity, -Infinity, -Infinity];

    point(x, y, z = 0) {
        const p = [(x - y) * 40 * 0.866, (x + y) * 20 - z * 40];
        const b = this.box2d;
        this.box2d = [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])];
        return p;
    }

    path(points, attrs, close = '') {
        this.out += `<path d="M${points.map((p) => this.point(...p).map(n).join(' ')).join('L')}${close}" stroke="${LINE}" stroke-width="2" stroke-linejoin="round" ${attrs}/>`;
    }

    box(x, y, z, w, d, h, [top, left, right] = GREY) {
        this.path([[x, y + d, z + h], [x + w, y + d, z + h], [x + w, y + d, z], [x, y + d, z]], `fill="${left}"`, 'Z');
        this.path([[x + w, y, z + h], [x + w, y + d, z + h], [x + w, y + d, z], [x + w, y, z]], `fill="${right}"`, 'Z');
        this.path([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], `fill="${top}"`, 'Z');
    }

    ghost(x, y, z, w, d, h) {
        const a = [x, y + d, z], c = [x + w, y + d, z], e = [x + w, y, z], t = [x, y, z + h];
        const up = ([px, py, pz]) => [px, py, pz + h];
        for (const line of [[a, c], [c, e], [a, up(a)], [c, up(c)], [e, up(e)], [up(a), up(c)], [up(c), up(e)], [up(a), t], [t, up(e)]]) {
            this.path(line, 'fill="none" stroke-dasharray="7 6"');
        }
    }

    // Flat pictures on the left side, the right side and the top of a box.
    #flat(at, matrix, svg) {
        this.out += `<g transform="matrix(${matrix} ${this.point(...at).map(n).join(' ')})">${svg}</g>`;
    }

    left(x, y, z, svg) {
        this.#flat([x, y, z], '.866 .5 0 1', svg);
    }

    right(x, y, z, svg) {
        this.#flat([x, y, z], '.866 -.5 0 1', svg);
    }

    top(x, y, z, svg) {
        this.#flat([x, y, z], '.866 .5 -.866 .5', svg);
    }

    // A circle with a bar through it: this part is left out.
    off(at) {
        const [x, y] = this.point(...at).map(n);
        this.out += `<g transform="translate(${x} ${y})" fill="none" stroke="#f5f5f5" stroke-width="7"><circle r="25"/><path d="M-17.5 -17.5L17.5 17.5"/></g>`;
    }

    arrow(from, to) {
        const p = this.point(...from), q = this.point(...to);
        const angle = Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI;
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        this.out += `<path transform="translate(${n(p[0])} ${n(p[1])}) rotate(${n(angle)})" d="M0 -9H${n(l - 26)}V-22L${n(l)} 0L${n(l - 26)} 22V9H0Z" fill="#f5f5f5"/>`;
    }

    svg(width, height, box = this.box2d) {
        const [x0, y0, x1, y1] = box;
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${n(x0 - 6)} ${n(y0 - 6)} ${n(x1 - x0 + 12)} ${n(y1 - y0 + 12)}">${this.out}</svg>`;
    }
}

const table = (d, w, depth) => {
    for (const [x, y] of [[0.1, 0.1], [w - 0.35, 0.1], [0.1, depth - 0.35], [w - 0.35, depth - 0.35]]) d.box(x, y, -1.9, 0.25, 0.25, 1.9, LIGHT);
    d.box(0, 0, -0.22, w, depth, 0.22);
};
const screen = (d, x, y, w, h, picture, fill = DARK) => {
    d.box(x + w / 2 - 0.6, y - 0.35, 0, 1.2, 0.9, 0.1, fill);
    d.box(x + w / 2 - 0.12, y, 0.1, 0.24, 0.16, 0.4, fill);
    d.box(x, y, 0.45, w, 0.24, h, fill);
    const pw = (w - 0.2) * 40, ph = (h - 0.2) * 40;
    d.left(x + 0.1, y + 0.24, 0.45 + h - 0.1, `<svg width="${pw}" height="${ph}" viewBox="0 0 ${pw} ${ph}">${rect(0, 0, 400, 300, '#1a1a1c')}${picture}</svg>`);
};
// t runs from 0 to 1 and then starts again without a jump.
const mapRoute = [[20, 74], [62, 74], [62, 36], [118, 36]];
const onRoute = (at) => {
    for (let i = 1; i < mapRoute.length; i++) {
        const [[ax, ay], [bx, by]] = [mapRoute[i - 1], mapRoute[i]];
        const l = Math.abs(bx - ax) + Math.abs(by - ay);
        if (at <= l) return [ax + (bx - ax) * at / l, ay + (by - ay) * at / l];
        at -= l;
    }
    return mapRoute.at(-1);
};
const mapPicture = (t) => [30, 60, 90, 120, 150].map((x) => rect(x, 0, 1, 200, '#303034') + rect(0, x - 8, 400, 1, '#303034')).join('')
    + '<path d="M20 74H62V36H118" stroke="#6b6b70" stroke-width="4" fill="none"/>'
    + [0, 1, 2, 3].map((i) => onRoute((i + t) * 34)).map(([x, y]) => rect(n(x - 3.5), n(y - 3.5), 7, 7, '#f5f5f5')).join('')
    + '<circle cx="20" cy="74" r="7" fill="#e3c04d"/><circle cx="118" cy="36" r="7" fill="#8fa8c8"/><circle cx="62" cy="55" r="12" fill="#1a1a1c" stroke="#ff6f00" stroke-width="4"/>'
    + rect(58, 51, 8, 8, '#f5f5f5');
const gamePicture = (t) => rect(0, 0, 400, 300, '#6b6b70') + rect(0, 46, 400, 200, '#46464b') + rect(20, 26, 34, 40, '#d4d4d4') + rect(26, 8, 9, 20, '#a3a3a3')
    + rect(62, 34, 34, 32, '#d4d4d4') + rect(69, 17, 9, 20, '#a3a3a3') + rect(0, 66, 400, 9, '#1a1a1c')
    + [-1, 0, 1, 2, 3, 4, 5, 6].map((i) => rect(n(8 + (i + t) * 26), 58, 9, 9, '#8fa8c8')).join('');

function open(browser) {
    const d = new Drawing();
    table(d, 6.6, 4);
    const bar = browser
        ? rect(18, 14, 122, 16, '#6b6b70') + '<circle cx="26" cy="22" r="3" fill="#f5f5f5"/>' + rect(34, 18, 98, 8, '#1d1d1d')
        : rect(18, 14, 122, 10, '#6b6b70');
    screen(d, 1.2, 0.8, 4.2, 2.8, rect(18, 14, 122, 78, '#28282c') + bar + logo(63, browser ? 44 : 41, 32));
    d.box(2, 2.7, 0, 2.4, 0.8, 0.12, DARK);
    d.box(8.6, 1.6, -1.9, 2.3, 2.3, 2.3);
    d.left(8.6, 3.9, 0.4, logo(18, 18, 56));
    d.right(10.9, 3.9, -0.52, rect(0, 0, 92, 16, '#ff6f00'));
    d.path([[8.6, 3.9, 0.4], [10.9, 3.9, 0.4], [10.9, 1.6, 0.4]], 'fill="none"');
    d.path([[10.9, 3.9, 0.4], [10.9, 3.9, -1.9]], 'fill="none"');
    d.path([[10.9, 1.6, 0.4], [10.9, 1.6, -1.9]], 'fill="none"');
    return d;
}

function game(frm) {
    const d = new Drawing();
    d.box(0, 0, 0, 3.4, 3, 1.5);
    d.box(0.5, 0.5, 1.5, 0.9, 0.9, 0.8);
    d.box(0.65, 0.65, 2.3, 0.3, 0.3, 0.7, LIGHT);
    d.box(1.9, 1.1, 1.5, 0.9, 0.9, 0.8);
    d.box(2.05, 1.25, 2.3, 0.3, 0.3, 0.7, LIGHT);
    d.left(0.2, 3, 0.95, label(4, 18, 'Satisfactory'));
    d.ghost(3.4, 0.9, 0.3, 2, 1.2, 0.8);
    d.box(5.4, 0, 0, 3.4, 3, 1.5, DARK);
    d.left(5.6, 3, 0.95, label(4, 18, 'Satiscope'));
    d.top(6.2, 0.6, 1.5, logo(0, 0, 72));
    d.point(5.4, 0.9, 4.4); // both versions keep the same size
    if (frm) {
        d.arrow([4.4, 1.5, 3.7], [4.4, 1.5, 1.2]);
        d.box(3.4, 0.9, 3.6, 2, 1.2, 0.8, NEW);
        d.left(3.5, 2.1, 4.2, label(33, 16, 'FRM', '#1d1d1d', 'middle'));
    } else {
        d.off([4.4, 1.5, 1.75]);
        d.box(3.4, 0.9, 3.6, 2, 1.2, 0.8);
        d.left(3.5, 2.1, 4.2, label(33, 16, 'FRM', '#a3a3a3', 'middle'));
    }
    return d;
}

// t = 1: the three layers have become one.
function world(t = 0) {
    const d = new Drawing();
    const up = 2.3 - 1.4 * t;
    for (const [z, fill] of [[0.9 * t, DARK], [0.8 + 0.1 * t, GREY], [up, NEW]]) {
        d.box(0, 0, z, 4.4, 3.6, 0.3, fill);
        d.top(0, 0, z + 0.3, `<path d="M14 96C46 84 40 52 74 50S116 76 168 40" stroke="${fill === NEW ? '#1d1d1d' : '#a3a3a3'}" stroke-width="3" fill="none"/>`);
    }
    for (const [x, y] of [[0.5, 0.35], [2.7, 0.5]]) {
        d.box(x, y, up + 0.3, 0.8, 0.8, 0.6);
        d.box(x + 0.1, y + 0.1, up + 0.9, 0.24, 0.24, 0.55, LIGHT);
    }
    d.box(1.7, 2.2, up + 0.3, 1.5, 0.5, 0.2, DARK);
    for (const x of [2, 2.6]) d.box(x, 2.3, up + 0.5, 0.26, 0.26, 0.24, ORE);
    return d;
}

// Boxes leave the machine on the right and go into the PC beside the desk. One turn moves them one place on.
function installing(t = 0) {
    const d = new Drawing();
    const PC = 6.4, MACHINE = 11, STEP = 1.7;
    table(d, 4.6, 3.6);
    screen(d, 0.5, 0.7, 3.4, 2.4, logo(36, 14, 58));
    d.box(1, 2.4, 0, 1.9, 0.7, 0.12, DARK);
    d.box(PC - 1.3, 0.9, -1.9, 1.3, 1.9, 2.1, NEW);
    d.path([[PC, 1.2, -0.25], [PC, 2.5, -0.25], [PC, 2.5, -1.4], [PC, 1.2, -1.4]], 'fill="#1a1a1c"', 'Z');
    d.box(PC, 1.2, -1.9, MACHINE - PC, 1.3, 0.5, DARK);
    for (let x = PC + (1 - t) * STEP / 4; x < MACHINE; x += STEP / 4) d.path([[x, 1.3, -1.4], [x, 2.4, -1.4]], 'fill="none" stroke-opacity=".45"');
    for (let i = -1; i < 3; i++) {
        const x = PC + 0.5 + (i + 1 - t) * STEP, from = Math.max(x, PC), gone = from - x;
        if (gone >= 0.95 || x > MACHINE) continue;
        d.box(from, 1.4, -1.4, 0.95 - gone, 0.95, 0.95);
        const cut = gone * 40;
        d.left(from, 2.35, -0.45, `<svg width="${n(38 - cut)}" height="38" viewBox="${n(cut)} 0 ${n(38 - cut)} 38">${logo(8, 8, 22)}</svg>`);
    }
    d.box(MACHINE, 0.9, -1.9, 1.5, 1.9, 1.8);
    d.box(MACHINE + 0.3, 1.2, -0.1, 0.35, 0.35, 0.6, LIGHT);
    return d;
}

function done(t = 0) {
    const d = new Drawing();
    table(d, 10.4, 4);
    screen(d, 0.4, 0.9, 4.4, 2.9, gamePicture(t));
    screen(d, 5.4, 0.9, 4.4, 2.9, mapPicture(t), NEW);
    d.box(1.4, 2.7, 0, 2.4, 0.8, 0.12, DARK);
    d.box(4.4, 2.8, 0, 0.4, 0.6, 0.14, DARK);
    return d;
}

const icon = (size, svg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 16 16">${svg}</svg>`;
const ART = [488, 440]; // the size in satiscope.iss
const IMAGES = {
    'open-window': [...ART, open(false).svg(...ART)],
    'open-browser': [...ART, open(true).svg(...ART)],
    'game-frm': [...ART, game(true).svg(...ART)],
    'game': [...ART, game(false).svg(...ART)],
    'world': [...ART, world().svg(...ART)],
    'world-one': [...ART, world(1).svg(...ART, world().box2d)],
    'installing': [...ART, installing().svg(...ART)],
    'done': [...ART, done().svg(...ART)],
    'check-on': [16, 16, icon(16, '<path fill="#f5f5f5" d="M0 0h16v16H0z"/><path d="M4 8.2l2.8 2.8L12 5.4" fill="none" stroke="#1d1d1d" stroke-width="2"/>')],
    'check-off': [16, 16, icon(16, '<path fill="none" stroke="#6b6b70" d="M.5.5h15v15H.5z"/>')],
    'radio-on': [16, 16, icon(16, '<circle cx="8" cy="8" r="8" fill="#f5f5f5"/><circle cx="8" cy="8" r="3" fill="#1d1d1d"/>')],
    'radio-off': [16, 16, icon(16, '<circle cx="8" cy="8" r="7.5" fill="none" stroke="#6b6b70"/>')],
    chevron: [16, 16, icon(16, '<path d="M4 6l4 4 4-4" fill="none" stroke="#d4d4d4" stroke-width="1.5"/>')],
    'state-wait': [16, 16, icon(16, '<circle cx="8" cy="8" r="2" fill="#6b6b70"/>')],
    'state-now': [16, 16, icon(16, '<circle cx="8" cy="8" r="6" fill="none" stroke="#6b6b70" stroke-width="2"/><path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="#3a8ea3" stroke-width="2"/>')],
    'state-ok': [16, 16, icon(16, '<path d="M3 8.3l3.3 3.3L13 4.8" fill="none" stroke="#d4d4d4" stroke-width="2"/>')],
    'state-todo': [16, 16, icon(16, '<path d="M3 8h9M8 4l4 4-4 4" fill="none" stroke="#f5f5f5" stroke-width="2"/>')],
    'state-warn': [16, 16, icon(16, '<path d="M8 1.5L15 14.5H1z" fill="#ff6f00"/><path d="M8 6v4M8 11.4v1.6" stroke="#1d1d1d" stroke-width="1.6"/>')],
    // The uninstaller's corner picture, on its own dark ground.
    'logo': [48, 48, icon(48, logoPaths.replaceAll('<path', '<path shape-rendering="crispEdges"'))],
};

// The moving parts: the frames of one piece of a drawing side by side, COLUMNS in a row. The piece is x, y, width and
// height in the drawing, all multiples of 4, so it lands on whole pixels at every Windows display scale. The same
// numbers are in build/installer/wizard.iss (LoadMotions).
const COLUMNS = 6;
const turn = (frames) => Array.from({length: frames}, (_, i) => i / frames);
const MOTIONS = {
    'move-merge': [world, [36, 8, 416, 424], turn(12).map((t) => ((t + 1 / 12) ** 2) * (3 - 2 * (t + 1 / 12)))],
    'move-belt': [installing, [240, 244, 172, 132], turn(24)],
    'move-game': [done, [120, 68, 136, 88], turn(24)],
    'move-map': [done, [300, 164, 72, 44], turn(24)],
};
mkdirSync(OUT, {recursive: true});
const font = readFileSync(path.join(ROOT, 'node_modules/@fontsource/roboto/files/roboto-latin-700-normal.woff2')).toString('base64');
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM} : {});
const page = await browser.newPage({deviceScaleFactor: 2});
const show = async (width, height, svg) => {
    await page.setViewportSize({width, height});
    await page.setContent(`<style>@font-face{font-family:R;font-weight:700;src:url(data:font/woff2;base64,${font})}body{margin:0;background:${GROUND};font-family:R}svg{display:block}</style>${svg}`);
    await page.evaluate(() => document.fonts.ready);
};
for (const [name, [width, height, svg]] of Object.entries(IMAGES)) {
    await show(width, height, svg);
    await page.screenshot({path: path.join(OUT, `${name}.png`)});
}
for (const [name, [draw, [x, y, width, height], times]] of Object.entries(MOTIONS)) {
    // Every frame is taken at the same place, or the lines that stand still would shimmer.
    const box = draw(0).box2d;
    const frames = [];
    for (const t of times) {
        await show(...ART, draw(t).svg(...ART, box));
        frames.push(await page.screenshot({clip: {x, y, width, height}}));
    }
    await show(width * COLUMNS, height * Math.ceil(frames.length / COLUMNS), `<div style="display:grid;grid-template-columns:repeat(${COLUMNS},${width}px)">${
        frames.map((f) => `<img style="display:block" width="${width}" height="${height}" src="data:image/png;base64,${f.toString('base64')}">`).join('')}</div>`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await page.screenshot({path: path.join(OUT, `${name}.png`)});
}
await browser.close();
console.log(`Wrote ${Object.keys(IMAGES).length + Object.keys(MOTIONS).length} images to build/installer/img`);
