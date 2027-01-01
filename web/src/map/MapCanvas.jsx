// The map canvas: world image, grid, lines (belts, rails, power lines), markers, rings. Everything is drawn on one
// canvas because a real factory has thousands of belt segments; hit tests are done by hand on click.
// Coordinates are metres (the game sends centimetres), y down, like the map image.
import {forwardRef, useEffect, useImperativeHandle, useRef} from 'react';
import {C} from '../theme.js';
import {PIN_HEAD, drawPins, hitAreaPin} from './pins.jsx';
import {drawShapePin, handlesOf, hitShapePin, resizedBox} from './draw.jsx';
import {
    drawSwitch,
    drawPole,
    drawExtractor,
    drawGenerator,
    drawHyperEntrance,
    drawMachine,
    drawNode,
    drawPlayer,
    drawStation,
    drawStorage,
    drawTrain,
    drawVehicle,
    drawBadge,
    drawCount,
    drawLineProblem,
    drawProblemBadge
} from './markers.js';
import {bandOf, isStopped, nameSpot, planOf, scaleFor, textStays} from './zoom.js';
import {COLLECT_FILTER0, collectFilterCount, collectShown, drawCollectible, prepCollect} from './collect.jsx';
import {drawAreaIcon, iconFor} from './areaicons.js';
import {flowDetail, flowPlan} from './flowcore.js';
import {drawFlowBelts, drawFlowMarks, drawFlowWay, drawGauge} from './flowdraw.js';
import {HYDRO_NODES, nodesHere} from '../modnodes.js';
import {moved, onMoves} from '../moves.js';

export const WORLD = {x0: -3246.98832, x1: 4253.01832, y0: -3750, y1: 3750};
const WW = WORLD.x1 - WORLD.x0;
const WH = WORLD.y1 - WORLD.y0;
export const COLS = 'ABCDEFGH';
export const cellOf = (x, y) => {
    const c = Math.max(0, Math.min(7, Math.floor(((x - WORLD.x0) / WW) * 8)));
    const r = Math.max(0, Math.min(7, Math.floor(((y - WORLD.y0) / WH) * 8)));
    return `${COLS[c]}${r + 1}`;
};

function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const MIN_STEP = 0.7; // px: line points closer than this to the previous drawn point are skipped (thousands share a pixel zoomed out)
const MAX_SCALE = 6; // px per metre
const MARGIN = 0.4; // the scene cache reaches this share of the window past each edge, so short drags never redraw it
const ZOOM_IDLE = 140; // ms after the last zoom step before the scene is drawn again at the new scale

export const RES = {
    'Iron Ore': '#8fa8c8',
    'Copper Ore': '#c9886a',
    Limestone: '#d6cfb4',
    Coal: '#7b7b86',
    'Caterium Ore': '#e3c04d',
    'Raw Quartz': '#e58fd0',
    Sulfur: '#b6cf3f',
    Bauxite: '#a8665a',
    'Crude Oil': '#8b6b4a',
    Uranium: '#5fc46f',
    SAM: '#8f78d9',
    Thorium: '#4fb8a8',
    Water: '#4aa3d9',
    'Nitrogen Gas': '#6a8cf0',
    Deanium: '#7fd0e8',
    Geyser: '#e0a0a0',
    'Water Dam Node': '#2a6f9a',
    'Water Turbine Node': '#3a8fb8',
};
// Two-letter codes drawn in the marker when zoomed in.
export const RES_CODE = {
    'Iron Ore': 'Fe',
    'Copper Ore': 'Cu',
    Limestone: 'Ls',
    Coal: 'C',
    'Caterium Ore': 'Ca',
    'Raw Quartz': 'Q',
    Sulfur: 'S',
    Bauxite: 'Bx',
    'Crude Oil': 'Oi',
    Uranium: 'U',
    SAM: 'Sm',
    Thorium: 'Th',
    Water: 'W',
    'Nitrogen Gas': 'N',
    Deanium: 'D',
    Geyser: 'Gy',
    'Water Dam Node': 'Dm',
    'Water Turbine Node': 'Tb',
};
// Hydro sites are hundreds of points; they start hidden (Layers, Resource nodes).
export const NODE_HIDDEN0 = HYDRO_NODES;
export const PIPE_COLOR = '#5f93b8';
export const TUBE_COLOR = '#a58fd0';
export const PURITIES = ['Pure', 'Normal', 'Impure'];
// FRM's node names ("Desc_OreIron_C") to the names above.
const NODE_NAMES = {
    OreIron: 'Iron Ore',
    OreCopper: 'Copper Ore',
    Stone: 'Limestone',
    Coal: 'Coal',
    OreGold: 'Caterium Ore',
    RawQuartz: 'Raw Quartz',
    Sulfur: 'Sulfur',
    OreBauxite: 'Bauxite',
    OreUranium: 'Uranium',
    SAM: 'SAM',
    LiquidOil: 'Crude Oil',
    Water: 'Water'
};
export const nodeName = (t) => {
    if (RES[t]) return t;
    const k = String(t || '').replace(/^Desc_/, '').replace(/_C$/, '');
    if (NODE_NAMES[k]) return NODE_NAMES[k];
    const low = String(t || '').toLowerCase();
    const hit = Object.keys(RES).find((n) => low.includes(n.toLowerCase().replace(' ore', '').replace('raw ', '').replace('crude ', '')));
    return hit || t || 'Resource';
};
export const PURITY_R = {Impure: 3, Normal: 4, Pure: 5};
const purityOf = (p) => {
    const s = String(p || '');
    return /pure/i.test(s) && !/im/i.test(s) ? 'Pure' : /impure|poor/i.test(s) ? 'Impure' : 'Normal';
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const GROUP_NOUN = {m: ['machine', 'machines'], g: ['generator', 'generators'], s: ['storage container', 'storage containers']};

const fmtRate = (v) => v.toLocaleString('en-US', {maximumFractionDigits: 1});

/** One line naming what is under the mouse. */
function describe(o) {
    if (!o || o.kind === 'pin') return null;
    if (o.kind === 'line') return o.flow != null ? `${o.name} · ${o.flow >= 0.05 ? `${fmtRate(o.flow)} /min` : 'Stopped'}` : o.name || null;
    if (o.kind === 'area') return `${o.name} · ${o.role === 'power' ? plural(o.generators, 'generator', 'generators') : plural(o.machines, 'machine', 'machines')}${o.problems ? ` · ${plural(o.problems, 'problem', 'problems')}` : ''}${o.held ? ` · ${o.held} below full speed` : ''}`;
    if (o.kind === 'cluster') return plural(o.n, ...GROUP_NOUN[o.group]);
    if (o.kind === 'pcluster') return `${o.list.length} problems: ${[...new Set(o.list.map((p) => p.title))].slice(0, 3).join(', ')}`;
    if (o.kind === 'problem') return `${o.problem.title} · ${o.problem.where}`;
    if (o.kind === 'machine' || o.kind === 'extractor') return `${o.recipe ? `${o.recipe} · ` : ''}${o.name}${o.state === 'unpowered' ? ' · No power †' : ''}`;
    if (o.kind === 'station') return `${o.name} station`;
    if (o.kind === 'train') return `${o.name}${o.derailed ? ' · Derailed ‡' : o.to ? ` to ${o.to}` : ''}`;
    if (o.kind === 'storage') return o.full ? 'Storage container, full' : 'Storage container';
    if (o.kind === 'node') return `${o.type}, ${o.purity}`;
    if (o.kind === 'collect') return o.looted ? `${o.name}, looted` : o.name;
    return o.name || null;
}

const KIND = Object.fromEntries(['machine', 'extractor', 'storage'].map((kind) => [kind, {kind}]));
const ICON_PX = 30; // area icon side when zoomed out
// Below the detail band only large areas carry their name; the others show it on hover or when picked.
const LARGE_AREA = 8; // machines

/** What the zoom band draws for these props (map/zoom.js), or null when detail by zoom is off (mini maps). */
export function planFor(P, scale) {
    if (!P.detail) return null;
    const L = P.layers;
    const flt = mergeFilters(P.filters);
    const keep = new Set([...(P.ringIds || []), ...(P.floorIds || [])]);
    if (P.selId) keep.add(String(P.selId).startsWith('gen-') ? P.M.generators[+String(P.selId).slice(4)]?.id : P.selId);
    const LAYER = {machine: 'machines', extractor: 'extractors', generator: 'generators', storage: 'storage'};
    const plan = planOf(P.M, scale, P.flow ? flowDetail(P.detail) : P.detail, {
        keep,
        // The Predicted speed layer draws every machine itself, and a storage badge would cover its gauges.
        shown: (kind, o) => (P.flow ? kind === 'storage' && bandOf(scale, P.detail) === 'overview' : kind === 'storage' || unitShown(o, flt[LAYER[kind]])) && L.has(LAYER[kind]),
        iconArea: (a) => L.has('areas') && !P.areaHidden?.has(`a:${a.id}`),
    });
    return P.flow ? flowPlan(plan, P.flow) : plan;
}

/** Machines of the Predicted speed layer drawn at this zoom: all from the area band on, else those on the lit way and the picked one. */
const flowUnits = (P, plan) => (!P.flow ? [] : !plan || plan.band !== 'overview' ? P.flow.units
    : P.flow.units.filter((u) => P.flowWay?.units.has(u.id) || u.sel === P.selId));

/** Belts, pipes and local power lines are left out below the detail band, except the layer you are editing. */
const fineLines = (P, plan, layer) => !plan || plan.band === 'detail' || P.edit?.layer === layer;

const measure = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null; // text width for hit-testing labels
const POLE_MIN_SCALE = 0.08; // px per metre: poles are drawn and clickable from here
const LAYER_NAME = {
    belts: 'Conveyor belt',
    rails: 'Railway',
    cables: 'Power line',
    pipes: 'Pipeline',
    hypertubes: 'Hypertube'
};

/** Filters (Layers panel): what the user hid, per kind. Hidden lists, so a new type or state shows up by default. */
export const FILTERS0 = {
    nodes: {res: NODE_HIDDEN0, purity: [], miner: 'all'},
    machines: {state: [], type: []},
    generators: {state: [], type: []},
    extractors: {state: [], type: []},
    collect: COLLECT_FILTER0
};
export const mergeFilters = (f) => ({
    nodes: {...FILTERS0.nodes, ...f?.nodes},
    machines: {...FILTERS0.machines, ...f?.machines},
    generators: {...FILTERS0.generators, ...f?.generators},
    extractors: {...FILTERS0.extractors, ...f?.extractors},
    collect: {...FILTERS0.collect, ...f?.collect}
});
export const nodeShown = (n, f) => !f.nodes.res.includes(n.type) && !f.nodes.purity.includes(n.purity) && (f.nodes.miner === 'all' || (f.nodes.miner === 'used') === n.used);
export const unitShown = (o, f) => !f.state.includes(o.state) && !f.type.includes(o.name);
export const nodeResChanges = (res, present) => nodesHere(res, present).filter((r) => !NODE_HIDDEN0.includes(r)).length + nodesHere(NODE_HIDDEN0, present).filter((r) => !res.includes(r)).length;
export const filtersActive = (f, present) => nodeResChanges(f.nodes.res, present) > 0 || f.nodes.purity.length > 0 || f.nodes.miner !== 'all'
    || f.machines.state.length > 0 || f.machines.type.length > 0 || f.generators.state.length > 0 || f.generators.type.length > 0 || f.extractors.state.length > 0 || f.extractors.type.length > 0
    || collectFilterCount(f.collect) > 0;

/** Static layers (cm) into what the canvas draws: metre paths with boxes, and resource nodes. */
export function prepStatic(st) {
    const lines = (list, layer) => (list || []).map((l, li) => {
        const p = l.path || [];
        const out = new Float32Array(p.length);
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (let i = 0; i + 1 < p.length; i += 2) {
            const x = p[i] / 100;
            const y = p[i + 1] / 100;
            out[i] = x;
            out[i + 1] = y;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        }
        let len = 0;
        for (let i = 2; i + 1 < out.length; i += 2) len += Math.hypot(out[i] - out[i - 2], out[i + 1] - out[i - 1]);
        return {
            id: l.id || `${layer}-${li}`,
            kind: 'line',
            layer,
            name: l.name || LAYER_NAME[layer],
            ipm: l.ipm,
            len,
            p: out,
            box: [x0, y0, x1, y1], ...(l.z ? {z: [l.z[0] / 100, l.z[1] / 100]} : {}), ...(l.n != null ? {
                n: l.n,
                s: l.s
            } : {})
        };
    });
    const nodes = (st?.resourceNodes || []).map((n, i) => ({
        id: `node-${i}`,
        kind: 'node',
        type: nodeName(n.type),
        purity: purityOf(n.purity),
        form: n.form || null,
        nodeType: n.nodeType || null,
        xy: [n.x / 100, n.y / 100],
        used: !!n.exploited
    }));
    const entrances = (st?.hyperEntrances || []).map((e, i) => ({
        id: `hyper-${i}`,
        kind: 'entrance',
        name: e.name || 'Hypertube entrance',
        xy: [e.x / 100, e.y / 100]
    }));
    const poles = (st?.powerPoles || []).map((e, i) => ({
        id: `pole-${i}`,
        kind: 'pole',
        name: e.name || 'Power pole',
        form: /tower/i.test(e.name) ? 'tower' : /outlet/i.test(e.name) ? 'outlet' : 'pole',
        xy: [e.x / 100, e.y / 100], ...(e.z != null ? {z: e.z / 100} : {})
    }));
    const out = {
        poles,
        belts: lines(st?.belts, 'belts'),
        rails: lines(st?.rails, 'rails'),
        cables: lines(st?.powerLines, 'cables'),
        pipes: lines(st?.pipes, 'pipes'),
        hypertubes: lines(st?.hypertubes, 'hypertubes'),
        nodes,
        collect: prepCollect(st?.collectibles),
        entrances
    };
    // High-voltage lines: both ends sit on a Power Tower Platform. They are drawn apart from the short lines between poles.
    const towers = poles.filter((p) => p.form === 'tower').map((p) => p.xy);
    const nearTower = (x, y) => towers.some((t) => Math.hypot(t[0] - x, t[1] - y) < 12);
    if (towers.length) {
        const high = [];
        const low = [];
        for (const c of out.cables) {
            const p = c.p;
            (nearTower(p[0], p[1]) && nearTower(p[p.length - 2], p[p.length - 1]) ? high : low).push(c);
        }
        out.cablesHigh = high;
        out.cablesLow = low;
    } else {
        out.cablesHigh = [];
        out.cablesLow = out.cables;
    }
    out.lineById = new Map([...out.belts, ...out.rails, ...out.cables, ...out.pipes, ...out.hypertubes].map((l) => [l.id, l]));
    return out;
}

/** Boxes [x0, y0, x1, y1] in px on a grid, so a name is only checked against the ones around it. */
class BoxGrid {
    constructor(cell = 64) {
        this.cell = cell;
        this.size = 0;
        this.at = new Map();
    }

    #cells(b, fn) {
        const c = this.cell;
        for (let i = Math.floor(b[0] / c); i <= Math.floor(b[2] / c); i++) {
            for (let j = Math.floor(b[1] / c); j <= Math.floor(b[3] / c); j++) if (fn(i * 65536 + j)) return true;
        }
        return false;
    }

    add(b) {
        this.size++;
        this.#cells(b, (k) => {
            const list = this.at.get(k);
            if (list) list.push(b); else this.at.set(k, [b]);
        });
    }

    hits(b) {
        return this.#cells(b, (k) => this.at.get(k)?.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]));
    }
}

