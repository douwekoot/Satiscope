// --demo stand-in for the world's recipe lines (src/resources.js linesOf). The recorded data holds 40 of its machines but
// the item table of the whole world; these are the standard recipes that add up to that table (test/resources.test.js).
const R = (out, inp) => ({name: out[0][0], out, in: inp});
export const DEMO_LINES = [
    R([['Iron Ingot', 382.2]], [['Iron Ore', 382.2]]),
    R([['Steel Ingot', 328.9]], [['Iron Ore', 328.9], ['Coal', 328.9]]),
    R([['Copper Ingot', 44.9]], [['Copper Ore', 44.9]]),
    R([['Caterium Ingot', 54]], [['Caterium Ore', 162]]),
    R([['Concrete', 90]], [['Limestone', 270]]),
    R([['Quartz Crystal', 36.8]], [['Raw Quartz', 61.3]]),
    R([['Fuel', 440], ['Polymer Resin', 330]], [['Crude Oil', 660]]),
    R([['Plastic', 20]], [['Polymer Resin', 60], ['Water', 20]]),
    R([['Rubber', 15]], [['Polymer Resin', 30], ['Water', 30]]),
    R([['Iron Plate', 145.9]], [['Iron Ingot', 218.9]]),
    R([['Iron Rod', 166.9]], [['Iron Ingot', 166.9]]),
    R([['Screws', 380.6]], [['Iron Rod', 95.2]]),
    R([['Reinforced Iron Plate', 17.1]], [['Iron Plate', 102.7], ['Screws', 205.2]]),
    R([['Rotor', 5.2]], [['Iron Rod', 26], ['Screws', 129.1]]),
    R([['Modular Frame', 4.9]], [['Reinforced Iron Plate', 7.3], ['Iron Rod', 29.1]]),
    R([['Steel Beam', 75.9]], [['Steel Ingot', 303.7]]),
    R([['Steel Pipe', 16.5]], [['Steel Ingot', 24.8]]),
    R([['Encased Industrial Beam', 12.5]], [['Steel Beam', 37.6], ['Concrete', 75.1]]),
    R([['Wire', 110.8]], [['Copper Ingot', 55.4]]),
    R([['Cable', 35.9]], [['Wire', 71.7]]),
    R([['Copper Sheet', 4.1]], [['Copper Ingot', 8.2]]),
    R([['Stator', 2.8]], [['Steel Pipe', 8.3], ['Wire', 22.3]]),
    R([['Motor', 1.3]], [['Rotor', 2.7], ['Stator', 2.7]]),
    R([['Circuit Board', 0.2]], [['Copper Sheet', 0.5], ['Plastic', 0.8]]),
    R([['Computer', 0.1]], [['Circuit Board', 0.3], ['Cable', 0.6], ['Plastic', 1.2]]),
    R([['Crystal Oscillator', 2]], [['Quartz Crystal', 36], ['Cable', 27.9], ['Reinforced Iron Plate', 5]]),
    R([['Quickwire', 269.2]], [['Caterium Ingot', 53.8]]),
    R([['Versatile Framework', 5]], [['Modular Frame', 2.5], ['Steel Beam', 30]]),
    {name: 'Generators', sink: true, out: [], in: [['Coal', 960], ['Water', 2880], ['Fuel', 480]]},
];

// The same lines at full speed: each recipe scaled to the full speed of its first product in the item table
// (getProdStats). The generators stay as they are.
export function demoFullLines(table = []) {
    const factor = new Map(table.map((p) => [p.Name, p.CurrentProd > 0 ? p.MaxProd / p.CurrentProd : 1]));
    const scale = (list, k) => list.map(([name, n]) => [name, Math.round(n * k * 100) / 100]);
    return DEMO_LINES.map((l) => (l.sink ? l : {...l, out: scale(l.out, factor.get(l.name) ?? 1), in: scale(l.in, factor.get(l.name) ?? 1)}));
}
