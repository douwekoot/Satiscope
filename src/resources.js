// Resource tracking: what every item flows in and out of, per world, area and floor, plus a shortfall check.
// Pure functions on the live layers (src/geometry.js liveLayers) and the areas (src/areas.js areasOf), so they work on
// FRM data, a save and the demo alike. Nothing here asks FRM for anything.
import {RAW} from './areas.js';

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r1 = (n) => Math.round(n * 10) / 10;

const blank = () => ({made: 0, used: 0, makeMax: 0, useMax: 0, stock: 0});
const add = (map, name, key, n) => {
    if (!name || !n) return;
    (map.get(name) ?? map.set(name, blank()).get(name))[key] += n;
};

// The share of its full speed a machine runs at now.
const pace = (m) => (m.state === 'producing' && Number.isFinite(m.productivity) ? m.productivity / 100 : 0);

// Per item for the machines, extractors, generators and storage given. made/used are the estimate at the current
// productivity, makeMax/useMax the full-speed rate at the current clock (what the line asks for when nothing starves it).
function tally({machines, extractors, generators, storages}) {
    const map = new Map();
    for (const m of machines) {
        const factor = pace(m);
        for (const [name, n] of arr(m.rates?.out)) {
            add(map, name, 'makeMax', num(n));
            add(map, name, 'made', num(n) * factor);
        }
        for (const [name, n] of arr(m.rates?.in)) {
            add(map, name, 'useMax', num(n));
            add(map, name, 'used', num(n) * factor);
        }
    }
    for (const e of extractors) {
        const name = arr(e.outputs)[0];
        add(map, name, 'made', num(e.rate));
        add(map, name, 'makeMax', num(e.maxRate));
    }
    for (const g of generators) {
        for (const [list, now, max] of [[g.burn, 'used', 'useMax'], [g.waste, 'made', 'makeMax']]) {
            for (const [name, n, full] of arr(list)) {
                add(map, name, now, num(n));
                add(map, name, max, num(full));
            }
        }
    }
    for (const s of storages) for (const [name, n] of arr(s.stock)) add(map, name, 'stock', num(n));
    return map;
}

export const GENERATORS = 'Generators';

/* What turns into what: one line per recipe over the machines given, and one for all generators. Right now, or with
   `full` as if every machine and generator with a recipe or fuel ran at full speed.
   { name, in: [[item, perMin]], out: [[item, perMin]], sink? } with sink on the generators, which take items for power.
   Same rates as tally, so the lines add up to its made and used (full: makeMax and useMax, without extractors, which
   make no line). Without `full`, recipes that stand still are left out. */
function linesOf({machines, generators}, full = false) {
    const by = new Map();
    const sum = (map, name, n) => n && map.set(name, (map.get(name) ?? 0) + n);
    const line = (key, name) => by.get(key) ?? by.set(key, {name, in: new Map(), out: new Map()}).get(key);
    for (const m of machines) {
        const factor = full ? 1 : pace(m);
        const [ins, outs] = [arr(m.rates?.in), arr(m.rates?.out)];
        if (!factor || !outs.length) continue;
        const l = line(JSON.stringify([m.recipe, ins.map((x) => x[0]), outs.map((x) => x[0])]), m.recipe ?? outs[0][0]);
        for (const [name, n] of ins) sum(l.in, name, num(n) * factor);
        for (const [name, n] of outs) sum(l.out, name, num(n) * factor);
    }
    for (const g of generators) {
        for (const [list, side] of [[g.burn, 'in'], [g.waste, 'out']]) {
            for (const [name, now, max] of arr(list)) {
                const n = num(full ? max : now);
                if (n) sum(line(GENERATORS, GENERATORS)[side], name, n);
            }
        }
    }
    const list = (map) => [...map].map(([name, n]) => [name, Math.round(n * 100) / 100]);
    return [...by].map(([key, l]) => ({name: l.name, in: list(l.in), out: list(l.out), ...(key === GENERATORS ? {sink: true} : {})}));
}

