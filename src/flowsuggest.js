// Factory simulator, part 7: what to change. Takes every slow line's first cause (src/flowcause.js), tries the changes that
// could lift it in the simulator, cuts each one down to what is needed, and ranks what is left by what the whole factory
// gains. Rule-based search, pure: no files, no game. src/flowadvice.js puts the result into words.
//
// What it tries: faster belts and pipes, a higher clock, more machines on the same belts, a faster miner, power for
// machines without it, a switched off machine, and an overflow to an AWESOME Sink. Not tried: other recipes, new lines,
// other routes, trains. Belt tiers, miners and overclocking count only when the factory already uses them.
import {solveFlow, whatIf} from './flowsolve.js';
import {causeOf} from './flowcause.js';
import {BELTS, PIPES} from './doctor.js';

const SLOW = 0.995;
const FINE = new Set(['taken', 'storage']); // enough is made: no problem in itself
const NOW_MIN = 5; // as the Predicted speed layer: what the game measures covers about 5 minutes
const LATER_MIN = 60; // container stock and free room spread over an hour: does the gain last?
const TRIAL_SWEEPS = 120; // a few belts of a real factory never settle; machines have by then
const MIN_SHARE = 5e-4; // a gain under this part of the whole factory is not worth a line
const MAX_CLOCK = 2.5;
const SHARD = 0.5; // clock one power shard adds
const MORE = 5; // a trial puts up to this many machines in the place of one
const POWER_EXP = Math.log2(2.5); // the game's power use against clock speed
const MINER = /^Build_MinerMk(\d)_C$/;
const BRANCH = new Set(['splitter', 'smart', 'merger']);
const WASTE = ' overflow out'; // the belt whatIf adds to the sink
const TIER = /(?:Mk|Belt)(\d)/i;

const sum = (l) => l.reduce((a, b) => a + b, 0);
const push = (m, k, v) => (m.get(k) ?? m.set(k, []).get(k)).push(v);
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** The best of everything the factory already uses: what can be suggested without knowing the unlocked milestones. */
export function limitsOf(model) {
    const caps = model.edges.map((e) => e.cap).filter((c) => BELTS.some(([v]) => v === c));
    const miners = model.nodes.map((n) => Number(MINER.exec(n.cls)?.[1] ?? 0));
    return {
        belt: Math.max(0, ...caps),
        pipe: Math.max(0, ...model.pipes.flatMap((p) => p.links.filter((l) => l.pipe !== false && Number.isFinite(l.cap)).map((l) => l.cap))),
        miner: Math.max(0, ...miners),
        clock: model.nodes.some((n) => n.clock > 1.001) ? MAX_CLOCK : 1,
        sink: model.nodes.some((n) => n.kind === 'sink'),
    };
}

/**
 * AWESOME Sink points per item. Raw resources and liquids count 0: digging up more is no gain in itself, and neither is
 * a fuller tank. So a machine's products minus its ingredients is the value it adds. An item of a mod without known points counts as twice its ingredients.
 */
function pointsOf(model, book) {
    const points = new Map();
    for (const [c, i] of book?.items ?? []) points.set(c, i.raw ? 0 : i.points ?? 0);
    const mined = new Set(model.nodes.filter((n) => n.kind === 'extractor').flatMap((n) => n.out.map(([i]) => i)));
    for (const i of [...mined, ...(model.fluids ?? [])]) points.set(i, 0);
    for (let k = 0; k < 4; k++) for (const n of model.nodes) {
        if (n.kind !== 'machine' || !n.in.every(([i]) => points.has(i))) continue;
        const open = n.out.filter(([i]) => !points.has(i));
        const total = sum(open.map(([, v]) => v));
        const base = sum(n.in.map(([i, v]) => Math.max(1, points.get(i)) * v));
        for (const [i] of open) if (total > 0) points.set(i, (2 * base) / total);
    }
    return points;
}

/** One change set as a key, the same for the same changes in another order. */
const keyOf = (c) => JSON.stringify(['belts', 'pipes', 'clocks', 'times'].map((k) => Object.entries(c[k] ?? {}).sort()).concat([[...(c.on ?? [])].sort(), [...(c.overflow ?? [])].sort()]));

