// World collectibles on the map: power slugs, Mercer Spheres, Somersloops and drop pods (FRM getPowerSlug, getArtifacts,
// getDropPod; /api/static `collectibles`). Each kind has its own shape and a letter, so colour is never the only cue.
// The canvas (drawCollectible) and the key (CollectIcon) draw the same shapes.
import {C} from '../theme.js';

export const COLLECT = {
    slugBlue: {name: 'Blue Power Slug', short: 'Blue slugs', color: '#6fa8e8', code: 'B', shape: 'hex'},
    slugYellow: {name: 'Yellow Power Slug', short: 'Yellow slugs', color: '#e6d36a', code: 'Y', shape: 'hex'},
    slugPurple: {name: 'Purple Power Slug', short: 'Purple slugs', color: '#b991e8', code: 'P', shape: 'hex'},
    mercer: {name: 'Mercer Sphere', short: 'Mercer Spheres', color: '#8fd1c0', code: 'M', shape: 'sphere'},
    somersloop: {name: 'Somersloop', short: 'Somersloops', color: '#e09ab3', code: 'S', shape: 'star'},
    dropPod: {name: 'Drop pod', short: 'Drop pods', color: '#c9c9ce', code: 'D', shape: 'pod'},
};
export const COLLECT_KINDS = Object.keys(COLLECT);

/** Static collectibles (cm) into what the canvas draws (m). */
export const prepCollect = (list) => (list || []).filter((c) => COLLECT[c.kind]).map((c) => ({
    id: `col-${c.id ?? `${c.kind}-${c.x}-${c.y}`}`, // never its place in the list: that shifts when one is picked up
    kind: 'collect',
    type: c.kind,
    name: COLLECT[c.kind].name,
    xy: [c.x / 100, c.y / 100],
    z: Number.isFinite(c.z) ? c.z / 100 : null,
    ...(c.kind === 'dropPod' ? {opened: !!c.opened, looted: !!c.looted, need: c.need || null, powerMw: c.powerMw || 0} : {}),
}));

/** Filters: kinds you hid, and whether looted drop pods show. */
export const COLLECT_FILTER0 = {kind: [], pods: 'open'};
export const collectShown = (c, f) => !f.kind.includes(c.type) && (c.type !== 'dropPod' || f.pods === 'all' || !c.looted);
export const collectFilterCount = (f) => f.kind.length + (f.pods !== 'open' ? 1 : 0);

const TAU = 6.2832;

function shapePath(ctx, shape, x, y, r) {
    ctx.beginPath();
    if (shape === 'hex') {
        for (let i = 0; i < 6; i++) {
            const a = (i / 6) * TAU - TAU / 4;
            ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r * 1.1, y + Math.sin(a) * r * 1.1);
        }
        ctx.closePath();
    } else if (shape === 'star') {
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * TAU - TAU / 4;
            const k = i % 2 ? r * 0.5 : r * 1.35;
            ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * k, y + Math.sin(a) * k);
        }
        ctx.closePath();
    } else if (shape === 'pod') {
        ctx.roundRect(x - r, y - r, r * 2, r * 2, r * 0.45);
    } else ctx.arc(x, y, r, 0, TAU);
}

/** One collectible; returns its radius for the selection ring. A looted drop pod is an outline. */
export function drawCollectible(ctx, c, x, y, scale, img) {
    const k = COLLECT[c.type];
    const big = scale > 0.22;
    const r = big ? 7.5 : 4;
    shapePath(ctx, k.shape, x, y, r);
    if (c.looted) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = C.ground;
        ctx.stroke();
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = k.color;
        ctx.stroke();
    } else {
        ctx.fillStyle = k.color;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = C.ground;
        ctx.stroke();
        if (k.shape === 'sphere') { // the sphere's inner ring
            ctx.beginPath();
            ctx.arc(x, y, r * 0.55, 0, TAU);
            ctx.lineWidth = big ? 1.4 : 1;
            ctx.stroke();
        }
    }
    if (!big) return r;
    if (img && !c.looted) {
        const s = r * 1.5;
        ctx.drawImage(img, x - s, y - s, s * 2, s * 2);
    } else if (k.shape !== 'sphere') {
        ctx.fillStyle = c.looted ? k.color : C.ink;
        ctx.font = '700 9px Roboto, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(k.code, x, y + 0.5);
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }
    return r * (k.shape === 'star' ? 1.35 : 1.1);
}

/** The same shape as an 18 px icon for the key and the Layers panel. */
export function CollectIcon({type, looted = false}) {
    const k = COLLECT[type];
    const r = 6;
    const pts = (n, f) => Array.from({length: n}, (_, i) => {
        const a = (i / n) * TAU - TAU / 4;
        const d = f(i);
        return `${9 + Math.cos(a) * d},${9 + Math.sin(a) * d}`;
    }).join(' ');
    const paint = looted ? {fill: 'none', stroke: k.color, strokeWidth: 1.3} : {fill: k.color};
    const body = k.shape === 'hex' ? <polygon points={pts(6, () => r * 1.1)} {...paint}/>
        : k.shape === 'star' ? <polygon points={pts(8, (i) => (i % 2 ? r * 0.5 : r * 1.35))} {...paint}/>
            : k.shape === 'pod' ? <rect x={9 - r} y={9 - r} width={r * 2} height={r * 2} rx={r * 0.45} {...paint}/>
                : <g><circle cx="9" cy="9" r={r} {...paint}/><circle cx="9" cy="9" r={r * 0.55} fill="none" stroke={C.ground}
                                                                strokeWidth="1.2"/></g>;
    return <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" style={{flex: 'none'}}>{body}</svg>;
}
