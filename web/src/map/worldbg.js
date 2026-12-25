// The world map image (the in-game map: 8192 px HD extracted by `npm run map:extract`, else 5000 px downloaded by `npm run map:fetch` or the installer, never committed).
// Colour shows it as is; dark re-inks it in a worker (public/ink.js): water #0c131b, land #19222d to #2b3542.
import {useEffect, useState} from 'react';

// The image is used at its own size (8192 px HD, else 5000 px); scaling it down first cost sharpness when zoomed in.
const SIZE = 0;
const FALLBACK = 4096; // if the full image cannot be decoded (low memory), a smaller copy
const INK = {water: [12, 19, 27], lo: [25, 34, 45], hi: [43, 53, 66]};
let blobPromise = null; // null = not asked yet; resolves to a Blob, or null when the image is not there
const pictures = {}; // mode -> { bitmap, smaller }: the image, and copies at half and a quarter of its size, largest first
let worker = null;
let seq = 0;

// The HD map (8192 px, `npm run map:extract`, from the game's own files) is used when it is there, else the 5000 px wiki image.
const grab = (url) => fetch(url).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
const loadBlob = () => (blobPromise ??= grab('/assets/world-map-hd.jpg').then((b) => b || grab('/assets/world-map.jpg')));

function ink(blob, size = SIZE, raw = false) {
    return new Promise((resolve, reject) => {
        worker ??= new Worker('/ink.js');
        const mine = ++seq;
        const done = ({data: d}) => {
            if (d.seq !== mine) return;
            worker.removeEventListener('message', done);
            if (d.error) reject(new Error(d.error)); else resolve({bitmap: d.bitmap, smaller: d.smaller});
        };
        worker.addEventListener('message', done);
        worker.postMessage({seq: mine, blob, size, raw, ...INK});
    });
}

const PREVIEW = 2048; // first pass: a small copy decodes in a fraction of a second, so the map shows at once; the full image swaps in after

/** 'colour' | 'dark' -> { bitmap, smaller, state: 'loading' | 'ready' | 'missing' } */
export function useWorldBg(mode) {
    const [res, setRes] = useState(() => (pictures[mode] ? {...pictures[mode], state: 'ready'} : {
        bitmap: null,
        state: 'loading'
    }));
    useEffect(() => {
        let live = true;
        if (pictures[mode]) {
            setRes({...pictures[mode], state: 'ready'});
            return undefined;
        }
        setRes((r) => ({...r, state: r.state === 'missing' ? 'missing' : 'loading'}));
        loadBlob().then(async (blob) => {
            if (!blob) {
                if (live) setRes({bitmap: null, state: 'missing'});
                return;
            }
            const decode = (size) => ink(blob, size, mode !== 'dark'); // colour: the image as it is, through the same canvas path as the dark one
            // Preview first (not kept as the final copy), then the full image; a failed full decode falls back to 4096 px.
            const preview = await decode(PREVIEW).catch(() => null);
            if (preview && live && !pictures[mode]) setRes({...preview, state: 'ready'});
            const picture = await decode(SIZE).catch(() => decode(FALLBACK)).catch(() => preview);
            pictures[mode] = picture;
            if (live) setRes({bitmap: null, ...picture, state: picture ? 'ready' : 'missing'});
        }).catch(() => {
            if (live) setRes({bitmap: null, state: 'missing'});
        });
        return () => {
            live = false;
        };
    }, [mode]);
    return res;
}