/** Two change sets together; where both change the same thing the larger one counts. */
export function together(a, b) {
    const most = (x = {}, y = {}) => {
        const out = {...x};
        for (const [k, v] of Object.entries(y)) out[k] = Math.max(out[k] ?? 0, v);
        return out;
    };
    const all = (x = [], y = []) => [...new Set([...x, ...y])];
    return {
        belts: most(a.belts, b.belts), pipes: most(a.pipes, b.pipes), clocks: most(a.clocks, b.clocks), times: most(a.times, b.times),
        on: all(a.on, b.on), overflow: all(a.overflow, b.overflow),
    };
}

/**
 * @param model from flowGraph; book: RecipeBook (item points and power use; without it gains count in machines)
 * @param opts { limits, budgetMs, keep, now: clock for the time budget }
 * @returns {
 *   base: { machines, full, value, mw, settled, restless },   // value: AWESOME Sink points added per minute
 *                                        // restless: machines whose speed keeps swinging in the simulation; no gain counts them
 *   suggestions: [{
 *     change,            // for whatIf
 *     steps: [{ kind: belt | pipe | clock | machines | miner | power | resume | overflow, ... }],   // in the order of the causes
 *     problem: { kind, item }, xy,       // the cause it started from; cm
 *     now, later: { share, value, mw, machines, items: [[item, perMin]] },
 *                        // gain now and once container stock no longer helps. share: of the whole factory's production and
 *                        // power, the rank; machines: full machines' worth of work; items: what is left over more or less
 *     faster: [id], slower: [id], draw,  // machines at least 5 points faster or slower; extra power use in MW
 *     cost: { belts, pipes, shards, machines, miners, sinks, links },
 *     or: [{ steps, change, now, later, cost }],   // other ways to lift the same cause, or a smaller version
 *     checked }],        // calculated again from an empty factory with the same result; null when the time ran out
 *   plan: [{ at, share }],               // suggestions one after another, each on top of the ones before it
 *   skipped: { reason: count }, problems, tried, complete }   // complete: false when the time ran out
 */
