// Factory simulator, part 2: the flow rates a factory settles at, calculated on the model of src/flowgraph.js.
// Rule-based arithmetic, no time steps. Every belt run carries two messages, updated until nothing changes:
//   offer:  per item, what the building before it would put on the belt if the belt were never backed up;
//   accept: per item, what the building after it would take if the belt always had more.
// What flows is the largest share of the offer that fits the belt and the accept. A belt is first in, first out, so
// one item nobody takes stops everything behind it, as in the game.
//
// Each message leaves out the belt it is sent on, which makes the result exact on tree-shaped factories. Loops
// settle by repetition. How the buildings behave:
//   - splitters and mergers share equally between the sides that can move, priority mergers by priority first;
//   - smart splitters follow their rules, overflow only takes what the other outputs leave;
//   - machines run at the rate of their scarcest ingredient or fullest output;
//   - a container passes through what arrives. With `horizonMin`, its stock and free room also count, spread over
//     that many minutes: 5 answers "what runs now", Infinity (default) "where does this end up";
//   - stations of one kind (train, truck, drone) share one pool per item: vehicles are assumed to keep up;
//   - fluids share equally within the capacity of the pipes. Head lift, pumps and pipe slope are not modelled.

// A mixed belt whose items arrive in another ratio than the recipe uses fills up with the surplus item and stays
// stuck, even if the mergers before it would share equally once it is backed up. Seen this often, it counts as stuck.
const JAM = 20;
const EPS = 1e-9;
const BIG = 1e9;
const sumOf = (m) => {
    let t = 0;
    for (const v of m.values()) t += v;
    return t;
};

/** Shares `total` equally over sides that take at most limits[k]; what one side leaves goes to the others. */
export function fairShare(total, limits) {
    const out = new Array(limits.length).fill(0);
    let left = total;
    const open = limits.map((l, k) => [l, k]).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < open.length; i++) {
        const [l, k] = open[i];
        const share = Math.min(l, left / (open.length - i));
        out[k] = Math.max(0, share);
        left -= out[k];
    }
    return out;
}

/** The same with priorities: a higher number is served first, equal numbers share. */
function rankedShare(total, limits, ranks) {
    if (!ranks) return fairShare(total, limits);
    const out = new Array(limits.length).fill(0);
    let left = total;
    for (const r of [...new Set(ranks)].sort((a, b) => b - a)) {
        const at = ranks.flatMap((x, k) => (x === r ? [k] : []));
        fairShare(left, at.map((k) => limits[k])).forEach((v, i) => {
            out[at[i]] = v;
            left -= v;
        });
    }
    return out;
}

// ---- edges: offer (Map item -> rate) and accept ({ all: limit for any other item, of: Map item -> limit }) ----
const acceptOf = (e, item) => e.accept.of.get(item) ?? e.accept.all;

/** Share (0..1) of the offer that flows. */
function openness(e) {
    const t = sumOf(e.offer);
    if (!(t > EPS)) return 1;
    let f = Math.min(1, e.cap / t);
    for (const [i, v] of e.offer) if (v > EPS) f = Math.min(f, acceptOf(e, i) / v);
    return Math.max(0, f);
}

/** The offer after the belt's own capacity. */
function arriving(e) {
    const t = sumOf(e.offer);
    if (!(t > e.cap)) return e.offer;
    const f = e.cap / t;
    return new Map([...e.offer].map(([i, v]) => [i, v * f]));
}

/** The most of a mix (Map item -> amount, adding up to `total`) that fits this belt and what follows. */
function mixAccept(e, mix, total) {
    let t = e.cap;
    for (const [i, v] of mix) if (v > EPS) t = Math.min(t, (acceptOf(e, i) * total) / v);
    return Math.max(0, t);
}

const ANY = {all: Infinity, of: new Map()};

