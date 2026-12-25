// The game's own item images for resource nodes (assets/res/<Name>.png, downloaded like the world map: npm run map:fetch
// or the installer). A missing image just means that resource keeps its plain disc.
import {useEffect, useState} from 'react';

let icons = new Map(); // resource name -> HTMLImageElement; a new Map per image, so the canvas knows to draw again
const asked = new Set();
const waiting = new Set();
const RESOURCES = ['Iron Ore', 'Copper Ore', 'Limestone', 'Coal', 'Caterium Ore', 'Raw Quartz', 'Sulfur', 'Bauxite', 'Crude Oil', 'Uranium', 'SAM', 'Water', 'Nitrogen Gas'];
// Collectibles (map/collect.jsx) use the same loader, keyed by their game name.
const NAMES = [...RESOURCES, 'Blue Power Slug', 'Yellow Power Slug', 'Purple Power Slug', 'Mercer Sphere', 'Somersloop'];

export const nodeIconNames = new Set(RESOURCES);

export function useNodeIcons() {
    const [now, setNow] = useState(icons);
    useEffect(() => {
        waiting.add(setNow);
        setNow(icons);
        for (const n of NAMES) {
            if (asked.has(n)) continue;
            asked.add(n);
            const img = new Image();
            img.onload = () => {
                icons = new Map(icons).set(n, img);
                waiting.forEach((f) => f(icons));
            };
            img.src = `/assets/res/${n.replace(/ /g, '_')}.png`;
        }
        return () => waiting.delete(setNow);
    }, []);
    return now;
}
