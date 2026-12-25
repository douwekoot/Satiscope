// Worker for web/src/map/worldbg.js: decodes the world map image and re-inks it into the sheet's palette off the main thread.
// In: { seq, blob, size, water, lo, hi } (colours as [r, g, b]). Out: { seq, bitmap, smaller } or { seq, error }.
// smaller: the same picture at half and a quarter of the size, for drawing it zoomed out.
'use strict';
const cache = {blob: null, size: -1, src: null}; // decoded source, kept for theme changes

self.onmessage = async ({data: {seq, blob, size, water, lo, hi, raw}}) => {
    try {
        if (blob !== cache.blob || size !== cache.size) {
            cache.src?.close?.();
            // size 0: keep the image's own size
            cache.src = size ? await createImageBitmap(blob, {
                resizeWidth: size,
                resizeHeight: size,
                resizeQuality: 'high'
            }) : await createImageBitmap(blob);
            cache.blob = blob;
            cache.size = size;
        }
        const W = cache.src.width;
        const H = cache.src.height;
        const c = new OffscreenCanvas(W, H);
        // raw: the colour map as it is. It still goes through a canvas, because a bitmap made by a canvas is drawn fast on the
        // GPU, while a decoded JPEG stays a slow image: zooming the colour map was much slower than the dark one.
        const g = c.getContext('2d', {willReadFrequently: !raw});
        g.drawImage(cache.src, 0, 0);
        if (!raw) {
            const img = g.getImageData(0, 0, W, H);
            ink(new Uint32Array(img.data.buffer), water, lo, hi);
            g.putImageData(img, 0, 0);
        }
        const smaller = [];
        for (let from = c; smaller.length < 2 && from.width >= 2048;) {
            const half = new OffscreenCanvas(from.width >> 1, from.height >> 1);
            half.getContext('2d').drawImage(from, 0, 0, half.width, half.height); // exactly half: every pixel is the average of four
            smaller.push(half);
            from = half;
        }
        const bitmap = c.transferToImageBitmap();
        const less = smaller.map((x) => x.transferToImageBitmap());
        self.postMessage({seq, bitmap, smaller: less}, [bitmap, ...less]);
    } catch (e) {
        self.postMessage({seq, error: String(e?.message || e)});
    }
};

// Water and void go deep; land lifts by brightness between lo and hi. One lookup per pixel via a brightness table.
function ink(px, water, lo, hi) {
    const pack = ([r, g, b]) => (255 << 24) | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r); // little-endian RGBA
    const deep = pack(water);
    const ramp = new Uint32Array(256);
    for (let l = 0; l < 256; l++) {
        const t = Math.min(1, Math.max(0, (l / 255 - 0.42) / 0.42));
        ramp[l] = pack([0, 1, 2].map((i) => lo[i] + (hi[i] - lo[i]) * t));
    }
    for (let i = 0; i < px.length; i++) {
        const v = px[i];
        const r = v & 255, g = (v >>> 8) & 255, b = (v >>> 16) & 255;
        px[i] = r + g + b < 60 || b > r + 14 ? deep : ramp[(77 * r + 151 * g + 28 * b) >> 8];
    }
}