// ---- splitters and mergers: n inputs, m outputs, one mixed stream through the middle ----
function junction(n) {
    const {ins, outs, ranks} = n;
    const got = ins.map(arriving);
    const totals = got.map(sumOf);
    const items = new Set(got.flatMap((g) => [...g].filter(([, v]) => v > EPS).map(([i]) => i)));
    const mixOf = (alloc) => {
        const m = new Map();
        alloc.forEach((a, k) => {
            if (a > 0 && totals[k] > EPS) for (const [i, v] of got[k]) if (v > EPS) m.set(i, (m.get(i) ?? 0) + (a * v) / totals[k]);
        });
        return m;
    };
    // Largest total that the outputs take, with the inputs at `lim`.
    const settle = (lim) => {
        const total = Math.min(lim.reduce((a, b) => a + b, 0), BIG);
        const at = (t) => {
            const alloc = rankedShare(t, lim, ranks);
            const mix = mixOf(alloc);
            const takes = outs.map((o) => mixAccept(o, mix, t));
            return {t, alloc, mix, takes, sum: takes.reduce((a, b) => a + b, 0)};
        };
        if (!(total > EPS)) return {t: 0, alloc: lim.map(() => 0), mix: new Map(), takes: outs.map((o) => o.cap), sum: 0};
        const full = at(total);
        if (full.sum >= total - EPS) return full;
        if (items.size <= 1) return {...at(Math.max(full.sum, total * 1e-9)), t: full.sum};
        let lo = 0;
        let hi = Math.min(total, outs.reduce((a, o) => a + o.cap, 0));
        for (let k = 0; k < 40; k++) {
            const mid = (lo + hi) / 2;
            if (at(mid).sum >= mid) lo = mid;
            else hi = mid;
        }
        // There is room, but the next item to join is one nothing takes: it gets on the belt and stops it for good.
        const next = at(Math.min(total, lo * (1 + 1e-6) + 1e-6));
        if (next.sum <= EPS) return {...next, t: 0, alloc: next.alloc.map(() => 0)};
        return {...at(Math.max(lo, total * 1e-9)), t: lo};
    };
    const now = settle(totals);
    const total = totals.reduce((a, b) => a + b, 0);
    const mixed = sumOf(now.mix);
    const offers = outs.map((o, k) => {
        if (!(mixed > 0)) return new Map();
        const share = Math.min(o.cap, fairShare(total, now.takes.map((v, j) => (j === k ? Infinity : v)))[k]);
        return new Map([...now.mix].map(([i, v]) => [i, (v / mixed) * share]));
    });
    const accepts = ins.map((e, k) => {
        if (!(totals[k] > EPS)) return ANY;
        const more = totals.map((v, j) => (j === k ? Math.max(BIG, v) : v));
        const s = items.size <= 1
            ? rankedShare(outs.reduce((a, o) => a + mixAccept(o, got[k], totals[k]), 0), more, ranks)[k]
            : settle(more).alloc[k];
        return {all: Infinity, of: new Map([...got[k]].map(([i, v]) => [i, (s * v) / totals[k]]))};
    });
    return {offers, accepts};
}

