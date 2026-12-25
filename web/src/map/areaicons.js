// Area icons: what stands for a factory area when the map is zoomed out. The default follows the area's role; your own
// choice is saved per world (`sc-area-icons-<world>`: [{ x, y, k, v, bg, fg }]), remembered by where the area sits
// (metres), since an area's id follows its size.
import {tablerPaths} from '../tabler.jsx';
import {C} from '../theme.js';

export const ICON_KINDS = [['asset', 'Game asset'], ['symbol', 'Symbol'], ['letters', 'Letters'], ['number', 'Number']];
export const ICON_ASSETS = ['Iron Ore', 'Copper Ore', 'Caterium Ore', 'Coal', 'Limestone', 'Raw Quartz', 'Sulfur', 'Bauxite', 'Uranium', 'SAM', 'Crude Oil', 'Water', 'Nitrogen Gas'];
export const ICON_SYMBOLS = [['building-factory-2', 'Factory'], ['bolt', 'Power'], ['settings', 'Gear'], ['droplet', 'Liquid'], ['pick', 'Mining']];
// Your icon's own colours: muted fills; orange and red stay the problem colours.
export const ICON_COLORS = ['#3a3a3f', '#28282c', '#f5f5f5', '#6b6b70', '#7a5c3a', '#3d5a80', '#4a6741', '#6b4a7a'];

export const initials = (name = '') => name.replace(/ (factory|power|mining)( \d+)?$/i, '').split(/\s+/).filter(Boolean)
    .map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';

export function defaultIcon(a) {
    const base = {bg: '#3a3a3f', fg: '#f5f5f5'};
    if (a.role === 'power') return {...base, k: 'symbol', v: 'bolt'};
    if (a.role === 'mining') {
        const res = ICON_ASSETS.find((n) => a.name.toLowerCase().startsWith(n.toLowerCase()));
        return res ? {...base, bg: '#28282c', k: 'asset', v: res} : {...base, bg: '#28282c', k: 'symbol', v: 'pick'};
    }
    return {...base, k: 'letters', v: initials(a.name)};
}

const centre = (a) => [(a.box[0] + a.box[2]) / 2, (a.box[1] + a.box[3]) / 2];
const REACH = 25; // m past the area's box where a saved icon still belongs to it

/** The saved entry that belongs to this area: the nearest one whose point lies in (or just outside) its box. */
export function savedIcon(list, a) {
    const [cx, cy] = centre(a);
    let best = null;
    let bd = Infinity;
    for (const e of Array.isArray(list) ? list : []) {
        if (e.x < a.box[0] - REACH || e.x > a.box[2] + REACH || e.y < a.box[1] - REACH || e.y > a.box[3] + REACH) continue;
        const d = Math.hypot(e.x - cx, e.y - cy);
        if (d < bd) {
            bd = d;
            best = e;
        }
    }
    return best;
}

export const iconFor = (list, a) => savedIcon(list, a) || defaultIcon(a);

/** The list with this area's icon set, or removed (`icon` null: back to the default). */
export function withIcon(list, a, icon) {
    const old = savedIcon(list, a);
    const rest = (Array.isArray(list) ? list : []).filter((e) => e !== old);
    if (!icon) return rest;
    const [x, y] = centre(a);
    return [...rest, {x: Math.round(x), y: Math.round(y), k: icon.k, v: icon.v, bg: icon.bg, fg: icon.fg}];
}

const paths = {};
const pathsOf = (name) => paths[name] ??= tablerPaths(name).map((d) => new Path2D(d));

/** Draws an icon `size` px wide centred on x, y. `images` maps resource names to loaded game images (may be missing). */
export function drawAreaIcon(ctx, x, y, size, ic, images, edge) {
    const u = size / 30;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.roundRect(-size / 2, -size / 2, size, size, 6 * u);
    ctx.fillStyle = ic.bg;
    ctx.fill();
    ctx.lineWidth = edge ? 2 : 1;
    ctx.strokeStyle = edge || C.line;
    ctx.stroke();
    ctx.fillStyle = ic.fg;
    ctx.strokeStyle = ic.fg;
    const img = ic.k === 'asset' ? images?.get(ic.v) : null;
    if (img) ctx.drawImage(img, -11 * u, -11 * u, 22 * u, 22 * u);
    else if (ic.k === 'symbol') {
        ctx.translate(-10 * u, -10 * u);
        ctx.scale((20 * u) / 24, (20 * u) / 24);
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const p of pathsOf(ic.v)) ctx.stroke(p);
    } else {
        const text = ic.k === 'asset' ? initials(ic.v) : ic.v; // game images not downloaded: its letters
        ctx.font = `700 ${(text.length > 2 ? 11 : text.length > 1 ? 13 : 16) * u}px Roboto, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, 0, u);
    }
    ctx.restore();
}
