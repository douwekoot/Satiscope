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
//     that many minutes (as does what a hand-filled machine or generator holds): 5 answers "what runs now", Infinity (default) "where does this end up";
//   - stations of one kind (train, truck, drone) share one pool per item: vehicles are assumed to keep up;
//   - fluids share equally within the capacity of the pipes. Head lift, pumps and pipe slope are not modelled.

// A mixed belt whose items arrive in another ratio than the recipe uses fills up with the surplus item and stays
// stuck, even if the mergers before it would share equally once it is backed up. Seen this often, it counts as stuck.
const JAM = 20;
const CHECK = 20; // sweeps between two looks at what still moves
const CALM = 4; // looks in a row without a machine changing speed, after which the rest doesn't matter
const QUICK = {check: 8, calm: 3, same: 1e-3}; // the same for a quick trial, against 1e-4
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

/** What side k gets of `total` when it takes all it can get and the others take at most limits[j] (no lists made). */
function shareOf(total, limits, k) {
    let each = total / limits.length;
    for (; ;) {
        let left = total;
        let open = limits.length;
        for (let j = 0; j < limits.length; j++) if (j !== k && limits[j] < each) {
            left -= limits[j];
            open--;
        }
        if (!(left / open > each)) return Math.max(0, each);
        each = left / open;
    }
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
        const share = Math.min(BIG, shareOf(total, now.takes, k)); // may be more than the belt carries: then the belt is the limit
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
    const spill = outs.map((o) => rules.some((r) => r.out === o.fromPort && r.item === 'overflow'));
    // Per item: how much arrives, which outputs have a rule for it, and the most each output takes of it.
    const list = items.map((i) => ({
        i, q: got.get(i), max: outs.map((o) => acceptOf(o, i)),
        yes: outs.map((o) => rules.some((r) => r.out === o.fromPort && (r.item === i || r.item === 'any' || (r.item === 'undefined' && !named.has(i))))),
    }));
    // Flows for the input at `scale`; output number `free` counts as never backed up. This runs thousands of times on a
    // sorting line with many items, so it works on flat lists: item n at output k is n * m + k.
    const m = outs.length;
    const size = list.length;
    const q = Float64Array.from(list, (l) => l.q);
    const max = Float64Array.from(list.flatMap((l) => l.max));
    const yes = Uint8Array.from(list.flatMap((l) => l.yes.map(Number)));
    const lim = new Float64Array(m);
    const open = new Float64Array(m);
    const flow = new Float64Array(size * m);
    const offer = new Float64Array(size * m);
    let fits = 0; // the scale at which what was just placed would have been everything
    const route = (scale, free = -1) => {
        open.fill(1);
        flow.fill(0);
        offer.fill(0);
        for (let round = 0; round < 60; round++) {
            let moved = 0;
            for (let k = 0; k < m; k++) {
                let t = 0;
                for (let n = 0; n < size; n++) {
                    const at = n * m;
                    let v = 0;
                    if (yes[at + k]) {
                        for (let j = 0; j < m; j++) lim[j] = !yes[at + j] ? 0 : open[j] < 1 ? flow[at + j] : Infinity;
                        v = shareOf(q[n] * scale, lim, k);
                    } else if (spill[k]) {
                        let rest = q[n] * scale;
                        let backed = true;
                        for (let j = 0; j < m; j++) {
                            if (yes[at + j]) {
                                rest -= flow[at + j];
                                backed &&= open[j] < 1;
                            }
                            lim[j] = yes[at + j] || !spill[j] ? 0 : open[j] < 1 ? flow[at + j] : Infinity;
                        }
                        if (backed && rest > EPS * 100) v = shareOf(rest, lim, k);
                    }
                    offer[at + k] = v;
                    t += v;
                }
                let f = 1;
                if (k !== free && t > EPS) {
                    f = Math.min(1, outs[k].cap / t);
                    for (let at = k; at < flow.length; at += m) if (offer[at] > EPS) f = Math.min(f, max[at] / offer[at]);
                }
                for (let at = k; at < flow.length; at += m) {
                    const v = offer[at] * f;
                    moved = Math.max(moved, Math.abs(v - flow[at]));
                    flow[at] = v;
                }
                moved = Math.max(moved, Math.abs(f - open[k]));
                open[k] = f;
            }
            if (moved < 1e-7) break;
        }
        fits = Infinity;
        for (let n = 0; n < size; n++) {
            let sum = 0;
            for (let k = 0; k < m; k++) sum += flow[n * m + k];
            fits = Math.min(fits, (sum + 1e-6) / (q[n] * (1 - 1e-6)));
        }
        return fits >= scale;
    };
    const offerTo = (k) => new Map(list.flatMap(({i}, n) => (offer[n * m + k] > EPS ? [[i, offer[n * m + k]]] : [])));
    /** The largest scale up to `hi` at which everything finds a place. */
    const most = (hi, free = -1) => {
        if (route(hi, free)) return hi;
        let lo = 0;
        for (let k = 0; k < 40 && hi - lo > hi * 1e-8; k++) {
            // Mostly the item that is short of room has the same room at a lower scale: that gives the answer at once.
            const guess = fits * (1 - 1e-9);
            const mid = k % 3 < 2 && guess > lo && guess < hi ? guess : (lo + hi) / 2;
            if (!route(mid, free)) {
                hi = mid;
                continue;
            }
            lo = mid;
            const next = mid * (1 + 5e-9);
            if (next >= hi || !route(next, free)) return lo;
            lo = next;
            fits = 0;
        }
        return lo;
    };
    const total = sumOf(got);
    const outCap = outs.reduce((a, o) => a + o.cap, 0);
    const up = most(Math.max(1, (Math.min(outCap, BIG) / total) * 1.01));
    // An item that is stuck at the input also holds back what the other outputs could get.
    const placed = route(1);
    const offers = outs.map((_, k) => {
        if (!placed) route(most(1, k), k);
        return offerTo(k);
    });
    return {offers, accepts: n.ins.map(() => ({all: Infinity, of: new Map(items.map((i) => [i, got.get(i) * up]))}))};
}

