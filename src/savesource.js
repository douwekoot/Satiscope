// The save as a data source: answers the FRM endpoints the companion polls, in FRM's own shapes, from the newest save.
// So the map, areas, floors, the stock list and the item table run on a save exactly as they do on live FRM data.
// What a save cannot know is left out rather than guessed: power use and circuits, train speeds, and the rate of any
// recipe or extractor the recipe book does not know. Rates are estimates: each machine's full rate at its clock times
// the share of its last measured window (about 5 minutes before the save) that it spent producing.
//
// Pure: frmFromSave(save) takes the cached parse from save.js (facts, live positions, header) and a RecipeBook.

import {niceName} from './save.js';

const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const loc = (p) => ({x: p.x, y: p.y, z: p.z ?? 0});

/** Endpoints a save can answer. Anything else stays an FRM-only endpoint. */
export const SAVE_ENDPOINTS = [
    'getFactory', 'getExtractor', 'getGenerators', 'getStorageInv', 'getSwitches', 'getElevators',
    'getTrainStation', 'getTrains', 'getPlayer', 'getProdStats', 'getSessionInfo',
];

/**
 * @param save  { facts (savefacts.js), live (save.js layersFromObjects().live), header, time }
 * @param book  RecipeBook (src/recipes.js)
 * @returns     { getFactory: [...], ..., getSessionInfo: {...} }
 */
export function frmFromSave(save, book) {
    const facts = save?.facts ?? {machines: [], storage: [], switches: [], elevators: [], stations: []};
    const building = (cls) => book.buildings.get(cls)?.name ?? niceName(cls);
    const stats = new Map(); // item -> { made, max, used, maxUsed }
    const stat = (name) => stats.get(name) ?? stats.set(name, {made: 0, max: 0, used: 0, maxUsed: 0}).get(name);
    const inv = (stacks) => {
        const by = new Map();
        for (const s of stacks) {
            if (!s.item) continue;
            const name = book.itemName(s.item) ?? s.item;
            const e = by.get(name) ?? by.set(name, {Name: name, ClassName: s.item, Amount: 0, MaxAmount: book.stackSize(s.item) ?? 0}).get(name);
            e.Amount += book.amount(s.item, s.n);
        }
        return [...by.values()].map((e) => ({...e, Amount: round(e.Amount)}));
    };

    const getFactory = [];
    const getExtractor = [];
    const getGenerators = [];
    for (const m of facts.machines) {
        const prod = m.productivity ?? 0;
        const base = {ID: m.id, Name: building(m.cls), ClassName: m.cls, location: loc(m)};
        if (m.kind === 'factory') {
            const r = m.recipe ? book.rates(m.recipe, m.clock) : null;
            for (const [n, v] of r?.out ?? []) Object.assign(stat(n), {made: stat(n).made + v * prod, max: stat(n).max + v});
            for (const [n, v] of r?.in ?? []) Object.assign(stat(n), {used: stat(n).used + v * prod, maxUsed: stat(n).maxUsed + v});
            getFactory.push({
                ...base,
                Recipe: r?.name ?? null,
                RecipeClassName: m.recipe,
                production: (r?.out ?? []).map(([n, v]) => ({Name: n, CurrentProd: round(v * prod), MaxProd: round(v), ProdPercent: round(prod * 100, 1)})),
                ingredients: (r?.in ?? []).map(([n, v]) => ({Name: n, CurrentConsumed: round(v * prod), MaxConsumed: round(v), ConsPercent: round(prod * 100, 1)})),
                InputInventory: inv(m.input),
                OutputInventory: inv(m.output),
                Productivity: round(prod * 100, 1),
                ManuSpeed: round(m.clock * 100, 1),
                IsConfigured: !!m.recipe,
                IsProducing: prod > 0,
                IsPaused: m.paused,
            });
        } else if (m.kind === 'extractor') {
            // The save names no resource and no purity: only an extractor seen live before has a known rate.
            const known = book.extractorRates.get(m.id);
            const v = known ? known.perMin * m.clock : 0;
            if (known) Object.assign(stat(known.item), {made: stat(known.item).made + v * prod, max: stat(known.item).max + v});
            getExtractor.push({
                ...base,
                production: known ? [{Name: known.item, CurrentProd: round(v * prod), MaxProd: round(v), ProdPercent: round(prod * 100, 1)}] : [],
                Productivity: round(prod * 100, 1),
                ManuSpeed: round(m.clock * 100, 1),
                IsConfigured: true,
                IsProducing: prod > 0,
                IsPaused: m.paused,
            });
        } else {
            // Fuel and water a generator burns count as used, as FRM's item table counts them.
            const burn = book.burn(m.cls, m.fuel);
            for (const [n, v] of burn) Object.assign(stat(n), {used: stat(n).used + v * prod, maxUsed: stat(n).maxUsed + v});
            getGenerators.push({
                ...base,
                LoadPercentage: round(prod * 100, 1),
                ProductionCapacity: book.buildings.get(m.cls)?.mw ?? 0,
                FuelResource: m.fuel ? book.itemName(m.fuel) ?? m.fuel : null,
                Burned: burn.map(([n, v]) => [n, round(v * prod), round(v)]), // not a FRM field: FRM gives no fuel rate
                IsPaused: m.paused,
            });
        }
    }

    // An extractor the book has no rate for (never seen live) makes an unknown amount: leave raw resources out of the
    // item table then, or they would all look short.
    const blind = getExtractor.some((e) => !e.production.length);
    const getProdStats = [...stats].filter(([name]) => !(blind && book.isRaw(name))).map(([Name, s]) => ({
        Name,
        CurrentProd: round(s.made), MaxProd: round(s.max),
        CurrentConsumed: round(s.used), MaxConsumed: round(s.maxUsed),
        ProdPercent: s.max > 0 ? round((s.made / s.max) * 100, 1) : 0,
        ConsPercent: s.maxUsed > 0 ? round((s.used / s.maxUsed) * 100, 1) : 0,
    }));

    const live = save?.live ?? {};
    return {
        getFactory, getExtractor, getGenerators, getProdStats,
        getStorageInv: facts.storage.map((s) => ({
            ID: s.id, Name: building(s.cls), ClassName: s.cls, location: loc(s),
            Inventory: inv(s.stacks), Slots: s.stacks.length, SlotsUsed: s.stacks.filter((x) => x.item).length,
        })),
        getSwitches: facts.switches.map((s) => ({
            ID: s.id, Name: building(s.cls), ClassName: s.cls, location: loc(s),
            SwitchTag: s.tag, IsOn: s.on, Priority: s.priority ?? -1,
        })),
        getElevators: facts.elevators.map((e) => ({
            ID: e.id, Name: 'Personnel Elevator', location: loc(e),
            FloorStops: e.stops.map((st) => ({Name: st.name, Height: st.z - e.z})),
        })),
        getTrainStation: facts.stations.filter((s) => Number.isFinite(s.x)).map((s) => ({ID: s.id, Name: s.name, location: loc(s)})),
        getTrains: (live.trains ?? []).map((t) => ({ID: t.id, Name: t.name, location: loc(t)})),
        getPlayer: (live.players ?? []).map((p) => ({ID: p.id, Name: p.name, location: loc(p), Online: false})),
        getSessionInfo: {SessionName: save?.header?.sessionName ?? null, IsPaused: false},
    };
}