// ---- smart and programmable splitters ----
function smart(n) {
    const {outs, rules} = n;
    const e = n.ins[0];
    if (!e) return {offers: outs.map(() => new Map()), accepts: []};
    const got = arriving(e);
    const items = [...got].filter(([, v]) => v > EPS).map(([i]) => i);
    if (!items.length) return {offers: outs.map(() => new Map()), accepts: n.ins.map(() => ANY)};
    const named = new Set(rules.map((r) => r.item));
    const first = new Map(); // item -> outputs with a rule for it
    const spill = outs.map((o) => rules.some((r) => r.out === o.fromPort && r.item === 'overflow'));
    for (const i of items) first.set(i, outs.map((o) => rules.some((r) => r.out === o.fromPort && (r.item === i || r.item === 'any' || (r.item === 'undefined' && !named.has(i))))));
    // Flows for the input at `scale`; output number `free` counts as never backed up.
    const route = (scale, free = -1) => {
        const open = outs.map(() => 1);
        const flow = outs.map(() => new Map());
        const offer = outs.map(() => new Map());
        for (let round = 0; round < 60; round++) {
            let moved = 0;
            outs.forEach((o, k) => {
                const want = new Map();
                for (const i of items) {
                    const q = got.get(i) * scale;
                    const yes = first.get(i);
                    if (yes[k]) {
                        const lim = outs.map((_, j) => (!yes[j] ? 0 : j === k ? Infinity : open[j] < 1 ? flow[j].get(i) ?? 0 : Infinity));
                        want.set(i, fairShare(q, lim)[k]);
                    } else if (spill[k]) {
                        const rest = q - outs.reduce((a, _, j) => a + (yes[j] ? flow[j].get(i) ?? 0 : 0), 0);
                        const lim = outs.map((_, j) => (yes[j] || !spill[j] ? 0 : j === k ? Infinity : open[j] < 1 ? flow[j].get(i) ?? 0 : Infinity));
                        want.set(i, rest > EPS * 100 && outs.every((_, j) => !yes[j] || open[j] < 1) ? fairShare(rest, lim)[k] : 0);
                    }
                }
                const t = sumOf(want);
                let f = 1;
                if (k !== free) {
                    if (t > EPS) f = Math.min(1, o.cap / t);
                    for (const [i, v] of want) if (v > EPS) f = Math.min(f, acceptOf(o, i) / v);
                }
                offer[k] = want;
                for (const i of items) {
                    const v = (want.get(i) ?? 0) * f;
                    moved = Math.max(moved, Math.abs(v - (flow[k].get(i) ?? 0)));
                    flow[k].set(i, v);
                }
                moved = Math.max(moved, Math.abs(f - open[k]));
                open[k] = f;
            });
            if (moved < 1e-7) break;
        }
        const placed = items.every((i) => flow.reduce((a, f) => a + (f.get(i) ?? 0), 0) >= got.get(i) * scale * (1 - 1e-6) - 1e-6);
        return {flow, offer, placed};
    };
    const most = (hi, free = -1) => {
        if (route(hi, free).placed) return hi;
        let lo = 0;
        for (let k = 0; k < 36; k++) {
            const mid = (lo + hi) / 2;
            if (route(mid, free).placed) lo = mid;
            else hi = mid;
        }
        return lo;
    };
    const total = sumOf(got);
    const outCap = outs.reduce((a, o) => a + o.cap, 0);
    const up = most(Math.max(1, (Math.min(outCap, BIG) / total) * 1.01));
    // An item that is stuck at the input also holds back what the other outputs could get.
    const base = route(1);
    const offers = (base.placed ? base.offer : outs.map((_, k) => route(most(1, k), k).offer[k]))
        .map((m) => new Map([...m].filter(([, v]) => v > EPS)));
    return {offers, accepts: n.ins.map(() => ({all: Infinity, of: new Map(items.map((i) => [i, got.get(i) * up]))}))};
}

// ---- storage and stations: every item on its own, no queue ----
function pool(n, minutes) {
    const {ins, outs} = n;
    const got = ins.map(arriving);
    const items = new Set([...got.flatMap((g) => [...g.keys()]), ...n.stock.keys()]);
    const offers = outs.map(() => new Map());
    const accepts = ins.map(() => ({all: Infinity, of: new Map()}));
    const room = n.room / minutes;
    for (const i of items) {
        const t = got.map((g) => g.get(i) ?? 0);
        const has = t.reduce((a, b) => a + b, 0) + (n.stock.get(i) ?? 0) / minutes;
        const takes = outs.map((o) => {
            if (o.only && !o.only.has(i)) return 0;
            const all = sumOf(o.offer);
            const part = all > EPS && o.offer.size > 1 ? (o.offer.get(i) ?? 0) / all : 1; // its place on a mixed belt
            return Math.min(acceptOf(o, i), o.cap * part);
        });
        outs.forEach((o, k) => {
            if (o.only && !o.only.has(i)) return;
            const v = fairShare(has, takes.map((x, j) => (j === k ? Infinity : x)))[k];
            if (v > EPS) offers[k].set(i, v);
        });
        const sum = takes.reduce((a, b) => a + b, 0) + room;
        ins.forEach((e, k) => accepts[k].of.set(i, fairShare(sum, t.map((v, j) => (j === k ? Infinity : v)))[k]));
    }
    return {offers, accepts};
}

// ---- machines, extractors, generators ----
/** Ratios (1 = full speed) each ingredient and product allows: { in: [[item, ratio]], out: [[item, ratio]] }. */
function ratiosOf(n, arrive = n.ins.map(arriving)) {
    const need = n.needs.map(([i, v]) => [i, arrive.reduce((a, g) => a + (g.get(i) ?? 0), 0) / v]);
    const make = n.makes.map(([i, v]) => [i, outsFor(n, i).reduce((a, o) => a + Math.min(o.cap, acceptOf(o, i)), 0) / v]);
    return {in: need, out: make};
}

