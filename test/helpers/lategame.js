// A late-game item table and its recipe lines, for the Flow diagram's tests: most of the game's items, with the loops a
// real factory has (recycled plastic and rubber, water back from aluminium, canisters, sulfuric acid from uranium cells).
// Amounts are per minute, worked out back from what is finished. Recipe numbers are close to the game's, not exact.
const RECIPES = [ // [products], [ingredients]
    [['Iron Ingot', 30], [['Iron Ore', 30]]], [['Copper Ingot', 30], [['Copper Ore', 30]]], [['Caterium Ingot', 15], [['Caterium Ore', 45]]],
    [['Steel Ingot', 45], [['Iron Ore', 45], ['Coal', 45]]], [['Concrete', 15], [['Limestone', 45]]], [['Quartz Crystal', 22.5], [['Raw Quartz', 37.5]]],
    [['Silica', 37.5], [['Raw Quartz', 22.5]]], [['Iron Plate', 20], [['Iron Ingot', 30]]], [['Iron Rod', 15], [['Iron Ingot', 15]]],
    [['Screws', 40], [['Iron Rod', 10]]], [['Wire', 30], [['Copper Ingot', 15]]], [['Cable', 30], [['Wire', 60]]], [['Copper Sheet', 10], [['Copper Ingot', 20]]],
    [['Quickwire', 60], [['Caterium Ingot', 12]]], [['Steel Beam', 15], [['Steel Ingot', 60]]], [['Steel Pipe', 20], [['Steel Ingot', 30]]],
    [['Reinforced Iron Plate', 5], [['Iron Plate', 30], ['Screws', 60]]], [['Rotor', 4], [['Iron Rod', 20], ['Screws', 100]]], [['Stator', 5], [['Steel Pipe', 15], ['Wire', 40]]],
    [['Modular Frame', 2], [['Reinforced Iron Plate', 3], ['Iron Rod', 12]]], [['Encased Industrial Beam', 6], [['Steel Beam', 18], ['Concrete', 36]]],
    [['Heavy Modular Frame', 2], [['Modular Frame', 10], ['Steel Pipe', 40], ['Encased Industrial Beam', 10], ['Screws', 240]]],
    [['Motor', 5], [['Rotor', 10], ['Stator', 10]]], [['Smart Plating', 2], [['Reinforced Iron Plate', 2], ['Rotor', 2]]],
    [['Versatile Framework', 5], [['Modular Frame', 2.5], ['Steel Beam', 30]]], [['Automated Wiring', 2.5], [['Stator', 2.5], ['Cable', 50]]],
    [['Circuit Board', 7.5], [['Copper Sheet', 15], ['Plastic', 30]]], [['Computer', 2.5], [['Circuit Board', 10], ['Cable', 20], ['Plastic', 40]]],
    [['High-Speed Connector', 3.75], [['Quickwire', 210], ['Cable', 37.5], ['Circuit Board', 3.75]]], [['AI Limiter', 5], [['Copper Sheet', 25], ['Quickwire', 100]]],
    [['Supercomputer', 1.875], [['Computer', 7.5], ['AI Limiter', 3.75], ['High-Speed Connector', 5.6], ['Plastic', 52.5]]],
    [['Crystal Oscillator', 1], [['Quartz Crystal', 18], ['Cable', 14], ['Reinforced Iron Plate', 2.5]]],
    [['Radio Control Unit', 2.5], [['Aluminum Casing', 40], ['Crystal Oscillator', 1.25], ['Computer', 2.5]]],
    [['Modular Engine', 1], [['Motor', 2], ['Rubber', 15], ['Smart Plating', 2]]], [['Adaptive Control Unit', 1], [['Automated Wiring', 5], ['Circuit Board', 5], ['Heavy Modular Frame', 1], ['Computer', 2]]],
    [['Heat Sink', 7.5], [['Alclad Aluminum Sheet', 37.5], ['Copper Sheet', 22.5]]], [['Cooling System', 6], [['Heat Sink', 12], ['Rubber', 12], ['Water', 30], ['Nitrogen Gas', 150]]],
    [['Fused Modular Frame', 1.5], [['Heavy Modular Frame', 1.5], ['Aluminum Casing', 75], ['Nitrogen Gas', 37.5]]], [['Turbo Motor', 1.875], [['Cooling System', 7.5], ['Radio Control Unit', 3.75], ['Motor', 7.5], ['Rubber', 45]]],
    [['Battery', 20], [['Sulfuric Acid', 50], ['Alumina Solution', 40], ['Aluminum Casing', 20]]], [['Assembly Director System', 0.75], [['Adaptive Control Unit', 1.5], ['Supercomputer', 0.75]]],
    [['Magnetic Field Generator', 1], [['Versatile Framework', 2.5], ['Electromagnetic Control Rod', 1]]], [['Thermal Propulsion Rocket', 1], [['Modular Engine', 2.5], ['Turbo Motor', 1], ['Cooling System', 3], ['Fused Modular Frame', 1]]],
    [['Electromagnetic Control Rod', 4], [['Stator', 6], ['AI Limiter', 4]]], [['Alclad Aluminum Sheet', 30], [['Aluminum Ingot', 30], ['Copper Ingot', 10]]], [['Aluminum Casing', 60], [['Aluminum Ingot', 90]]],
    [['Aluminum Ingot', 60], [['Aluminum Scrap', 90], ['Silica', 75]]], [['Aluminum Scrap', 360, 'Water', 120], [['Alumina Solution', 240], ['Coal', 120]]], [['Alumina Solution', 120, 'Silica', 50], [['Bauxite', 120], ['Water', 180]]],
    [['Sulfuric Acid', 50], [['Sulfur', 50], ['Water', 50]]], [['Plastic', 60], [['Rubber', 30], ['Fuel', 30]]], [['Rubber', 60, 'Heavy Oil Residue', 20], [['Plastic', 20], ['Fuel', 20], ['Crude Oil', 30]]],
    [['Fuel', 40, 'Polymer Resin', 30], [['Crude Oil', 60]]], [['Petroleum Coke', 120], [['Heavy Oil Residue', 40]]], [['Compacted Coal', 25], [['Coal', 25], ['Sulfur', 25]]], [['Turbofuel', 18.75], [['Fuel', 22.5], ['Compacted Coal', 15]]],
    [['Fabric', 30], [['Polymer Resin', 30], ['Water', 30]]], [['Gas Filter', 7.5], [['Fabric', 15], ['Coal', 30], ['Iron Plate', 15]]], [['Black Powder', 30], [['Coal', 15], ['Sulfur', 15]]], [['Smokeless Powder', 20], [['Black Powder', 20], ['Heavy Oil Residue', 10]]],
    [['Empty Canister', 60], [['Plastic', 30]]], [['Packaged Fuel', 40], [['Fuel', 40], ['Empty Canister', 40]]], [['Rifle Ammo', 75], [['Copper Sheet', 15], ['Smokeless Powder', 10]]],
    [['Encased Uranium Cell', 25, 'Sulfuric Acid', 10], [['Uranium', 50], ['Concrete', 15], ['Sulfuric Acid', 40]]], [['Uranium Fuel Rod', 0.4], [['Encased Uranium Cell', 20], ['Encased Industrial Beam', 1.2], ['Electromagnetic Control Rod', 2]]],
    [['Nitric Acid', 30], [['Nitrogen Gas', 120], ['Water', 30], ['Iron Plate', 10]]], [['Non-Fissile Uranium', 50], [['Uranium Waste', 37.5], ['Silica', 25], ['Nitric Acid', 15], ['Sulfuric Acid', 15]]],
    [['Plutonium Pellet', 30], [['Non-Fissile Uranium', 100], ['Uranium Waste', 25]]], [['Encased Plutonium Cell', 5], [['Plutonium Pellet', 10], ['Concrete', 20]]], [['Plutonium Fuel Rod', 0.25], [['Encased Plutonium Cell', 7.5], ['Steel Beam', 4.5], ['Electromagnetic Control Rod', 1.5], ['Heat Sink', 2.5]]],
];
const WANT = {
    'Thermal Propulsion Rocket': 1, 'Assembly Director System': 1.5, 'Magnetic Field Generator': 2, 'Radio Control Unit': 2, Battery: 30, 'Gas Filter': 7.5, 'Rifle Ammo': 40, 'Packaged Fuel': 20,
    'Uranium Fuel Rod': 0.8, 'Plutonium Fuel Rod': 0.1, 'Turbofuel': 150, 'Petroleum Coke': 40, Concrete: 60, 'Smart Plating': 1, Supercomputer: 1,
};
const BURNED = [['Coal', 600], ['Water', 2400], ['Turbofuel', 150], ['Uranium Fuel Rod', 0.8]];

