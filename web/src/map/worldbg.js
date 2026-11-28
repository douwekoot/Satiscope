// The world map image (the 5000 x 5000 in-game map, downloaded by `npm run map:fetch` or the installer, never committed).
// Colour shows it as is; dark re-inks it in a worker (public/ink.js): water #0c131b, land #19222d to #2b3542.
import { useEffect, useState } from 'react';

const SIZE = 4096;
const INK = { water: [12, 19, 27], lo: [25, 34, 45], hi: [43, 53, 66] };
let blobPromise = null; // null = not asked yet; resolves to a Blob, or null when the image is not there
const bitmaps = {}; // mode -> ImageBitmap
let worker = null;
let seq = 0;

const loadBlob = () => (blobPromise ??= fetch('/assets/world-map.jpg').then((r) => (r.ok ? r.blob() : null)).catch(() => null));

function ink(blob) {
  return new Promise((resolve, reject) => {
    worker ??= new Worker('/ink.js');
    const mine = ++seq;
    const done = ({ data: d }) => {
      if (d.seq !== mine) return;
      worker.removeEventListener('message', done);
      if (d.error) reject(new Error(d.error)); else resolve(d.bitmap);
    };
    worker.addEventListener('message', done);
    worker.postMessage({ seq: mine, blob, size: SIZE, ...INK });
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
      const bitmap = mode === 'dark' ? await ink(blob) : await createImageBitmap(blob, { resizeWidth: SIZE, resizeHeight: SIZE, resizeQuality: 'high' });
      bitmaps[mode] = bitmap;
      if (live) setRes({ bitmap, state: 'ready' });
    }).catch(() => { if (live) setRes({ bitmap: null, state: 'missing' }); });
    return () => { live = false; };
  }, [mode]);
  return res;
}