// Widths of the names on the map, per font: the same few hundred are measured on every redraw.
const widths = new Map();
const forgetWidths = () => widths.clear();
if (typeof document !== 'undefined') document.fonts?.addEventListener?.('loadingdone', forgetWidths); // measured in a stand-in font before
function textWidth(ctx, text) {
    const key = `${ctx.font}|${text}`;
    let w = widths.get(key);
    if (w === undefined) {
        if (widths.size > 5000) forgetWidths();
        widths.set(key, w = ctx.measureText(text).width);
    }
    return w;
}

/** The copy of the world image to draw at `px` device px per metre: the smallest that still has a pixel for each of them. */
const imageFor = (back, px) => (back.smaller || []).findLast((b) => b.width / WW >= px) || back.bitmap;

/* The whole scene (world image, grid lines, lines, markers, area labels, pins) for view v on a w x h px surface.
   It is drawn into the cache, not the screen: see frame() below. */
export function drawScene(ctx, v, w, h, P, part, prePlan, quality = 'high', viewSize = null) { // part: 'bg' = ground and world image, 'overlay' = everything above them, none = both
    const {
        M: m,
        S: s,
        layers: L,
        onlyProblems: only,
        problemIds: pids,
        bg: back,
        mode: md,
        ringIds: rings,
        floorIds,
        selId: sel,
        pins: pinList,
        pinTasks,
        pinRings,
        areaHidden,
        areaCats,
        nets,
        flow,
        flowWay
    } = P;
    const flt = mergeFilters(P.filters);
    const plan = part === 'bg' ? null : (prePlan !== undefined ? prePlan : planFor(P, v.scale));
    const gone = (id) => !!plan?.hidden.has(id);
    const sx = (x) => (x - v.cx) * v.scale + w / 2;
    const sy = (y) => (y - v.cy) * v.scale + h / 2;
    const vx0 = v.cx - w / 2 / v.scale - 5;
    const vx1 = v.cx + w / 2 / v.scale + 5;
    const vy0 = v.cy - h / 2 / v.scale - 5;
    const vy1 = v.cy + h / 2 / v.scale + 5;
    const inView = (xy) => xy[0] >= vx0 && xy[0] <= vx1 && xy[1] >= vy0 && xy[1] <= vy1;
    if (part !== 'overlay') {
        ctx.fillStyle = md === 'dark' ? 'rgb(12,19,27)' : C.ground;
        ctx.fillRect(0, 0, w, h);
    }
    if (part !== 'overlay' && back?.bitmap) {
        // Only the visible part of the image is copied (scaling the whole 5000 px image to tens of thousands of px was slow).
        const bmp = imageFor(back, v.scale * ctx.getTransform().a);
        const kx = bmp.width / WW;
        const ky = bmp.height / WH;
        const x0 = Math.max(WORLD.x0, vx0);
        const x1 = Math.min(WORLD.x1, vx1);
        const y0 = Math.max(WORLD.y0, vy0);
        const y1 = Math.min(WORLD.y1, vy1);
        if (x1 > x0 && y1 > y0) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = quality;
            ctx.drawImage(bmp, (x0 - WORLD.x0) * kx, (y0 - WORLD.y0) * ky, (x1 - x0) * kx, (y1 - y0) * ky, sx(x0), sy(y0), (x1 - x0) * v.scale, (y1 - y0) * v.scale);
        }
    }
    if (part === 'bg') return null;
    // With problems around, healthy markers fade (less than with Problems only) and problem markers grow and get a label.
    const anyProblem = pids.size > 0;
    // floorIds (the picked floors of a factory): everything else on the map is dimmed. rid is the data id when it differs.
    const dim = (id, rid = id) => (floorIds && !floorIds.has(rid) ? 0.12 : pids.has(id) ? 1 : only ? 0.22 : anyProblem ? 0.45 : 1);
    const big = (x, y, k) => {
        ctx.translate(x, y);
        ctx.scale(k, k);
        ctx.translate(-x, -y);
    };
    // Names are collected while drawing and placed at the end, most important first (problem, area, station, machine);
    // one that would cover a mark or an earlier name tries its next position, else it is left out (hover shows it).
    const names = [];
    const blocked = new BoxGrid(); // boxes of marks that only a no power or derailed name may cover
    const block = (x, y, r) => blocked.add([x - r, y - r, x + r, y + r]);
    const name = (pri, text, spots, extra) => names.push({pri, text, spots, ...extra});
    const label = (text, x, y) => name(3, text, [[x, y]], {font: '500 11px Roboto, sans-serif'});
    const beside = (x, y, r) => [[x + r, y], [x - r, y, 'right'], [x, y - r - 5, 'center']];
    // grid
    if (L.has('grid')) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(245,245,245,.1)';
        ctx.beginPath();
        for (let i = 0; i <= 8; i++) {
            const x = Math.round(sx(WORLD.x0 + (WW * i) / 8)) + 0.5;
            const y = Math.round(sy(WORLD.y0 + (WH * i) / 8)) + 0.5;
            ctx.moveTo(x, sy(WORLD.y0));
            ctx.lineTo(x, sy(WORLD.y1));
            ctx.moveTo(sx(WORLD.x0), y);
            ctx.lineTo(sx(WORLD.x1), y);
        }
        ctx.stroke();
    }
    const ring = (x, y, r, col, w = 1.5) => {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 6.2832);
        ctx.lineWidth = w;
        ctx.strokeStyle = col;
        ctx.stroke();
    };
    // The current selection: a heavier orange ring, outside any highlight ring.
    const selRing = (x, y, r) => ring(x, y, r, C.orange, 2.5);
    // resource nodes: colour per resource, shape per form, size per purity; a code appears when zoomed in
    if (L.has('nodes')) {
        ctx.globalAlpha = only ? 0.25 : 0.95;
        for (const n of s.nodes) {
            if (!inView(n.xy) || !nodeShown(n, flt)) continue;
            const x = sx(n.xy[0]);
            const y = sy(n.xy[1]);
            const r = drawNode(ctx, n, x, y, v.scale, RES[n.type] || C.text3, PURITY_R[n.purity], RES_CODE[n.type], P.icons?.get(n.type));
            if (sel === n.id) selRing(x, y, r + 4);
        }
        ctx.globalAlpha = 1;
    }
    // collectibles: own shape and letter per kind; a looted drop pod is an outline
    if (L.has('collect')) {
        ctx.globalAlpha = only ? 0.25 : 1;
        for (const c of s.collect) {
            if (!inView(c.xy) || !collectShown(c, flt.collect)) continue;
            const x = sx(c.xy[0]);
            const y = sy(c.xy[1]);
            const r = drawCollectible(ctx, c, x, y, v.scale, P.icons?.get(c.name));
            if (sel === c.id) selRing(x, y, r + 4);
        }
        ctx.globalAlpha = 1;
    }
    // lines: one path per layer, points closer than MIN_STEP px to the last drawn one are skipped
    const lineLayer = (list, alpha, width, color, dash, casing) => {
        const path = new Path2D();
        let any = false;
        for (const l of list) {
            const [x0, y0, x1, y1] = l.box;
            if (x1 < vx0 || x0 > vx1 || y1 < vy0 || y0 > vy1) continue;
            const p = l.p;
            const n = p.length;
            let lx = sx(p[0]);
            let ly = sy(p[1]);
            path.moveTo(lx, ly);
            any = true;
            for (let i = 2; i < n; i += 2) {
                const x = sx(p[i]);
                const y = sy(p[i + 1]);
                if (i < n - 2 && Math.abs(x - lx) + Math.abs(y - ly) < MIN_STEP) continue;
                path.lineTo(x, y);
                lx = x;
                ly = y;
            }
        }
        if (!any) return;
        ctx.globalAlpha = only ? 0.25 : alpha;
        ctx.setLineDash(dash || []);
        if (casing && md !== 'dark') {
            ctx.lineWidth = width + 2;
            ctx.strokeStyle = C.ground;
            ctx.globalAlpha = (only ? 0.25 : alpha) * 0.7;
            ctx.stroke(path);
            ctx.globalAlpha = only ? 0.25 : alpha;
        }
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke(path);
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
    };
    if (L.has('pipes') && fineLines(P, plan, 'pipes')) lineLayer(s.pipes, 0.85, 2.2, PIPE_COLOR, null, true);
    if (L.has('cables')) {
        if (fineLines(P, plan, 'cables')) lineLayer(s.cablesLow, 1, 1, C.text3, [2, 3], true);
        lineLayer(s.cablesHigh, 1, 2.2, C.text, [9, 4], true);
    }
    if (L.has('rails')) lineLayer(s.rails, 0.9, 2, C.text3, [7, 3], true);
    const belts = flow && P.edit?.layer !== 'belts' ? null : s.belts; // while you pick belts for a network, the belts themselves show
    if (L.has('belts') && belts && fineLines(P, plan, 'belts')) lineLayer(belts, 0.7, 1.4, C.text2, null, true);
    if (L.has('hypertubes')) lineLayer(s.hypertubes, 0.95, 2.4, TUBE_COLOR, [1, 3.5], true);
    // networks you coloured: their lines again, thicker and in the chosen colour, with the name once on the longest line
    if (nets?.length) {
        const W = {cables: 2.4, belts: 2.8, pipes: 3.6, rails: 3.2, hypertubes: 3.6};
        for (const n of nets) if (L.has(n.layer)) lineLayer(n.lines, 1, W[n.layer] || 3, n.color, null, true);
        ctx.font = '500 12px Roboto, sans-serif';
        ctx.textBaseline = 'middle';
        for (const n of nets) {
            if (!n.name || !L.has(n.layer) || plan?.band === 'overview' || v.scale < 0.05 || !inView(n.at)) continue;
            const x = sx(n.at[0]);
            const y = sy(n.at[1]);
            const w = ctx.measureText(n.name).width;
            ctx.globalAlpha = 0.92;
            ctx.fillStyle = C.ground;
            ctx.beginPath();
            ctx.roundRect(x - w / 2 - 6, y - 10, w + 12, 20, 4);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = n.color;
            ctx.stroke();
            ctx.fillStyle = C.text;
            ctx.fillText(n.name, x - w / 2, y);
        }
    }
    const hiLine = (l) => {
        if (!l || !L.has(l.layer) || l.box[2] < vx0 || l.box[0] > vx1 || l.box[3] < vy0 || l.box[1] > vy1) return;
        const p = l.p;
        ctx.beginPath();
        ctx.moveTo(sx(p[0]), sy(p[1]));
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(sx(p[i]), sy(p[i + 1]));
        ctx.lineWidth = 4;
        ctx.strokeStyle = C.ground;
        ctx.stroke();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = C.orange;
        ctx.stroke();
    };
    // belts and pipes a mini map is about (the doctor's lines) get the selection look
    if (P.hiLines) for (const id of P.hiLines) hiLine(s.lineById?.get(id));
    hiLine(sel && s.lineById?.get(sel));
    if (flow) {
        const t = {sx, sy, casing: md !== 'dark', alpha: flowWay ? 0.35 : 0.9, boxInView: (b) => b[2] >= vx0 && b[0] <= vx1 && b[3] >= vy0 && b[1] <= vy1};
        if (plan?.band !== 'overview' && !belts) drawFlowBelts(ctx, flow, t);
        if (flowWay) drawFlowWay(ctx, flow, flowWay, t);
        const mine = sel && String(sel).startsWith('flow-') ? flow.belts[+String(sel).slice(5)] : null;
        if (mine) drawFlowWay(ctx, flow, {belts: [mine.i], pipes: [], trains: []}, t);
    }
    // power poles: small squares, only when zoomed in (a world has thousands)
    if (L.has('poles')) { // towers (a few) show at any zoom, poles and outlets (thousands) only when zoomed in
        const near = plan ? fineLines(P, plan, 'cables') : v.scale > POLE_MIN_SCALE;
        ctx.globalAlpha = only ? 0.25 : 0.95;
        for (const e of s.poles) if (inView(e.xy) && (near || (e.form === 'tower' && plan?.band !== 'overview'))) drawPole(ctx, e.form, sx(e.xy[0]), sy(e.xy[1]));
        ctx.globalAlpha = 1;
        const sp = sel && s.poles.find((e) => e.id === sel);
        if (sp && inView(sp.xy)) selRing(sx(sp.xy[0]), sy(sp.xy[1]), 7);
        for (const sw of m.switches || []) if (inView(sw.xy)) {
            const [dy, r] = drawSwitch(ctx, sw, sx(sw.xy[0]), sy(sw.xy[1]));
            if (sel === sw.id) selRing(sx(sw.xy[0]), sy(sw.xy[1]) + dy, r + 4);
        }
    }
    if (L.has('hypertubes')) for (const e of s.entrances) {
        if (!inView(e.xy)) continue;
        const x = sx(e.xy[0]);
        const y = sy(e.xy[1]);
        ctx.globalAlpha = only ? 0.25 : 1;
        const r = drawHyperEntrance(ctx, x, y, TUBE_COLOR);
        ctx.globalAlpha = 1;
        if (sel === e.id) selRing(x, y, r + 4);
    }
    // markers
    if (L.has('stations')) {
        for (const st of m.stations) {
            if (!inView(st.xy)) continue;
            const x = sx(st.xy[0]);
            const y = sy(st.xy[1]);
            ctx.globalAlpha = only ? 0.25 : 1;
            const [dy, r] = drawStation(ctx, x, y);
            if (v.scale > 0.05 && L.has('areas')) name(1.5, st.name, beside(x, y, 11), {color: C.text2, alpha: only ? 0.25 : 1});
            block(x, y, 6);
            ctx.globalAlpha = 1;
            if (sel === `st-${st.name}`) selRing(x, y + dy, r);
        }
    }
    if (L.has('storage')) {
        for (const st of m.storage) {
            if (!inView(st.xy) || gone(st.id)) continue;
            const x = sx(st.xy[0]);
            const y = sy(st.xy[1]);
            ctx.globalAlpha = dim(st.id);
            const [dy, r] = drawStorage(ctx, st, x, y);
            ctx.globalAlpha = 1;
            if (sel === st.id) selRing(x, y + dy, r);
        }
    }
    if (L.has('generators') && !flow) {
        m.generators.forEach((g, i) => {
            if (!inView(g.xy) || !unitShown(g, flt.generators) || gone(g.id)) return;
            const x = sx(g.xy[0]);
            const y = sy(g.xy[1]);
            ctx.globalAlpha = dim(`gen-${i}`, g.id);
            const [dy, r] = drawGenerator(ctx, g, x, y);
            ctx.globalAlpha = 1;
            if (plan?.diagIds.has(g.id)) ring(x, y + dy, r, C.orange);
            if (sel === `gen-${i}`) selRing(x, y + dy, r);
        });
    }
    if (L.has('extractors') && !flow) {
        for (const ex of m.extractors) {
            if (!inView(ex.xy) || !unitShown(ex, flt.extractors) || gone(ex.id)) continue;
            const x = sx(ex.xy[0]);
            const y = sy(ex.xy[1]);
            ctx.globalAlpha = dim(ex.id);
            const [dy, r] = drawExtractor(ctx, ex, x, y);
            ctx.globalAlpha = 1;
            if (sel === ex.id) selRing(x, y + dy, r + 4);
        }
    }
    for (const u of flowUnits(P, plan)) {
        if (!inView(u.xy)) continue;
        const x = sx(u.xy[0]);
        const y = sy(u.xy[1]);
        const a = floorIds && !floorIds.has(u.id) ? 0.12 : flowWay && !flowWay.units.has(u.id) ? 0.3 : only && u.state !== 'slow' && u.state !== 'unpowered' ? 0.22 : 1;
        ctx.globalAlpha = a;
        const [dy, r] = drawGauge(ctx, u, x, y, v.scale);
        ctx.globalAlpha = 1;
        if (rings.has(u.id)) ring(x, y + dy, r + 2, C.orange);
        if (sel === u.sel) selRing(x, y + dy, r + 4);
        if (plan?.band !== 'detail') continue;
        block(x, y, 5);
        const slow = u.state === 'slow' || u.state === 'waiting';
        name(slow ? 1.4 : 1, slow ? `${u.name} ${Math.round(u.rate * 100)}%` : u.name, beside(x, y, 12), {color: C.text2, alpha: a});
    }
    if (L.has('machines') && !flow) {
        for (const mc of m.machines) {
            if (!inView(mc.xy) || !unitShown(mc, flt.machines) || gone(mc.id)) continue;
            const x = sx(mc.xy[0]);
            const y = sy(mc.xy[1]);
            ctx.globalAlpha = dim(mc.id);
            ctx.save();
            if (pids.has(mc.id)) {
                big(x, y, 1.5);
                if (v.scale > 0.12) label(mc.name, x + 12, y + 16);
            }
            const [dy, r] = drawMachine(ctx, mc, x, y, v.scale);
            ctx.restore();
            ctx.globalAlpha = 1;
            if (rings.has(mc.id) || plan?.diagIds.has(mc.id)) ring(x, y + dy, r + 2, C.orange);
            if (sel === mc.id) selRing(x, y + dy, r + 5);
            if (plan?.band === 'detail') {
                block(x, y, 4);
                name(1, mc.recipe || mc.name, beside(x, y, 11), {color: C.text2, alpha: dim(mc.id)});
            }
        }
    }
    const zoomedOut = plan?.band === 'overview';
    if (L.has('areaboxes') && !zoomedOut) { // the boxes the areas are made of: dashed outlines, so an area can be seen and clicked
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = C.text3;
        ctx.globalAlpha = only ? 0.25 : 0.8;
        for (const a of m.areas) {
            if (a.box[2] < vx0 || a.box[0] > vx1 || a.box[3] < vy0 || a.box[1] > vy1) continue;
            if (sel === `area-${a.id}` || areaHidden?.has(`a:${a.id}`)) continue;
            ctx.strokeRect(sx(a.box[0]), sy(a.box[1]), (a.box[2] - a.box[0]) * v.scale, (a.box[3] - a.box[1]) * v.scale);
        }
        ctx.restore();
    }
    if (L.has('areas')) {
        const picked = m.areas.find((a) => sel === `area-${a.id}` && !areaHidden?.has(`a:${a.id}`));
        if (picked) {
            const box = [sx(picked.box[0]) - 6, sy(picked.box[1]) - 6, (picked.box[2] - picked.box[0]) * v.scale + 12, (picked.box[3] - picked.box[1]) * v.scale + 12];
            ctx.fillStyle = 'rgba(255,111,0,0.10)';
            ctx.fillRect(...box);
            ctx.strokeStyle = C.orange;
            ctx.lineWidth = 2;
            ctx.strokeRect(...box);
        }
        // The selected area's name goes first, then bigger areas. Zoomed out, icons stand in for the names.
        if (!zoomedOut) for (const a of m.areas) {
            if (areaHidden?.has(`a:${a.id}`)) continue;
            const small = (a.machines || 0) < LARGE_AREA && a.role !== 'power' && sel !== `area-${a.id}`;
            if (plan ? small && plan.band !== 'detail' : !(v.scale > 0.04 || a.machines >= 4 || a.role === 'power')) continue;
            const cx = (a.box[0] + a.box[2]) / 2;
            const cy = (a.box[1] + a.box[3]) / 2;
            if (cx < vx0 || cx > vx1 || cy < vy0 || cy > vy1) continue;
            const cat = v.scale > 0.1 ? areaCats?.get(`a:${a.id}`) : null;
            name(sel === `area-${a.id}` ? 2.9 : 2 + Math.min(0.5, (a.machines || 0) / 10000), a.name,
                [[sx(a.box[2]) + 10, sy(cy)], [sx(a.box[0]) - 10, sy(cy), 'right'], [sx(cx), sy(a.box[1]) - 14, 'center'], [sx(cx), sy(a.box[3]) + 16, 'center']],
                {font: '500 12px Roboto, sans-serif', sub: cat ? `  ${cat}` : null});
        }
    }
    if (L.has('drawings')) for (const p of pinList) if (p.shape) drawShapePin(ctx, p, {
        sx,
        sy,
        on: sel === p.id || !!pinRings?.has(p.id),
        handles: sel === p.id,
        quiet: zoomedOut
    });
    // Merged badges and area icons sit above every line and station; only problem marks and rings go above them.
    for (const b of plan?.badges || []) {
        if (!inView(b.xy)) continue;
        const x = sx(b.xy[0]);
        const y = sy(b.xy[1]);
        ctx.globalAlpha = only ? 0.25 : floorIds ? 0.12 : 1;
        drawBadge(ctx, x, y, b.kind, b.n);
        ctx.globalAlpha = 1;
        block(x, y, 12);
        block(x + 11, y - 11, 9);
        if (sel === b.id) selRing(x, y, 19);
    }
    for (const i of plan?.icons || []) {
        if (!inView(i.xy)) continue;
        const x = sx(i.xy[0]);
        const y = sy(i.xy[1]);
        const col = i.count ? (i.red ? C.red : C.orange) : null;
        ctx.globalAlpha = only && !i.count ? 0.35 : 1;
        drawAreaIcon(ctx, x, y, ICON_PX, iconFor(P.areaIcons, i.area), P.icons, col);
        if (i.count) drawCount(ctx, x + ICON_PX / 2, y - ICON_PX / 2, i.count, col);
        ctx.globalAlpha = 1;
        block(x, y, ICON_PX / 2);
        if (i.count) block(x + ICON_PX / 2, y - ICON_PX / 2, 10);
        if (sel === `area-${i.area.id}`) selRing(x, y, ICON_PX / 2 + 8);
        if ((i.area.machines || 0) >= LARGE_AREA || sel === `area-${i.area.id}`) {
            name(2 + Math.min(0.5, (i.area.machines || 0) / 10000), i.area.name,
                [[x, y + ICON_PX / 2 + 10, 'center'], [x + ICON_PX / 2 + 8, y], [x - ICON_PX / 2 - 8, y, 'right'], [x, y - ICON_PX / 2 - 12, 'center']],
                {font: '500 12px Roboto, sans-serif'});
        }
    }
    const marks = (plan?.marks || []).filter((k) => inView(k.xy)).map((k) => ({...k, x: sx(k.xy[0]), y: sy(k.xy[1])}));
    for (const k of marks) block(k.x, k.y, 11);
    // Problem marks: always drawn, above icons and badges.
    const drawMarks = () => {
        for (const k of marks) {
            const p = k.list[0];
            ctx.globalAlpha = floorIds && !k.list.some((q) => q.ids.some((id) => floorIds.has(id))) ? 0.12 : 1;
            if (k.list.length > 1) {
                drawProblemBadge(ctx, k.x, k.y, k.list.length, k.list.some((q) => q.red) ? 'red' : k.list.every((q) => q.type === 'backed') ? 'backed' : 'orange');
                ctx.globalAlpha = 1;
                if (sel === k.id) selRing(k.x, k.y, 19);
                continue;
            }
            const o = p.unit;
            let dy;
            let r;
            if (!o) [dy, r] = drawLineProblem(ctx, k.x, k.y, p.type, p.type === 'backed' ? C.text2 : p.red ? C.red : C.orange);
            else if (p.type === 'full') {
                [dy, r] = drawStorage(ctx, o, k.x, k.y);
                ring(k.x, k.y, r, C.orange, 2);
            } else {
                const f = p.ref === 'train' ? 1.4 : 1.5;
                ctx.save();
                big(k.x, k.y, f);
                [dy, r] = p.ref === 'train' ? drawTrain(ctx, o, k.x, k.y) : p.ref === 'extractor' ? drawExtractor(ctx, o, k.x, k.y) : drawMachine(ctx, o, k.x, k.y, v.scale);
                ctx.restore();
                dy *= f;
                r *= f;
            }
            ctx.globalAlpha = 1;
            if (o && rings.has(o.id)) ring(k.x, k.y + dy, r + 2, C.orange);
            if (o ? sel === o.id : sel === k.id) selRing(k.x, k.y + dy, r + 5);
        }
        ctx.globalAlpha = 1;
    };
    // A problem's name tries the sides and corners of its mark, and no power / derailed names go first, so a
    // crowd of marks loses the quiet names instead of drawing them over each other or over a mark.
    for (const k of marks) {
        if (k.list.length !== 1) continue;
        const p = k.list[0];
        // Four full containers would be four identical "Storage full" labels: the ring says it, the words come with detail.
        if (p.type === 'full' && plan?.band !== 'detail') continue;
        const dy = p.unit ? 8 : 0;
        name(p.red ? 4 : 3, p.title, [[k.x + 16, k.y + dy], [k.x - 16, k.y + dy, 'right'], [k.x, k.y - 24, 'center'], [k.x, k.y + 26, 'center'],
            [k.x + 12, k.y - 18], [k.x - 12, k.y - 18, 'right'], [k.x + 12, k.y + 20], [k.x - 12, k.y + 20, 'right']], {font: '500 11px Roboto, sans-serif'});
    }
    if (L.has('players')) {
        for (const p of m.players.filter((q) => q.online && inView(q.xy))) {
            const x = sx(p.xy[0]);
            const y = sy(p.xy[1]);
            block(x, y, 10); // other names keep clear of where the player is; drawMovers draws the player and the name
        }
    }
    // A train or vehicle standing still (mostly at a station) is drawn over the names, so they keep clear of it.
    for (const o of [...(L.has('trains') ? m.trains : []), ...(L.has('vehicles') ? m.vehicles ?? [] : [])]) {
        if (!o.speed && inView(o.xy) && !gone(o.id)) block(sx(o.xy[0]), sy(o.xy[1]), 9);
    }
    // Place the names, each clear of marks where it can be (nameSpot). Names for marks inside the viewport prefer
    // spots that stay inside the visible edges, so narrow screens do not chop them off at the side.
    const taken = new BoxGrid();
    const inX = (w - (viewSize?.w ?? w)) / 2;
    const inY = (h - (viewSize?.h ?? h)) / 2;
    const clipX0 = inX + 4;
    const clipX1 = w - inX - 4;
    const clipY0 = inY + 4;
    const clipY1 = h - inY - 4;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const n of names.sort((a, b) => b.pri - a.pri)) {
        if (taken.size >= 160) break;
        const font = n.font || '11px Roboto, sans-serif';
        ctx.font = font;
        const wd = textWidth(ctx, n.text);
        const subW = n.sub ? textWidth(ctx, n.sub) * 0.92 : 0;
        const totalW = wd + subW;
        const inFrame = n.spots.some(([ax, ay]) => ax >= inX && ax <= w - inX && ay >= inY && ay <= h - inY);
        const places = n.spots.map(([ax, y, align]) => {
            let x = align === 'right' ? ax - wd : align === 'center' ? ax - wd / 2 : ax;
            if (inFrame && align === 'center' && totalW <= clipX1 - clipX0) x = Math.max(clipX0, Math.min(clipX1 - totalW, x));
            return {x, y, b: [x - 2, y - 8, x + totalW + 2, y + 8]};
        });
        const inside = inFrame ? places.filter((p) => p.b[0] >= clipX0 - 2 && p.b[2] <= clipX1 + 2 && p.b[1] >= clipY0 - 2 && p.b[3] <= clipY1 + 2) : places;
        const place = nameSpot(inside, n.pri, (p) => taken.hits(p.b), (p) => blocked.hits(p.b))
            ?? (n.pri >= 3 && inside.length < places.length ? inside.find((p) => !taken.hits(p.b)) : null) // on a mark beats cut off
            ?? (inside.length < places.length ? nameSpot(places, n.pri, (p) => taken.hits(p.b), (p) => blocked.hits(p.b)) : null);
        if (place) {
            const {x, y} = place;
            taken.add(place.b);
            ctx.globalAlpha = n.alpha ?? 1;
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = C.ground;
            ctx.strokeText(n.text, x, y);
            ctx.fillStyle = n.color || C.text;
            ctx.fillText(n.text, x, y);
            if (n.sub) {
                ctx.font = '11px Roboto, sans-serif';
                ctx.fillStyle = C.text3;
                ctx.strokeText(n.sub, x + wd, y);
                ctx.fillText(n.sub, x + wd, y);
            }
            ctx.globalAlpha = 1;
        }
    }
    if (L.has('pins') && pinList.length) drawPins(ctx, pinList.filter((p) => !p.shape && !areaHidden?.has(p.id)), {
        sx,
        sy,
        inView,
        scale: v.scale,
        sel,
        ring,
        tasks: pinTasks,
        rings: pinRings,
        quiet: zoomedOut
    });
    drawMarks();
    if (flow && flowWay) drawFlowMarks(ctx, flow, flowWay, {sx, sy});
    // A map that keeps its picture ('overlay') draws what moves itself, on top, every time it moves.
    if (part !== 'overlay') drawMovers(ctx, v, w, h, P, plan);
    return plan;
}

