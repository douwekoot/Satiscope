// Draws the desktop app icon (electron/icon.png + electron/icon.ico) in the app's design language:
// raised grey ground, white mark. The mark is a timetable roundel: a white ring crossed by a rule, with an
// orange tick for the one attention colour. Keep in step with web/logo.svg and Logo in web/src/App.jsx.
// No game art. Pure Node (zlib), no dependencies.
// Usage: node scripts/app-icon.js
import {deflateSync} from 'node:zlib';
import {writeFileSync, mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'electron');
const GROUND = [0x28, 0x28, 0x2c]; // raised #28282c
const WHITE = [0xf5, 0xf5, 0xf5]; // text #f5f5f5
const ORANGE = [0xff, 0x6f, 0x00]; // orange #ff6f00

// Shape in unit coordinates (0..1). Returns the colour at a point, or null for transparent.
function shade(x, y) {
    const r = 0.2; // ground corner radius
    const cx = Math.min(Math.max(x, r), 1 - r), cy = Math.min(Math.max(y, r), 1 - r);
    if (Math.hypot(x - cx, y - cy) > r) return null;
    const d = Math.hypot(x - 0.5, y - 0.5);
    if (d > 0.27 && d < 0.355) return WHITE; // ring
    if (Math.abs(y - 0.5) < 0.045 && x > 0.12 && x < 0.88) return WHITE; // rule through it
    if (Math.abs(x - 0.5) < 0.045 && y > 0.6 && y < 0.72) return ORANGE; // orange tick below the rule
    return GROUND;
}

function render(size, ss = 4) {
    const px = Buffer.alloc(size * size * 4);
    for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
            let r = 0, g = 0, b = 0, a = 0;
            for (let v = 0; v < ss; v++) {
                for (let u = 0; u < ss; u++) {
                    const c = shade((i + (u + 0.5) / ss) / size, (j + (v + 0.5) / ss) / size);
                    if (c) {
                        r += c[0];
                        g += c[1];
                        b += c[2];
                        a++;
                    }
                }
            }
            const o = (j * size + i) * 4;
            if (a) {
                px[o] = r / a;
                px[o + 1] = g / a;
                px[o + 2] = b / a;
                px[o + 3] = (255 * a) / (ss * ss);
            }
        }
    }
    return png(size, px);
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
console.log(`Wrote electron/icon.png and electron/icon.ico (${sizes.join(', ')} px)`);