// The outputs an item can leave by: pipes for the fluid they carry, belts for solids.
const outsFor = (n, item) => n.outs.filter((o) => (n.fluids.has(item) ? o.fluid === item : !o.fluid));

function maker(n) {
    const got = n.ins.map(arriving);
    const offers = n.outs.map(() => new Map());
    if (n.off) return {offers, accepts: n.ins.map(() => ({all: 0, of: new Map()}))};
    // A belt that carries several ingredients moves at the pace of the slowest one.
    const flow = got.map((g, k) => {
        const mine = [...g].filter(([, v]) => v > EPS);
        if (mine.length < 2) return g;
        if (n.ins[k].jams >= JAM) return new Map(mine.map(([i]) => [i, 0]));
        if (mine.some(([i]) => !n.needs.some(([x]) => x === i))) return new Map(mine.map(([i]) => [i, 0]));
        let f = 1;
        for (let round = 0; round < 200; round++) {
            const {in: a, out: b} = ratiosOf(n, got.map((x, j) => (j === k ? new Map(mine.map(([i, v]) => [i, v * f])) : x)));
            const run = Math.min(1, ...a.map(([, r]) => r), ...b.map(([, r]) => r));
            let next = f;
            for (const [i, v] of mine) {
                const rest = got.reduce((s, x, j) => s + (j === k ? 0 : x.get(i) ?? 0), 0);
                const want = n.needs.find(([x]) => x === i)[1] * run;
                next = Math.min(next, Math.max(want / (rest > 0 ? 1 + Math.floor(rest / want) : 1), want - rest) / v);
            }
            if (next > f * (1 - 0.002)) break; // within 0.2%: the mix fits the recipe
            f = next;
        }
        if (f < 1e-3) n.ins[k].jams = (n.ins[k].jams ?? 0) + 1;
        return new Map(mine.map(([i, v]) => [i, v * (f < 1e-3 ? 0 : f)]));
    });
    const {in: a, out: b} = ratiosOf(n, flow);
    const without = (skipIn, skipOut) => Math.min(1, ...a.filter(([i]) => i !== skipIn).map(([, r]) => r), ...b.filter(([i]) => i !== skipOut).map(([, r]) => r));
    const accepts = n.ins.map((e, k) => {
        const of = new Map();
        if (flow[k] !== got[k]) for (const [i, v] of flow[k]) of.set(i, v);
        else for (const [i, v] of n.needs) {
            const t = got.map((g) => g.get(i) ?? 0);
            of.set(i, fairShare(v * without(i, null), t.map((x, j) => (j === k ? Infinity : x)))[k]);
        }
        return {all: 0, of};
    });
    for (const [i, v] of n.makes) {
        const ways = outsFor(n, i);
        for (const o of ways) offers[n.outs.indexOf(o)].set(i, (v * without(null, i)) / ways.length);
    }
    return {offers, accepts};
}

// ---- pipe networks ----
/** Most that can flow from the sources to the takers through the pipes (Dinic). Returns { total, from, to }. */
function pipeFlow(net, give, take) {
    const g = net.solver;
    const cap = g.cap;
    cap.set(g.base);
    give.forEach((v, k) => {
        cap[g.giveAt[k]] = Math.min(v, BIG);
    });
    take.forEach((v, k) => {
        cap[g.takeAt[k]] = Math.min(v, BIG);
    });
    const level = new Int32Array(g.n);
    const at = new Int32Array(g.n);
    const push = (v, f) => {
        if (v === 1) return f;
        for (; at[v] < g.adj[v].length; at[v]++) {
            const e = g.adj[v][at[v]];
            const w = g.to[e];
            if (cap[e] > 1e-7 && level[w] === level[v] + 1) {
                const d = push(w, Math.min(f, cap[e]));
                if (d > 1e-7) {
                    cap[e] -= d;
                    cap[e ^ 1] += d;
                    return d;
                }
            }
        }
        return 0;
    };
    let total = 0;
    for (; ;) {
        level.fill(-1);
        level[0] = 0;
        const q = [0];
        for (let h = 0; h < q.length; h++) for (const e of g.adj[q[h]]) if (cap[e] > 1e-7 && level[g.to[e]] < 0) {
            level[g.to[e]] = level[q[h]] + 1;
            q.push(g.to[e]);
        }
        if (level[1] < 0) break;
        at.fill(0);
        for (let f = push(0, Infinity); f > 0; f = push(0, Infinity)) total += f;
    }
    return {total, from: give.map((_, k) => cap[g.giveAt[k] ^ 1]), to: take.map((_, k) => cap[g.takeAt[k] ^ 1])};
}

