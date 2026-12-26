// The save as a data source: answers the FRM endpoints the companion polls, in FRM's own shapes, from the newest save.
// So the map, areas, floors, the stock list and the item table run on a save exactly as they do on live FRM data.
// What a save cannot know is left out rather than guessed: fuse state, train speeds, and the rate of any recipe or
// extractor the recipe book does not know. Power figures are what the game had when it saved. Rates are estimates: each machine's full rate at its clock times
// the share of its last measured window (about 5 minutes before the save) that it spent producing.
//
// Pure: frmFromSave(save) takes the cached parse from save.js (facts, live positions, header) and a RecipeBook.

import {niceName} from './save.js';

const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const CLOCK_EXPONENT = Math.log2(2.5); // the game's power curve over clock speed
const BATTERY_MWH = 100;
const BATTERY_CHARGE_MW = 100; // most a Power Storage takes in
const hms = (hours) => {
    const s = Math.round(hours * 3600);
    return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
};
const loc = (p) => ({x: p.x, y: p.y, z: p.z ?? 0});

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

    // A load's full draw: the building at its clock and Somersloops. Buildings the book has no figure for keep what they drew.
    const fullDraw = (l) => {
        const mw = book.buildings.get(l.cls)?.mw ?? 0;
        return l.paused || /^Build_Generator/i.test(l.cls) ? l.mw : Math.max(l.mw, mw * l.clock ** CLOCK_EXPONENT * l.boost ** 2);
    };
    const drawn = new Map(); // building id -> { now, max } MW
    const getPower = [];
    for (const g of facts.grids ?? []) {
        const dead = !(g.capacityMW > 0 || g.storedMWh > 0);
        let used = 0;
        let max = 0;
        for (const l of g.loads) {
            const d = {now: dead ? 0 : l.mw, max: fullDraw(l)};
            drawn.set(l.id, d);
            used += d.now;
            max += d.max;
        }
        if (!(g.capacityMW > 0 || max > 0 || g.batteries > 0)) continue; // bare poles
        const room = g.batteries * BATTERY_MWH - g.storedMWh;
        const charging = room > 0.5 ? Math.max(0, Math.min(g.capacityMW - used, g.batteries * BATTERY_CHARGE_MW)) : 0;
        const draining = g.storedMWh > 0 ? Math.max(0, used - g.capacityMW) : 0;
        getPower.push({
            CircuitGroupID: g.id,
            AssociatedCircuits: g.circuits,
            PowerProduction: round(g.capacityMW), // generators run flat out, as the game's graph shows
            PowerCapacity: round(g.capacityMW),
            PowerConsumed: round(used),
            PowerMaxConsumed: round(max),
            BatteryCapacity: g.batteries * BATTERY_MWH,
            BatteryPercent: g.batteries ? round((g.storedMWh / (g.batteries * BATTERY_MWH)) * 100, 1) : 0,
            BatteryInput: round(charging),
            BatteryOutput: round(draining),
            BatteryTimeEmpty: draining > 0 ? hms(g.storedMWh / draining) : '00:00:00',
            FuseTriggered: false, // not in the save
        });
    }
    const powerInfo = (m) => (m.circuit == null || /^Build_FrackingExtractor/i.test(m.cls) ? {} : {
        PowerInfo: {
            CircuitID: m.circuit, CircuitGroupID: m.grid, fromSave: true,
            PowerConsumed: round(drawn.get(m.id)?.now ?? 0), MaxPowerConsumed: round(drawn.get(m.id)?.max ?? 0),
        },
    });

    const getFactory = [];
    const getExtractor = [];
    const getGenerators = [];
    for (const m of facts.machines) {
        const prod = m.productivity ?? 0;
        const base = {ID: m.id, Name: building(m.cls), ClassName: m.cls, location: loc(m), ...(m.noPower ? {NoPower: m.noPower} : {}), ...powerInfo(m)};
        if (m.kind === 'factory') {
            const r = m.recipe ? book.rates(m.recipe, m.clock) : null;
            // Rates learned from live data were measured with the boost in them.
            if (r && m.boost > 0 && book.recipes.has(m.recipe)) r.out = r.out.map(([n, v]) => [n, v * m.boost]);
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
            const burn = book.burn(m.cls, m.fuel).map(([n, v]) => [n, v * m.clock]);
            for (const [n, v] of burn) Object.assign(stat(n), {used: stat(n).used + v * prod, maxUsed: stat(n).maxUsed + v});
            // On a circuit the save says what each feeds in (nothing without fuel). Geothermal and water power vary and
            // have no nameplate figure in the docs, so theirs is what they made at the save.
            const nameplate = (book.buildings.get(m.cls)?.mw ?? 0) * m.clock;
            const cap = nameplate || (m.madeMW ?? 0);
            getGenerators.push({
                ...base,
                LoadPercentage: round(m.madeMW === undefined || !cap ? prod * 100 : Math.min(100, (m.madeMW / cap) * 100), 1),
                ProductionCapacity: round(cap),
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
        getFactory, getExtractor, getGenerators, getProdStats, getPower,
        getStorageInv: facts.storage.map((s) => ({
            ID: s.id, Name: building(s.cls), ClassName: s.cls, location: loc(s),
            Inventory: inv(s.stacks), Slots: s.stacks.length, SlotsUsed: s.stacks.filter((x) => x.item).length,
        })),
        getSwitches: facts.switches.map((s) => ({
            ID: s.id, Name: building(s.cls), ClassName: s.cls, location: loc(s),
            SwitchTag: s.tag, IsOn: s.on, Priority: s.priority ?? -1,
            Primary: s.sides?.[0] ?? -1, Secondary: s.sides?.[1] ?? -1,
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

