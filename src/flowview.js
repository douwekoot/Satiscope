// Factory simulator, part 6: one save as the Map's Predicted speed layer. Pure: save objects and a RecipeBook in, plain
// JSON out (GET /api/flow). Every machine with its predicted speed, what holds it back and the way there along the
// belts; every belt with its flow; every cause with the machines it slows. src/flowworker.js runs it off the main thread.
import {flowGraph} from './flowgraph.js';
import {solveFlow} from './flowsolve.js';
import {causeOf} from './flowcause.js';
import {BELT} from './model.js';
import {lineHeights, linePath} from './save.js';

const STOCK_MIN = 5; // the game measures productivity over about 5 minutes, so container stock counts for that long
const FULL = 0.95; // a held back machine from here up is shown as full speed
const FINE = new Set(['taken', 'storage']); // enough is made: backed up, not a problem
const MAX_ENDS = 20; // ways drawn to the sources of one item
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const whole = (v) => Math.round(v).toLocaleString('en-US');
const capital = (s) => s[0].toUpperCase() + s.slice(1);

function group(list, key) {
    const m = new Map();
    for (const e of list) if (e[key]) (m.get(e[key]) ?? m.set(e[key], []).get(e[key])).push(e);
    return m;
}

/** Finds the way from one building to another along the belts, pipes and train stations: a list of steps. */
function wayFinder(model, result) {
    const nodes = new Map(model.nodes.map((n) => [n.id, n]));
    const into = group(model.edges, 'to');
    const outOf = group(model.edges, 'from');
    const index = new Map(model.edges.map((e, i) => [e.id, i]));
    const ports = new Map(); // node -> [[pipe network, port], ...]
    for (const p of model.pipes) for (const t of p.ports) (ports.get(t.node) ?? ports.set(t.node, []).get(t.node)).push([p, t]);
    const stations = model.nodes.filter((n) => n.kind === 'station' && !n.idle && (into.has(n.id) || outOf.has(n.id) || ports.has(n.id)));

    // The pipe pieces between two joints of one network.
    const pieces = (p, from, to) => {
        const prev = new Map([[from, null]]);
        const queue = [from];
        while (queue.length && !prev.has(to)) {
            const at = queue.shift();
            for (const l of p.links) for (const [a, b] of [[l.a, l.b], [l.b, l.a]]) {
                if (a !== at || prev.has(b)) continue;
                prev.set(b, [a, l.id]);
                queue.push(b);
            }
        }
        const out = [];
        for (let at = to; prev.get(at); at = prev.get(at)[0]) out.push(prev.get(at)[1]);
        return out;
    };
    const steps = (at, up, item, strict, wanted) => {
        const out = [];
        for (const e of (up ? into : outOf).get(at) ?? []) {
            if (strict && item && !(result.flows.get(e.id)?.offer?.[item] > 0) && !wanted(null, e)) continue;
            out.push([up ? e.from : e.to, {belt: index.get(e.id)}, e]);
        }
        for (const [p, t] of ports.get(at) ?? []) {
            if ((item && p.fluid !== item) || (nodes.get(at)?.kind !== 'storage' && t.dir !== (up ? 'in' : 'out'))) continue;
            for (const u of p.ports) if (u.node !== at && u.dir !== t.dir) out.push([u.node, {pipes: [p, t.joint, u.joint]}, p]);
        }
        const here = nodes.get(at);
        if (here?.kind === 'station') for (const s of stations) if (s.id !== at && s.pool === here.pool) out.push([s.id, {train: [at, s.id]}, null]);
        return out;
    };
    const finish = (way) => way.map((s) => (s.pipes ? {pipes: pieces(...s.pipes)} : s));

    /**
     * The shortest way from `start` against the flow (`up`) or with it, until `wanted(node, edge)` holds. First only
     * along belts that carry the item, then along any.
     */
    return (start, up, item, wanted) => {
        for (const strict of item ? [true, false] : [false]) {
            const seen = new Set([start]);
            const queue = [[start, null, null]];
            for (let k = 0; k < queue.length; k++) {
                const at = queue[k];
                for (const [next, step, edge] of steps(at[0], up, item, strict, wanted)) {
                    if (wanted(next, edge)) {
                        const way = [step];
                        for (let b = at; b[1]; b = b[2]) way.push(b[1]);
                        return finish(way.reverse());
                    }
                    if (!next || seen.has(next) || result.makers.has(next) || nodes.get(next)?.kind === 'sink') continue;
                    seen.add(next);
                    queue.push([next, step, at]);
                }
            }
        }
        return [];
    };
}

