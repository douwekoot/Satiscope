// The map canvas: world image, grid, lines (belts, rails, power lines), markers, rings. Everything is drawn on one
// canvas because a real factory has thousands of belt segments; hit tests are done by hand on click.
// Coordinates are metres (the game sends centimetres), y down, like the map image.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { C } from '../theme.js';
import { PIN_HEAD, drawPins } from './pins.jsx';

export const WORLD = { x0: -3246.98832, x1: 4253.01832, y0: -3750, y1: 3750 };
const WW = WORLD.x1 - WORLD.x0; const WH = WORLD.y1 - WORLD.y0;
export const COLS = 'ABCDEFGH';
export const cellOf = (x, y) => {
  const c = Math.max(0, Math.min(7, Math.floor(((x - WORLD.x0) / WW) * 8)));
  const r = Math.max(0, Math.min(7, Math.floor(((y - WORLD.y0) / WH) * 8)));
  return `${COLS[c]}${r + 1}`;
};
const MIN_STEP = 0.7; // px: line points closer than this to the previous drawn point are skipped (thousands share a pixel zoomed out)
const MAX_SCALE = 6; // px per metre
const MARGIN = 0.4; // the scene cache reaches this share of the window past each edge, so short drags never redraw it
const ZOOM_IDLE = 140; // ms after the last zoom step before the scene is drawn again at the new scale

export const RES = {
  'Iron Ore': '#8d9db1', 'Copper Ore': '#b39182', Limestone: '#cbc2aa', Coal: '#77777d', 'Caterium Ore': '#c8ac5a', 'Raw Quartz': '#c4a0b8',
  Sulfur: '#c9c36c', Bauxite: '#a37466', 'Crude Oil': '#8a7aa0', Uranium: '#86a872', SAM: '#9d8cc8', Water: '#7a9db2',
};
// FRM's node names ("Desc_OreIron_C") to the names above.
const NODE_NAMES = { OreIron: 'Iron Ore', OreCopper: 'Copper Ore', Stone: 'Limestone', Coal: 'Coal', OreGold: 'Caterium Ore', RawQuartz: 'Raw Quartz', Sulfur: 'Sulfur', OreBauxite: 'Bauxite', OreUranium: 'Uranium', SAM: 'SAM', LiquidOil: 'Crude Oil', Water: 'Water' };
export const nodeName = (t) => {
  if (RES[t]) return t;
  const k = String(t || '').replace(/^Desc_/, '').replace(/_C$/, '');
  if (NODE_NAMES[k]) return NODE_NAMES[k];
  const low = String(t || '').toLowerCase();
  const hit = Object.keys(RES).find((n) => low.includes(n.toLowerCase().replace(' ore', '').replace('raw ', '').replace('crude ', '')));
  return hit || t || 'Resource';
};
const PURITY_R = { Impure: 2.6, Normal: 3.5, Pure: 4.5 };
const purityOf = (p) => { const s = String(p || ''); return /pure/i.test(s) && !/im/i.test(s) ? 'Pure' : /impure|poor/i.test(s) ? 'Impure' : 'Normal'; };

/** Static layers (cm) into what the canvas draws: metre paths with boxes, and resource nodes. */
export function prepStatic(st) {
  const lines = (list) => (list || []).map((l) => {
    const p = l.path || []; const out = new Float32Array(p.length);
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) {
      const x = p[i] / 100; const y = p[i + 1] / 100; out[i] = x; out[i + 1] = y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return { p: out, box: [x0, y0, x1, y1] };
  });
  const nodes = (st?.resourceNodes || []).map((n, i) => ({ id: `node-${i}`, kind: 'node', type: nodeName(n.type), purity: purityOf(n.purity), xy: [n.x / 100, n.y / 100], used: !!n.exploited }));
  return { belts: lines(st?.belts), rails: lines(st?.rails), cables: lines(st?.powerLines), nodes };
}

/* The whole scene (world image, grid lines, lines, markers, area labels, pins) for view v on a w x h px surface.
   It is drawn into the cache, not the screen: see frame() below. */