/* Vehicles, trains and players, where they are now (moves.js). Nothing else on the map moves between two snapshots. */
function drawMovers(ctx, v, w, h, P, plan) {
    const {M: m, layers: L, onlyProblems: only, problemIds: pids, ringIds: rings, floorIds, selId: sel} = P;
    const sx = (x) => (x - v.cx) * v.scale + w / 2;
    const sy = (y) => (y - v.cy) * v.scale + h / 2;
    const inView = (xy) => xy[0] >= v.cx - w / 2 / v.scale - 5 && xy[0] <= v.cx + w / 2 / v.scale + 5 && xy[1] >= v.cy - h / 2 / v.scale - 5 && xy[1] <= v.cy + h / 2 / v.scale + 5;
    const gone = (id) => !!plan?.hidden.has(id);
    // A train with a problem mark of its own is drawn by drawScene as that mark.
    const marked = new Set((plan?.marks || []).filter((k) => k.list.length === 1 && k.list[0].ref === 'train').map((k) => k.list[0].unit?.id));
    const dim = (id) => (floorIds && !floorIds.has(id) ? 0.12 : pids.has(id) ? 1 : only ? 0.22 : pids.size ? 0.45 : 1);
    const ring = (x, y, r, width = 1.5) => {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 6.2832);
        ctx.lineWidth = width;
        ctx.strokeStyle = C.orange;
        ctx.stroke();
    };
    const name = (text, x, y) => {
        ctx.font = '500 11px Roboto, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = C.ground;
        ctx.strokeText(text, x, y);
        ctx.fillStyle = C.text;
        ctx.fillText(text, x, y);
    };
    // Area icons, badges and problem marks win over what passes under them; a picked or problem unit stays on top.
    const covers = [...(plan?.icons || []).map((i) => [i.xy, ICON_PX / 2]), ...(plan?.badges || []).map((b) => [b.xy, 12]),
        ...(plan?.marks || []).map((k) => [k.xy, 11])].filter(([xy]) => inView(xy)).map(([xy, r]) => [sx(xy[0]), sy(xy[1]), r]);
    const unit = (o, draw, big = 1) => {
        const x = sx(o.xy[0]);
        const y = sy(o.xy[1]);
        if (sel !== o.id && !rings.has(o.id) && !pids.has(o.id) && covers.some(([cx, cy, r]) => (x - cx) ** 2 + (y - cy) ** 2 < r * r)) return;
        ctx.globalAlpha = dim(o.id);
        ctx.save();
        if (big !== 1) {
            ctx.translate(x, y);
            ctx.scale(big, big);
            ctx.translate(-x, -y);
        }
        const [dy, r] = draw(ctx, o, x, y);
        ctx.restore();
        ctx.globalAlpha = 1;
        if (rings.has(o.id)) ring(x, y + dy, r + 2);
        if (sel === o.id) ring(x, y + dy, r + 5, 2.5);
    };
    if (L.has('vehicles')) for (const o of moved(m.vehicles, 'vehicles')) if (inView(o.xy) && !gone(o.id)) unit(o, drawVehicle);
    if (L.has('trains')) for (const t of moved(m.trains, 'trains')) {
        if (!inView(t.xy) || gone(t.id) || marked.has(t.id)) continue;
        unit(t, drawTrain, pids.has(t.id) ? 1.4 : 1);
        if (pids.has(t.id)) name(t.name, sx(t.xy[0]) + 16, sy(t.xy[1]) + 16);
    }
    if (L.has('players')) for (const p of moved(m.players, 'players')) {
        if (!p.online || !inView(p.xy)) continue;
        const x = sx(p.xy[0]);
        const y = sy(p.xy[1]);
        if (v.scale > 0.1) name(p.name, x + 12, y);
        drawPlayer(ctx, p, x, y);
        if (sel === `player-${p.id || p.name}`) ring(x, y, 14, 2.5);
    }
}

