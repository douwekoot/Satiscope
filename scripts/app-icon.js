// Draws the Satiscope logo, Sunrise: a white sun behind a dark factory on flat orange, in 16 x 16 pixels.
// Writes the desktop icon (electron/icon.png, electron/icon.ico), web/logo.svg (app, favicon) and web/logo-24.svg (sidebar).
// No game art. Pure Node (zlib), no dependencies.
// Usage: node scripts/app-icon.js
import {deflateSync} from 'node:zlib';
import {writeFileSync, mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'electron');
const COLOURS = {
    '.': '#ff6f00', // orange ground
    W: '#f5f5f5', // sun
    '#': '#1d1d1d', // factory
    P: '#ffd9b8', // lit windows
};

// One character is one pixel. The orange margin keeps the dark factory off the edge, so the tile stays whole on a dark bar.
const LOGO = `
................
......WWWWWW....
.....WWWWWWWW...
..##WWWWWWWWWW..
..##WWWWWWWWWW..
..##WWWW##WWW##.
..##WWWW##WWW##.
..##WWW###WW###.
..##WW####W####.
.##############.
.##############.
.##PP##PP##PP##.
.##PP##PP##PP##.
.##############.
................
................`.trim().split('\n');

// The same logo for 24 px, the app's sidebar and the Windows taskbar at 100%: 16 pixels do not divide into 24, so it has its own drawing.
const LOGO_24 = `
........................
........................
.........WWWWWWWW.......
.......WWWWWWWWWWWW.....
......WWWWWWWWWWWWWW....
...###WWWWWWWWWWWWWW....
...###WWWWWWWWWWWWWWW...
...###WWWWWWWWWWWWWWW...
...###WWWWWWW###WWW###..
...###WWWWWWW###WWW###..
...###WWWWWWW###WWW###..
...###WWWWWW####WW####..
...###WWWWW#####W#####..
...###WWWWW#####W#####..
..####################..
..####################..
..##PPPP##PPPP##PPPP##..
..##PPPP##PPPP##PPPP##..
..##PPPP##PPPP##PPPP##..
..####################..
..####################..
........................
........................
........................`.trim().split('\n');

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// Whole multiples of the drawing only, so every pixel stays square and sharp.
function render(size) {
    const rows = size % LOGO.length === 0 ? LOGO : LOGO_24;
    const scale = size / rows.length;
    if (!Number.isInteger(scale)) throw new Error(`No drawing fits ${size} px`);
    const px = Buffer.alloc(size * size * 4, 255);
    for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
            const c = rows[Math.floor(j / scale)][Math.floor(i / scale)];
            px.set(rgb(COLOURS[c]), (j * size + i) * 4);
        }
    }
    return png(size, px);
}

// One path per colour, one bar per run of pixels in a row.
function svg(rows) {
    const n = rows.length;
    const paths = Object.entries(COLOURS).filter(([c]) => c !== '.').map(([c, fill]) => {
        const d = rows.flatMap((row, y) => [...row.matchAll(new RegExp(`${c}+`, 'g'))]
            .map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`)).join('');
        return `    <path fill="${fill}" d="${d}"/>`;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges">
    <path fill="${COLOURS['.']}" d="M0 0h${n}v${n}H0z"/>
${paths.join('\n')}
</svg>
`;
}

const CRC = new Int32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
});
const crc32 = (buf) => {
    let c = -1;
    for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
};

function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
}

function png(size, rgba) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(size, 0);
    ihdr.writeUInt32BE(size, 4);
    ihdr[8] = 8;
    ihdr[9] = 6; // 8-bit RGBA
    const raw = Buffer.alloc(size * (size * 4 + 1));
    for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
    ]);
}

// ICO with PNG-compressed entries (Windows Vista and later).
function ico(images) {
    const head = Buffer.alloc(6 + 16 * images.length);
    head.writeUInt16LE(1, 2);
    head.writeUInt16LE(images.length, 4);
    let offset = head.length;
    images.forEach(({size, data}, i) => {
        const e = 6 + 16 * i;
        head[e] = size >= 256 ? 0 : size;
        head[e + 1] = size >= 256 ? 0 : size;
        head.writeUInt16LE(1, e + 4);
        head.writeUInt16LE(32, e + 6);
        head.writeUInt32LE(data.length, e + 8);
        head.writeUInt32LE(offset, e + 12);
        offset += data.length;
    });
    return Buffer.concat([head, ...images.map((i) => i.data)]);
}

mkdirSync(OUT, {recursive: true});
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = sizes.map((size) => ({size, data: render(size)}));
writeFileSync(path.join(OUT, 'icon.png'), images.at(-1).data);
writeFileSync(path.join(OUT, 'icon.ico'), ico(images));
writeFileSync(path.join(ROOT, 'web', 'logo.svg'), svg(LOGO));
writeFileSync(path.join(ROOT, 'web', 'logo-24.svg'), svg(LOGO_24));
console.log(`Wrote electron/icon.png, electron/icon.ico (${sizes.join(', ')} px), web/logo.svg and web/logo-24.svg`);
