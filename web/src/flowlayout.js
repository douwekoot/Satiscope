// Layout of the Flow diagram (pages/Flow.jsx): items in columns from raw to finished, ribbons as wide as what they
// carry per minute. Pure, no DOM. A node has two faces: the left one is as tall as everything that goes in, the right
// one as tall as what comes out, so the shape itself shows what the machines do to the count (12 screws and 6 plates
// become one Reinforced Iron Plate).
const LABEL = 18; // room above a node for its name
const GAP = 12; // between two nodes
const LANE = 5; // between two ribbons that pass a column
const MIN = 2; // the thinnest ribbon, px
const STARTS = 12; // orders tried before the best one is kept

/* Recipe lines ({name, in: [[item, perMin]], out: [[item, perMin]], sink}) to links between items. A line with several
   products splits what it takes in by how much of each it makes. A sink (the generators) is a node of its own. */
export function linksOf(lines) {
    const by = new Map();
    const add = (from, to, v) => {
        if (!(v > 0)) return;
        const k = `${from}|${to}`;
        by.set(k, {from, to, v: (by.get(k)?.v ?? 0) + v});
    };
    for (const l of lines) {
        const total = l.out.reduce((s, [, n]) => s + n, 0);
        for (const [item, n] of l.in) {
            if (l.sink) add(item, l.name, n);
            else for (const [made, m] of l.out) add(item, made, total ? (n * m) / total : 0);
        }
    }
    return [...by.values()];
}

