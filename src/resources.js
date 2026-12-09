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

// Per item for the machines, extractors and storage given. made/used are the estimate at the current productivity,
// makeMax/useMax the full-speed rate at the current clock (what the line asks for when nothing starves it).
function tally(machines, extractors, storages) {
    const map = new Map();
    for (const m of machines) {
        const factor = m.state === 'producing' && Number.isFinite(m.productivity) ? m.productivity / 100 : 0;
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
    for (const s of storages) for (const [name, n] of arr(s.stock)) add(map, name, 'stock', num(n));
    return map;
}

/* World totals from the game's own item table when there is one: it counts what generators burn, which the machines
   lists do not carry. Stock still comes from the containers. Per area the flows stay a sum of machines and extractors. */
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
})).sort((a, b) => b.raw - a.raw || a.name.localeCompare(b.name));

/**
 * Every item's flow and stock for the world, each area and each floor of an area.
 * @returns {{items: Row[], areas: [{id, name, role, hub, items: Row[], floors: [{id, number, name, items: Row[]}]}]}}
 *   Row: { name, raw, made, used, net, makeMax, useMax, netMax (per min), stock (items in containers) }
 */
export function resourcesOf(live = {}, areas = []) {
    const table = arr(live.items);
    const factories = arr(live.factories), extractors = arr(live.extractors), storage = arr(live.storage);
    const byId = (list) => new Map(list.map((x) => [x.id, x]));
    const f = byId(factories), e = byId(extractors), s = byId(storage);
    const scope = (ids) => tally(
        ids.map((id) => f.get(id)).filter(Boolean),
        ids.map((id) => e.get(id)).filter(Boolean),
        ids.map((id) => s.get(id)).filter(Boolean));
    return {
        items: rows(withTable(tally(factories, extractors, storage), table)),
        // 'game': world flows are the game's item table (generators included); 'machines': summed from machines and extractors.
        worldFrom: table.length ? 'game' : 'machines',
        areas: arr(areas).map((a) => ({
            id: a.id,
            name: a.name,
            role: a.role,
            hub: !!a.hub,
            items: rows(scope(arr(a.levels).flatMap((l) => arr(l.ids)))),
            floors: arr(a.levels).map((l) => ({id: l.id, number: l.number, name: l.name, items: rows(scope(arr(l.ids)))})),
        })),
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