// ---- storage and stations: every item on its own, no queue ----
const none = () => 0;

function pool(n, minutes) {
    const {ins, outs} = n;
    const got = ins.map((e) => (e.idle ? new Map() : arriving(e)));
    const items = new Set([...ins.flatMap((e) => [...e.offer.keys()]), ...got.flatMap((g) => [...g.keys()]), ...n.stock.keys()]);
    const offers = outs.map(() => new Map());
    const accepts = ins.map(() => ({all: Infinity, of: new Map()}));
    for (const i of items) {
        const t = got.map((g) => g.get(i) ?? 0);
        const has = t.reduce((a, b) => a + b, 0) + (n.stock.get(i) ?? 0) / minutes;
        const takes = outs.map((o) => {
            if (o.only && !o.only.has(i)) return 0;
            const all = sumOf(o.offer);
            const mine = o.offer.get(i) ?? 0;
            if (!(all > EPS) || o.offer.size < 2) return Math.min(acceptOf(o, i), o.cap);
            // Its place on a mixed belt, which moves at the pace of the item that is taken slowest.
            let v = Math.min(acceptOf(o, i), (o.cap * mine) / all);
            for (const [j, w] of o.offer) if (j !== i && w > EPS) v = Math.min(v, (acceptOf(o, j) / w) * mine);
            return v;
        });
        outs.forEach((o, k) => {
            if (o.only && !o.only.has(i)) return;
            const v = shareOf(has, takes, k);
            if (v > EPS) offers[k].set(i, v);
        });
        const sum = takes.reduce((a, b) => a + b, 0) + n.room(i) / minutes;
        // No train comes for what an idle station loads, so it only fills up.
        ins.forEach((e, k) => accepts[k].of.set(i, (e.idle ? 0 : shareOf(sum, t, k)) + (e.room?.(i) ?? 0) / minutes));
    }
    return {offers, accepts};
}

