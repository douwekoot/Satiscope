// Layout of the Flow diagram (pages/Flow.jsx): items in columns from raw to finished, ribbons as wide as what they
// carry per minute. Pure, no DOM. A node has two faces: the left one is as tall as everything that goes in, the right
// one as tall as what comes out, so the shape itself shows what the machines do to the count (12 screws and 6 plates
// become one Reinforced Iron Plate).
const LABEL = 18; // room above a node for its name
const GAP = 12; // between two nodes
const LANE = 5; // between two ribbons that pass a column
const MIN = 2; // the thinnest ribbon, px
const STARTS = 12; // orders tried before the best one is kept
const OFF = 0.02; // differences under this share of an item are rounding, not a surplus or a shortage

const sumV = (list) => list.reduce((s, x) => s + x.v, 0);
const keyOf = (l) => `${l.from}|${l.to}`;
const over = (a, b) => (a - b > Math.max(0.05, a * OFF) ? a - b : 0);

/* Recipe lines ({name, in: [[item, perMin]], out: [[item, perMin]], sink}, src/resources.js linesOf) to links between
   items. A line with several products splits what it takes in by how much of each it makes. A sink (the generators) is a
   node of its own: what it takes goes to it, what it leaves behind (nuclear waste) comes from it. */
export function linksOf(lines) {
    const by = new Map();
    const add = (from, to, v) => {
        if (!(v > 0)) return;
        const l = by.get(`${from}|${to}`) ?? by.set(`${from}|${to}`, {from, to, v: 0}).get(`${from}|${to}`);
        l.v += v;
    };
    for (const l of lines) {
        const total = l.out.reduce((s, [, n]) => s + n, 0);
        for (const [item, n] of l.in) {
            if (l.sink) add(item, l.name, n);
            else for (const [made, m] of l.out) add(item, made, total ? (n * m) / total : 0);
        }
        if (l.sink) for (const [made, m] of l.out) add(l.name, made, m);
    }
    return [...by.values()];
}

/* Column per node: the longest way from a raw item. A link that would close a loop (Plastic to Rubber and back) is
   marked, and does not count; so is what machines give back of a mined item (water from aluminium), which stays on the
   left. Only the names decide which link it is, so new amounts never move a node to another column. */
function columnsOf(names, links, mined) {
    const out = new Map(names.map((n) => [n, []]));
    const fed = new Set();
    for (const l of [...links].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1))) {
        if (mined.has(l.to)) l.loop = true;
        else {
            out.get(l.from).push(l);
            fed.add(l.to);
        }
    }
    const state = new Map();
    const visit = (n) => {
        state.set(n, 1);
        for (const l of out.get(n)) {
            if (state.get(l.to) === 1) l.loop = true;
            else if (!state.has(l.to)) visit(l.to);
        }
        state.set(n, 2);
    };
    for (const n of [...names].sort((a, b) => fed.has(a) - fed.has(b) || (a < b ? -1 : 1))) if (!state.has(n)) visit(n);
    const col = new Map(names.map((n) => [n, 0]));
    for (let i = 0, moved = true; moved && i < names.length; i++) {
        moved = false;
        for (const l of links) {
            if (!l.loop && col.get(l.to) < col.get(l.from) + 1) {
                col.set(l.to, col.get(l.from) + 1);
                moved = true;
            }
        }
    }
    return col;
}

/**
 * The network without a picture: enough for traceOf and the lists.
 * @param items [{name, made, raw}] per minute, `end: true` for one shown without its surplus; @param lines see linksOf
 * @returns {{nodes, links, nCols}} nodes: {name, col, made, vIn, vUse, vOut, rest (made, and no machine here takes it),
 *   gap (used, and not made here), mined (a raw item: what no machine made)}; links: {from, to, v, loop}
 */
export function graphOf(items, lines) {
    const links = linksOf(lines);
    const info = new Map(items.map((i) => [i.name, i]));
    const names = [...new Set([...links.flatMap((l) => [l.from, l.to]), ...items.filter((i) => i.made > 0).map((i) => i.name)])];
    const byMachines = new Map();
    for (const l of lines) for (const [name, n] of l.out) byMachines.set(name, (byMachines.get(name) ?? 0) + n);
    const mined = (i) => (i?.raw ? over(i.made, byMachines.get(i.name) ?? 0) : 0);
    const col = columnsOf(names, links, new Set(items.filter(mined).map((i) => i.name)));
    const nodes = names.map((name) => {
        const i = info.get(name);
        const made = i?.made ?? 0;
        const vIn = sumV(links.filter((l) => l.to === name)), vUse = sumV(links.filter((l) => l.from === name));
        return {name, col: col.get(name), made, vIn, vUse, vOut: Math.max(made, vUse), rest: i?.end ? 0 : over(made, vUse), gap: over(vUse, made), mined: mined(i)};
    });
    return {nodes, links, nCols: Math.max(1, ...nodes.map((n) => n.col + 1))};
}

