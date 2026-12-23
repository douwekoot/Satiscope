// The game's own item images for resource nodes (assets/res/<Name>.png, downloaded like the world map: npm run map:fetch
// or the installer). A missing image just means that resource keeps its plain disc.
import {useEffect, useState} from 'react';

const cache = new Map(); // resource name -> HTMLImageElement | null (not available)
const RESOURCES = ['Iron Ore', 'Copper Ore', 'Limestone', 'Coal', 'Caterium Ore', 'Raw Quartz', 'Sulfur', 'Bauxite', 'Crude Oil', 'Uranium', 'SAM', 'Water', 'Nitrogen Gas'];
// Collectibles (map/collect.jsx) use the same loader, keyed by their game name.
const NAMES = [...RESOURCES, 'Blue Power Slug', 'Yellow Power Slug', 'Purple Power Slug', 'Mercer Sphere', 'Somersloop'];

export const nodeIconNames = new Set(RESOURCES);

export function useNodeIcons() {
    const [, bump] = useState(0);
    useEffect(() => {
        let live = true;
        for (const n of window.satiscopeDemo ? [] : NAMES) {
            if (cache.has(n)) continue;
            cache.set(n, null);
            const img = new Image();
            img.onload = () => {
                cache.set(n, img);
                if (live) bump((x) => x + 1);
            };
            img.src = `/assets/res/${n.replace(/ /g, '_')}.png`;
        }
        return () => {
            live = false;
        };
    }, []);
    return cache;
}
