// The world map image (the 5000 x 5000 in-game map, downloaded by `npm run map:fetch` or the installer, never committed).
// Colour shows it as is; dark re-inks it in a worker (public/ink.js): water #0c131b, land #19222d to #2b3542.
import { useEffect, useState } from 'react';

// The image is used at its own size (5000 px); scaling it down first cost sharpness when zoomed in.
const SIZE = 0;
const FALLBACK = 4096; // if the full image cannot be decoded (low memory), a smaller copy
const INK = { water: [12, 19, 27], lo: [25, 34, 45], hi: [43, 53, 66] };
let blobPromise = null; // null = not asked yet; resolves to a Blob, or null when the image is not there
const bitmaps = {}; // mode -> ImageBitmap
let worker = null;
let seq = 0;

const loadBlob = () => (blobPromise ??= fetch('/assets/world-map.jpg').then((r) => (r.ok ? r.blob() : null)).catch(() => null));

function ink(blob, size = SIZE) {
  return new Promise((resolve, reject) => {
    worker ??= new Worker('/ink.js');
    const mine = ++seq;
    const done = ({ data: d }) => {
      if (d.seq !== mine) return;
      worker.removeEventListener('message', done);
      if (d.error) reject(new Error(d.error)); else resolve(d.bitmap);
    };
    worker.addEventListener('message', done);
    worker.postMessage({ seq: mine, blob, size, ...INK });
  });
}

/** 'colour' | 'dark' -> { bitmap, state: 'loading' | 'ready' | 'missing' } */
export function useWorldBg(mode) {
  const [res, setRes] = useState(() => (bitmaps[mode] ? { bitmap: bitmaps[mode], state: 'ready' } : { bitmap: null, state: 'loading' }));
  useEffect(() => {
    let live = true;
    if (bitmaps[mode]) { setRes({ bitmap: bitmaps[mode], state: 'ready' }); return undefined; }
    setRes((r) => ({ bitmap: r.bitmap, state: r.state === 'missing' ? 'missing' : 'loading' }));
    loadBlob().then(async (blob) => {
      if (!blob) { if (live) setRes({ bitmap: null, state: 'missing' }); return; }
      const decode = (size) => (mode === 'dark' ? ink(blob, size)
        : size ? createImageBitmap(blob, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' }) : createImageBitmap(blob));
      const bitmap = await decode(SIZE).catch(() => decode(FALLBACK));
      bitmaps[mode] = bitmap;
      if (live) setRes({ bitmap, state: 'ready' });
    }).catch(() => { if (live) setRes({ bitmap: null, state: 'missing' }); });
    return () => { live = false; };
  }, [mode]);
  return res;
}