/* The order in each column, so that ribbons cross as little as possible. Crossing costs by the thinner of the two, so a
   hair over a broad ribbon is cheap. */
function orderColumns(cols, place, prev) {
    const rank = (c) => c.forEach((n, i) => {
        n.i = i;
    });
    const cross = (ps, qs, side) => {
        let x = 0;
        for (const p of ps) for (const q of qs) if (p[side].i > q[side].i) x += Math.sqrt(Math.min(p.l.v, q.l.v)) + 2;
        return x;
    };
    // Move every node of a column to its best place, with the columns beside it as they are.
    const improve = (c, only) => {
        const memo = new Map();
        c.forEach((n, i) => {
            n.id = i;
        });
        const cost = (a, b) => { // a above b
            const k = a.id * c.length + b.id;
            let x = memo.get(k);
            if (x === undefined) memo.set(k, x = cross(a.in, b.in, 'a') + cross(a.out, b.out, 'b'));
            return x;
        };
        let moved = false;
        for (const n of [...c]) {
            if (only && !only.has(n)) continue;
            const from = c.indexOf(n);
            let to = from, best = -0.01;
            for (const step of [-1, 1]) {
                for (let i = from + step, x = 0; i >= 0 && i < c.length; i += step) {
                    x += step < 0 ? cost(n, c[i]) - cost(c[i], n) : cost(c[i], n) - cost(n, c[i]);
                    if (x < best) {
                        best = x;
                        to = i;
                    }
                }
            }
            if (to === from) continue;
            c.splice(from, 1);
            c.splice(to, 0, n);
            moved = true;
        }
        rank(c);
        return moved;
    };

    // New amounts for a picture already on screen: everything keeps its place, and only what is new looks for one.
    if (prev) {
        const at = cols.map((c, i) => new Map((prev[i] ?? []).map((k, j) => [k, j])));
        const fresh = new Set(cols.flatMap((c, i) => c.filter((n) => !at[i].has(n.key))));
        if (fresh.size * 3 <= cols.flat().length) {
            cols.forEach((c, i) => {
                c.sort((x, y) => (at[i].get(x.key) ?? Infinity) - (at[i].get(y.key) ?? Infinity) || 0);
                rank(c);
            });
            if (fresh.size) for (let k = 0; k < 3; k++) cols.forEach((c) => improve(c, fresh));
            return;
        }
    }

    const mid = (n) => n.y + n.h / 2;
    const mean = (ps, side) => {
        const t = ps.reduce((s, p) => s + p.l.v ** 0.5, 0);
        return t ? ps.reduce((s, p) => s + mid(p[side]) * p.l.v ** 0.5, 0) / t : null;
    };
    // Several starting orders. Each is swept back and forth, then improved until nothing gets better. The numbers come
    // from a fixed seed, so the same factory always gets the same picture.
    let best = null;
    let seed = 7;
    const rnd = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
    cols[0].sort((a, b) => b.v - a.v);
    cols.forEach(place);
    for (let s = 0; s < STARTS; s++) {
        if (s) {
            for (const c of cols) {
                const r = new Map(c.map((n) => [n, rnd()]));
                c.sort((x, y) => r.get(x) - r.get(y));
                place(c);
            }
        }
        for (let i = 0; i < 8; i++) {
            const down = i % 2 === 0;
            for (const c of down ? cols.slice(1) : cols.slice(0, -1).reverse()) {
                const m = new Map(c.map((n) => [n, mean(down ? n.in : n.out, down ? 'a' : 'b') ?? mid(n)]));
                c.sort((x, y) => m.get(x) - m.get(y));
                place(c);
            }
        }
        cols.forEach(rank);
        for (let round = 0; round < 12; round++) if (!cols.map((c) => improve(c)).some(Boolean)) break;
        let x = 0;
        for (const c of cols) for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) x += cross(c[i].in, c[j].in, 'a');
        if (!best || x < best.x) best = {x, cols: cols.map((c) => [...c])};
    }
    cols.forEach((c, i) => c.splice(0, c.length, ...best.cols[i]));
}