export function drawScene(ctx, v, w, h, P) {
  const { M: m, S: s, layers: L, onlyProblems: only, problemIds: pids, bg: back, mode: md, ringIds: rings, selId: sel, pins: pinList } = P;
  const sx = (x) => (x - v.cx) * v.scale + w / 2; const sy = (y) => (y - v.cy) * v.scale + h / 2;
  const vx0 = v.cx - w / 2 / v.scale - 5; const vx1 = v.cx + w / 2 / v.scale + 5; const vy0 = v.cy - h / 2 / v.scale - 5; const vy1 = v.cy + h / 2 / v.scale + 5;
  const inView = (xy) => xy[0] >= vx0 && xy[0] <= vx1 && xy[1] >= vy0 && xy[1] <= vy1;
  ctx.fillStyle = md === 'dark' ? 'rgb(12,19,27)' : C.ground; ctx.fillRect(0, 0, w, h);
  if (back?.bitmap) {
    // Only the visible part of the image is copied (scaling the whole 5000 px image to tens of thousands of px was slow).
    const bmp = back.bitmap; const kx = bmp.width / WW; const ky = bmp.height / WH;
    const x0 = Math.max(WORLD.x0, vx0); const x1 = Math.min(WORLD.x1, vx1); const y0 = Math.max(WORLD.y0, vy0); const y1 = Math.min(WORLD.y1, vy1);
    if (x1 > x0 && y1 > y0) {
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, (x0 - WORLD.x0) * kx, (y0 - WORLD.y0) * ky, (x1 - x0) * kx, (y1 - y0) * ky, sx(x0), sy(y0), (x1 - x0) * v.scale, (y1 - y0) * v.scale);
    }
  }
  // With problems around, healthy markers fade (less than with Problems only) and problem markers grow and get a label.
  const anyProblem = pids.size > 0;
  const dim = (id) => (pids.has(id) ? 1 : only ? 0.22 : anyProblem ? 0.45 : 1);
  const big = (x, y, k) => { ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-x, -y); };
  const labels = []; const taken = []; // problem labels, drawn after the markers; overlapping ones are left out
  const label = (text, x, y) => {
    if (labels.length >= 80) return;
    ctx.font = '500 11px Roboto, sans-serif'; const wd = ctx.measureText(text).width;
    const b = [x - 2, y - 8, x + wd + 2, y + 8];
    if (taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) return;
    taken.push(b); labels.push([text, x, y]);
  };
  // grid
  if (L.has('grid')) {
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(245,245,245,.1)'; ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const x = Math.round(sx(WORLD.x0 + (WW * i) / 8)) + 0.5; const y = Math.round(sy(WORLD.y0 + (WH * i) / 8)) + 0.5;
      ctx.moveTo(x, sy(WORLD.y0)); ctx.lineTo(x, sy(WORLD.y1)); ctx.moveTo(sx(WORLD.x0), y); ctx.lineTo(sx(WORLD.x1), y);
    }
    ctx.stroke();
  }
  // resource nodes
  if (L.has('nodes')) {
    ctx.globalAlpha = only ? 0.25 : 0.95;
    for (const n of s.nodes) {
      if (!inView(n.xy)) continue;
      const r = PURITY_R[n.purity];
      ctx.beginPath(); ctx.arc(sx(n.xy[0]), sy(n.xy[1]), r, 0, 6.2832); ctx.fillStyle = RES[n.type] || C.text3; ctx.fill();
      ctx.lineWidth = 0.8; ctx.strokeStyle = C.ground; ctx.stroke();
      if (n.used) { ctx.beginPath(); ctx.arc(sx(n.xy[0]), sy(n.xy[1]), 1.1, 0, 6.2832); ctx.fillStyle = C.ground; ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }
  // lines: one path per layer, points closer than MIN_STEP px to the last drawn one are skipped
  const lineLayer = (list, alpha, width, color, dash, casing) => {
    const path = new Path2D(); let any = false;
    for (const l of list) {
      const [x0, y0, x1, y1] = l.box;
      if (x1 < vx0 || x0 > vx1 || y1 < vy0 || y0 > vy1) continue;
      const p = l.p; const n = p.length; let lx = sx(p[0]); let ly = sy(p[1]); path.moveTo(lx, ly); any = true;
      for (let i = 2; i < n; i += 2) {
        const x = sx(p[i]); const y = sy(p[i + 1]);
        if (i < n - 2 && Math.abs(x - lx) + Math.abs(y - ly) < MIN_STEP) continue;
        path.lineTo(x, y); lx = x; ly = y;
      }
    }
    if (!any) return;
    ctx.globalAlpha = only ? 0.25 : alpha; ctx.setLineDash(dash || []);
    if (casing && md !== 'dark') { ctx.lineWidth = width + 2; ctx.strokeStyle = C.ground; ctx.globalAlpha = (only ? 0.25 : alpha) * 0.7; ctx.stroke(path); ctx.globalAlpha = only ? 0.25 : alpha; }
    ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke(path); ctx.setLineDash([]); ctx.globalAlpha = 1;
  };
  if (L.has('cables')) lineLayer(s.cables, 1, 1, C.text3, [2, 3], true);
  if (L.has('rails')) lineLayer(s.rails, 0.9, 2, C.text3, [7, 3], true);
  if (L.has('belts')) lineLayer(s.belts, 0.7, 1.4, C.text2, null, true);
  // markers
  const ring = (x, y, r, col, w = 1.5) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.lineWidth = w; ctx.strokeStyle = col; ctx.stroke(); };
  // The current selection: a heavier orange ring, outside any highlight ring.
  const selRing = (x, y, r) => ring(x, y, r, C.orange, 2.5);
  if (L.has('stations')) {
    for (const st of m.stations) {
      if (!inView(st.xy)) continue; const x = sx(st.xy[0]); const y = sy(st.xy[1]);
      ctx.globalAlpha = only ? 0.25 : 1; ctx.fillStyle = C.surface; ctx.strokeStyle = C.text2; ctx.lineWidth = 1.2; ctx.fillRect(x - 4.5, y - 4.5, 9, 9); ctx.strokeRect(x - 4.5, y - 4.5, 9, 9);
      if (v.scale > 0.05 && L.has('areas')) { ctx.fillStyle = C.text2; ctx.font = '11px Roboto, sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText(st.name, x + 8, y); }
      ctx.globalAlpha = 1; if (sel === `st-${st.name}`) selRing(x, y, 10);
    }
  }
  if (L.has('storage')) {
    for (const st of m.storage) {
      if (!inView(st.xy)) continue; ctx.globalAlpha = dim(st.id) * (only ? 1 : 1); ctx.fillStyle = st.full ? C.text3 : C.line;
      ctx.fillRect(sx(st.xy[0]) - 2.5, sy(st.xy[1]) - 2.5, 5, 5); ctx.globalAlpha = 1;
      if (sel === st.id) selRing(sx(st.xy[0]), sy(st.xy[1]), 8);
    }
  }
  if (L.has('generators')) {
    m.generators.forEach((g, i) => {
      if (!inView(g.xy)) return; const x = sx(g.xy[0]); const y = sy(g.xy[1]); ctx.globalAlpha = dim(`gen-${i}`);
      ctx.lineWidth = 1.2; ctx.strokeStyle = C.text2;
      if (g.state === 'producing') { ctx.fillStyle = C.text2; ctx.fillRect(x - 4, y - 4, 8, 8); } else { ctx.fillStyle = C.ground; ctx.fillRect(x - 4, y - 4, 8, 8); ctx.setLineDash([2, 2]); ctx.strokeRect(x - 4, y - 4, 8, 8); ctx.setLineDash([]); }
      ctx.globalAlpha = 1; if (sel === `gen-${i}`) selRing(x, y, 10);
    });
  }
  if (L.has('machines')) {
    for (const mc of m.machines) {
      if (!inView(mc.xy)) continue; const x = sx(mc.xy[0]); const y = sy(mc.xy[1]); ctx.globalAlpha = dim(mc.id);
      ctx.save(); if (pids.has(mc.id)) { big(x, y, 1.5); if (v.scale > 0.12) label(mc.name, x + 12, y + 16); }
      if (mc.state === 'unpowered') {
        ctx.fillStyle = C.red; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y + 4.5); ctx.lineTo(x - 6, y + 4.5); ctx.closePath(); ctx.fill();
        if (v.scale > 0.3) { ctx.fillStyle = C.red; ctx.font = '700 12px Roboto, sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.fillText('†', x + 7, y - 2); }
      } else if (mc.state === 'blocked') {
        ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.2832); ctx.fillStyle = C.ground; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = C.text2; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, 1.4, 0, 6.2832); ctx.fillStyle = C.text2; ctx.fill();
      } else if (mc.state === 'idle') {
        ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.2832); ctx.fillStyle = C.ground; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = C.text3; ctx.setLineDash([2, 2]); ctx.stroke(); ctx.setLineDash([]);
      } else {
        ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.2832); ctx.fillStyle = C.text2; ctx.fill(); ctx.lineWidth = 0.8; ctx.strokeStyle = C.ground; ctx.stroke();
      }
      ctx.restore(); ctx.globalAlpha = 1;
      if (rings.has(mc.id)) ring(x, y, 10, C.orange);
      if (sel === mc.id) selRing(x, y, 13);
    }
  }
  if (L.has('trains')) {
    for (const t of m.trains) {
      if (!inView(t.xy)) continue; const x = sx(t.xy[0]); const y = sy(t.xy[1]); ctx.globalAlpha = dim(t.id);
      const stopped = !t.derailed && !t.speed && !t.docked;
      ctx.save(); if (pids.has(t.id)) { big(x, y, 1.4); label(t.name, x + 16, y + 16); }
      if (t.derailed) { ctx.fillStyle = C.red; ctx.beginPath(); ctx.arc(x, y, 6.5, 0, 6.2832); ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(x - 3, y - 3); ctx.lineTo(x + 3, y + 3); ctx.moveTo(x + 3, y - 3); ctx.lineTo(x - 3, y + 3); ctx.stroke(); ctx.fillStyle = C.red; ctx.font = '700 13px Roboto, sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.fillText('‡', x + 9, y - 3); }
      else if (t.speed > 0) { ctx.fillStyle = C.text; ctx.beginPath(); ctx.moveTo(x - 6, y - 5); ctx.lineTo(x + 6, y); ctx.lineTo(x - 6, y + 5); ctx.closePath(); ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = C.ground; ctx.stroke(); }
      else if (stopped) {
        ctx.fillStyle = C.surface; ctx.fillRect(x - 6, y - 6, 12, 12); ctx.strokeStyle = C.orange; ctx.lineWidth = 1.5; ctx.beginPath();
        for (let i = -12; i <= 12; i += 4) { ctx.moveTo(x - 6 + Math.max(0, i), y - 6 + Math.max(0, -i)); ctx.lineTo(x - 6 + Math.min(12, 12 + i), y - 6 + Math.min(12, 12 - i)); }
        ctx.stroke(); ctx.strokeRect(x - 6, y - 6, 12, 12); ctx.fillStyle = C.orange; ctx.font = '700 13px Roboto, sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.fillText('§', x + 9, y - 3);
      } else { ctx.fillStyle = C.text3; ctx.fillRect(x - 5, y - 5, 10, 10); ctx.lineWidth = 1; ctx.strokeStyle = C.ground; ctx.strokeRect(x - 5, y - 5, 10, 10); }
      ctx.restore(); ctx.globalAlpha = 1;
      if (rings.has(t.id)) ring(x, y, 13, C.orange);
      if (sel === t.id) selRing(x, y, 16);
    }
  }
  if (labels.length) {
    ctx.font = '500 11px Roboto, sans-serif'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = 3.5;
    for (const [t, x, y] of labels) { ctx.strokeStyle = C.ground; ctx.strokeText(t, x, y); ctx.fillStyle = C.text; ctx.fillText(t, x, y); }
  }
  if (L.has('areas')) {
    ctx.font = '500 12px Roboto, sans-serif'; ctx.textBaseline = 'middle';
    // A label that would overlap one already drawn is left out; bigger areas and the selected one go first.
    const taken = [];
    const order = [...m.areas].sort((p, q) => (sel === `area-${q.id}`) - (sel === `area-${p.id}`) || (q.machines || 0) - (p.machines || 0));
    for (const a of order) {
      if (!(v.scale > 0.04 || a.machines >= 4 || a.role === 'power')) continue;
      const cx = (a.box[0] + a.box[2]) / 2; const cy = (a.box[1] + a.box[3]) / 2; if (cx < vx0 || cx > vx1 || cy < vy0 || cy > vy1) continue;
      const x = sx(a.box[2]) + 10; const y = sy(cy);
      const box = [x - 2, y - 9, x + ctx.measureText(a.name).width + 2, y + 9];
      if (taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      taken.push(box);
      ctx.lineWidth = 3.5; ctx.strokeStyle = C.ground; ctx.lineJoin = 'round'; ctx.strokeText(a.name, x, y); ctx.fillStyle = C.text; ctx.fillText(a.name, x, y);
      if (sel === `area-${a.id}`) { ctx.strokeStyle = C.orange; ctx.lineWidth = 2; ctx.strokeRect(sx(a.box[0]) - 6, sy(a.box[1]) - 6, (a.box[2] - a.box[0]) * v.scale + 12, (a.box[3] - a.box[1]) * v.scale + 12); }
    }
  }
  if (L.has('players')) {
    for (const p of m.players.filter((q) => q.online)) {
      if (!inView(p.xy)) continue; const x = sx(p.xy[0]); const y = sy(p.xy[1]);
      ring(x, y, 7, C.text); ctx.fillStyle = C.text; ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x + 3, y + 3); ctx.lineTo(x - 3, y + 3); ctx.closePath(); ctx.fill();
      if (v.scale > 0.1) { ctx.font = '11px Roboto, sans-serif'; ctx.textBaseline = 'middle'; ctx.fillStyle = C.text2; ctx.fillText(p.name, x + 10, y - 6); }
    }
  }
  if (L.has('pins') && pinList.length) drawPins(ctx, pinList, { sx, sy, inView, scale: v.scale, sel, ring });
}