// ---- machines, extractors, generators ----
/** Ratios (1 = full speed) each ingredient and product allows: { in: [[item, ratio]], out: [[item, ratio]] }. */
function ratiosOf(n, arrive = n.ins.map(arriving)) {
    const need = n.needs.map(([i, v]) => [i, arrive.reduce((a, g) => a + (g.get(i) ?? 0), n.held.get(i) ?? 0) / v]);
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
            const t = flow.map((g) => g.get(i) ?? 0); // a belt that is stuck brings nothing
            of.set(i, shareOf(v * without(i, null), t, k));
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
    const giveAt = [...n.ins, ...n.tanks].map((e) => link(0, at(e.joint), 0, 0));
    const takeAt = [...n.outs, ...n.tanks].map((e) => link(at(e.joint), 1, 0, 0));
    return {n: adj.length, to, adj, base: Float64Array.from(base), cap: new Float64Array(base.length), giveAt, takeAt};
}

function pipe(n, minutes) {
    const f = n.fluid;
    const give = n.ins.map((e) => arriving(e).get(f) ?? 0);
    const take = n.outs.map((o) => acceptOf(o, f));
    // Tanks fill what is short and take what is left over, as far as their level allows for the time asked about.
    if (n.tanks.length && Number.isFinite(minutes)) {
        const over = give.reduce((a, b) => a + b, 0) - take.reduce((a, b) => a + b, 0);
        give.push(...fairShare(Math.max(0, -over), n.tanks.map((t) => t.level / minutes)));
        take.push(...fairShare(Math.max(0, over), n.tanks.map((t) => t.room / minutes)));
    } else for (const _ of n.tanks) {
        give.push(0);
        take.push(0);
    }
    const has = give.reduce((a, b) => a + b, 0);
    const wants = take.reduce((a, b) => a + b, 0);
    let offer;
    let accept;
    const tight = Math.min(...n.links.map((l) => l.cap));
    if (Math.min(has, wants) <= tight + EPS) {
        offer = take.map((_, k) => shareOf(has, take, k));
        accept = give.map((_, k) => shareOf(wants, give, k));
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
        offers: n.outs.map((_, k) => new Map(offer[k] > EPS ? [[f, offer[k]]] : [])),
        accepts: n.ins.map((_, k) => accept[k]).map((v) => ({all: 0, of: new Map([[f, v]])})),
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
function prepare(model, minutes) {
    const nodes = new Map();
    const make = (id, type, more) => {
        const n = {id, type, ins: [], outs: [], ...more};
        nodes.set(id, n);
        return n;
    };
    const stations = new Map();
    const gives = new Set([...model.edges.map((e) => e.from), ...model.pipes.flatMap((p) => p.ports.filter((t) => t.dir === 'out').map((t) => t.node))]);
    const fluids = new Set(model.fluids ?? []);
    for (const m of model.nodes) {
        if (m.kind === 'machine' || m.kind === 'extractor' || m.kind === 'generator') {
            make(m.id, 'maker', {off: m.off, needs: m.in.filter(([, v]) => v > 0), makes: m.out.filter(([, v]) => v > 0), fluids,
                held: new Map((m.held ?? []).map(([i, v]) => [i, v / minutes]))});
        } else if (m.kind === 'storage') make(m.id, 'pool', {stock: new Map(m.stock), room: m.room ?? none});
        else if (m.kind === 'station') {
            const p = stations.get(m.pool) ?? stations.set(m.pool, make(`${m.pool} stations`, 'pool', {stock: new Map(), room: none})).get(m.pool);
            nodes.set(m.id, p);
            // What waits at an unloading station counts like a container's stock; free space only for the station itself.
            if (gives.has(m.id)) for (const [i, v] of m.stock) p.stock.set(i, (p.stock.get(i) ?? 0) + v);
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
        const dst = byId.get(e.to);
        if (dst?.kind === 'station' && dst.room) {
            x.idle = dst.idle;
            const belts = model.edges.filter((o) => o.to === e.to).length;
            x.room = (i) => dst.room(i) / belts;
        }
        // A station gives out the items it holds (or had on its belt), not everything its kind carries.
        if (src?.kind === 'station') x.only = src.idle ? new Set() : new Set([...src.stock.map(([i]) => i), ...Object.keys(e.seen?.items ?? {})]);
    }
    for (const p of model.pipes) {
        if (!p.fluid) continue;
        const n = make(p.id, 'pipe', {fluid: p.fluid, links: p.links, tanks: []});
        for (const t of p.ports) {
            const m = nodes.get(t.node);
            if (!m) continue;
            if (t.dir === 'store') {
                const {level = 0, size = 0} = byId.get(t.node);
                n.tanks.push({joint: t.joint, level, room: Math.max(0, size - level)});
                continue;
            }
            const e = {id: `${t.node}.${t.port}`, joint: t.joint, fluid: p.fluid, from: t.dir === 'out' ? t.node : p.id, to: t.dir === 'out' ? p.id : t.node};
            const {kind, idle, room} = byId.get(t.node);
            if (t.dir === 'out') connect(e, m, n).only = kind === 'station' ? new Set(idle ? [] : [p.fluid]) : undefined;
            else Object.assign(connect(e, n, m), kind === 'station' ? {idle, room} : {});
        }
    }
    for (const n of nodes.values()) if (n.type === 'priority') n.ranks = n.ins.map((e) => n.priorities[e.toPort] ?? 1);
    return {nodes, edges};
}

/** Puts back the messages of an earlier result; only buildings that changed, or that touch a changed belt, are due. */
function resume(model, from, nodes, edges) {
    for (const e of edges) {
        const was = from.state.get(e.id);
        if (was) Object.assign(e, was);
        else for (const n of [e.fromNode, e.toNode]) if (n) n.due = true;
    }
    const due = (...ids) => ids.forEach((id) => {
        if (nodes.has(id)) nodes.get(id).due = true;
    });
    const changed = (key) => {
        const old = new Set(from.model[key]);
        return model[key].filter((x) => !old.has(x));
    };
    for (const n of changed('nodes')) due(n.id);
    for (const e of changed('edges')) due(e.from, e.to);
    for (const p of changed('pipes')) due(p.id, ...p.ports.map((t) => t.node));
}

/**
 * Settled flow rates of the whole model.
 * opts: horizonMin (see above), maxSweeps, tolerance (per minute), from (an earlier result for the same horizon, of this
 * model before `whatIf` changed something: only what the change reaches is worked out again, usually in milliseconds.
 * It can end elsewhere than a fresh solve where the outcome depends on how belts filled up, so check a final answer fresh),
 * quick (stop as soon as the machines hold their speed, for trying many changes).
 * Returns {
 *   model, state, restless,       // for `from`: Map edge id -> its last messages, and the machines that never settled
 *   settled, sweeps, moving,      // moving: belts still changing when the sweeps ran out
 *   makers: Map id -> { rate, limit },   // rate 0..1 of full speed; limit null | { side: 'in' | 'out' | 'off', item, reason }
 *   flows: Map edge id -> { items: { item: perMin }, total, cap, offered, offer: { item: perMin }, full, backedUp, from, to } }
 */
export function solveFlow(model, {horizonMin = Infinity, maxSweeps = 600, tolerance = 0.01, from = null, quick = false} = {}) {
    const {nodes, edges} = prepare(model, horizonMin);
    const order = flowOrder([...new Set(nodes.values())]);
    const flowNow = () => edges.map((e) => {
        const f = openness(e);
        return [...e.offer].map(([i, v]) => [i, v * f]);
    });
    const totalOf = (l) => l.reduce((a, [, v]) => a + v, 0);
    // Only buildings whose belts changed are worked out again, so the settled part of a factory costs nothing.
    if (from) resume(model, from, nodes, edges);
    else for (const n of order) n.due = true;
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
    const {check, calm: enough, same} = quick ? QUICK : {check: CHECK, calm: CALM, same: 1e-4};
    let last = null;
    let speeds = [];
    let looks = []; // machines that changed speed, in each of the last three looks
    const watched = [...nodes.values()].filter((n) => n.type === 'maker' && !n.off);
    let calm = 0;
    let sweeps = 0;
    let moving = [];
    const marks = [];
    let still = false; // no belt has moved by more than `tolerance` in the last `check` sweeps
    while (!still && sweeps < maxSweeps && order.some((n) => n.due)) {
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
        if (sweeps % check === 0) {
            const now = flowNow().map(totalOf);
            if (last) moving = edges.filter((_, k) => Math.abs(now[k] - last[k]) > tolerance).map((e) => e.id);
            still = Boolean(last) && !moving.length;
            last = now;
            // A few belts may keep swinging without any machine noticing. That is `settled: false`, but no reason to go on.
            const rates = watched.map((n) => rateOf(n).rate);
            const moved = watched.filter((_, k) => !(Math.abs(rates[k] - speeds[k]) < same)).map((n) => n.id);
            looks = [...looks.slice(-2), moved];
            // In a trial, machines that never came to rest before the change either don't hold it up.
            calm = moved.every((id) => quick && from?.restless.has(id)) ? calm + 1 : 0;
            speeds = rates;
            if (calm >= enough) break;
        }
    }
    const settled = still || !order.some((n) => n.due);
    if (settled) moving = [];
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
    const state = new Map(edges.map((e) => [e.id, {offer: e.offer, accept: e.accept}]));
    return {settled, sweeps, moving, makers, flows, model, state, restless: new Set(settled ? [] : looks.flat())};
}

/** Speed of one machine from what really arrives and leaves, and the side that holds it back. */
function rateOf(n) {
    const real = n.ins.map((e) => {
        const f = openness(e);
        return new Map([...e.offer].map(([i, v]) => [i, v * f]));
    });
    const used = n.needs.map(([i, v]) => real.reduce((a, g) => a + (g.get(i) ?? 0), n.held.get(i) ?? 0) / v);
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
 * The same factory with something changed, to ask "what if": solve the result again and compare. Unchanged parts stay
 * the same objects, so `solveFlow(changed, { from: result })` knows where to start.
 * @param change {
 *   belts: { run id: items per minute }, clocks: { machine id: clock, 1 = 100% },
 *   times: { machine id: n },     // n times the building on the same belts: machines added beside it, or a faster miner
 *   off: [machine id], on: [machine id],
 *   pipes: { network id: m³ per minute },   // every pipe in it carries at least this
 *   overflow: [run id] }          // a smart splitter at the end of the run: what cannot go on goes to an AWESOME Sink
 */
export function whatIf(model, {belts = {}, clocks = {}, times = {}, off = [], on = [], pipes = {}, overflow = []} = {}) {
    const scaled = (l, k) => l.map(([i, v]) => [i, v * k]);
    const nodes = model.nodes.map((n) => {
        if (off.includes(n.id)) return {...n, off: 'switched off'};
        if (!(n.id in clocks) && !(n.id in times) && !on.includes(n.id)) return n;
        const clock = clocks[n.id] ?? n.clock ?? 1;
        const k = (clock / (n.clock ?? 1)) * (times[n.id] ?? 1);
        return {...n, clock, times: (n.times ?? 1) * (times[n.id] ?? 1), off: on.includes(n.id) ? null : n.off, in: scaled(n.in, k), out: scaled(n.out, k)};
    });
    const edges = model.edges.flatMap((e) => {
        const x = e.id in belts ? {...e, cap: belts[e.id]} : e;
        if (!overflow.includes(e.id)) return [x];
        const at = `${e.id} overflow`;
        nodes.push({id: at, kind: 'smart', rules: [{out: 'Output1', item: 'any'}, {out: 'Output2', item: 'overflow'}]}, {id: `${at} sink`, kind: 'sink'});
        const more = {belts: [], slowest: null, seen: null, toPort: null, cap: x.cap};
        return [
            {...x, to: at, toPort: 'Input1'},
            {...more, id: `${at} on`, from: at, fromPort: 'Output1', to: e.to, toPort: e.toPort},
            {...more, id: `${at} out`, from: at, fromPort: 'Output2', to: `${at} sink`},
        ];
    });
    return {
        ...model, nodes, edges,
        pipes: model.pipes.map((p) => (p.id in pipes ? {...p, links: p.links.map((l) => (l.cap < pipes[p.id] && l.pipe !== false ? {...l, cap: pipes[p.id]} : l))} : p)),
    };
}