const tierOf = (cap) => Object.keys(BELT).find((t) => BELT[t] === cap);
const beltName = (e) => `${tierOf(e.cap) ? `Mk.${tierOf(e.cap)} ` : ''}${/Lift/i.test(e.slowest ?? e.id) ? 'lift' : 'belt'}`;

/** What a cause is called and one sentence about it. `last`: the machine before the cause, `ends`: its sources or takers. */
function wording(root, {item, stuck, belt, last, off, ends}) {
    switch (root.kind) {
        case 'belt':
            return [`${belt} full at ${whole(root.cap)} /min`, `This ${belt} is full at ${whole(root.cap)} /min with more ${item} waiting.`];
        case 'stuck':
            return [`${belt} blocked by ${stuck}`, `This ${belt} is filled with ${stuck} that nothing after it takes, so ${item} can't get through.`];
        case 'pipe':
            return [`Pipes carry too little ${item}`, `The pipes let too little ${item} through.`];
        case 'made':
            if (!item) return [`${last.name} runs at full speed`, 'The machine before it already runs at full speed.'];
            return [`Not enough ${item}`, ends.length === 1
                ? `The only source of ${item}, a ${ends[0].building} at ${whole(ends[0].clock * 100)}% clock, already runs at full speed${root.perMin ? `: ${whole(root.perMin)} /min` : ''}.`
                : `Everything that makes ${item} for this line already runs at full speed${root.perMin ? `, ${whole(root.perMin)} /min` : ''}.`];
        case 'open':
            return root.side === 'in'
                ? [`Nothing brings ${item}`, `Nothing brings ${item} to this ${last.building}.`]
                : [`Nothing takes ${item}`, `Nothing takes ${item} from this ${last.building}.`];
        case 'off':
            return root.reason === 'unpowered'
                ? [`${off.building} without power`, `This ${off.building} (${off.name}) has no power: ${off.noPower?.why === 'switch' ? `the power switch “${off.noPower.name}” is off` : off.noPower?.why === 'source' ? 'nothing feeds its circuit' : 'no wire is connected'}.`]
                : [`${off.building}: ${root.reason}`, `This ${off.building} is off: ${root.reason}.`];
        case 'taken':
            return [`Enough ${item}`, `Everything that takes ${item} has enough.`];
        case 'storage':
            return [`Storage for ${item} is full`, `Storage for ${item} is full.`];
        default:
            return ['Machines wait for each other', `The machines on this path wait for each other${item ? `, starting with ${item}` : ''}.`];
    }
}

/** The layer for one save: parsed save objects and a RecipeBook. */
export function flowView(objects, book) {
    const byId = new Map(objects.map((o) => [String(o.instanceName ?? '').replace(/^Persistent_Level:PersistentLevel\./, ''), o]));
    return viewOf(flowGraph(objects, book), book, (id) => (byId.has(id) ? linePath(byId.get(id)) : []), (id) => (byId.has(id) ? lineHeights(byId.get(id)) : null));
}

