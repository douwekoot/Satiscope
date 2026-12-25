// Random small factories for comparing src/flowsolve.js with the item-by-item simulation (beltsim.js).
// Production lines with separate belts per ingredient, manifolds, load balancers, merges, loops back and dead ends.

/** Repeatable random numbers from a seed (mulberry32). */
export function randomFrom(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function randomFactory(seed, {mixed = false, steps = 12} = {}) {
    const rnd = randomFrom(seed);
    const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const pick = (l) => l[Math.floor(rnd() * l.length)];
    const nodes = [];
    const edges = [];
    const node = (kind, more = {}) => {
        const n = {id: `${kind}${nodes.length}`, kind, ...more};
        nodes.push(n);
        return n;
    };
    const maker = (needs, makes, more) => node(needs.length ? 'machine' : 'extractor', {in: needs, out: makes, off: null, ...more});
    const caps = [60, 60, 120, 120, 270];
    // Open belts: { from, item, port }. Every step ties some of them into a new building.
    const open = [];
    const give = (n, item, port = null) => open.push({n, item, port});
    const pull = (item) => {
        const fit = open.filter((o) => item === undefined || o.item === item);
        if (!fit.length) return null;
        const o = pick(fit);
        open.splice(open.indexOf(o), 1);
        return o;
    };
    const belt = (o, to, toPort = null, cap = pick(caps)) => edges.push({
        id: `b${edges.length}`, from: o.n?.id ?? null, fromPort: o.port, to: to?.id ?? null, toPort, cap, belts: [], seen: null,
    });
    const ITEMS = ['A', 'B', 'C'];
    let made = 0;
    for (let k = 0; k < int(2, 3); k++) give(maker([], [[pick(ITEMS), int(2, 18) * 5]]), nodes.at(-1).out[0][0]);
    for (let s = 0; s < steps; s++) {
        const roll = rnd();
        if (roll < 0.4) {
            const o = pull();
            if (!o) continue;
            const n = node('splitter');
            belt(o, n);
            for (let k = 0; k < int(2, 3); k++) give(n, o.item, `Output${k + 1}`);
        } else if (roll < 0.58) {
            const o = pull();
            const p = o && pull(mixed ? undefined : o.item);
            if (!p) {
                if (o) open.push(o);
                continue;
            }
            const n = node(rnd() < 0.3 ? 'priority' : 'merger', {priorities: {Input1: int(0, 2), Input2: int(0, 2)}});
            belt(o, n, 'Input1');
            belt(p, n, 'Input2');
            give(n, rnd() < 0.5 ? o.item : p.item);
        } else if (roll < 0.7) {
            const o = pull();
            if (!o) continue;
            const n = node('smart', {rules: [{out: 'Output1', item: rnd() < 0.6 ? 'any' : o.item}, {out: 'Output2', item: 'overflow'}]});
            belt(o, n);
            give(n, o.item, 'Output1');
            give(n, o.item, 'Output2');
        } else if (roll < 0.76) {
            // A loop back: merger, splitter, one output to the merger again.
            const o = pull();
            if (!o) continue;
            const m = node('merger');
            const n = node('splitter');
            belt(o, m, 'Input1');
            belt({n: m, port: 'Output1'}, n);
            belt({n, port: 'Output3'}, m, 'Input2');
            give(n, o.item, 'Output1');
            give(n, o.item, 'Output2');
        } else {
            const o = pull();
            if (!o) continue;
            const p = rnd() < 0.5 ? pull() : null;
            const needs = [[o.item, int(2, 9) * 5]];
            if (p && p.item !== o.item) needs.push([p.item, int(2, 9) * 5]);
            const item = `P${made++}`;
            const n = maker(needs, [[item, int(2, 9) * 5]]);
            belt(o, n);
            if (p) belt(p, n);
            give(n, item);
        }
    }
    // Loose ends: most go to a sink, some to a machine that takes little, some nowhere.
    while (open.length) {
        const o = open.pop();
        const roll = rnd();
        if (roll < 0.5) belt(o, node('sink'));
        else if (roll < 0.85) {
            const n = maker([[o.item, int(1, 6) * 5]], [[`P${made}`, 10]]);
            belt(o, n);
            belt({n, port: null, item: `P${made++}`}, node('sink'));
        } else belt(o, null);
    }
    return {nodes, edges, pipes: [], fluids: []};
}