/**
 * @param graph graphOf()
 * @param size {w, h, nodeW, labelW, labelH, padL, maxW, minPitch, maxPitch}: labelW is the room the last column's names
 *   need, labelH the room above a node, padL the room left of the first column, maxW the widest a ribbon may get, minPitch and maxPitch the least and most from one
 *   column to the next. A picture that does not fit gets larger than w and h.
 * @param prev the `order` of the picture before this one: what was in it keeps its place
 * @returns {{nodes, links, w, h, top, bottom, k, nCols, pitch, order}} nodes: graphOf's plus {x, y, h, inH, outH, inY,
 *   outY, restH, restY, gapH}; links: {from, to, v, w, loop, d(offset, width) => path}. A loop's path is a line, to be
 *   drawn `w` thick; the others are closed shapes.
 */
export function layoutFlow(graph, {w, h, nodeW = 14, labelW = 130, labelH = LABEL, padL = 0, maxW = 400, minPitch = 0, maxPitch = Infinity}, prev = null) {
    const {nCols} = graph;
    const nodes = graph.nodes.map((n) => ({...n, key: n.name, v: n.vOut, in: [], out: []}));
    const all = graph.links.map((l) => ({...l}));
    const links = all.filter((l) => !l.loop), loops = all.filter((l) => l.loop);
    const byName = new Map(nodes.map((n) => [n.name, n]));

    // Lanes: a ribbon that passes a column gets its own place there, so it never runs under a node.
    const cols = Array.from({length: nCols}, () => []);
    for (const n of nodes) cols[n.col].push(n);
    const parts = [];
    for (const l of links) {
        const a = byName.get(l.from), b = byName.get(l.to);
        l.via = [];
        let last = a;
        for (let c = a.col + 1; c < b.col; c++) {
            const lane = {lane: true, key: `${keyOf(l)}|${c}`, col: c, v: l.v, in: [], out: []};
            cols[c].push(lane);
            l.via.push(lane);
            parts.push({l, a: last, b: lane});
            last = lane;
        }
        parts.push({l, a: last, b});
    }
    for (const p of parts) {
        p.a.out.push(p);
        p.b.in.push(p);
    }
    const back = new Map(nodes.map((n) => [n, {out: loops.filter((l) => l.from === n.name), in: loops.filter((l) => l.to === n.name)}]));

    // One scale for the whole picture: the fullest column decides it. Thin ribbons keep MIN, so the scale is found by halving.
    let H = 0, k = 0, under = 0; // under: room below the columns for the loops
    const wide = (v) => Math.max(MIN, v * k);
    const total = (list) => list.reduce((s, x) => s + wide((x.l ?? x).v), 0);
    const span = (n) => n.top + n.h + n.pad;
    const heights = () => {
        for (const n of cols.flat()) {
            if (n.lane) {
                Object.assign(n, {h: wide(n.v), top: 0, pad: LANE});
                continue;
            }
            n.inH = total(n.in) + total(back.get(n).in);
            n.useH = total(n.out) + total(back.get(n).out);
            n.restH = n.rest ? wide(n.rest) : 0;
            n.outH = Math.max(n.useH + n.restH, n.vOut ? MIN : 0);
            n.gapH = n.gap ? (n.gap / n.vUse) * n.outH : 0;
            Object.assign(n, {h: Math.max(n.inH, n.outH, 3), top: labelH, pad: GAP});
        }
        under = loops.length ? GAP + loops.reduce((s, l) => s + wide(l.v) + LANE, 0) : 0;
        return under + Math.max(...cols.map((c) => c.reduce((s, n) => s + span(n), 0)));
    };
    const fit = (want) => {
        k = 0;
        H = Math.max(want, heights() * 1.15); // room for the names first; a big factory makes the picture taller
        let lo = 0, hi = maxW / Math.max(1e-9, ...all.map((l) => l.v), ...nodes.map((n) => n.rest));
        for (let i = 0; i < 40; i++) {
            k = (lo + hi) / 2;
            if (heights() > H) hi = k;
            else lo = k;
        }
        k = lo;
        heights();
    };
    const place = (c) => {
        const free = H - under - c.reduce((s, n) => s + span(n), 0);
        let y = Math.max(0, free / 2);
        for (const n of c) {
            n.y = y + n.top;
            y += span(n);
        }
    };
    fit(600); // the order is worked out at one size, so a window of another size shows the same picture
    orderColumns(cols, place, prev);

    fit(h);
    cols.forEach(place);
    // Heights: pull each node towards its neighbours without changing the order or leaving the picture.
    const mid = (n) => n.y + n.h / 2;
    const settle = (c) => {
        let y = 0;
        for (const n of c) {
            n.y = Math.max(n.y, y + n.top);
            y = n.y + n.h + n.pad;
        }
        y = H - under;
        for (const n of [...c].reverse()) {
            n.y = Math.min(n.y, y - n.h - n.pad);
            y = n.y - n.top;
        }
        y = 0;
        for (const n of c) {
            n.y = Math.max(n.y, y + n.top);
            y = n.y + n.h + n.pad;
        }
    };
    const pull = (ps, side) => {
        const t = ps.reduce((s, p) => s + p.l.v + 1, 0);
        return t ? ps.reduce((s, p) => s + mid(p[side]) * (p.l.v + 1), 0) / t : null;
    };
    for (let i = 0; i < 60; i++) {
        const a = 0.6 * 0.97 ** i;
        for (const c of i % 2 ? [...cols].reverse() : cols) {
            for (const n of c) {
                const l = pull(n.in, 'a'), r = pull(n.out, 'b');
                const want = l == null ? r : r == null ? l : (l + r) / 2;
                if (want != null) n.y += (want - mid(n)) * a;
            }
            settle(c);
        }
    }
    const every = cols.flat();
    const spare = H - under - Math.max(0, ...every.map((n) => n.y + n.h)) - Math.min(H, ...every.map((n) => n.y - n.top));
    for (const n of every) n.y += spare / 2; // a small factory sits in the middle

    // Across: every column gets the same room; the last one keeps space for its names, the first for a loop that ends there.
    const left = Math.max(padL, ...loops.filter((l) => !byName.get(l.to).col).map((l) => wide(l.v) + 2 * LANE));
    const pitch = nCols > 1 ? Math.min(maxPitch, Math.max(minPitch, (w - left - labelW) / (nCols - 1))) : 0;
    const W = Math.max(w, left + pitch * (nCols - 1) + labelW);
    for (const n of every) n.x = Math.round(left + n.col * pitch);
    for (const n of nodes) {
        n.inY = n.y + (n.h - n.inH) / 2;
        n.outY = n.y + (n.h - n.outH) / 2;
        n.restY = n.outY + n.useH;
    }
    // Ribbons leave and arrive in the order of where they go and come from; loops below them, since they turn down.
    for (const n of nodes) {
        let y = n.outY;
        for (const p of [...n.out].sort((a, b) => mid(a.b) - mid(b.b))) {
            p.y0 = y;
            y += wide(p.l.v);
        }
        for (const l of back.get(n).out) {
            l.y0 = y + wide(l.v) / 2;
            y += wide(l.v);
        }
        y = n.inY;
        for (const p of [...n.in].sort((a, b) => mid(a.a) - mid(b.a))) {
            p.y1 = y;
            y += wide(p.l.v);
        }
        for (const l of back.get(n).in) {
            l.y1 = y + wide(l.v) / 2;
            y += wide(l.v);
        }
    }
    for (const l of links) {
        l.w = wide(l.v);
        const mine = parts.filter((p) => p.l === l);
        const pts = [[mine[0].a.x + nodeW + 1, mine[0].y0],
            ...l.via.map((n) => [n.x + nodeW / 2, n.y]),
            [mine.at(-1).b.x - 1, mine.at(-1).y1]];
        l.d = (from = 0, width = l.w) => ribbon(pts, from, width);
    }
    const bottom = Math.max(0, ...every.map((n) => n.y + n.h));
    let y = bottom + GAP;
    for (const l of [...loops].sort((a, b) => a.v - b.v)) {
        l.w = wide(l.v);
        const path = around(byName.get(l.from).x + nodeW + 1, l.y0, byName.get(l.to).x - 1, l.y1, y + l.w / 2, l.w / 2 + LANE);
        l.d = () => path;
        y += l.w + LANE;
    }
    const top = Math.min(H, ...nodes.map((n) => n.y - n.top));
    return {nodes, links: all, w: W, h: H, top, bottom: loops.length ? y : bottom, k, nCols, pitch, order: cols.map((c) => c.map((n) => n.key))};
}

