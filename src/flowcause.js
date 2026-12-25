// Factory simulator, part 3: why a machine does not run at full speed, followed belt by belt to the first cause.
// Works on the result of src/flowsolve.js. The Doctor (src/doctor.js) finds slow lines from live rates and guesses the
// link between them per item; this follows the real belts and pipes, so it can name the belt or machine to change.

const SLOW = 0.999;

// The lookups for one result, kept while it is: causeOf is asked once per slow machine, thousands of times on a big save.
const kept = new WeakMap();

function lookupsOf(model, result) {
    const have = kept.get(result);
    if (have?.model === model) return have;
    const nodes = new Map(model.nodes.map((n) => [n.id, n]));
    const pipes = new Map(model.pipes.map((p) => [p.id, p]));
    const edges = new Map(model.edges.map((e) => [e.id, e]));
    const ins = new Map();
    const outs = new Map();
    const add = (m, k, v) => (m.get(k) ?? m.set(k, []).get(k)).push(v);
    // Stations of one kind hand items to each other.
    const spot = (x) => (nodes.get(x)?.kind === 'station' ? `${nodes.get(x).pool} stations` : x);
    for (const [eid, f] of result.flows) {
        const e = {...f, id: eid, belt: edges.get(eid)?.slowest ?? null};
        if (f.to) add(ins, spot(f.to), e);
        if (f.from) add(outs, spot(f.from), e);
    }
    const made = {model, nodes, pipes, ins, outs, spot};
    kept.set(result, made);
    return made;
}

/**
 * @returns null when the machine runs at full speed, else { path, root }.
 *   path: machine ids from the one asked about to the last one before the cause.
 *   root: { kind, item, ... }
 *     'belt'    a belt run is full and more is waiting: { belt, cap }
 *     'pipe'    the pipes let too little through: { pipe }
 *     'made'    everything that makes the item runs at full speed: { makers, perMin }
 *     'taken'   everything that takes the item has enough: { takers }
 *     'open'    no belt or pipe brings (side 'in') or takes (side 'out') the item: { side, node }
 *     'stuck'   a belt is blocked by an item that nothing after it takes: { belt, stuck }
 *     'storage' the containers behind it are full: { takers }
 *     'off'     a machine is switched off, unpowered or without a recipe: { node, reason }
 *     'loop'    the machines wait for each other: { node }
 */
export function causeOf(model, result, id) {
    const {nodes, pipes, ins, outs, spot} = lookupsOf(model, result);
    const isMaker = (x) => result.makers.has(x);
    const path = [];
    let at = id;
    for (; ;) {
        const m = result.makers.get(at);
        if (!m || m.rate >= SLOW) return path.length ? {path, root: {kind: 'made', item: null, makers: [at], perMin: null}} : null;
        if (path.includes(at)) return {path, root: {kind: 'loop', item: m.limit?.item ?? null, node: at}};
        path.push(at);
        const {side, item, reason} = m.limit ?? {side: 'off', reason: 'unknown'};
        if (side === 'off') return {path, root: {kind: 'off', item: null, node: at, reason}};
        const found = side === 'in' ? upstream(at, item) : downstream(at, item);
        if (found.root) return {path, root: {item, ...found.root}};
        at = found.next;
    }

    function upstream(start, item) {
        const makers = new Set();
        const seen = new Set([start]);
        const queue = [start];
        let any = false;
        while (queue.length) {
            const x = queue.shift();
            const net = pipes.get(x);
            for (const e of ins.get(x) ?? []) {
                const brings = e.offer[item] > 0;
                if (net && !brings) continue;
                const other = Object.keys(e.offer).filter((i) => i !== item && e.offer[i] > 0);
                if (e.offered > 0.01 && e.total < 0.01 && other.length && (brings || x === start)) return {root: {kind: 'stuck', belt: e.belt ?? e.id, stuck: other[0]}};
                if (!brings) continue;
                any = true;
                if (e.full && e.backedUp) return {root: {kind: 'belt', belt: e.belt ?? e.id, cap: e.cap}};
                if (!e.from || seen.has(spot(e.from))) continue;
                seen.add(spot(e.from));
                if (isMaker(e.from)) makers.add(e.from);
                else queue.push(spot(e.from));
            }
            // A source here could give more, yet the taker goes short: the pipes are in the way.
            if (net && [...makers].some((k) => result.makers.get(k).limit?.side === 'out' && result.makers.get(k).limit.item === item)) return {root: {kind: 'pipe', pipe: x}};
        }
        if (!any && !(ins.get(start) ?? []).some((e) => e.from)) return {root: {kind: 'open', side: 'in', node: start}};
        const slow = [...makers].filter((k) => result.makers.get(k).rate < SLOW);
        if (slow.length) return {next: worst(slow, 'out', item)};
        // Nothing offers it at all: look for a machine that would make it, had it run.
        if (!makers.size) {
            const idle = idleMakers(start, item);
            if (idle.length) return {next: worst(idle, 'out', item)};
            return {root: {kind: 'open', side: 'in', node: start}};
        }
        const perMin = [...makers].reduce((a, k) => a + (nodes.get(k).out.find(([i]) => i === item)?.[1] ?? 0), 0);
        return {root: {kind: 'made', makers: [...makers], perMin}};
    }

    function idleMakers(start, item) {
        const seen = new Set([start]);
        const queue = [start];
        const out = [];
        while (queue.length) for (const e of ins.get(queue.shift()) ?? []) {
            const from = e.from && spot(e.from);
            if (!from || seen.has(from)) continue;
            seen.add(from);
            if (!isMaker(from)) queue.push(from);
            else if (nodes.get(from).out.some(([i]) => i === item) || nodes.get(from).off) out.push(from);
        }
        return out;
    }

    function downstream(start, item) {
        const takers = new Set();
        const stores = [];
        const seen = new Set([start]);
        const queue = [start];
        let any = false;
        while (queue.length) {
            const x = queue.shift();
            for (const e of outs.get(x) ?? []) {
                if (!(e.offer[item] > 0)) continue;
                if (e.full && e.backedUp) return {root: {kind: 'belt', belt: e.belt ?? e.id, cap: e.cap}};
                if (!e.to) continue;
                any = true;
                const other = Object.keys(e.offer).filter((i) => i !== item && e.offer[i] > 0);
                if (e.total < 0.01 && other.length) return {root: {kind: 'stuck', belt: e.belt ?? e.id, stuck: other[0]}};
                const to = spot(e.to);
                if (seen.has(to)) continue;
                seen.add(to);
                if (isMaker(to)) takers.add(to);
                else {
                    if (nodes.get(to)?.kind === 'storage') stores.push(to);
                    queue.push(to);
                }
            }
        }
        if (!any) return {root: {kind: 'open', side: 'out', node: start}};
        // A taker held back by something else than this item is the reason less is taken.
        const slow = [...takers].filter((k) => {
            const m = result.makers.get(k);
            return m.rate < SLOW && !(m.limit?.side === 'in' && m.limit.item === item);
        });
        if (slow.length) return {next: worst(slow, 'in', item)};
        if (!takers.size && stores.length) return {root: {kind: 'storage', takers: stores}};
        return {root: {kind: 'taken', takers: [...takers]}};
    }

    /** The machine that leaves the most of this item unmade or untaken. */
    function worst(ids, side, item) {
        const lost = (k) => (nodes.get(k)[side].find(([i]) => i === item)?.[1] ?? 0) * (1 - result.makers.get(k).rate);
        return ids.reduce((a, b) => (lost(b) > lost(a) ? b : a));
    }
}