/**
 * @param model from flowGraph; book: RecipeBook; lineOf: belt or pipe id -> flat [x, y, ...] in cm
 * @returns { machines, belts, pipes, spots, causes, counts }
 *   machines: { id: { name, building, cls, z, yaw, xy, kind, state, rate, measured, clock, in: [[item, needs, gets]], limit, cause, next, way } }
 *     state: full | slow | waiting (enough is made) | unpowered | off. rate and measured: 0 to 1. xy in metres.
 *     limit: ['in' | 'out', item] that holds it back. cause: index in causes. next: the next machine towards it. way: steps to it, { belt }, { pipes: [id] } or { train: [id, id] }.
 *   belts: [{ name, ids, cap, flow, items: [[item, perMin]], state: moving | full | backed | stopped, p, z }], p in metres, along the flow;
 *     z: the height in metres of each point of p (a lone lift: its foot, then the top), null when unknown
 *   pipes: { id: p } and spots: { station id: xy } for the ways
 *   causes: [{ kind, title, text, fine?, xy, node?, belt?, ends?, way, slows: [other machine ids] }], most machines first
 */
export function viewOf(model, book, lineOf, heightsOf = () => null) {
    const result = solveFlow(model, {horizonMin: STOCK_MIN});
    const nodes = new Map(model.nodes.map((n) => [n.id, n]));
    const item = (c) => book.itemName(c) ?? c;
    const buildingOf = (c) => book.buildings.get(c)?.name ?? String(c).replace(/^Build_|_C$/g, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    const xyOf = (n) => [round(n.x / 100, 1), round(n.y / 100, 1)];
    const wayTo = wayFinder(model, result);

    const gets = new Map(); // node -> Map(item -> per minute)
    for (const f of result.flows.values()) {
        if (!f.to) continue;
        const m = gets.get(f.to) ?? gets.set(f.to, new Map()).get(f.to);
        for (const [i, v] of Object.entries(f.items)) m.set(i, (m.get(i) ?? 0) + v);
    }

    const machines = {};
    for (const [id, r] of result.makers) {
        const n = nodes.get(id);
        const m = {
            name: book.recipes.get(n.recipe)?.name ?? (n.kind !== 'generator' && n.out?.[0] ? item(n.out[0][0]) : buildingOf(n.cls)),
            building: buildingOf(n.cls), kind: n.kind, xy: xyOf(n), state: 'full',
            cls: n.cls, z: round((n.z ?? 0) / 100, 1), yaw: round(n.yaw ?? 0),
            rate: round(r.rate), measured: n.measured == null ? null : round(n.measured), clock: round(n.clock ?? 1),
        };
        const needs = (n.in ?? []).filter(([, v]) => v > 0).map(([i, v]) => [item(i), round(v), round(Math.min(v, gets.get(id)?.get(i) ?? 0))]);
        if (needs.length) m.in = needs;
        if (r.limit?.item) m.limit = [r.limit.side, item(r.limit.item)];
        machines[id] = m;
    }

    const found = new Map(); // key -> { root, last, up, slows }
    for (const [id, r] of result.makers) {
        const c = r.rate < 0.995 ? causeOf(model, result, id) : null;
        if (!c) continue;
        const {root, path} = c;
        const last = path.at(-1);
        const ends = root.makers ?? root.takers ?? [];
        const key = [root.kind, root.belt ?? root.pipe ?? root.node ?? '', root.item ?? '', ends.length ? [...ends].sort().join() : root.belt || root.pipe || root.node ? '' : last].join('|');
        if (!found.has(key)) found.set(key, {root, last, up: result.makers.get(last)?.limit?.side === 'in', slows: []});
        found.get(key).slows.push(id);
        const n = nodes.get(id);
        const m = machines[id];
        m.cause = key;
        if (n.noPower) machines[id].noPower = n.noPower;
        m.state = n.off === 'unpowered' ? 'unpowered' : n.off ? 'off' : FINE.has(root.kind) ? 'waiting' : r.rate >= FULL ? 'full' : 'slow';
        if (path.length < 2) continue;
        const up = r.limit?.side === 'in';
        const wanted = (x) => x === path[1];
        const way = wayTo(id, up, r.limit?.item, wanted);
        Object.assign(m, {next: path[1], way: way.length ? way : wayTo(id, !up, null, wanted)});
    }

    const beltIndex = new Map();
    model.edges.forEach((e, i) => beltIndex.set(e.slowest, i).set(e.id, i));
    const causes = [...found].map(([key, {root, last, up, slows}]) => {
        const ends = (root.makers ?? root.takers ?? []).filter((x) => machines[x]);
        const belt = root.belt != null ? beltIndex.get(root.belt) : undefined;
        const edge = belt != null ? model.edges[belt] : null;
        const [title, text] = wording(root, {
            item: root.item ? item(root.item) : null, stuck: root.stuck ? item(root.stuck) : null, belt: edge ? beltName(edge) : 'belt',
            last: machines[last], off: machines[root.node], ends: ends.map((x) => machines[x]),
        });
        const way = edge ? wayTo(last, up, root.item, (x, e) => e === edge)
            : ends.slice(0, MAX_ENDS).flatMap((x) => (x === last ? [] : wayTo(last, up, root.item, (y) => y === x)));
        const at = root.node ?? (ends.length === 1 ? ends[0] : last);
        return {
            key, kind: root.kind === 'off' && root.reason === 'unpowered' ? 'unpowered' : root.kind,
            title: capital(title), text: capital(text), ...(FINE.has(root.kind) ? {fine: true} : {}),
            ...(edge ? {belt} : {node: at}), xy: machines[at].xy, ...(ends.length ? {ends} : {}), way,
            slows: slows.filter((x) => x !== root.node && machines[x].state !== 'full' && machines[x].state !== 'off'),
        };
    }).sort((a, b) => b.slows.length - a.slows.length);
    const place = new Map(causes.map((c, i) => [c.key, i]));
    for (const m of Object.values(machines)) if (m.cause != null) m.cause = place.get(m.cause);
    for (const c of causes) delete c.key;

    const metres = (id) => lineOf(id).map((v) => round(v / 100, 1));
    // Heights in metres, one per point of the belt's path. A lone lift (one point) gets its foot and then the height of
    // the building it ends at, so it can be drawn straight up.
    const heightsFor = (e) => {
        const z = [];
        for (const id of e.belts) {
            const h = heightsOf(id);
            if (!h || h.length !== lineOf(id).length / 2) return null;
            z.push(...h.map((v) => round(v / 100, 1)));
        }
        if (z.length === 1) {
            const top = nodes.get(e.to)?.z ?? nodes.get(e.from)?.z;
            if (top != null) z.push(round(top / 100, 1));
        }
        return z;
    };
    const belts = model.edges.map((e) => {
        const f = result.flows.get(e.id);
        return {
            name: beltName(e), ids: e.belts, cap: Number.isFinite(e.cap) ? e.cap : null, flow: round(f?.total ?? 0),
            items: Object.entries(f?.items ?? {}).filter(([, v]) => v >= 0.005).map(([i, v]) => [item(i), round(v)]).sort((a, b) => b[1] - a[1]),
            state: (f?.total ?? 0) < 0.05 ? 'stopped' : f.full ? 'full' : f.backedUp ? 'backed' : 'moving',
            p: e.belts.flatMap(metres),
            z: heightsFor(e),
            from: e.from, to: e.to,
        };
    });
    for (const c of causes) if (c.belt != null) c.xy = middle(belts[c.belt].p) ?? c.xy;

    const pipes = {};
    const spots = {};
    for (const s of [...Object.values(machines), ...causes].flatMap((x) => x.way ?? [])) {
        for (const id of s.pipes ?? []) pipes[id] ??= metres(id);
        for (const id of s.train ?? []) spots[id] ??= xyOf(nodes.get(id));
    }
    const counts = {full: 0, slow: 0, waiting: 0, unpowered: 0, off: 0};
    for (const m of Object.values(machines)) counts[m.state]++;
    return {machines, belts, pipes, spots, causes, counts};
}

/** The point halfway along a flat [x, y, ...] path, or null. */
function middle(p) {
    if (p.length < 2) return null;
    let left = 0;
    for (let i = 2; i < p.length; i += 2) left += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    left /= 2;
    for (let i = 2; i < p.length; i += 2) {
        const d = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
        if (d >= left && d > 0) return [0, 1].map((k) => round(p[i - 2 + k] + (p[i + k] - p[i - 2 + k]) * (left / d), 1));
        left -= d;
    }
    return [p[0], p[1]];
}