function pipeSolver(n) {
    const ids = new Map();
    const at = (j) => ids.get(j) ?? ids.set(j, ids.size + 2).get(j); // 0 source, 1 sink
    const to = [];
    const base = [];
    const adj = [[], []];
    const link = (a, b, ab, ba) => {
        while (adj.length <= Math.max(a, b)) adj.push([]);
        adj[a].push(to.length);
        to.push(b);
        base.push(ab);
        adj[b].push(to.length);
        to.push(a);
        base.push(ba);
        return to.length - 2;
    };
    for (const l of n.links) link(at(l.a), at(l.b), Math.min(l.cap, BIG), Math.min(l.cap, BIG));
    const giveAt = n.ins.map((e) => link(0, at(e.joint), 0, 0));
    const takeAt = n.outs.map((e) => link(at(e.joint), 1, 0, 0));
    return {n: adj.length, to, adj, base: Float64Array.from(base), cap: new Float64Array(base.length), giveAt, takeAt};
}

function pipe(n) {
    const f = n.fluid;
    const give = n.ins.map((e) => arriving(e).get(f) ?? 0);
    const take = n.outs.map((o) => acceptOf(o, f));
    const has = give.reduce((a, b) => a + b, 0);
    const wants = take.reduce((a, b) => a + b, 0);
    let offer;
    let accept;
    const tight = Math.min(...n.links.map((l) => l.cap));
    if (Math.min(has, wants) <= tight + EPS) {
        offer = take.map((_, k) => fairShare(has, take.map((v, j) => (j === k ? Infinity : v)))[k]);
        accept = give.map((_, k) => fairShare(wants, give.map((v, j) => (j === k ? Infinity : v)))[k]);
    } else {
        // A pipe may be too narrow: raise all takers together, and hold each one where the pipes stop it.
        n.solver ??= pipeSolver(n);
        const held = take.map(() => null);
        const plan = (t) => take.map((v, k) => held[k] ?? Math.min(v, t));
        const fits = (want) => pipeFlow(n, give, want).total >= want.reduce((a, b) => a + b, 0) - 1e-4;
        let floor = 0;
        for (let round = 0; round < take.length && held.includes(null); round++) {
            const top = Math.max(...take.filter((_, k) => held[k] === null).map((v) => Math.min(v, BIG)));
            let lo = floor;
            let hi = top;
            if (fits(plan(top))) lo = top;
            else for (let k = 0; k < 30; k++) {
                const mid = (lo + hi) / 2;
                if (fits(plan(mid))) lo = mid;
                else hi = mid;
            }
            floor = lo;
            let stopped = false;
            const at = plan(lo);
            take.forEach((v, k) => {
                if (held[k] !== null) return;
                if (v <= lo + 1e-3) held[k] = Math.min(v, lo);
                else if (!fits(at.map((x, j) => (j === k ? x + Math.max(0.05, x * 0.002) : x)))) held[k] = lo;
                else return;
                stopped = true;
            });
            if (!stopped) for (let k = 0; k < held.length; k++) held[k] ??= lo;
        }
        const got = held.map((v) => v ?? 0);
        const from = pipeFlow(n, give, got).from;
        offer = got.map((v, k) => (v >= take[k] - 0.01 ? BIG : v));
        accept = from.map((v, k) => (v >= give[k] - 0.01 ? BIG : v));
        // Sources share the load equally where the pipes allow it.
        const even = fairShare(got.reduce((a, b) => a + b, 0), give);
        if (pipeFlow(n, even.map((v) => v + 1e-3), got).total >= got.reduce((a, b) => a + b, 0) - 0.01) accept = even.map((v, k) => (v >= give[k] - 0.01 ? BIG : v));
    }
    return {
        offers: offer.map((v) => new Map(v > EPS ? [[f, v]] : [])),
        accepts: accept.map((v) => ({all: 0, of: new Map([[f, v]])})),
    };
}

const VISIT = {splitter: junction, merger: junction, priority: junction, smart, pool, maker, pipe};

