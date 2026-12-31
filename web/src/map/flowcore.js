// Predicted speed layer, the part without React or canvas: the simulator's answer (GET /api/flow, src/flowview.js)
// joined to the live model, the list of causes, and the ways to light up on the map.
import {isStopped} from './zoom.js';

const box0 = (p) => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 1 < p.length; i += 2) {
        b[0] = Math.min(b[0], p[i]);
        b[1] = Math.min(b[1], p[i + 1]);
        b[2] = Math.max(b[2], p[i]);
        b[3] = Math.max(b[3], p[i + 1]);
    }
    return b;
};
const lengthOf = (p) => {
    let n = 0;
    for (let i = 2; i + 1 < p.length; i += 2) n += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    return n;
};
const HELD = new Set(['slow', 'unpowered']); // counted on an area's icon

/** The layer's data for one answer: { saved, units, unitById, belts, pipes, spots, causes, heldByArea, counts }. */
export function prepFlow(view, M) {
    if (!view?.machines) return null;
    const units = [];
    const unitById = new Map();
    const areaAt = ([x, y]) => M.areas.find((a) => x >= a.box[0] && x <= a.box[2] && y >= a.box[1] && y <= a.box[3])?.id ?? null;
    const add = (id, kind, live, p, sel = id) => {
        const xy = live?.xy ?? p.xy;
        const o = live ? {...live, id: sel, kind} : {id, kind, name: p.building, recipe: p.name, state: 'off', speed: Math.round(p.clock * 100), xy, saved: true};
        const u = {id, sel, xy, state: p?.state ?? 'none', rate: p?.rate ?? 0, p, o, area: live?.area ?? areaAt(xy), name: p?.name ?? live.recipe ?? live.name};
        units.push(u);
        unitById.set(id, u);
        if (sel !== id) unitById.set(sel, u);
    };
    // What stands in the factory now. A machine the save does not hold (built since) has no prediction.
    for (const x of M.machines) add(x.id, 'machine', x, view.machines[x.id]);
    for (const x of M.extractors) add(x.id, 'extractor', x, view.machines[x.id]);
    M.generators.forEach((g, i) => add(g.id, 'generator', g, view.machines[g.id], `gen-${i}`));
    for (const [id, p] of Object.entries(view.machines)) if (!unitById.has(id)) add(id, p.kind === 'generator' ? 'machine' : p.kind, null, p);

    const belts = view.belts.map((b, i) => ({
        ...b, id: `flow-${i}`, i, kind: 'line', layer: 'belts', p: Float32Array.from(b.p), box: box0(b.p), len: lengthOf(b.p), xy: [b.p[0] ?? 0, b.p[1] ?? 0],
    }));
    const heldByArea = new Map();
    for (const u of units) if (HELD.has(u.state) && u.area != null) heldByArea.set(u.area, (heldByArea.get(u.area) ?? 0) + 1);
    for (const c of view.causes) if (c.belt != null && !c.fine && c.slows.length) belts[c.belt].cause = true;
    return {saved: view.saved, units, unitById, belts, pipes: view.pipes, spots: view.spots, causes: view.causes, counts: view.counts, heldByArea, areaAt};
}