/* World totals from the game's own item table when there is one. Stock still comes from the containers. Per area the
   flows are a sum of machines, extractors and generators. */
function withTable(map, table) {
    if (!table.length) return map;
    const out = new Map();
    for (const t of table) {
        out.set(t.name, {made: num(t.made), used: num(t.used), makeMax: num(t.makeMax), useMax: num(t.useMax), stock: map.get(t.name)?.stock ?? 0});
    }
    for (const [name, v] of map) if (!out.has(name) && v.stock) out.set(name, {...blank(), stock: v.stock});
    return out;
}

const rows = (map) => [...map.entries()].map(([name, v]) => ({
    name,
    raw: RAW.has(name),
    made: r1(v.made),
    used: r1(v.used),
    net: r1(v.made - v.used),
    makeMax: r1(v.makeMax),
    useMax: r1(v.useMax),
    netMax: r1(v.makeMax - v.useMax),
    stock: Math.round(v.stock),
})).sort((a, b) => b.raw - a.raw || String(a.name).localeCompare(String(b.name)));

/**
 * Every item's flow and stock for the world, each area and each floor of an area, and which recipes move it.
 * @returns {{items: Row[], lines: Line[], fullLines: Line[], areas: [{id, name, role, hub, items: Row[], lines: Line[], fullLines: Line[], floors: [{id, number, name, items: Row[]}]}]}}
 *   Line: see linesOf
 *   Row: { name, raw, made, used, net, makeMax, useMax, netMax (per min), stock (items in containers) }
 */
export function resourcesOf(live = {}, areas = []) {
    const table = arr(live.items);
    const all = {machines: arr(live.factories), extractors: arr(live.extractors), generators: arr(live.generators), storages: arr(live.storage)};
    const kinds = Object.entries(all).map(([k, list]) => [k, new Map(list.map((x) => [x.id, x]))]);
    const scope = (ids) => Object.fromEntries(kinds.map(([k, byId]) => [k, ids.map((id) => byId.get(id)).filter(Boolean)]));
    return {
        items: rows(withTable(tally(all), table)),
        lines: arr(live.lines).length ? live.lines : linesOf(all), // live.lines, live.fullLines: only --demo (src/demolines.js)
        fullLines: arr(live.lines).length ? arr(live.fullLines) : linesOf(all, true),
        // 'game': world flows are the game's item table; 'machines': summed from machines, extractors and generators.
        worldFrom: table.length ? 'game' : 'machines',
        areas: arr(areas).map((a) => {
            const here = scope(arr(a.levels).flatMap((l) => arr(l.ids)));
            return {
                id: a.id,
                name: a.name,
                role: a.role,
                hub: !!a.hub,
                items: rows(tally(here)),
                lines: linesOf(here),
                fullLines: linesOf(here, true),
                floors: arr(a.levels).map((l) => ({id: l.id, number: l.number, name: l.name, items: rows(tally(scope(arr(l.ids))))})),
            };
        }),
    };
}

/**
 * Is there enough? Each need is { name, amount } (items to hold now, such as building materials: compared with the
 * stock in the scope) or { name, perMin } (a rate to run: compared with the surplus the whole world makes beyond what
 * it already uses, at full speed). Scope is { area, floor } (ids from resourcesOf); none means the whole world.
 * @returns {{ok, scope, needs: [{name, raw, kind, need, have, short, ok, sources}], buildFirst: string[]}}
 *   sources: up to three areas with the largest surplus of a short item (where it can come from).
 *   buildFirst: short items, raw ones first (what has to be built before the rest).
 */