/** Nodes in flow order (upstream first); loops are entered anywhere. */
function flowOrder(nodes) {
    const state = new Map();
    const order = [];
    for (const start of nodes) {
        if (state.has(start)) continue;
        const stack = [[start, 0]];
        state.set(start, 1);
        while (stack.length) {
            const top = stack[stack.length - 1];
            const next = top[0].outs[top[1]++]?.toNode;
            if (top[1] > top[0].outs.length) {
                order.push(top[0]);
                stack.pop();
            } else if (next && !state.has(next)) {
                state.set(next, 1);
                stack.push([next, 0]);
            }
        }
    }
    return order.reverse();
}

/** The model as linked nodes and edges with messages. */
function prepare(model) {
    const nodes = new Map();
    const make = (id, type, more) => {
        const n = {id, type, ins: [], outs: [], ...more};
        nodes.set(id, n);
        return n;
    };
    const stations = new Map();
    const fluids = new Set(model.fluids ?? []);
    for (const m of model.nodes) {
        if (m.kind === 'machine' || m.kind === 'extractor' || m.kind === 'generator') {
            make(m.id, 'maker', {off: m.off, needs: m.in.filter(([, v]) => v > 0), makes: m.out.filter(([, v]) => v > 0), fluids});
        } else if (m.kind === 'storage') make(m.id, 'pool', {stock: new Map(m.stock), room: m.room});
        else if (m.kind === 'station') {
            const p = stations.get(m.pool) ?? stations.set(m.pool, make(`${m.pool} stations`, 'pool', {stock: new Map(), room: 0})).get(m.pool);
            nodes.set(m.id, p);
        } else if (m.kind !== 'sink') make(m.id, m.kind, {rules: m.rules, priorities: m.priorities});
    }
    const byId = new Map(model.nodes.map((m) => [m.id, m]));
    const edges = [];
    const connect = (e, from, to) => {
        const x = {cap: Infinity, offer: new Map(), ...e, fromNode: from, toNode: to};
        // Nothing connected after it: it fills up and stops. An AWESOME Sink takes everything.
        x.accept = !to && !x.sink ? {all: 0, of: new Map()} : ANY;
        from?.outs.push(x);
        to?.ins.push(x);
        edges.push(x);
        return x;
    };
    for (const e of model.edges) {
        const from = nodes.get(e.from) ?? null;
        const x = connect({
            id: e.id, cap: e.cap, fromPort: e.fromPort, toPort: e.toPort, from: e.from, to: e.to, sink: byId.get(e.to)?.kind === 'sink',
        }, from, nodes.get(e.to) ?? null);
        const src = byId.get(e.from);
        // A station gives out the items it holds (or had on its belt), not everything its kind carries.
        if (src?.kind === 'station') x.only = new Set([...src.stock.map(([i]) => i), ...Object.keys(e.seen?.items ?? {})]);
    }
    for (const p of model.pipes) {
        if (!p.fluid) continue;
        const n = make(p.id, 'pipe', {fluid: p.fluid, links: p.links});
        for (const t of p.ports) {
            const m = nodes.get(t.node);
            if (t.dir === 'store' || !m) continue;
            const e = {id: `${t.node}.${t.port}`, joint: t.joint, fluid: p.fluid, from: t.dir === 'out' ? t.node : p.id, to: t.dir === 'out' ? p.id : t.node};
            if (t.dir === 'out') connect(e, m, n);
            else connect(e, n, m);
        }
    }
    for (const n of nodes.values()) if (n.type === 'priority') n.ranks = n.ins.map((e) => n.priorities[e.toPort] ?? 1);
    return {nodes, edges};
}

/**
 * Settled flow rates of the whole model.
 * opts: horizonMin (see above), maxSweeps, tolerance (per minute).
 * Returns {
 *   settled, sweeps, moving,      // moving: belts still changing when the sweeps ran out
 *   makers: Map id -> { rate, limit },   // rate 0..1 of full speed; limit null | { side: 'in' | 'out' | 'off', item, reason }
 *   flows: Map edge id -> { items: { item: perMin }, total, cap, offered, offer: { item: perMin }, full, backedUp, from, to } }
 */