/** @returns {{items: [{name, made, used}], lines}} `scale` multiplies every amount, as another poll would. */
export function lateGame({scale = 1} = {}) {
    const runs = new Array(RECIPES.length).fill(0);
    const need = () => {
        const n = new Map(Object.entries(WANT));
        for (const [item, v] of BURNED) if (!(item in WANT)) n.set(item, v);
        RECIPES.forEach(([, ins], i) => ins.forEach(([item, v]) => n.set(item, (n.get(item) ?? 0) + v * runs[i])));
        return n;
    };
    for (let k = 0; k < 200; k++) { // the loops settle
        const n = need();
        RECIPES.forEach(([[item, per]], i) => {
            runs[i] = (n.get(item) ?? 0) / per;
        });
    }
    const lines = RECIPES.map(([out, ins], i) => ({
        name: out[0], in: ins.map(([item, v]) => [item, v * runs[i] * scale]),
        out: [[out[0], out[1]], ...(out[2] ? [[out[2], out[3]]] : [])].map(([item, v]) => [item, v * runs[i] * scale]),
    }));
    lines.push({name: 'Generators', sink: true, in: BURNED.map(([item, v]) => [item, v * scale]), out: [['Uranium Waste', 40 * scale]]});
    const total = (key) => {
        const by = new Map();
        for (const l of lines) for (const [item, v] of l[key]) by.set(item, (by.get(item) ?? 0) + v);
        return by;
    };
    const made = total('out'), used = total('in');
    return {
        lines,
        items: [...new Set([...made.keys(), ...used.keys()])].map((name) => {
            const raw = !made.has(name) || name === 'Water';
            return {name, raw, made: raw ? used.get(name) : made.get(name), used: used.get(name) ?? 0};
        }),
    };
}