export const problemIdsOf = (M) => new Set([...M.machines.filter((m) => m.state === 'unpowered').map((m) => m.id),
  ...M.issues.filter((i) => i.key.startsWith('fuse-')).flatMap((i) => i.machines.map((m) => m.id)), ...M.trains.filter((t) => t.derailed || (!t.speed && !t.docked)).map((t) => t.id)]);

const MapCanvas = forwardRef(function MapCanvas({ M, S, layers, onlyProblems, problemIds, bg, mode, ringIds, selId, onPick, onView, onHover, areaFor, pins = [], placing, onPlace, onContext, anchor }, ref) {
  const canvas = useRef(null); const wrap = useRef(null);
  const view = useRef({ cx: (WORLD.x0 + WORLD.x1) / 2, cy: 0, scale: 0.1 });
  const size = useRef({ w: 800, h: 600 });
  const dirty = useRef(true);
  const props = useRef({});
  props.current = { M, S, layers, onlyProblems, problemIds, bg, mode, ringIds, selId, pins, placing, anchor };
  const fitted = useRef(false);
  const zoomedAt = useRef(0); // last wheel or button zoom step (see frame)

  const fitScale = () => Math.min(size.current.w / WW, size.current.h / WH);
  const clampView = () => {
    const v = view.current; const lo = fitScale() * 0.9;
    v.scale = Math.max(lo, Math.min(MAX_SCALE, v.scale));
  };
  const flyTo = (pts, padM = 40) => {
    const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
    // Fit the targets' box plus padding, but never tighter than 150 x 100 m, so a single target keeps its belts and neighbours around it.
    const bw = Math.max(Math.max(...xs) - Math.min(...xs) + 2 * padM, 150); const bh = Math.max(Math.max(...ys) - Math.min(...ys) + 2 * padM, 100);
    view.current = { cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, scale: Math.min(size.current.w / bw, size.current.h / bh, MAX_SCALE) };
    fitted.current = true; clampView(); dirty.current = true;
  };
  const whole = () => { fitted.current = true; view.current = { cx: (WORLD.x0 + WORLD.x1) / 2, cy: 0, scale: fitScale() }; dirty.current = true; };
  const zoom = (f, at) => {
    const v = view.current; const { w, h } = size.current; const ax = at ? at[0] : w / 2; const ay = at ? at[1] : h / 2;
    const wx = (ax - w / 2) / v.scale + v.cx; const wy = (ay - h / 2) / v.scale + v.cy;
    v.scale = Math.max(fitScale() * 0.9, Math.min(MAX_SCALE, v.scale * f)); zoomedAt.current = performance.now();
    v.cx = wx - (ax - w / 2) / v.scale; v.cy = wy - (ay - h / 2) / v.scale; dirty.current = true;
  };
  useImperativeHandle(ref, () => ({ flyTo, zoom: (f) => zoom(f), whole, view: () => view.current }));

  const scene = (ctx, v, w, h) => drawScene(ctx, v, w, h, props.current);

  /* Grid labels stick to the window edge while their cell is partly out of view, so they are drawn per frame. */
  const gridLabels = (ctx, v, w, h) => {
    if (!props.current.layers.has('grid')) return;
    const sx = (x) => (x - v.cx) * v.scale + w / 2; const sy = (y) => (y - v.cy) * v.scale + h / 2;
    ctx.fillStyle = C.text3; ctx.font = '11px Roboto, sans-serif'; ctx.textBaseline = 'top';
    for (let i = 0; i < 8; i++) {
      const x0 = sx(WORLD.x0 + (WW * i) / 8); const x1 = sx(WORLD.x0 + (WW * (i + 1)) / 8); const y0 = sy(WORLD.y0 + (WH * i) / 8); const y1 = sy(WORLD.y0 + (WH * (i + 1)) / 8);
      const tx = Math.max(x0 + 6, 6); const ty = Math.max(sy(WORLD.y0) + 6, 6);
      if (x1 - tx > 18 && tx < w) ctx.fillText(COLS[i], tx, ty);
      const lx = Math.max(sx(WORLD.x0) + 6, 6); const ly = Math.max(y0 + 6, 6);
      if (y1 - ly > 18 && ly < h) ctx.fillText(String(i + 1), lx, ly);
    }
  };

  /* The scene is drawn once into a cache a margin larger than the window. Dragging only shifts that picture; zooming
     scales it until the wheel rests (ZOOM_IDLE ms), then the scene is drawn again, sharp, at the new scale. The cache
     is also redrawn when the data, layers or selection change (stale) or the view leaves the margin. */
  const cache = useRef(null); // { cv, scale, cx, cy, W, H, w, h, dpr }
  const stale = useRef(true);
  const rebuild = (v, w, h, dpr) => {
    const W = Math.ceil(w * (1 + 2 * MARGIN)); const H = Math.ceil(h * (1 + 2 * MARGIN));
    const old = cache.current; const cv = old?.cv || document.createElement('canvas');
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scene(ctx, { cx: v.cx, cy: v.cy, scale: v.scale }, W, H);
    cache.current = { cv, scale: v.scale, cx: v.cx, cy: v.cy, W, H, w, h, dpr };
    stale.current = false;
  };
  const frame = () => {
    const cv = canvas.current; if (!cv) return;
    const dpr = window.devicePixelRatio || 1; const { w, h } = size.current; const v = view.current;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let c = cache.current;
    const same = c && c.scale === v.scale && c.w === w && c.h === h && c.dpr === dpr;
    const inside = same && Math.abs(v.cx - c.cx) * v.scale <= (c.W - w) / 2 && Math.abs(v.cy - c.cy) * v.scale <= (c.H - h) / 2;
    const zooming = c && !same && c.w === w && c.h === h && performance.now() - zoomedAt.current < ZOOM_IDLE;
    if (!c || stale.current || (!inside && !zooming)) { rebuild(v, w, h, dpr); c = cache.current; }
    else if (zooming) dirty.current = true; // look again next frame: redraw sharp once the wheel rests
    ctx.fillStyle = props.current.mode === 'dark' ? 'rgb(12,19,27)' : C.ground; ctx.fillRect(0, 0, w, h);
    const k = v.scale / c.scale;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(c.cv, (c.cx - v.cx) * v.scale + w / 2 - (c.W * k) / 2, (c.cy - v.cy) * v.scale + h / 2 - (c.H * k) / 2, c.W * k, c.H * k);
    gridLabels(ctx, v, w, h);
    // An element pinned to a map point (the pin form) follows the view without a React render.
    const a = props.current.anchor;
    if (a?.el && a.xy) {
      const ax = (a.xy[0] - v.cx) * v.scale + w / 2; const ay = (a.xy[1] - v.cy) * v.scale + h / 2;
      const ew = a.el.offsetWidth; const eh = a.el.offsetHeight;
      const left = ax + 16 + ew > w - 8 ? Math.max(8, ax - 16 - ew) : ax + 16;
      const top = Math.min(Math.max(8, ay - 24), Math.max(8, h - eh - 8));
      a.el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    }
    onView?.({ scale: v.scale, w, h, cx: v.cx, cy: v.cy });
  };

  // frame loop: draw when something changed
  useEffect(() => {
    let id = 0;
    const loop = () => { if (dirty.current) { dirty.current = false; frame(); } id = requestAnimationFrame(loop); };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { stale.current = true; dirty.current = true; }, [M, S, layers, onlyProblems, problemIds, bg, mode, ringIds, selId, pins]);
  useEffect(() => { dirty.current = true; }, [anchor?.el, anchor?.xy?.[0], anchor?.xy?.[1]]);

  // size
  useEffect(() => {
    const el = wrap.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect(); size.current = { w: Math.max(1, r.width), h: Math.max(1, r.height) };
      if (!fitted.current) { fitted.current = true; whole(); } else clampView();
      dirty.current = true;
    });
    ro.observe(el); return () => ro.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // wheel zoom (not passive, so the page does not scroll)
  useEffect(() => {
    const el = canvas.current; if (!el) return undefined;
    const onWheel = (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoom(e.deltaY > 0 ? 1 / 1.15 : 1.15, [e.clientX - r.left, e.clientY - r.top]); };
    el.addEventListener('wheel', onWheel, { passive: false }); return () => el.removeEventListener('wheel', onWheel);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // pointer: drag pans, a click without a drag picks
  const drag = useRef(null);
  const hit = (px, py) => {
    const { M: m, S: s, layers: L, pins: pl } = props.current; const v = view.current; const { w, h } = size.current;
    const wx = (px - w / 2) / v.scale + v.cx; const wy = (py - h / 2) / v.scale + v.cy;
    // pins sit on top: the head (above the point) or the point itself wins over anything under it
    if (L.has('pins')) {
      let pb = null; let pd = 100;
      for (const p of pl) {
        const x = (p.x - v.cx) * v.scale + w / 2; const y = (p.y - v.cy) * v.scale + h / 2;
        const d = Math.min((x - px) ** 2 + (y - PIN_HEAD - py) ** 2, (x - px) ** 2 + (y - py) ** 2 * 4);
        if (d < pd) { pd = d; pb = p; }
      }
      if (pb) return { id: pb.id, kind: 'pin', xy: [pb.x, pb.y] };
    }
    const near = (xy, r) => { const dx = (xy[0] - wx) * v.scale; const dy = (xy[1] - wy) * v.scale; return dx * dx + dy * dy <= r * r; };
    let best = null; let bd = Infinity;
    const consider = (xy, r, o) => { const dx = (xy[0] - wx) * v.scale; const dy = (xy[1] - wy) * v.scale; const d = dx * dx + dy * dy; if (d <= r * r && d < bd) { bd = d; best = o; } };
    if (L.has('trains')) for (const t of m.trains) consider(t.xy, 12, { ...t, kind: 'train' });
    if (L.has('machines')) for (const x of m.machines) consider(x.xy, 9, { ...x, kind: 'machine' });
    if (L.has('generators')) m.generators.forEach((g, i) => consider(g.xy, 9, { ...g, id: `gen-${i}`, kind: 'generator' }));
    if (L.has('storage')) for (const x of m.storage) consider(x.xy, 7, { ...x, kind: 'storage' });
    if (L.has('stations')) for (const x of m.stations) consider(x.xy, 9, { ...x, id: `st-${x.name}`, kind: 'station' });
    if (L.has('nodes')) for (const n of s.nodes) consider(n.xy, 7, n);
    if (!best && L.has('areas')) for (const a of m.areas) { if (wx >= a.box[0] - 6 / v.scale && wx <= a.box[2] + 6 / v.scale && wy >= a.box[1] - 6 / v.scale && wy <= a.box[3] + 6 / v.scale) { best = { ...a, id: `area-${a.id}`, areaId: a.id, kind: 'area' }; break; } }
    void near;
    return best;
  };
  const toWorld = (e) => {
    const r = canvas.current.getBoundingClientRect(); const v = view.current; const { w, h } = size.current;
    return [((e.clientX - r.left - w / 2) / v.scale) + v.cx, ((e.clientY - r.top - h / 2) / v.scale) + v.cy];
  };
  const onDown = (e) => { if (e.button !== 0) return; canvas.current.setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, cx: view.current.cx, cy: view.current.cy, moved: false }; };
  const onMove = (e) => {
    const r = canvas.current.getBoundingClientRect(); const v = view.current; const { w, h } = size.current;
    onHover?.(((e.clientX - r.left - w / 2) / v.scale) + v.cx, ((e.clientY - r.top - h / 2) / v.scale) + v.cy);
    const d = drag.current; if (!d) return; const dx = e.clientX - d.x; const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true; if (!d.moved) return;
    v.cx = d.cx - dx / v.scale; v.cy = d.cy - dy / v.scale; dirty.current = true;
  };
  const onUp = (e) => {
    const d = drag.current; drag.current = null; if (!d || d.moved) return;
    if (props.current.placing) { const [x, y] = toWorld(e); onPlace?.(x, y); return; }
    const r = canvas.current.getBoundingClientRect(); onPick?.(hit(e.clientX - r.left, e.clientY - r.top));
  };
  const onKey = (e) => {
    const step = 60 / view.current.scale; const v = view.current;
    if (e.key === 'ArrowLeft') v.cx -= step; else if (e.key === 'ArrowRight') v.cx += step; else if (e.key === 'ArrowUp') v.cy -= step; else if (e.key === 'ArrowDown') v.cy += step;
    else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4); else return;
    e.preventDefault(); dirty.current = true;
  };
  void areaFor;
  return (
    <div className="bigmapwrap" ref={wrap}>
      <canvas ref={canvas} className={`bigmap${placing ? ' placing' : ''}`} tabIndex={0} role="application" aria-label="Factory map. Drag or use the arrow keys to pan, scroll or plus and minus to zoom, click for details."
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => { drag.current = null; onHover?.(null); }} onKeyDown={onKey}
        onContextMenu={(e) => { if (onContext) { const [x, y] = toWorld(e); onContext(x, y); } }} />
    </div>
  );
});
export default MapCanvas;