export function solveFlow(model, {horizonMin = Infinity, maxSweeps = 600, tolerance = 1e-3} = {}) {
    const {nodes, edges} = prepare(model);
    const order = flowOrder([...new Set(nodes.values())]);
    const flowNow = () => edges.map((e) => {
        const f = openness(e);
        return [...e.offer].map(([i, v]) => [i, v * f]);
    });
    const totalOf = (l) => l.reduce((a, [, v]) => a + v, 0);
    // Only buildings whose belts changed are worked out again, so the settled part of a factory costs nothing.
    for (const n of order) n.due = true;
    const visit = (n) => {
        if (!n.due) return;
        n.due = false;
        const {offers, accepts} = VISIT[n.type](n, horizonMin);
        n.outs.forEach((o, k) => {
            const next = steady(o.offer, offers[k], o.swing ??= new Map());
            if (!next) return;
            o.offer = next;
            n.due ||= next.partial;
            if (o.toNode) o.toNode.due = true;
        });
        n.ins.forEach((e, k) => {
            const next = accepts[k] && steadyAccept(e.accept, accepts[k], e.push ??= new Map());
            if (!next) return;
            e.accept = next;
            n.due ||= next.partial;
            if (e.fromNode) e.fromNode.due = true;
        });
        // The mix on one belt can depend on what this building just learned about another.
        if (n.type === 'pool') n.due ||= n.outs.some((o) => o.offer.size > 1) && n.rounds !== (n.rounds = sumOf(n.outs[0]?.offer ?? new Map()));
    };
    let last = null;
    let sweeps = 0;
    let moving = [];
    const marks = [];
    while (sweeps < maxSweeps && order.some((n) => n.due)) {
        for (const n of order) visit(n);
        for (let k = order.length - 1; k >= 0; k--) visit(order[k]);
        sweeps++;
        if (sweeps >= 16 && sweeps % 8 === 0) {
            marks.push(edges.map((e) => ({offer: e.offer, accept: e.accept})));
            if (marks.length === 3) {
                leap(edges, marks);
                marks.length = 0;
            }
        }
        if (sweeps >= maxSweeps - 1) {
            const now = flowNow().map(totalOf);
            if (last) moving = edges.filter((_, k) => Math.abs(now[k] - last[k]) > tolerance).map((e) => e.id);
            last = now;
        }
    }
    const settled = !order.some((n) => n.due) || !moving.length;
    const flow = flowNow();
    const flows = new Map(edges.map((e, k) => {
        const total = totalOf(flow[k]);
        const offered = sumOf(e.offer);
        return [e.id, {
            items: Object.fromEntries(flow[k].filter(([, v]) => v > 1e-4)), total, cap: e.cap, offered: Math.min(offered, BIG),
            offer: Object.fromEntries(e.offer),
            full: total >= e.cap - 0.01, backedUp: offered > total + 0.01, from: e.from ?? null, to: e.to ?? null,
        }];
    }));
    const makers = new Map();
    for (const m of model.nodes) {
        const n = nodes.get(m.id);
        if (n?.type !== 'maker') continue;
        makers.set(m.id, n.off ? {rate: 0, limit: {side: 'off', item: null, reason: n.off}} : rateOf(n));
    }
    return {settled, sweeps, moving, makers, flows};
}

/** Speed of one machine from what really arrives and leaves, and the side that holds it back. */
function rateOf(n) {
    const real = n.ins.map((e) => {
        const f = openness(e);
        return new Map([...e.offer].map(([i, v]) => [i, v * f]));
    });
    const used = n.needs.map(([i, v]) => real.reduce((a, g) => a + (g.get(i) ?? 0), 0) / v);
    const made = n.makes.map(([i, v]) => outsFor(n, i).reduce((a, o) => a + (o.offer.get(i) ?? 0) * openness(o), 0) / v);
    const rate = Math.max(0, Math.min(1, ...used, ...made));
    if (rate > 0.999) return {rate: 1, limit: null};
    const {in: a, out: b} = ratiosOf(n);
    const worst = [...a.map(([item, r]) => ({side: 'in', item, r})), ...b.map(([item, r]) => ({side: 'out', item, r}))].sort((x, y) => x.r - y.r)[0];
    return {rate, limit: worst ? {side: worst.side, item: worst.item} : null};
}

const STILL = 1e-5; // a message that moves less than this has not changed