/* Column per node: the longest way from a raw item. A link that would close a loop is marked and left out. */
function columnsOf(names, links) {
    const out = new Map(names.map((n) => [n, []]));
    for (const l of links) out.get(l.from).push(l);
    const state = new Map();
    const visit = (n) => {
        state.set(n, 1);
        for (const l of out.get(n)) {
            if (state.get(l.to) === 1) l.loop = true;
            else if (!state.has(l.to)) visit(l.to);
        }
        state.set(n, 2);
    };
    for (const n of names) if (!state.has(n)) visit(n);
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
 * @param items [{name, made, used}] per minute; @param lines see linksOf
 * @param size {w, h, nodeW, labelW, labelH, maxW}: labelW is the room the last column's names need, labelH the
 *   room above a node, maxW the widest a ribbon may get
 * @returns {{nodes, links, w, h, k}} nodes: {name, x, y, h, inH, outH, inY, outY, restH, restY, gapH, gapY};
 *   links: {from, to, v, w, d(offset, width) => path}
 */
export function layoutFlow(items, lines, {w, h, nodeW = 14, labelW = 130, labelH = LABEL, maxW = 400}) {
    const raw = linksOf(lines);
    const info = new Map(items.map((i) => [i.name, i]));
    const names = [...new Set([...raw.flatMap((l) => [l.from, l.to]), ...items.filter((i) => i.made > 0).map((i) => i.name)])];
    const col = columnsOf(names, raw);
    const links = raw.filter((l) => !l.loop);
    const nCols = Math.max(1, ...names.map((n) => col.get(n) + 1));
    const nodes = names.map((name) => {
        const i = info.get(name) ?? {made: 0, used: 0};
        const vIn = links.filter((l) => l.to === name).reduce((s, l) => s + l.v, 0);
        const vUse = links.filter((l) => l.from === name).reduce((s, l) => s + l.v, 0);
        return {name, col: col.get(name), made: i.made, used: i.used, end: i.end, vIn, vUse, vOut: Math.max(i.made, vUse), in: [], out: []};
    });
    const byName = new Map(nodes.map((n) => [n.name, n]));

    // Lanes: a ribbon that passes a column gets its own place there, so it never runs under a node.
    const cols = Array.from({length: nCols}, () => []);
    for (const n of nodes) cols[n.col].push(n);
    const parts = [];
    for (const l of links) {
        const a = byName.get(l.from), b = byName.get(l.to);
        l.via = [];
        let prev = a;
        for (let c = a.col + 1; c < b.col; c++) {
            const lane = {lane: true, l, col: c, v: l.v, in: [], out: []};
            cols[c].push(lane);
            l.via.push(lane);
            parts.push({l, a: prev, b: lane});
            prev = lane;
        }
        parts.push({l, a: prev, b});
    }
    for (const p of parts) {
        p.a.out.push(p);
        p.b.in.push(p);
    }

    // One scale for the whole picture: the fullest column decides it. Thin ribbons keep MIN, so the scale is found by halving.
    let H = 0, k = 0;
    const wide = (v) => Math.max(MIN, v * k);
    const span = (n) => n.top + n.h + n.pad;
    const heights = () => {
        for (const n of cols.flat()) {
            if (n.lane) {
                Object.assign(n, {h: wide(n.v), top: 0, pad: LANE});
                continue;
            }
            n.inH = n.in.reduce((s, p) => s + wide(p.l.v), 0);
            n.useH = n.out.reduce((s, p) => s + wide(p.l.v), 0);
            n.restH = !n.end && n.made - n.vUse > 0.05 ? wide(n.made - n.vUse) : 0; // made, and no machine takes it
            n.outH = Math.max(n.useH + n.restH, n.vOut ? MIN : 0);
            n.gapH = n.vUse > n.made ? (1 - n.made / n.vUse) * n.outH : 0; // used, but not made
            Object.assign(n, {h: Math.max(n.inH, n.outH, 3), top: labelH, pad: GAP});
        }
        return Math.max(...cols.map((c) => c.reduce((s, n) => s + span(n), 0)));
    };
    const fit = (want) => {
        k = 0;
        H = Math.max(want, heights() * 1.15); // room for the names first; a big factory makes the picture taller
        let lo = 0, hi = maxW / Math.max(1, ...links.map((l) => l.v));
        for (let i = 0; i < 40; i++) {
            k = (lo + hi) / 2;
            if (heights() > H) hi = k;
            else lo = k;
        }
        k = lo;
        heights();
    };
    fit(600); // the order is worked out at one size, so a window of another size shows the same picture

    // Order within a column: the average place of what a node is joined to, swept back and forth.
    const place = (c) => {
        const free = H - c.reduce((s, n) => s + span(n), 0);
        let y = Math.max(0, free / 2);
        for (const n of c) {
            n.y = y + n.top;
            y += span(n);
        }
    };
    cols[0].sort((a, b) => b.vOut - a.vOut);
    cols.forEach(place);
    const mid = (n) => n.y + n.h / 2;
    const mean = (ps, side) => {
        const t = ps.reduce((s, p) => s + p.l.v ** 0.5, 0);
        return t ? ps.reduce((s, p) => s + mid(p[side]) * p.l.v ** 0.5, 0) / t : null;
    };
    // What crossing ribbons cost between two columns: the thinner one of each pair, so a hair over a broad one is cheap.
    const gaps = cols.slice(0, -1).map((c) => c.flatMap((n) => n.out));
    const rank = () => cols.forEach((c) => c.forEach((n, i) => {
        n.i = i;
    }));
    const cost = (c) => {
        const ps = gaps[c];
        if (!ps) return 0;
        let x = 0;
        for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
            if ((ps[i].a.i - ps[j].a.i) * (ps[i].b.i - ps[j].b.i) < 0) x += Math.sqrt(Math.min(ps[i].l.v, ps[j].l.v)) + 2;
        }
        return x;
    };
    // Several starting orders. Each is swept back and forth, then every node is tried in every place of its column until
    // nothing gets better. The numbers come from a fixed seed, so the same factory always gets the same picture.
    let best = null;
    let seed = 7;
    const rnd = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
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
        rank();
        for (let round = 0, better = true; better && round < 8; round++) {
            better = false;
            cols.forEach((c, ci) => {
                const here = () => cost(ci - 1) + cost(ci);
                let was = here();
                for (const n of [...c]) {
                    const from = n.i;
                    let to = from;
                    for (let i = 0; i < c.length; i++) {
                        c.splice(n.i, 1);
                        c.splice(i, 0, n);
                        c.forEach((q, j) => {
                            q.i = j;
                        });
                        const x = here();
                        if (x < was - 0.01) {
                            was = x;
                            to = i;
                            better = true;
                        }
                    }
                    c.splice(n.i, 1);
                    c.splice(to, 0, n);
                    c.forEach((q, j) => {
                        q.i = j;
                    });
                }
            });
        }
        const x = gaps.reduce((t, _, i) => t + cost(i), 0);
        if (!best || x < best.x) best = {x, cols: cols.map((c) => [...c])};
    }
    cols.forEach((c, i) => c.splice(0, c.length, ...best.cols[i]));

    fit(h);
    cols.forEach(place);
    // Heights: pull each node towards its neighbours without changing the order or leaving the picture.
    const settle = (c) => {
        let y = 0;
        for (const n of c) {
            n.y = Math.max(n.y, y + n.top);
            y = n.y + n.h + n.pad;
        }
        y = H;
        for (const n of [...c].reverse()) {
            n.y = Math.min(n.y, y - n.h);
            y = n.y - n.top - n.pad;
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

    // Across: every column gets the same room; the last one keeps space for its names.
    const pitch = nCols > 1 ? (w - labelW) / (nCols - 1) : 0;
    for (const n of cols.flat()) n.x = Math.round(n.col * pitch);
    for (const n of nodes) {
        n.inY = n.y + (n.h - n.inH) / 2;
        n.outY = n.y + (n.h - n.outH) / 2;
        n.restY = n.outY + n.useH;
        n.gapY = n.outY + n.outH - n.gapH;
    }
    // Ribbons leave and arrive in the order of where they go and come from.
    for (const n of nodes) {
        let y = n.outY;
        for (const p of [...n.out].sort((a, b) => mid(a.b) - mid(b.b))) {
            p.y0 = y;
            y += wide(p.l.v);
        }
        y = n.inY;
        for (const p of [...n.in].sort((a, b) => mid(a.a) - mid(b.a))) {
            p.y1 = y;
            y += wide(p.l.v);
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
    const top = Math.min(...nodes.map((n) => n.y - n.top)), bottom = Math.max(...cols.flat().map((n) => n.y + n.h));
    return {nodes, links, w, h: H, top, bottom, k, nCols, pitch};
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

/* What belongs to one item. up: how much of each ribbon and item ends up in it (0..1); raw: what it costs in raw items
   per minute; down: every ribbon it travels on, near = the machines that take it directly. */
export function traceOf(layout, name) {
    const node = new Map(layout.nodes.map((n) => [n.name, n]));
    const up = new Map(), share = new Map([[name, 1]]), raw = [];
    const order = [...layout.nodes].sort((a, b) => b.col - a.col);
    const start = node.get(name);
    if (!start) return {up, down: new Map(), share, raw};
    for (const n of order) {
        const s = share.get(n.name);
        if (!s) continue;
        const into = layout.links.filter((l) => l.to === n.name);
        for (const l of into) {
            up.set(l, s);
            const f = node.get(l.from);
            share.set(l.from, Math.min(1, (share.get(l.from) ?? 0) + (l.v * s) / (f.vOut || 1)));
        }
        if (!into.length && n.name !== name) raw.push({name: n.name, perMin: s * n.vOut});
    }
    const down = new Map();
    const walk = (from, near) => {
        for (const l of layout.links) {
            if (l.from !== from || down.has(l)) continue;
            down.set(l, near);
            walk(l.to, false);
        }
    };
    walk(name, true);
    return {up, down, share, raw: raw.sort((a, b) => b.perMin - a.perMin)};
}