export function suggestFlow(given, book = null, {limits = limitsOf(given), budgetMs = 120000, keep = 12, now = Date.now} = {}) {
    const model = {...given, nodes: given.nodes.map((n) => (n.in && !n.clock ? {...n, clock: 1} : n))};
    const start = now();
    const late = (part) => now() - start > budgetMs * part;
    const points = pointsOf(model, book);
    const nodes = new Map(model.nodes.map((n) => [n.id, n]));
    const edges = new Map(model.edges.map((e) => [e.id, e]));
    const runOf = new Map(model.edges.flatMap((e) => [[e.slowest, e.id], [e.id, e.id]]));
    const outsOf = new Map();
    for (const e of model.edges) push(outsOf, e.from, e);
    const intoSink = new Set(model.edges.filter((e) => nodes.get(e.to)?.kind === 'sink').map((e) => e.id));
    const skipped = {};
    const skip = (why) => {
        skipped[why] = (skipped[why] ?? 0) + 1;
    };
    let tried = 0;

    // ---- what a state of the factory is worth ----
    const mwOf = (n) => book?.buildings?.get(n.cls)?.mw ?? 0;
    /** `like`: a result whose rate counts for the machines in `skip`, whose own rate keeps swinging in the simulation. */
    const measure = (m, r, skip = new Set(), like = null) => {
        const out = {value: 0, mw: 0, work: 0, draw: 0, net: new Map(), rates: new Map()};
        for (const n of m.nodes) {
            if (!r.makers.has(n.id)) continue;
            const still = !skip.has(n.id) || !like;
            const as = still ? n : nodes.get(n.id);
            const rate = (still ? r : like).makers.get(n.id).rate;
            const size = (as.clock ?? 1) * (as.times ?? 1);
            out.rates.set(n.id, rate * size);
            out.work += rate * size;
            if (n.kind === 'generator') out.mw += rate * size * mwOf(n);
            else out.draw += rate * (as.times ?? 1) * mwOf(n) * (as.clock ?? 1) ** POWER_EXP;
            for (const [side, sign] of [['in', -1], ['out', 1]]) for (const [i, v] of as[side]) {
                out.net.set(i, (out.net.get(i) ?? 0) + sign * v * rate);
                out.value += sign * v * rate * (points.get(i) ?? 0);
            }
        }
        // What an added overflow throws away is no gain.
        for (const [id, f] of r.flows) if (id.endsWith(WASTE)) for (const [i, v] of Object.entries(f.items)) {
            out.net.set(i, (out.net.get(i) ?? 0) - v);
            out.value -= v * (points.get(i) ?? 0);
        }
        return out;
    };
    const solve = (m, minutes, from) => {
        tried++;
        return solveFlow(m, from ? {horizonMin: minutes, from, maxSweeps: TRIAL_SWEEPS, quick: true} : {horizonMin: minutes});
    };
    const states = new Map(); // minutes -> the factory as it is
    const baseAt = (minutes) => {
        if (!states.has(minutes)) {
            const result = solve(model, minutes);
            states.set(minutes, {model, result, is: measure(model, result)});
        }
        return states.get(minutes);
    };
    const base = baseAt(NOW_MIN);
    const gainOf = (is, was) => {
        const value = is.value - was.value;
        const mw = is.mw - was.mw;
        const work = is.work - was.work;
        const share = was.value > 0 || was.mw > 0
            ? (was.value > 0 ? value / was.value : 0) + (was.mw > 0 ? mw / was.mw : 0)
            : was.work > 0 ? work / was.work : work;
        return {share, value, mw, machines: work};
    };
    /** The factory with a change, worked out from the state `from`. */
    const known = new Map(); // changes tried on the factory as it is
    const apply = (change, from, minutes = NOW_MIN) => {
        const key = from && !from.change ? `${minutes} ${keyOf(change)}` : null;
        if (known.has(key)) return known.get(key);
        const m = whatIf(model, change);
        const result = solve(m, minutes, from?.result);
        const was = baseAt(minutes);
        const is = measure(m, result, new Set([...was.result.restless, ...result.restless]), was.result);
        const out = {change, model: m, result, is, gain: gainOf(is, was.is)};
        if (key) known.set(key, out);
        if (known.size > 80) known.delete(known.keys().next().value);
        return out;
    };

    // ---- the causes, each with the machines it holds back ----
    const problems = new Map();
    for (const [id, m] of base.result.makers) {
        if (m.rate >= SLOW) continue;
        const c = causeOf(model, base.result, id);
        if (!c) continue;
        const {root} = c;
        const key = JSON.stringify([root.kind, root.belt ?? root.pipe ?? root.node ?? null, root.item ?? null, [...(root.makers ?? root.takers ?? [])].sort()]);
        const p = problems.get(key) ?? problems.set(key, {root, slows: [], lost: 0}).get(key);
        p.slows.push(id);
        p.lost += (1 - m.rate) * Math.max(0.1, Math.abs(sum(nodes.get(id).out.map(([i, v]) => v * (points.get(i) ?? 0)))));
    }

    // ---- the changes that could lift a cause, as large as they can get ----
    const minerTier = (n) => Number(MINER.exec(n.cls)?.[1] ?? 0);
    const wider = (id) => {
        const cap = limits.belt;
        return cap > edges.get(id).cap ? {belts: {[id]: cap}} : null;
    };
    /** Ways for these machines to do more, as [name, change]. */
    const stronger = (ids, state) => {
        const ways = [];
        const at = new Map(state.model.nodes.map((n) => [n.id, n]));
        const each = (f) => Object.fromEntries(ids.map((id) => [id, f(at.get(id), nodes.get(id))]).filter(([, v]) => v));
        const slow = each((n) => (n.clock < 0.999 ? 1 : 0));
        if (Object.keys(slow).length) ways.push({clocks: slow});
        const fast = each((n) => (n.clock < limits.clock - 0.001 ? limits.clock : 0));
        if (limits.clock > 1 && Object.keys(fast).length) ways.push({clocks: fast});
        const miners = each((n, was) => (minerTier(was) && minerTier(was) < limits.miner && !(n.times > 1) ? 2 ** (limits.miner - minerTier(was)) : 0));
        if (Object.keys(miners).length) ways.push({times: miners});
        const more = each((n) => ((n.kind === 'machine' || /WaterPump/i.test(n.cls)) && !(n.times > 1) ? MORE : 0));
        if (Object.keys(more).length) ways.push({times: more});
        return ways;
    };
    const sinkable = (item) => limits.sink && !model.fluids?.includes(item);
    /**
     * Where an overflow can take the item that blocks a belt: past the splitters after it, on a run that only this item
     * goes to, else on the blocked belt itself. On a mixed belt the item would block the way on again.
     */
    const relief = (id, item, state) => {
        const alone = [];
        const been = new Set([id]);
        for (const at of been) for (const e of BRANCH.has(nodes.get(edges.get(at).to)?.kind) ? outsOf.get(edges.get(at).to) ?? [] : []) {
            const offer = state.result.flows.get(e.id)?.offer ?? {};
            if (been.has(e.id) || !(offer[item] > 0)) continue;
            been.add(e.id);
            if (Object.entries(offer).every(([i, v]) => i === item || !(v > 0))) alone.push(e.id);
        }
        return [...alone.slice(0, 2), id].filter((x) => !intoSink.has(x));
    };
    const waysOut = (root, last, state) => {
        switch (root.kind) {
            case 'belt':
            case 'stuck': {
                const id = runOf.get(root.belt);
                if (!id) return [];
                if (root.kind === 'belt') return [wider(id)].filter(Boolean);
                return sinkable(root.stuck) ? relief(id, root.stuck, state).map((x) => ({overflow: [x]})) : [];
            }
            case 'pipe':
                return limits.pipe > PIPES[0][0] ? [{pipes: {[root.pipe]: limits.pipe}}] : [];
            case 'made':
                return stronger(root.makers, state);
            case 'off': {
                const n = nodes.get(root.node);
                if (!n || !(n.in.length || n.out.length)) return [];
                if (n.off === 'paused') return [{on: [n.id]}];
                if (n.off !== 'unpowered') return [];
                return [{on: n.grid ? model.nodes.filter((x) => x.off === 'unpowered' && x.grid === n.grid).map((x) => x.id) : [n.id]}];
            }
            case 'taken':
            case 'storage': {
                // Enough of this is made, but the machine makes something else too: a byproduct that stops it.
                const n = nodes.get(last);
                if (!n || n.out.length < 2 || !sinkable(root.item)) return [];
                const outs = model.edges.filter((e) => e.from === last && state.result.flows.get(e.id)?.offer?.[root.item] > 0 && !intoSink.has(e.id));
                return outs.length ? [{overflow: [outs[0].id]}] : [];
            }
            default:
                return [];
        }
    };
    const why = (root) => ({
        belt: 'the belt is already the fastest in use', stuck: 'a blocked belt without an AWESOME Sink to clear it', pipe: 'the pipe is already the widest in use',
        made: 'the source is already as fast as it gets', off: 'no recipe or fuel known', open: 'nothing is connected', loop: 'machines wait for each other',
    }[root.kind] ?? 'nothing to change');

    /** The machine of a problem that still loses the most, and what stops it now. */
    const nextCause = (slows, state) => {
        const lost = (id) => (1 - (state.result.makers.get(id)?.rate ?? 1)) * (nodes.get(id).in.length + nodes.get(id).out.length ? 1 : 0);
        const id = slows.reduce((a, b) => (lost(b) > lost(a) + 1e-6 ? b : a));
        if (state.result.makers.get(id).rate >= SLOW) return null;
        const c = causeOf(state.model, state.result, id);
        return c && {root: c.root, last: c.path.at(-1)};
    };

    // ---- cut a change down to what is used ----
    const used = (state) => {
        const c = state.change;
        const out = {...c, belts: {}, pipes: {}, clocks: {}, times: {}};
        for (const id of Object.keys(c.belts ?? {})) {
            const flow = state.result.flows.get(id)?.total ?? 0;
            const tier = BELTS.find(([cap]) => cap >= flow - 0.01 && cap <= c.belts[id])?.[0] ?? c.belts[id];
            if (tier > edges.get(id).cap) out.belts[id] = tier;
        }
        for (const [id, cap] of Object.entries(c.pipes ?? {})) out.pipes[id] = cap;
        for (const id of new Set([...Object.keys(c.clocks ?? {}), ...Object.keys(c.times ?? {})])) {
            const n = nodes.get(id);
            const clock = c.clocks?.[id] ?? n.clock;
            const need = state.result.makers.get(id).rate * clock * (c.times?.[id] ?? 1); // in machines at 100%
            if (c.times?.[id]) {
                const step = MINER.test(n.cls) ? [2, 4].find((t) => t * clock >= need - 0.01) ?? c.times[id] : Math.ceil(need / clock - 0.01);
                if (step > 1 && need > clock * 1.005) out.times[id] = step;
                else if (c.clocks?.[id] && need > n.clock * 1.005) out.clocks[id] = Math.min(clock, Math.ceil(need * 100 - 0.01) / 100);
                if (out.times[id] && c.clocks?.[id]) out.clocks[id] = clock;
            } else if (need > n.clock * 1.005) out.clocks[id] = Math.min(clock, Math.ceil(need * 100 - 0.01) / 100);
        }
        return out;
    };
    /** The same extra output from as few machines as possible, instead of a little from each. */
    const fewer = (state, field) => {
        const c = state.change;
        const ids = Object.keys(c[field] ?? {}).filter((id) => !MINER.test(nodes.get(id).cls) || field === 'clocks');
        if (ids.length < 2) return null;
        const groups = new Map();
        for (const id of ids) push(groups, `${nodes.get(id).cls} ${nodes.get(id).recipe ?? nodes.get(id).out[0]?.[0]}`, id);
        const out = {...c[field]};
        for (const l of groups.values()) {
            const clockOf = (id) => c.clocks?.[id] ?? nodes.get(id).clock;
            const extra = (id) => (field === 'clocks' ? state.result.makers.get(id).rate * clockOf(id) - nodes.get(id).clock : (state.result.makers.get(id).rate * c.times[id] - 1) * clockOf(id));
            let left = sum(l.map((id) => Math.max(0, extra(id))));
            for (const id of l.sort((a, b) => extra(b) - extra(a) || (a < b ? -1 : 1))) {
                delete out[id];
                if (left < 0.005) continue;
                const was = nodes.get(id).clock;
                if (field === 'clocks') {
                    const to = Math.min(limits.clock, Math.ceil((was + left) * 100 - 0.01) / 100);
                    if (to > was) out[id] = to;
                    left -= to - was;
                } else {
                    const n = Math.min(MORE - 1, Math.ceil(left / clockOf(id) - 0.01));
                    out[id] = n + 1;
                    left -= n * clockOf(id);
                }
            }
        }
        return {...c, [field]: out};
    };
    const parts = (c) => ['belts', 'pipes', 'clocks', 'times'].flatMap((k) => Object.entries(c[k] ?? {}).map(([id, v]) => ({[k]: {[id]: v}})))
        .concat(c.on?.length ? [{on: c.on}] : [], (c.overflow ?? []).map((id) => ({overflow: [id]})));
    const cut = (state) => {
        let best = state;
        const good = (s, part = 0.97) => s.gain.share >= best.gain.share * part && s.gain.share > 0;
        for (let k = 0; k < 2; k++) {
            const small = used(best);
            if (keyOf(small) === keyOf(best.change)) break;
            const s = apply(small, base);
            if (!good(s)) break;
            best = s;
        }
        for (const field of ['clocks', 'times']) {
            const f = fewer(best, field);
            if (!f || keyOf(f) === keyOf(best.change)) continue;
            const s = apply(f, base);
            if (good(s)) best = s;
        }
        // Leave out whatever makes no difference.
        let list = parts(best.change);
        if (list.length > 1 && list.length <= 12) for (const p of [...list].reverse()) {
            if (list.length < 2 || late(0.6)) break;
            const rest = list.filter((x) => x !== p);
            const s = apply(rest.reduce(together, {}), base);
            if (!good(s, 0.985)) continue;
            best = s;
            list = rest;
        }
        return best;
    };

    // ---- follow each problem: lift its cause, look what stops it next, up to four changes deep ----
    const found = new Map(); // key -> suggestion
    const addTo = (list, state, problem) => {
        const key = keyOf(state.change);
        if (!parts(state.change).length) return;
        const old = found.get(key);
        if (old) {
            old.problems.add(problem);
            return;
        }
        found.set(key, {...state, problems: new Set([problem])});
        list.push(key);
    };
    const ordered = [...problems.values()].sort((a, b) => b.lost - a.lost);
    let complete = true;
    let seen = 0;
    for (const p of ordered) {
        if (late(0.6)) {
            complete = false;
            break;
        }
        seen++;
        const first = nextCause(p.slows, base) ?? {root: p.root, last: p.slows[0]};
        const starts = waysOut(p.root, p.slows.find((id) => causeOf(model, base.result, id)?.path.length === 1) ?? first.last, base);
        if (!starts.length) {
            if (!FINE.has(p.root.kind)) skip(why(p.root));
            continue;
        }
        const before = found.size;
        for (const way of starts) {
            let state = apply(way, base);
            let best = state;
            for (let depth = 1; depth < 4 && !late(0.6); depth++) {
                const c = nextCause(p.slows, state);
                if (!c) break;
                // The first way that is not in the change yet; clocks before machines, as in the first step.
                const next = waysOut(c.root, c.last, state).map((w) => together(state.change, w)).find((w) => keyOf(w) !== keyOf(state.change));
                if (!next) break;
                state = apply(next, state);
                if (state.gain.share > best.gain.share * 1.1 + 1e-5) best = state;
            }
            if (!(best.gain.share > MIN_SHARE) && !(best.gain.machines > 0.2 && best.gain.share > 0)) continue;
            addTo([], cut(best), p);
        }
        if (found.size === before && ![...found.values()].some((s) => s.problems.has(p))) skip('no change that helps');
    }

    // ---- does it last, and which of the ways to lift one cause is best ----
    const costOf = (c) => {
        const cost = {belts: 0, pipes: 0, shards: 0, machines: 0, miners: 0, sinks: (c.overflow ?? []).length, links: (c.on ?? []).length ? 1 : 0};
        for (const [id, cap] of Object.entries(c.belts ?? {})) cost.belts += piecesOf(edges.get(id), cap);
        for (const [id, cap] of Object.entries(c.pipes ?? {})) cost.pipes += model.pipes.find((x) => x.id === id).links.filter((l) => l.pipe !== false && l.cap < cap).length;
        const shards = (clock) => Math.max(0, Math.ceil((clock - 1) / SHARD - 1e-6));
        for (const [id, v] of Object.entries(c.clocks ?? {})) cost.shards += shards(v) - shards(nodes.get(id).clock);
        for (const [id, n] of Object.entries(c.times ?? {})) {
            if (MINER.test(nodes.get(id).cls)) cost.miners++;
            else cost.machines += n - 1;
        }
        return cost;
    };
    const effort = (c) => c.belts * 0.2 + c.pipes * 0.3 + c.shards * 1.5 + c.machines * 2 + c.miners * 2 + c.sinks * 4 + c.links * 2 + 1;
    const items = (is, was) => [...is.net].map(([i, v]) => [i, v - (was.net.get(i) ?? 0)]).filter(([, v]) => Math.abs(v) >= 0.05)
        .sort((a, b) => Math.abs(b[1]) * (points.get(b[0]) || 0.01) - Math.abs(a[1]) * (points.get(a[0]) || 0.01)).map(([i, v]) => [i, round(v)]);
    const pack = (g, is, was) => ({share: g.share, value: round(g.value), mw: round(g.mw), machines: round(g.machines), items: items(is, was)});
    const rank = (s) => Math.min(s.now.share, s.later?.share ?? s.now.share);
    const finish = (s) => {
        const later = late(0.8) ? null : apply(s.change, baseAt(LATER_MIN), LATER_MIN);
        const diff = [...s.is.rates].map(([id, v]) => [id, v - (base.is.rates.get(id) ?? 0)]);
        return {
            change: s.change, steps: stepsOf(s), now: pack(s.gain, s.is, base.is), later: later && pack(later.gain, later.is, baseAt(LATER_MIN).is),
            faster: diff.filter(([, v]) => v > 0.05).map(([id]) => id), slower: diff.filter(([, v]) => v < -0.05).map(([id]) => id),
            draw: round(s.is.draw - base.is.draw, 1), cost: costOf(s.change), problems: s.problems,
        };
    };
    const stepsOf = ({change: c, result}) => {
        const steps = [];
        for (const [id, cap] of Object.entries(c.belts ?? {})) {
            const e = edges.get(id);
            steps.push({kind: 'belt', run: id, from: e.cap, to: cap, pieces: piecesOf(e, cap), flow: round(result.flows.get(id).total, 1), between: [e.from, e.to], items: Object.keys(result.flows.get(id).items)});
        }
        for (const [id, cap] of Object.entries(c.pipes ?? {})) steps.push({kind: 'pipe', network: id, item: model.pipes.find((x) => x.id === id).fluid, to: cap, pieces: costOf({pipes: {[id]: cap}}).pipes});
        const alike = new Map(); // the same change on the same kind of machine is one step
        for (const [id, clock] of Object.entries(c.clocks ?? {})) push(alike, `clock|${nodes.get(id).cls}|${nodes.get(id).recipe ?? ''}|${nodes.get(id).out[0]?.[0]}|${nodes.get(id).clock}|${clock}`, id);
        for (const [id, n] of Object.entries(c.times ?? {})) push(alike, `${MINER.test(nodes.get(id).cls) ? 'miner' : 'machines'}|${nodes.get(id).cls}|${nodes.get(id).recipe ?? ''}|${nodes.get(id).out[0]?.[0]}|${n}`, id);
        for (const [key, ids] of alike) {
            const kind = key.split('|')[0];
            const n = nodes.get(ids[0]);
            const at = {kind, ids, cls: n.cls, recipe: n.recipe ?? null, item: n.out[0]?.[0] ?? null};
            if (kind === 'clock') steps.push({...at, from: n.clock, to: c.clocks[ids[0]]});
            else if (kind === 'miner') steps.push({...at, to: `Build_MinerMk${minerTier(n) + Math.log2(c.times[ids[0]])}_C`});
            else steps.push({...at, more: c.times[ids[0]] - 1});
        }
        const on = (c.on ?? []).filter((id) => nodes.get(id).off === 'unpowered');
        const resume = (c.on ?? []).filter((id) => nodes.get(id).off === 'paused');
        if (on.length) steps.push({kind: 'power', ids: on});
        if (resume.length) steps.push({kind: 'resume', ids: resume});
        for (const id of c.overflow ?? []) {
            const out = result.flows.get(`${id}${WASTE}`);
            steps.push({kind: 'overflow', run: id, items: Object.entries(out?.items ?? {}).map(([i, v]) => [i, round(v)]), between: [edges.get(id).from, edges.get(id).to]});
        }
        return steps;
    };

    // Ways to lift the same cause go together, the best first; of two with nearly the same gain the easier one leads.
    const groups = [];
    for (const s of [...found.values()].sort((a, b) => b.gain.share - a.gain.share)) {
        const same = groups.find((g) => g.some((x) => [...x.problems].some((p) => s.problems.has(p))));
        if (same) same.push(s);
        else groups.push([s]);
    }
    const score = (s) => rank(s) * (1 - Math.min(0.3, effort(s.cost) / 200));
    const chosen = [];
    for (const g of groups) {
        if (chosen.length >= keep) break;
        const list = g.slice(0, 4).map(finish);
        const good = list.filter((s) => rank(s) >= MIN_SHARE || (rank(s) > 0 && s.now.machines > 0.2)).sort((a, b) => score(b) - score(a));
        if (!good.length) {
            skip('the gain is gone within the hour');
            continue;
        }
        const [s, ...or] = good;
        chosen.push({...s, or: or.map((x) => ({steps: x.steps, change: x.change, now: x.now, later: x.later, cost: x.cost}))});
    }
    chosen.sort((a, b) => score(b) - score(a));

    // ---- one after another: what each still adds once the ones before it are done ----
    const plan = [];
    let state = base;
    let done = {};
    const queue = chosen.map((s, at) => ({at, add: s.now.share, fresh: true}));
    while (queue.length && plan.length < 8 && !late(0.85)) {
        queue.sort((a, b) => b.add - a.add);
        const top = queue[0];
        if (top.add < MIN_SHARE) break;
        if (!top.fresh) {
            const s = apply(together(done, chosen[top.at].change), state);
            Object.assign(top, {add: s.gain.share - (state.gain?.share ?? 0), fresh: true, state: s});
            continue;
        }
        queue.shift();
        state = top.state ?? apply(chosen[top.at].change, base);
        done = state.change;
        plan.push({at: top.at, share: top.add});
        for (const q of queue) Object.assign(q, {fresh: false, state: null});
    }

    // What adds nothing after the others and changes the same things as one of them is a smaller version of it.
    const targets = (c) => new Set([...['belts', 'pipes', 'clocks', 'times'].flatMap((k) => Object.keys(c[k] ?? {})), ...(c.on ?? []), ...(c.overflow ?? [])]);
    const planned = new Set(plan.map((p) => chosen[p.at]));
    const kept = chosen.filter((s) => {
        if (planned.has(s) || !plan.length) return true;
        const mine = targets(s.change);
        const big = [...planned].find((x) => [...targets(x.change)].some((id) => mine.has(id)));
        if (big && big.or.length < 3) big.or.push({steps: s.steps, change: s.change, now: s.now, later: s.later, cost: s.cost});
        return !big;
    });
    for (const p of plan) p.of = chosen[p.at];

    // ---- the answers once more from an empty factory ----
    for (const s of kept) {
        s.checked = null; // no time left
        if (late(1)) continue;
        const fresh = apply(s.change, null);
        const same = Math.abs(fresh.gain.share - s.now.share) <= Math.max(MIN_SHARE, s.now.share * 0.05);
        s.checked = same;
        if (!same) s.now = pack(fresh.gain, fresh.is, base.is);
    }
    const suggestions = kept.filter((s) => s.now.share > 0).map(({problems: ps, ...s}) => {
        const [p] = [...ps].sort((a, b) => b.lost - a.lost);
        const spot = nodes.get(p.root.node ?? edges.get(runOf.get(p.root.belt))?.from ?? p.root.makers?.[0] ?? p.slows[0]) ?? nodes.get(p.slows[0]);
        return {...s, problem: {kind: p.root.kind, item: p.root.item ?? null}, xy: [spot.x ?? 0, spot.y ?? 0]};
    });
    const at = new Map(suggestions.map((s, k) => [s.change, k]));
    const rates = [...base.result.makers.values()];
    return {
        base: {machines: rates.length, full: rates.filter((m) => m.rate >= SLOW).length, value: round(base.is.value), mw: round(base.is.mw), settled: base.result.settled, restless: base.result.restless.size},
        suggestions, plan: plan.filter((x) => at.has(x.of.change)).map((x) => ({at: at.get(x.of.change), share: x.share})),
        skipped, problems: ordered.length, followed: seen, tried, complete,
    };
}

/** Belts and lifts in a run that are slower than `cap`. */
const piecesOf = (e, cap) => Math.max(1, e.belts.filter((id) => (BELTS[Number(TIER.exec(id)?.[1]) - 1]?.[0] ?? 0) < cap).length);
