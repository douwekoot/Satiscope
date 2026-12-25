// What generators burn, from a FRM getGenerators entry. FRM names the fuel only in the generator's own inventory
// (FuelResource is just its form, "Solid"), and gives no rate for it, so the rates below are the game's.

// Fuel per minute at 100% clock, per generator and fuel (game values). Fluids in m³.
export const FUEL = {
    'Coal-Powered Generator': {Coal: 15, 'Compacted Coal': 50 / 7, 'Petroleum Coke': 25},
    'Fuel-Powered Generator': {
        Fuel: 20,
        'Liquid Biofuel': 20,
        Turbofuel: 7.5,
        'Rocket Fuel': 25 / 6,
        'Ionized Fuel': 3
    },
    'Nuclear Power Plant': {'Uranium Fuel Rod': 0.2, 'Plutonium Fuel Rod': 0.1, 'Ficsonium Fuel Rod': 1},
};
// What a burned rod leaves behind, per rod.
export const WASTE = {'Uranium Fuel Rod': ['Uranium Waste', 50], 'Plutonium Fuel Rod': ['Plutonium Waste', 10]};

// FRM sometimes returns nested arrays as JSON strings.
const arr = (v) => {
    if (typeof v !== 'string') return Array.isArray(v) ? v : [];
    try {
        return arr(JSON.parse(v));
    } catch {
        return [];
    }
};
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n) => Math.round(n * 100) / 100;

/**
 * @returns {{burn: [[name, perMin, perMinAtFullPower]], waste: same}} empty lists when the fuel is not known (an empty
 *   generator, geothermal). Coal, fuel and nuclear burn at one rate whatever the demand; the rest (Biomass Burners) burn
 *   by the power they give.
 */
export function burnOf(g) {
    const running = num(g?.LoadPercentage) > 0 && !g.IsPaused;
    const sup = g?.Supplement?.Name && g.Supplement.Name !== 'N/A' ? g.Supplement : null;
    const fuel = arr(g?.FuelInventory).find((s) => s?.Name && s.Name !== sup?.Name && num(s.Amount) > 0)?.Name;
    const burn = [], waste = [];
    if (fuel) {
        const clock = (num(g.CurrentPotential) || 100) / 100;
        const known = FUEL[g.Name]?.[fuel];
        const energy = /liquid|gas/i.test(g.FuelResource ?? '') ? 0 : num(arr(g.AvailableFuel).find((a) => a?.Name === fuel)?.Amount); // MJ per item
        const max = known ? known * clock : energy ? (num(g.ProductionCapacity) * 60) / energy : 0;
        const now = running ? (known ? max : (max * num(g.LoadPercentage)) / 100) : 0;
        if (max) burn.push([fuel, r2(now), r2(max)]);
        const w = known && WASTE[fuel];
        if (w) waste.push([w[0], r2(now * w[1]), r2(max * w[1])]);
    }
    if (num(sup?.MaxConsumed) > 0) burn.push([sup.Name, running ? r2(num(sup.CurrentConsumed)) : 0, r2(num(sup.MaxConsumed))]);
    return {burn, waste};
}