/** The area a cause sits in; a belt between two areas counts to the one with most of the machines it slows. */
export function causeArea(F, c) {
    const here = (c.node != null ? F.unitById.get(c.node)?.area : null) ?? F.areaAt(c.xy);
    if (here != null) return here;
    const n = new Map();
    for (const id of c.slows) {
        const a = F.unitById.get(id)?.area;
        if (a != null) n.set(a, (n.get(a) ?? 0) + 1);
    }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * The causes that need something done, most slowed machines first. The same cause in one area (five smelters without
 * power, two belts of one tier that are full) is one entry: { key, title, texts, area, kind, list, slows }. A machine
 * without power that holds others back stays an entry of its own.
 */
export function causeGroups(F) {
    const groups = new Map();
    F.causes.forEach((c, i) => {
        if (c.fine || (c.kind === 'off' && !c.slows.length)) return;
        const area = causeArea(F, c);
        const key = `${c.title}|${area ?? ''}${c.kind === 'unpowered' && c.slows.length ? `|${c.node}` : ''}`;
        const g = groups.get(key) ?? groups.set(key, {key, title: c.title, texts: new Set(), kind: c.kind, area, list: [], slows: new Set()}).get(key);
        g.texts.add(c.text);
        g.list.push(i);
        for (const id of c.slows) g.slows.add(id);
    });
    return [...groups.values()].sort((a, b) => b.slows.size - a.slows.size || b.list.length - a.list.length || a.title.localeCompare(b.title));
}

const lit = () => ({units: new Set(), belts: new Set(), pipes: new Set(), trains: [], order: [], marks: []});

function addWay(out, way) {
    for (const s of way ?? []) {
        if (s.belt != null) out.belts.add(s.belt);
        for (const p of s.pipes ?? []) out.pipes.add(p);
        if (s.train) out.trains.push(s.train);
    }
}

function addCause(out, F, i) {
    const c = F.causes[i];
    if (!c) return;
    addWay(out, c.way);
    if (c.belt != null) out.belts.add(c.belt);
    if (c.node != null) out.units.add(c.node);
    for (const e of c.ends ?? []) out.units.add(e);
    out.marks.push(c.xy);
}

/** What to light up for one machine: every machine and belt on the way to its cause, in order. Null at full speed. */
export function wayOfMachine(F, id) {
    const u = F?.unitById.get(id);
    if (u?.p?.cause == null) return null;
    const out = lit();
    for (let at = u; at?.p && !out.units.has(at.id); at = F.unitById.get(at.p.next)) {
        out.units.add(at.id);
        out.order.push(at.id);
        addWay(out, at.p.way);
    }
    addCause(out, F, u.p.cause);
    return out;
}

/** What to light up for a group of causes: every machine they slow and the ways there. */
export function wayOfGroup(F, g) {
    const out = lit();
    for (const id of g.slows) {
        out.units.add(id);
        addWay(out, F.unitById.get(id)?.p?.way);
    }
    for (const i of g.list) addCause(out, F, i);
    return out;
}

const LISTS = {machine: 'machines', extractor: 'extractors', storage: 'storage', train: 'trains', vehicle: 'vehicles'};
const NAMED = {station: ['stations', 'st-']};
const PLACED = {generator: ['generators', 'gen-'], switch: ['switches', 'sw-']}; // their id is a place in the list, so they are found by position

function liveProblem(M, q) {
    if (!q) return null;
    if (q.unit) {
        const u = livePick(M, {...q.unit, kind: q.ref});
        if (!u) return null;
        if (q.type === 'power' && u.state !== 'unpowered') return null;
        if (q.type === 'derail' && !u.derailed) return null;
        if (q.type === 'stopped' && !isStopped(u)) return null;
        if (q.type === 'full' && !u.full) return null;
        return {...q, unit: u, xy: u.xy, where: u.name || q.where};
    }
    if (q.doc) {
        const d = (M.doctor ?? []).find((x) => x.key === q.doc.key);
        if (!d) return null;
        return {
            ...q,
            doc: d,
            ids: (d.machines || []).map((m) => m.id),
            title: d.item && !d.title.includes(d.item) ? `${d.title}: ${d.item}` : d.title,
            where: `${d.areaName} · ${d.where}`,
            red: d.sev === 'red',
        };
    }
    if (q.docs) {
        const list = (M.doctor ?? []).filter((x) => x.sev === 'blocked' && x.area === q.area);
        if (!list.length) return null;
        return {
            ...q,
            docs: list,
            ids: list.flatMap((d) => (d.machines || []).map((m) => m.id)),
            where: list[0].areaName,
        };
    }
    return q;
}

/**
 * What is picked on the map, looked up again in the newest live (and static) data, so its card stays true. Null when
 * it is gone or resolved. Badges, areas and what only the save holds come back as they are.
 */
export function livePick(M, o, S = null) {
    const found = (x, id = o.id) => (x ? {...x, id, kind: o.kind} : o.saved && o.kind !== 'train' ? o : null);
    if (LISTS[o?.kind]) return found((M[LISTS[o.kind]] ?? []).find((x) => x.id === o.id));
    const near = (x) => Math.hypot(x.xy[0] - o.xy[0], x.xy[1] - o.xy[1]);
    if (o?.kind === 'player') {
        const list = M.players ?? [];
        const byId = list.find((x) => x.id && `player-${x.id}` === o.id);
        return found(byId ?? list.filter((x) => !x.id && `player-${x.name}` === o.id).sort((a, b) => near(a) - near(b))[0]
            ?? list.filter((x) => `player-${x.name}` === o.id).sort((a, b) => near(a) - near(b))[0]);
    }
    if (NAMED[o?.kind]) {
        const [list, pre] = NAMED[o.kind];
        return found(M[list].filter((x) => pre + x.name === o.id).sort((a, b) => near(a) - near(b))[0]);
    }
    if (PLACED[o?.kind]) {
        const [list, pre] = PLACED[o.kind];
        const i = (M[list] ?? []).findIndex((x) => near(x) < 1);
        return i < 0 ? null : found(M[list][i], pre + i);
    }
    if (o?.kind === 'problem') {
        const p = liveProblem(M, o.problem);
        return p ? {...o, problem: p} : null;
    }
    if (o?.kind === 'pcluster') {
        const list = (o.list ?? []).map((q) => liveProblem(M, q)).filter(Boolean);
        return list.length ? {...o, list} : null;
    }
    if (S) {
        if (o?.kind === 'node') return (S.nodes ?? []).find((x) => near(x) < 1) ?? null;
        if (o?.kind === 'collect') return (S.collect ?? []).find((x) => x.id === o.id) ?? null;
        if (o?.kind === 'line' && o.flow == null) {
            const l = S.lineById?.get(o.id);
            return l ? {...l, at: o.at} : null;
        }
        if (o?.kind === 'pole') return (S.poles ?? []).find((x) => near(x) < 1) ?? null;
        if (o?.kind === 'entrance') return (S.entrances ?? []).find((x) => near(x) < 1) ?? null;
    }
    return o;
}

/**
 * What is picked on the map, looked up again in a newer answer: causes and belts are known by their place in one answer
 * only. Null when it is gone or the layer is off; anything else picked comes back as it is.
 */
export function samePick(F, o) {
    if (o?.kind === 'flowcause') {
        const group = F && causeGroups(F).find((g) => g.key === o.id);
        return group ? {...o, group, xy: F.causes[group.list[0]].xy} : null;
    }
    if (o?.flow == null) return o;
    const ids = new Set(o.ids);
    const belt = F?.belts.find((b) => b.ids.some((id) => ids.has(id)));
    return belt ? {...belt, at: o.at} : null;
}

/** Points that frame a way on the map. */
export function pointsOf(F, way) {
    return [...[...way.units].map((id) => F.unitById.get(id)?.xy), ...way.marks].filter(Boolean);
}

/** A belt's share of what it can carry, 0 to 1. */
export const loadOf = (b) => (b.cap ? Math.min(1, b.flow / b.cap) : b.flow > 0 ? 1 : 0);

/** Live problem marks that stay with the layer on: trains. The layer itself says which machines have a problem. */
export const flowDetail = (d) => ({...d, problems: {...d.problems, power: false, supply: false, backed: false, full: false}});

/** The zoom plan with the layer on: an area's icon counts its machines below full speed. */
export const flowPlan = (plan, F) => ({...plan, icons: plan.icons.map((i) => ({...i, count: F.heldByArea.get(i.area.id) ?? 0, red: false}))});