export function checkNeeds(book, scope = {}, needs = []) {
    const area = scope.area ? arr(book.areas).find((a) => a.id === scope.area) : null;
    const floor = area && scope.floor != null ? arr(area.floors).find((x) => x.id === String(scope.floor)) : null;
    const rowsHere = (floor ?? area)?.items ?? book.items;
    const world = new Map(arr(book.items).map((x) => [x.name, x]));
    const here = new Map(arr(rowsHere).map((x) => [x.name, x]));
    const out = arr(needs).filter((n) => n?.name && (num(n.amount) > 0 || num(n.perMin) > 0)).map((n) => {
        const kind = num(n.amount) > 0 ? 'amount' : 'rate';
        const need = kind === 'amount' ? num(n.amount) : num(n.perMin);
        const have = kind === 'amount' ? num(here.get(n.name)?.stock) : Math.max(0, num(world.get(n.name)?.netMax));
        const short = Math.max(0, r1(need - have));
        const sources = short ? arr(book.areas)
            .map((a) => ({id: a.id, name: a.name, perMin: arr(a.items).find((x) => x.name === n.name)?.netMax ?? 0}))
            .filter((x) => x.perMin > 0 && x.id !== scope.area)
            .sort((a, b) => b.perMin - a.perMin).slice(0, 3) : [];
        return {name: n.name, raw: RAW.has(n.name), kind, need, have, short, ok: short === 0, sources};
    });
    const missing = out.filter((x) => !x.ok).sort((a, b) => b.raw - a.raw || b.short - a.short);
    return {
        ok: !missing.length,
        scope: {area: area?.id ?? null, floor: floor?.id ?? null},
        needs: out,
        buildFirst: missing.map((x) => x.name),
    };
}

/**
 * Where is an item? Containers that hold it, machines that make or use it (grouped by area and recipe), generators
 * that burn it and the extractors that mine it. Same data as resourcesOf, so it also works from a save and on the demo.
 * @returns {{name, stock, containers: [{id, area, areaName, amount}], makers: Group[], users: Group[], extractors: [{id, area, areaName, perMin}]}}
 *   Group: { area, areaName, recipe, building, count, perMin, ids }
 */
export function whereItem(live = {}, areas = [], name = '') {
    const areaOf = new Map();
    for (const a of arr(areas)) for (const l of arr(a.levels)) for (const id of arr(l.ids)) areaOf.set(id, {id: a.id, name: a.name});
    const place = (id) => areaOf.get(id) ?? {id: null, name: 'Outside any area'};
    const containers = arr(live.storage).map((s) => ({s, n: arr(s.stock).find((x) => x[0] === name)?.[1] ?? 0}))
        .filter((x) => x.n > 0)
        .map(({s, n}) => ({id: s.id, area: place(s.id).id, areaName: place(s.id).name, amount: Math.round(n)}))
        .sort((a, b) => b.amount - a.amount);
    const group = (key) => {
        const by = new Map();
        for (const m of arr(live.factories)) {
            const n = arr(m.rates?.[key]).find((x) => x[0] === name)?.[1];
            if (!n) continue;
            const p = place(m.id);
            const k = `${p.id}|${m.recipe}|${m.kind ?? ''}`;
            const g = by.get(k) ?? by.set(k, {area: p.id, areaName: p.name, recipe: m.recipe ?? '', building: m.kind ?? '', count: 0, perMin: 0, ids: []}).get(k);
            g.count += 1;
            g.perMin += num(n) * pace(m);
            g.ids.push(m.id);
        }
        for (const x of arr(live.generators)) {
            const n = arr(key === 'in' ? x.burn : x.waste).find((b) => b[0] === name);
            if (!n) continue;
            const p = place(x.id);
            const k = `${p.id}||${x.kind}`;
            const g = by.get(k) ?? by.set(k, {area: p.id, areaName: p.name, recipe: '', building: x.kind ?? '', count: 0, perMin: 0, ids: []}).get(k);
            g.count += 1;
            g.perMin += num(n[1]);
            g.ids.push(x.id);
        }
        return [...by.values()].map((g) => ({...g, perMin: r1(g.perMin)})).sort((a, b) => b.perMin - a.perMin || b.count - a.count);
    };
    const extractors = arr(live.extractors).filter((e) => arr(e.outputs)[0] === name)
        .map((e) => ({id: e.id, area: place(e.id).id, areaName: place(e.id).name, perMin: r1(num(e.rate))}));
    return {name, stock: containers.reduce((t, c) => t + c.amount, 0), containers, makers: group('out'), users: group('in'), extractors};
}