/** One number of a message on its way to `to`: a value that swings back and forth moves part of the way only. */
function step(from, to, key, swing) {
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= BIG || to >= BIG) return to;
    const d = to - from;
    if (Math.abs(d) <= STILL) return to;
    const was = swing.get(key) ?? {d: 0, n: 0, run: 0};
    const turned = was.d * d < 0;
    const run = turned ? 0 : was.run + 1; // steps in one direction; a long run is a creep, not a swing
    const n = turned ? Math.min(12, was.n + 1) : Math.max(0, was.n - (run > 12 ? 0.3 : 0.02));
    swing.set(key, {d, n, run});
    return from + d / (1 + n * 0.5);
}

const moved = (a, b) => (a === b ? false : !Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > STILL);

/** The next offer, or null when nothing changed. */
function steady(old, next, swing) {
    const out = new Map();
    out.partial = false; // stopped part of the way: the sender has more to say
    let changed = false;
    for (const i of new Set([...old.keys(), ...next.keys()])) {
        const from = old.get(i) ?? 0;
        const to = next.get(i) ?? 0;
        const v = step(from, to, i, swing);
        if (moved(from, v)) changed = true;
        if (moved(v, to)) out.partial = true;
        if (v > EPS) out.set(i, v);
    }
    return changed ? out : null;
}

function steadyAccept(old, next, swing) {
    const of = new Map();
    let partial = false;
    let changed = old.all !== next.all || old.of.size !== next.of.size;
    for (const [i, to] of next.of) {
        const from = old.of.get(i) ?? old.all;
        const v = step(from, to, i, swing);
        if (moved(from, v)) changed = true;
        if (moved(v, to)) partial = true;
        of.set(i, v);
    }
    return changed ? {all: next.all, of, partial} : null;
}

/**
 * Two limits that nearly balance (just enough water for the ore) creep to their answer in tiny equal steps. From three
 * snapshots of every message, jump ahead along the direction it creeps in; the next sweeps correct the landing.
 * A message that circles its answer instead goes to the middle of the three.
 */
function leap(edges, [a, b, c]) {
    const ahead = (x, y, z, swing) => {
        if (swing?.n > 3) return x < BIG && y < BIG && z < BIG ? (x + y + z) / 3 : z; // circles its answer: go to the middle
        if (swing?.n > 1) return z;
        const d1 = y - x;
        const d2 = z - y;
        if (!Number.isFinite(d1) || !Number.isFinite(d2) || Math.abs(d2) <= STILL || z >= BIG || d1 * d2 <= 0) return z;
        const r = d2 / d1;
        if (r < 0.3 || r > 1.2) return z;
        return Math.max(0, z + d2 * (r >= 0.97 ? 30 : r / (1 - r)));
    };
    edges.forEach((e, k) => {
        const from = [a[k], b[k], c[k]];
        if (e.offer === b[k].offer && e.accept === b[k].accept) return;
        const offer = new Map([...e.offer].map(([i, v]) => [i, ahead(from[0].offer.get(i) ?? 0, from[1].offer.get(i) ?? 0, v, e.swing?.get(i))]));
        const of = new Map([...e.accept.of].map(([i, v]) => [i, ahead(from[0].accept.of.get(i) ?? Infinity, from[1].accept.of.get(i) ?? Infinity, v, e.push?.get(i))]));
        e.offer = offer;
        e.accept = {all: e.accept.all, of};
        if (e.toNode) e.toNode.due = true;
        if (e.fromNode) e.fromNode.due = true;
    });
}

/**
 * The same factory with something changed, to ask "what if": solve the result again and compare.
 * @param change { belts: { run id: items per minute }, clocks: { machine id: clock, 1 = 100% }, off: [machine id] }
 */
export function whatIf(model, {belts = {}, clocks = {}, off = []} = {}) {
    const scaled = (l, k) => l.map(([i, v]) => [i, v * k]);
    return {
        ...model,
        edges: model.edges.map((e) => (e.id in belts ? {...e, cap: belts[e.id]} : e)),
        nodes: model.nodes.map((n) => {
            if (off.includes(n.id)) return {...n, off: 'switched off'};
            if (!(n.id in clocks)) return n;
            const k = clocks[n.id] / (n.clock ?? 1);
            return {...n, clock: clocks[n.id], in: scaled(n.in, k), out: scaled(n.out, k)};
        }),
    };
}