/* A band `width` px tall that starts `from` px under the top edge of the ribbon. It leaves and arrives level, and runs
   through the lanes in between without flattening out at each of them. */
function ribbon(pts, from, width) {
    const n = (v) => v.toFixed(1);
    const slope = pts.map(([x, y], i) => {
        if (!i || i === pts.length - 1) return 0;
        const a = (y - pts[i - 1][1]) / (x - pts[i - 1][0]), b = (pts[i + 1][1] - y) / (pts[i + 1][0] - x);
        return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    });
    const end = (i) => (i === 0 || i === pts.length - 1 ? 0.5 : 0.36);
    const seg = (i, j, dy) => {
        const [x0, y0] = pts[i], [x1, y1] = pts[j], dx = x1 - x0;
        return `C${n(x0 + dx * end(i))} ${n(y0 + dy + slope[i] * dx * end(i))} ${n(x1 - dx * end(j))} ${n(y1 + dy - slope[j] * dx * end(j))} ${n(x1)} ${n(y1 + dy)}`;
    };
    const last = pts.length - 1;
    const there = pts.slice(1).map((_, i) => seg(i, i + 1, from)).join(' ');
    const back = pts.slice(1).map((_, i) => seg(last - i, last - i - 1, from + width)).join(' ');
    return `M${n(pts[0][0])} ${n(pts[0][1] + from)} ${there} L${n(pts[last][0])} ${n(pts[last][1] + from + width)} ${back} Z`;
}

