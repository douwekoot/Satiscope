// Pure network logic (no React): which lines are connected, and saved networks resolved against the lines. See networks.jsx.
const JOIN = { cables: 3, belts: 4.5, pipes: 4.5, rails: 2.5, hypertubes: 4.5 }; // metres between two line ends
const THROUGH = 14; // metres from a machine's middle to a line end, for "Through machines"
export const NET_LAYERS = { cables: 'Power', belts: 'Belts', pipes: 'Pipes', rails: 'Rails', hypertubes: 'Hypertubes' };

class Dsu {
  constructor(n) { this.p = Int32Array.from({ length: n }, (_, i) => i); }
  find(i) { while (this.p[i] !== i) { this.p[i] = this.p[this.p[i]]; i = this.p[i]; } return i; }
  union(a, b) { const x = this.find(a); const y = this.find(b); if (x !== y) this.p[x] = y; }
}

// Groups of line ends by grid cell, so neighbours are found without comparing every pair.
function endGrid(lines, cell) {
  const g = new Map();
  lines.forEach((l, i) => {
    const p = l.p; const n = p.length; if (n < 4) return;
    for (const [x, y] of [[p[0], p[1]], [p[n - 2], p[n - 1]]]) {
      const k = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
      (g.get(k) || g.set(k, []).get(k)).push([x, y, i]);
    }
  });
  return g;
}
const near = (g, cell, x, y, r, fn) => {
  const cx = Math.floor(x / cell); const cy = Math.floor(y / cell);
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const e of g.get(`${cx + dx},${cy + dy}`) || []) if (Math.hypot(e[0] - x, e[1] - y) <= r) fn(e[2]);
};

/** Components of one layer: { of: Map lineId -> component index, comps: [[line, ...]] }. machines: [[x, y]] for Through machines, else null. */
export function components(S, layer, machines) {
  const key = `_net_${layer}_${machines ? 'm' : 'd'}`;
  if (S[key]) return S[key];
  const lines = S[layer] || []; const tol = JOIN[layer]; const dsu = new Dsu(lines.length);
  const g = endGrid(lines, tol);
  lines.forEach((l, i) => { const p = l.p; const n = p.length; for (const [x, y] of [[p[0], p[1]], [p[n - 2], p[n - 1]]]) near(g, tol, x, y, tol, (j) => dsu.union(i, j)); });
  if (machines) {
    const g2 = endGrid(lines, THROUGH);
    for (const [mx, my] of machines) { let first = -1; near(g2, THROUGH, mx, my, THROUGH, (j) => { if (first < 0) first = j; else dsu.union(first, j); }); }
  }
  const idx = new Map(); const comps = []; const of = new Map();
  lines.forEach((l, i) => { const r = dsu.find(i); if (!idx.has(r)) { idx.set(r, comps.length); comps.push([]); } comps[idx.get(r)].push(l); of.set(l.id, idx.get(r)); });
  return (S[key] = { of, comps });
}

/** The lines connected to `lineId` in `layer`. */
export function networkOf(S, layer, lineId, machines) {
  const c = components(S, layer, machines); const i = c.of.get(lineId);
  return i == null ? [] : c.comps[i];
}

export const mid = (lines) => {
  let best = lines[0]; for (const l of lines) if (l.len > best.len) best = l;
  const p = best.p; const k = Math.floor(p.length / 4) * 2; return [p[k], p[k + 1]];
};

/** Saved networks resolved against the current lines: [{ ...net, lines, at }], skipping ones whose lines are gone. */
export function resolveNetworks(S, saved, machines) {
  const out = [];
  for (const n of saved) {
    const seed = n.seeds.find((id) => S.lineById?.has(id)); if (!seed) continue;
    const lines = networkOf(S, n.layer, seed, n.through ? machines : null); if (!lines.length) continue;
    out.push({ ...n, lines, at: mid(lines) });
  }
  return out;
}