export const problemIdsOf = (M) => new Set([...M.machines.filter((m) => m.state === 'unpowered').map((m) => m.id),
    ...M.issues.filter((i) => i.key.startsWith('fuse-')).flatMap((i) => i.machines.map((m) => m.id)), ...M.trains.filter((t) => t.derailed || isStopped(t)).map((t) => t.id)]);

const MapCanvas = forwardRef(function MapCanvas({
                                                    M,
                                                    S,
                                                    filters,
                                                    layers,
                                                    onlyProblems,
                                                    problemIds,
                                                    bg,
                                                    mode,
                                                    ringIds,
                                                    floorIds,
                                                    selId,
                                                    onPick,
                                                    onView, onUserPan,
                                                    onHover,
                                                    areaFor,
                                                    icons,
                                                    areaHidden,
                                                    areaCats,
                                                    nets,
                                                    hiLines,
                                                    flow,
                                                    flowWay,
                                                    edit,
                                                    onResizePin,
                                                    pins = [],
                                                    pinTasks,
                                                    pinRings,
                                                    placing,
                                                    previewFrom,
                                                    onPlace,
                                                    onContext,
                                                    anchor,
                                                    initialView,
                                                    detail,
                                                    areaIcons
                                                }, ref) {
    const canvas = useRef(null);
    const wrap = useRef(null);
    const view = useRef(initialView?.scale ? {
        cx: initialView.cx,
        cy: initialView.cy,
        scale: initialView.scale
    } : {cx: (WORLD.x0 + WORLD.x1) / 2, cy: 0, scale: 0.1});
    const size = useRef({w: 800, h: 600});
    const dirty = useRef(true);
    const props = useRef({});
    props.current = {
        M,
        S,
        filters,
        layers,
        onlyProblems,
        problemIds,
        bg,
        mode,
        ringIds,
        floorIds,
        selId,
        pins,
        pinTasks,
        pinRings,
        placing,
        previewFrom,
        anchor,
        icons,
        areaHidden,
        areaCats,
        nets,
        hiLines,
        flow,
        flowWay,
        edit,
        detail,
        areaIcons
    };
    const fitted = useRef(!!initialView?.scale);
    const zoomedAt = useRef(0); // last wheel or button zoom step (see frame)

    const fitScale = () => Math.min(size.current.w / WW, size.current.h / WH);
    const clampView = () => {
        const v = view.current;
        const lo = fitScale() * 0.9;
        v.scale = Math.max(lo, Math.min(MAX_SCALE, v.scale));
    };
    // left, right, bottom: px of the map covered by the detail card or the zoom buttons; the points are fitted beside them.
    const flyTo = (pts, padM = 40, {left = 0, right = 0, bottom = 0} = {}) => {
        if (!pts.length) return;
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        // Fit the targets' box plus padding, but never tighter than 150 x 100 m, so a single target keeps its belts and neighbours around it.
        const scale = Math.min(scaleFor(pts, padM, size.current, {left, right, bottom}), MAX_SCALE);
        view.current = {
            cx: (Math.max(...xs) + Math.min(...xs)) / 2 - (left - right) / 2 / scale,
            cy: (Math.max(...ys) + Math.min(...ys)) / 2 + bottom / 2 / scale,
            scale
        };
        fitted.current = true;
        clampView();
        dirty.current = true;
    };
    const whole = () => {
        fitted.current = true;
        view.current = {cx: (WORLD.x0 + WORLD.x1) / 2, cy: 0, scale: fitScale()};
        dirty.current = true;
    };
    const zoom = (f, at) => {
        const v = view.current;
        const {w, h} = size.current;
        const ax = at ? at[0] : w / 2;
        const ay = at ? at[1] : h / 2;
        const wx = (ax - w / 2) / v.scale + v.cx;
        const wy = (ay - h / 2) / v.scale + v.cy;
        v.scale = Math.max(fitScale() * 0.9, Math.min(MAX_SCALE, v.scale * f));
        zoomedAt.current = performance.now();
        v.cx = wx - (ax - w / 2) / v.scale;
        v.cy = wy - (ay - h / 2) / v.scale;
        dirty.current = true;
    };
    const zoomTo = (xy, scale) => {
        view.current = {cx: xy[0], cy: xy[1], scale};
        fitted.current = true;
        clampView();
        dirty.current = true;
    };
        /* Moves the view to a point at the current zoom (follow mode). */
    const centerOn = (xy) => {
        view.current = {...view.current, cx: xy[0], cy: xy[1]};
        fitted.current = true;
        clampView();
        dirty.current = true;
    };
    useImperativeHandle(ref, () => ({flyTo, centerOn, zoomTo, zoom: (f) => zoom(f), whole, view: () => view.current}));
    // What the last frame drew, on the wrapper element (browser tests read it).
    const report = (plan) => {
        const d = wrap.current?.dataset;
        if (!d || !plan) return;
        d.band = plan.band;
        d.icons = plan.icons.length;
        d.badges = plan.badges.length;
        d.marks = plan.marks.length;
        d.flow = props.current.flow ? (props.current.flowWay ? 'way' : 'on') : 'off';
    };

    const cachedPlan = useRef(null);
    const getPlan = (scale) => {
        const c = cachedPlan.current;
        if (c && c.scale === scale) return c.plan;
        const plan = planFor(props.current, scale);
        cachedPlan.current = {scale, plan};
        return plan;
    };
    const scene = (ctx, v, w, h, part, quality, viewSize) => drawScene(ctx, v, w, h, props.current, part, part === 'bg' ? null : getPlan(v.scale), quality, viewSize);

    /* Grid labels stick to the window edge while their cell is partly out of view, so they are drawn per frame. */
    const gridLabels = (ctx, v, w, h) => {
        if (!props.current.layers.has('grid')) return;
        const sx = (x) => (x - v.cx) * v.scale + w / 2;
        const sy = (y) => (y - v.cy) * v.scale + h / 2;
        ctx.fillStyle = C.text3;
        ctx.font = '11px Roboto, sans-serif';
        ctx.textBaseline = 'top';
        for (let i = 0; i < 8; i++) {
            const x0 = sx(WORLD.x0 + (WW * i) / 8);
            const x1 = sx(WORLD.x0 + (WW * (i + 1)) / 8);
            const y0 = sy(WORLD.y0 + (WH * i) / 8);
            const y1 = sy(WORLD.y0 + (WH * (i + 1)) / 8);
            const lx = Math.max(sx(WORLD.x0) + 6, 6);
            // Kept clear of the row number: in the top-left corner the column letter would otherwise sit on it.
            const tx = Math.max(x0 + 6, lx + 14);
            const ty = Math.max(sy(WORLD.y0) + 6, 6);
            if (x1 - tx > 18 && tx < w) ctx.fillText(COLS[i], tx, ty);
            const ly = Math.max(y0 + 6, 6);
            if (y1 - ly > 18 && ly < h) ctx.fillText(String(i + 1), lx, ly);
        }
    };

    /* Two pictures a margin larger than the window are kept: the ground (world image) and the scene (ground plus everything
       on it). Dragging only shifts the scene. While the wheel turns, the ground is scaled and the rest is drawn live at the
       real scale; nothing is rebuilt until the wheel rests (ZOOM_IDLE ms). New data, layers or a new selection redraw the
       scene on the ground as it is. When the view leaves the margin or a zoom ends, the two are rebuilt in two frames. */
    const ground = useRef(null); // { cv, scale, cx, cy, W, H, w, h, dpr, bitmap, mode }
    const cache = useRef(null); // the same for the scene
    const stale = useRef(true);
    const liveNow = useRef(null); // what the last frame of a zoom was drawn for
    const cleared = (old, W, H, dpr) => {
        const cv = old?.cv || document.createElement('canvas');
        if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
            cv.width = Math.round(W * dpr);
            cv.height = Math.round(H * dpr);
        }
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return [cv, ctx];
    };
    const drawGround = (v, w, h, dpr) => {
        const W = Math.ceil(w * (1 + 2 * MARGIN));
        const H = Math.ceil(h * (1 + 2 * MARGIN));
        const [cv, ctx] = cleared(ground.current, W, H, dpr);
        const {bg: back, mode: md} = props.current;
        scene(ctx, {cx: v.cx, cy: v.cy, scale: v.scale}, W, H, 'bg');
        ground.current = {cv, scale: v.scale, cx: v.cx, cy: v.cy, W, H, w, h, dpr, bitmap: back?.bitmap, mode: md};
    };
    const drawCache = () => { // on the ground, at the ground's place and scale
        const {cv: under, W, H, dpr, ...g} = ground.current;
        const [cv, ctx] = cleared(cache.current, W, H, dpr);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(under, 0, 0);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        report(scene(ctx, {cx: g.cx, cy: g.cy, scale: g.scale}, W, H, 'overlay', 'high', {w: g.w, h: g.h}));
        cache.current = {...g, W, H, dpr, cv};
        stale.current = false;
    };
    const frame = () => {
        const cv = canvas.current;
        if (!cv) return;
        const dpr = window.devicePixelRatio || 1;
        const {w, h} = size.current;
        const v = view.current;
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
            cv.width = Math.round(w * dpr);
            cv.height = Math.round(h * dpr);
        }
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const {bg: back, mode: md} = props.current;
        const fits = (c) => !!c && c.w === w && c.h === h && c.dpr === dpr;
        // The picture is at this scale and still reaches every window edge.
        const inside = (c) => fits(c) && c.scale === v.scale && Math.abs(v.cx - c.cx) * v.scale <= (c.W - w) / 2 && Math.abs(v.cy - c.cy) * v.scale <= (c.H - h) / 2;
        const put = (c) => {
            const k = v.scale / c.scale;
            ctx.drawImage(c.cv, (c.cx - v.cx) * v.scale + w / 2 - (c.W * k) / 2, (c.cy - v.cy) * v.scale + h / 2 - (c.H * k) / 2, c.W * k, c.H * k);
        };
        // Scaled, it may only stand in for the ground while it still covers the whole window: zooming out quickly shrinks
        // it below that (a boxed map with dark around it).
        const covers = (c) => {
            if (!fits(c)) return false;
            const k = v.scale / c.scale;
            const l = (c.cx - v.cx) * v.scale + w / 2 - (c.W * k) / 2;
            const t = (c.cy - v.cy) * v.scale + h / 2 - (c.H * k) / 2;
            return l <= 0 && t <= 0 && l + c.W * k >= w && t + c.H * k >= h;
        };
        const current = (g) => g?.bitmap === back?.bitmap && g?.mode === md;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'low';
        const zooming = performance.now() - zoomedAt.current < ZOOM_IDLE;
        // Between two steps of the wheel nothing changes: keep the picture and look again next frame.
        const now = [v.cx, v.cy, v.scale, w, h, dpr, props.current, hovered.current?.id];
        const waiting = zooming && liveNow.current?.every((x, i) => x === now[i]);
        liveNow.current = zooming ? now : null;
        if (waiting) {
            dirty.current = true;
            return;
        }
        ctx.fillStyle = md === 'dark' ? 'rgb(12,19,27)' : C.ground;
        ctx.fillRect(0, 0, w, h);
        const groundOk = inside(ground.current) && current(ground.current);
        // Redrawing the whole scene would make a drag stutter: a new snapshot waits for the button to come up.
        const held = stale.current && drag.current?.cx !== undefined && inside(cache.current);
        if (groundOk && !zooming && !held && (stale.current || !inside(cache.current) || cache.current.cx !== ground.current.cx || cache.current.cy !== ground.current.cy)) drawCache();
        if (groundOk && (!stale.current || held) && inside(cache.current)) put(cache.current);
        else {
            if (!zooming) drawGround(v, w, h, dpr);
            if (covers(ground.current) && current(ground.current)) put(ground.current); else scene(ctx, v, w, h, 'bg', 'low');
            report(scene(ctx, v, w, h, 'overlay'));
            dirty.current = true; // the scene follows in the next frame, or once the wheel rests
        }
        drawMovers(ctx, v, w, h, props.current, getPlan(v.scale));
        if (hovered.current && hovered.current.id !== props.current.selId) drawHover(ctx, v, w, h, props.current, hovered.current);
        gridLabels(ctx, v, w, h);
        // An element pinned to a map point (the pin form) follows the view without a React render.
        const a = props.current.anchor;
        if (a?.el && a.xy) {
            const ax = (a.xy[0] - v.cx) * v.scale + w / 2;
            const ay = (a.xy[1] - v.cy) * v.scale + h / 2;
            const ew = a.el.offsetWidth;
            const eh = a.el.offsetHeight;
            const left = ax + 16 + ew > w - 8 ? Math.max(8, ax - 16 - ew) : ax + 16;
            const top = Math.min(Math.max(8, ay - 24), Math.max(8, h - eh - 8));
            a.el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
        }
        onView?.({scale: v.scale, w, h, cx: v.cx, cy: v.cy});
    };

    // frame loop: draw when something changed
    useEffect(() => {
        let id = 0;
        const loop = () => {
            if (dirty.current) {
                dirty.current = false;
                frame();
            }
            id = requestAnimationFrame(loop);
        };
        id = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
        stale.current = true;
        dirty.current = true;
        cachedPlan.current = null;
    }, [M, S, filters, layers, onlyProblems, problemIds, bg, mode, ringIds, floorIds, selId, pins, pinTasks, pinRings, icons, icons?.size, areaHidden, areaCats, nets, hiLines, flow, flowWay, detail, areaIcons, edit?.layer]);
    useEffect(() => {
        dirty.current = true;
    }, [anchor?.el, anchor?.xy?.[0], anchor?.xy?.[1]]);

    // size
    useEffect(() => {
        const el = wrap.current;
        if (!el) return undefined;
        const ro = new ResizeObserver(() => {
            const r = el.getBoundingClientRect();
            size.current = {w: Math.max(1, r.width), h: Math.max(1, r.height)};
            if (!fitted.current) {
                fitted.current = true;
                whole();
            } else clampView();
            dirty.current = true;
        });
        ro.observe(el);
        return () => ro.disconnect();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Something moved: the kept picture stays, only the next frame is drawn again.
    useEffect(() => onMoves(() => {
        dirty.current = true;
    }), []);

    // wheel zoom (not passive, so the page does not scroll)
    useEffect(() => {
        const el = canvas.current;
        if (!el) return undefined;
        const onWheel = (e) => {
            e.preventDefault();
            const r = el.getBoundingClientRect();
            zoom(e.deltaY > 0 ? 1 / 1.15 : 1.15, [e.clientX - r.left, e.clientY - r.top]);
        };
        el.addEventListener('wheel', onWheel, {passive: false});
        return () => el.removeEventListener('wheel', onWheel);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // pointer: drag pans, a click without a drag picks
    const drag = useRef(null);
    const rubber = useRef(null); // the box drawn while picking lines for a network
    const hit = (px, py) => {
        const {M: m, S: s, layers: L, pins: pl} = props.current;
        const v = view.current;
        const {w, h} = size.current;
        const wx = (px - w / 2) / v.scale + v.cx;
        const wy = (py - h / 2) / v.scale + v.cy;
        // pins sit on top: the head (above the point) or the point itself wins over anything under it
        const toX = (X) => (X - v.cx) * v.scale + w / 2;
        const toY = (Y) => (Y - v.cy) * v.scale + h / 2;
        const plan = getPlan(v.scale);
        const gone = (o) => !!plan?.hidden.has(o.id);
        // problem marks are drawn on top, so they win
        let top = null;
        let td = 14 * 14;
        for (const k of plan?.marks || []) {
            const d = (toX(k.xy[0]) - px) ** 2 + (toY(k.xy[1]) - py) ** 2;
            if (d < td) {
                td = d;
                top = k;
            }
        }
        if (top) {
            const p = top.list[0];
            if (top.list.length > 1) return {id: top.id, kind: 'pcluster', xy: top.xy, list: top.list};
            if (!p.unit) return {id: top.id, kind: 'problem', xy: top.xy, problem: p};
            return {...p.unit, kind: p.ref};
        }
        // zoomed out, hidden labels take no clicks
        const quiet = plan?.band === 'overview';
        const away = (p) => quiet && p.shape === 'text' && !textStays(p) && props.current.selId !== p.id && !props.current.pinRings?.has(p.id);
        if (L.has('drawings')) for (const p of pl) if (p.shape && !away(p) && hitShapePin(p, px, py, {
            sx: toX,
            sy: toY
        }, segDist)) return {id: p.id, kind: 'pin', xy: [p.x, p.y]};
        if (L.has('pins')) {
            let pb = null;
            let pd = 144;

            for (const p of pl) {
                if (p.shape || (p.box && props.current.areaHidden?.has(p.id))) continue;
                if (p.box) {
                    const on = props.current.selId === p.id || !!props.current.pinRings?.has(p.id);
                    if (hitAreaPin(measure, p, px, py, {sx: toX, sy: toY, on, quiet, tasks: props.current.pinTasks}) && 100 < pd) {
                        pb = p;
                    }
                    continue;
                }
                const x = (p.x - v.cx) * v.scale + w / 2;
                const y = (p.y - v.cy) * v.scale + h / 2;
                const d = Math.min((x - px) ** 2 + (y - PIN_HEAD - py) ** 2, (x - px) ** 2 + (y - py) ** 2 * 4);
                if (d < pd) {
                    pd = d;
                    pb = p;
                }
            }
            if (pb) return {id: pb.id, kind: 'pin', xy: [pb.x, pb.y]};
        }
        const inBox = (xy, r) => Math.abs(toX(xy[0]) - px) <= r && Math.abs(toY(xy[1]) - py) <= r;
        for (const i of [...(plan?.icons || [])].reverse()) if (inBox(i.xy, ICON_PX / 2 + 2)) return {
            ...i.area, id: `area-${i.area.id}`, areaId: i.area.id, kind: 'area', ...(props.current.flow ? {held: i.count} : {problems: i.count})
        };
        for (const b of plan?.badges || []) if (inBox(b.xy, 13)) return {id: b.id, kind: 'cluster', xy: b.xy, group: b.kind, n: b.n, items: b.items};
        let best = null;
        let extra = null;
        let bd = Infinity;
        const consider = (xy, r, o, more) => { // more: what the picked one gets on top; copied at the end, not for every candidate
            const dx = (xy[0] - wx) * v.scale;
            const dy = (xy[1] - wy) * v.scale;
            const d = dx * dx + dy * dy;
            if (d <= r * r && d < bd) {
                bd = d;
                best = o;
                extra = more;
            }
        };
        const flt = mergeFilters(props.current.filters);
        if (L.has('vehicles')) for (const v of moved(m.vehicles, 'vehicles')) if (!gone(v)) consider(v.xy, 10, v, {kind: 'vehicle'});
        if (L.has('trains')) for (const t of moved(m.trains, 'trains')) if (!gone(t)) consider(t.xy, 12, t, {kind: 'train'});
        if (L.has('players')) for (const p of moved(m.players, 'players')) if (p.online) consider(p.xy, 12, p, {id: `player-${p.id || p.name}`, kind: 'player'});
        const F = props.current.flow;
        for (const u of flowUnits(props.current, plan)) consider(u.xy, 9, u.o);
        if (L.has('machines') && !F) for (const x of m.machines) if (unitShown(x, flt.machines) && !gone(x)) consider(x.xy, 9, x, KIND.machine);
        if (L.has('extractors') && !F) for (const x of m.extractors) if (unitShown(x, flt.extractors) && !gone(x)) consider(x.xy, 9, x, KIND.extractor);
        if (L.has('generators') && !F) m.generators.forEach((g, i) => {
            if (unitShown(g, flt.generators) && !gone(g)) consider(g.xy, 9, g, {id: `gen-${i}`, kind: 'generator'});
        });
        if (L.has('storage')) for (const x of m.storage) if (!gone(x)) consider(x.xy, 7, x, KIND.storage);
        if (L.has('stations')) for (const x of m.stations) consider(x.xy, 9, x, {id: `st-${x.name}`, kind: 'station'});
        if (L.has('hypertubes')) for (const e of s.entrances) consider(e.xy, 8, e);
        if (L.has('poles')) for (const sw of m.switches || []) consider(sw.xy, 10, sw, {kind: 'switch'});
        const polesNear = plan ? fineLines(props.current, plan, 'cables') : v.scale > POLE_MIN_SCALE;
        if (L.has('poles')) for (const e of s.poles) if (polesNear || e.form === 'tower') consider(e.xy, e.form === 'tower' ? 9 : 6, e);
        if (L.has('nodes')) for (const n of s.nodes) if (nodeShown(n, flt)) consider(n.xy, 7, n);
        if (L.has('collect')) for (const c of s.collect) if (collectShown(c, flt.collect)) consider(c.xy, 8, c);
        if (best && extra) best = {...best, ...extra};
        // lines: the nearest one within 6 px of the click
        if (!best) {
            const tol = 6 / v.scale;
            let ld = Infinity;
            for (const layer of ['pipes', 'hypertubes', 'belts', 'rails', 'cables']) {
                const own = F && layer === 'belts' && props.current.edit?.layer !== 'belts'; // the layer draws every belt itself
                if (!L.has(layer) && !own) continue;
                // lines left out at this zoom are not clickable; high-voltage lines stay
                const drawn = own ? (plan?.band === 'overview' ? [] : F.belts) : layer === 'rails' || layer === 'hypertubes' || fineLines(props.current, plan, layer) ? s[layer] : layer === 'cables' ? s.cablesHigh : [];
                for (const l of drawn) {
                    const b = l.box;
                    if (wx < b[0] - tol || wx > b[2] + tol || wy < b[1] - tol || wy > b[3] + tol) continue;
                    const p = l.p;
                    for (let i = 0; i + 3 < p.length; i += 2) {
                        const d = segDist(wx, wy, p[i], p[i + 1], p[i + 2], p[i + 3]);
                        if (d <= tol && d < ld) {
                            ld = d;
                            best = l;
                        }
                    }
                }
            }
            if (best) best = {...best, at: [wx, wy]};
        }
        if (!best && plan?.band === 'overview') return null; // no names or boxes there, only icons
        if (!best && L.has('areas')) { // the name beside a factory is clickable too
            measure.font = '500 12px Roboto, sans-serif';
            for (const a of m.areas) {
                if (props.current.areaHidden?.has(`a:${a.id}`)) continue;
                if (plan?.band === 'area' && (a.machines || 0) < LARGE_AREA && a.role !== 'power') continue; // no name drawn
                const lx = (a.box[2] - v.cx) * v.scale + w / 2 + 8;
                const ly = ((a.box[1] + a.box[3]) / 2 - v.cy) * v.scale + h / 2;
                if (px >= lx && px <= lx + measure.measureText(a.name).width + 14 && Math.abs(py - ly) <= 10) {
                    best = {...a, id: `area-${a.id}`, areaId: a.id, kind: 'area'};
                    break;
                }
            }
        }
        if (!best && (L.has('areas') || L.has('areaboxes'))) for (const a of m.areas) {
            if (props.current.areaHidden?.has(`a:${a.id}`)) continue;
            if (wx >= a.box[0] - 6 / v.scale && wx <= a.box[2] + 6 / v.scale && wy >= a.box[1] - 6 / v.scale && wy <= a.box[3] + 6 / v.scale) {
                best = {...a, id: `area-${a.id}`, areaId: a.id, kind: 'area'};
                break;
            }
        }
        return best;
    };
    // What is under the mouse, by name and visual highlight: icons, badges and names left out for room. Written to the DOM/canvas, no React state.
    const tip = useRef(null);
    const pointer = useRef(null);
    const hovered = useRef(null);
    const drawHover = (ctx, v, w, h, P, hov) => {
        const sx = (x) => (x - v.cx) * v.scale + w / 2;
        const sy = (y) => (y - v.cy) * v.scale + h / 2;
        const ring = (x, y, r) => {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 6.2832);
            ctx.lineWidth = 1.8;
            ctx.strokeStyle = C.text;
            ctx.stroke();
        };
        ctx.save();
        // The thing under the mouse may have moved since it was found.
        if (hov.kind === 'train' || hov.kind === 'vehicle' || hov.kind === 'player') {
            const list = moved(hov.kind === 'player' ? P.M.players : hov.kind === 'train' ? P.M.trains : P.M.vehicles, `${hov.kind}s`);
            const now = list.find((o) => (hov.kind === 'player' ? `player-${o.id || o.name}` === hov.id : o.id === hov.id));
            if (now) hov = {...hov, xy: now.xy};
        }
        if (hov.kind === 'line' && hov.p) {
            const p = hov.p;
            ctx.beginPath();
            ctx.moveTo(sx(p[0]), sy(p[1]));
            for (let i = 2; i < p.length; i += 2) ctx.lineTo(sx(p[i]), sy(p[i + 1]));
            ctx.lineWidth = 4.5;
            ctx.strokeStyle = C.ground;
            ctx.stroke();
            ctx.lineWidth = 2.2;
            ctx.strokeStyle = C.text;
            ctx.stroke();
        } else if (hov.kind === 'area') {
            const icon = getPlan(v.scale)?.icons?.find((i) => i.area.id === hov.areaId);
            if (icon) {
                ring(sx(icon.xy[0]), sy(icon.xy[1]), ICON_PX / 2 + 6);
            } else if (hov.box) {
                const box = [sx(hov.box[0]) - 4, sy(hov.box[1]) - 4, (hov.box[2] - hov.box[0]) * v.scale + 8, (hov.box[3] - hov.box[1]) * v.scale + 8];
                ctx.fillStyle = 'rgba(245,245,245,0.06)';
                ctx.fillRect(...box);
                ctx.strokeStyle = C.text2;
                ctx.lineWidth = 1.5;
                ctx.strokeRect(...box);
            }
        } else if (hov.kind === 'pin') {
            const p = P.pins?.find((x) => x.id === hov.id);
            if (p?.box && !p.shape) {
                const box = [sx(p.box[0]), sy(p.box[1]), (p.box[2] - p.box[0]) * v.scale, (p.box[3] - p.box[1]) * v.scale];
                ctx.fillStyle = 'rgba(245,245,245,0.06)';
                ctx.fillRect(...box);
                ctx.strokeStyle = C.text2;
                ctx.lineWidth = 1.8;
                ctx.strokeRect(...box);
            } else if (p?.shape) {
                drawShapePin(ctx, {...p, color: C.text}, {sx, sy, on: false, handles: false, quiet: false});
            } else if (hov.xy) {
                ring(sx(hov.xy[0]), sy(hov.xy[1]) - PIN_HEAD, 14);
            }
        } else if (hov.xy) {
            const x = sx(hov.xy[0]);
            const y = sy(hov.xy[1]);
            if (hov.kind === 'cluster' || hov.kind === 'pcluster') ring(x, y, 17);
            else if (hov.kind === 'problem' || hov.kind === 'player') ring(x, y, 13);
            else if (hov.kind === 'pole') ring(x, y, hov.form === 'tower' ? 9 : 7);
            else if (hov.kind === 'node') ring(x, y, (PURITY_R[hov.purity] || 4) + 5);
            else if (hov.kind === 'collect') ring(x, y, 11);
            else {
                const isProb = hov.state === 'unpowered' || hov.derailed || (hov.kind === 'train' && isStopped(hov));
                ring(x, y, isProb ? 14 : 10);
            }
        }
        ctx.restore();
    };
    const hover = (px, py) => {
        const queued = pointer.current;
        pointer.current = [px, py];
        if (queued) return;
        requestAnimationFrame(() => {
            const at = pointer.current;
            pointer.current = null;
            const el = tip.current;
            if (!at || !el || !props.current.detail || drag.current) return;
            const disabled = props.current.placing || props.current.edit;
            const h = disabled ? null : hit(at[0], at[1]);
            if ((hovered.current?.id || null) !== (h?.id || null)) {
                hovered.current = h;
                dirty.current = true;
            }
            if (canvas.current) canvas.current.style.cursor = h ? 'pointer' : '';
            const text = describe(h);
            el.style.display = text ? 'block' : 'none';
            if (!text) return;
            el.textContent = text;
            el.style.left = `${Math.max(4, Math.min(size.current.w - el.offsetWidth - 4, at[0] + 14))}px`;
            el.style.top = `${Math.min(size.current.h - el.offsetHeight - 4, at[1] + 16)}px`;
        });
    };
    const hideTip = () => {
        pointer.current = null;
        if (tip.current) tip.current.style.display = 'none';
        if (canvas.current) canvas.current.style.cursor = '';
        if (hovered.current) {
            hovered.current = null;
            dirty.current = true;
        }
    };
    const toWorld = (e) => {
        const r = canvas.current.getBoundingClientRect();
        const v = view.current;
        const {w, h} = size.current;
        return [((e.clientX - r.left - w / 2) / v.scale) + v.cx, ((e.clientY - r.top - h / 2) / v.scale) + v.cy];
    };
    // A selected rectangle, ellipse, line or arrow has handles: dragging one resizes it.
    const handleAt = (e) => {
        const P = props.current;
        const p = P.selId && P.layers.has('drawings') ? P.pins.find((x) => x.id === P.selId && x.shape) : null;
        if (!p) return null;
        const r = canvas.current.getBoundingClientRect();
        const v = view.current;
        const {w, h} = size.current;
        const hs = handlesOf(p, (X) => (X - v.cx) * v.scale + w / 2, (Y) => (Y - v.cy) * v.scale + h / 2);
        const i = hs.findIndex(([hx, hy]) => Math.hypot(hx - (e.clientX - r.left), hy - (e.clientY - r.top)) <= 9);
        return i < 0 ? null : {p, i};
    };
    const onDown = (e) => {
        if (e.button !== 0) return;
        const ed = props.current.edit;
        if (ed && !props.current.placing && e.button === 0 && !e.altKey) { // network editing: a drag draws a box (Shift removes)
            canvas.current.setPointerCapture?.(e.pointerId);
            const r = canvas.current.getBoundingClientRect();
            drag.current = {box: true, x0: e.clientX - r.left, y0: e.clientY - r.top, remove: e.shiftKey, moved: false};
            return;
        }
        if (e.button === 1) e.preventDefault();
        const hd = !props.current.placing && handleAt(e);
        if (hd) {
            canvas.current.setPointerCapture?.(e.pointerId);
            drag.current = {resize: hd, moved: true};
            return;
        }
        canvas.current.setPointerCapture?.(e.pointerId);
        drag.current = {x: e.clientX, y: e.clientY, cx: view.current.cx, cy: view.current.cy, moved: false};
    };
    const onMove = (e) => {
        const r = canvas.current.getBoundingClientRect();
        const v = view.current;
        const {w, h} = size.current;
        onHover?.(((e.clientX - r.left - w / 2) / v.scale) + v.cx, ((e.clientY - r.top - h / 2) / v.scale) + v.cy);
        const d = drag.current;
        const pf = props.current.previewFrom;
        if (pf && rubber.current) { // live box from the first click to the pointer (written to the DOM, no render)
            const x0 = (pf[0] - v.cx) * v.scale + w / 2;
            const y0 = (pf[1] - v.cy) * v.scale + h / 2;
            const x = e.clientX - r.left;
            const y = e.clientY - r.top;
            const s = rubber.current.style;
            s.display = 'block';
            s.left = `${Math.min(x, x0)}px`;
            s.top = `${Math.min(y, y0)}px`;
            s.width = `${Math.abs(x - x0)}px`;
            s.height = `${Math.abs(y - y0)}px`;
            s.borderColor = C.text;
        }
        if (!d) {
            hover(e.clientX - r.left, e.clientY - r.top);
            return;
        }
        if (tip.current) tip.current.style.display = 'none';
        if (d.box) {
            const r = canvas.current.getBoundingClientRect();
            const x = e.clientX - r.left;
            const y = e.clientY - r.top;
            if (Math.abs(x - d.x0) + Math.abs(y - d.y0) > 4) d.moved = true;
            if (d.moved && rubber.current) {
                const s = rubber.current.style;
                s.display = 'block';
                s.left = `${Math.min(x, d.x0)}px`;
                s.top = `${Math.min(y, d.y0)}px`;
                s.width = `${Math.abs(x - d.x0)}px`;
                s.height = `${Math.abs(y - d.y0)}px`;
                s.borderColor = d.remove ? C.text3 : C.text;
            }
            return;
        }
        if (d.resize) {
            const [wx, wy] = toWorld(e);
            onResizePin?.(d.resize.p.id, resizedBox(d.resize.p, d.resize.i, wx, wy));
            return;
        }
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.abs(dx) + Math.abs(dy) > 3) {
            d.moved = true;
            onUserPan?.();
        }
        if (!d.moved) return;
        v.cx = d.cx - dx / v.scale;
        v.cy = d.cy - dy / v.scale;
        dirty.current = true;
    };
    const onUp = (e) => {
        const d = drag.current;
        drag.current = null;
        if (stale.current) dirty.current = true; // what arrived during the drag is drawn now
        if (d?.box) {
            if (rubber.current) rubber.current.style.display = 'none';
            const ed = props.current.edit;
            if (!ed) return;
            const r = canvas.current.getBoundingClientRect();
            const v = view.current;
            const {w, h} = size.current;
            const wx = (px) => ((px - w / 2) / v.scale) + v.cx;
            const wy = (py) => ((py - h / 2) / v.scale) + v.cy;
            if (d.moved) ed.onBox?.([wx(d.x0), wy(d.y0), wx(e.clientX - r.left), wy(e.clientY - r.top)], d.remove);
            else {
                const hit0 = hit(e.clientX - r.left, e.clientY - r.top);
                if (hit0?.kind === 'line' && hit0.layer === ed.layer) ed.onLine?.(hit0);
            }
            return;
        }
        if (!d || d.moved) return;
        if (props.current.placing) {
            const [x, y] = toWorld(e);
            onPlace?.(x, y);
            return;
        }
        const r = canvas.current.getBoundingClientRect();
        onPick?.(hit(e.clientX - r.left, e.clientY - r.top));
    };
    const onKey = (e) => {
        const step = 60 / view.current.scale;
        const v = view.current;
        if (e.key === 'ArrowLeft') v.cx -= step; else if (e.key === 'ArrowRight') v.cx += step; else if (e.key === 'ArrowUp') v.cy -= step; else if (e.key === 'ArrowDown') v.cy += step;
        else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4); else return;
        e.preventDefault();
        dirty.current = true;
    };
    void areaFor;
    useEffect(() => {
        if (!previewFrom && rubber.current) rubber.current.style.display = 'none';
    }, [previewFrom]);
    return (
        <div className="bigmapwrap" ref={wrap}>
            <div ref={rubber} className="rubber" aria-hidden="true"/>
            <div ref={tip} className="maptip" aria-hidden="true"/>
            <canvas ref={canvas} className={`bigmap${placing ? ' placing' : ''}`} tabIndex={0} role="application"
                    aria-label="Factory map. Drag or use the arrow keys to pan, scroll or plus and minus to zoom, click for details. The picked item opens in a card; every problem is also listed on Dashboard and Doctor."
                    onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => {
                drag.current = null;
                if (stale.current) dirty.current = true;
                hideTip();
                onHover?.(null);
            }} onKeyDown={onKey}
                    onContextMenu={(e) => {
                        if (onContext) {
                            const [x, y] = toWorld(e);
                            onContext(x, y);
                        }
                    }}/>
        </div>
    );
});
export default MapCanvas;