/* The way back of a loop: out to the right, down below the columns, left, and up into the item from its left side. */
function around(x0, y0, x1, y1, y, r) {
    const n = (v) => v.toFixed(1);
    const a = x0 + r, b = x1 - r;
    return `M${n(x0)} ${n(y0)} Q${n(a)} ${n(y0)} ${n(a)} ${n(y0 + r)} L${n(a)} ${n(y - r)} Q${n(a)} ${n(y)} ${n(a - r)} ${n(y)}`
        + ` L${n(b + r)} ${n(y)} Q${n(b)} ${n(y)} ${n(b)} ${n(y - r)} L${n(b)} ${n(y1 + r)} Q${n(b)} ${n(y1)} ${n(x1)} ${n(y1)}`;
}

/* What belongs to one item, on a graphOf() or a layoutFlow(). up: how much of each ribbon (by "from|to") ends up in it,
   0..1; share: the same per item; start: what it begins with, in items per minute (what is mined, and in one area also
   what comes from elsewhere); down: every ribbon it travels on, true for the machines that take it directly. */
export function traceOf({nodes, links}, name, {local = false} = {}) {
    const node = new Map(nodes.map((n) => [n.name, n]));
    const up = new Map(), down = new Map(), start = [];
    let share = new Map([[name, 1]]);
    if (!node.has(name)) return {up, down, share, start};
    const out = new Map(nodes.map((n) => [n.name, []]));
    for (const l of links) out.get(l.from).push(l);
    const order = [...nodes].sort((a, b) => b.col - a.col);
    // One pass from the finished side is exact. With loops it is repeated until a round adds nothing.
    for (let i = 0, rounds = links.some((l) => l.loop) ? 60 : 1; i < rounds; i++) {
        let change = 0;
        for (const n of order) {
            if (n.name === name || !n.vOut) continue;
            const s = Math.min(1, out.get(n.name).reduce((t, l) => t + l.v * (share.get(l.to) ?? 0), 0) / n.vOut);
            change = Math.max(change, Math.abs(s - (share.get(n.name) ?? 0)));
            if (s) share.set(n.name, s);
        }
        if (change < 1e-4) break;
    }
    const fed = new Set(links.map((l) => l.to));
    for (const n of nodes) {
        const s = share.get(n.name);
        if (!s) continue;
        const from = fed.has(n.name) ? n.mined + (local ? n.gap : 0) : n.name === name ? 0 : n.vOut;
        if (from) start.push({name: n.name, perMin: s * from});
    }
    for (const l of links) if (share.has(l.to)) up.set(keyOf(l), share.get(l.to));
    const walk = (from, near) => {
        for (const l of out.get(from)) {
            if (down.has(keyOf(l))) continue;
            down.set(keyOf(l), near);
            walk(l.to, false);
        }
    };
    walk(name, true);
    return {up, down, share, start: start.sort((a, b) => b.perMin - a.perMin)};
}
