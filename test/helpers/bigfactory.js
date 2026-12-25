// A made-up endgame factory in FRM's shapes, for measuring the map on big saves (scripts/map-bench.js). Repeatable: the same
// size always gives the same factory. `machines` sets the size; belts, pipes, wires and storage follow in the numbers
// large saves have per machine.
import {DEMO_WORLD, demoStatic} from '../../src/demo.js';
import {loadFixtures} from '../fixtures/load.js';
import {randomFrom} from './randomfactory.js';

const KINDS = [
    ['Smelter', 'SmelterMk1', 'Iron Ingot', 'Iron Ore', 600], ['Constructor', 'ConstructorMk1', 'Iron Plate', 'Iron Ingot', 800],
    ['Constructor', 'ConstructorMk1', 'Screw', 'Iron Rod', 800], ['Assembler', 'AssemblerMk1', 'Reinforced Iron Plate', 'Iron Plate', 1000],
    ['Foundry', 'FoundryMk1', 'Steel Ingot', 'Coal', 1000], ['Manufacturer', 'ManufacturerMk1', 'Computer', 'Circuit Board', 1800],
    ['Refinery', 'OilRefinery', 'Plastic', 'Crude Oil', 1000], ['Blender', 'Blender', 'Cooling System', 'Heat Sink', 1800],
];
const FLOOR = 24; // machines per row
const ROWS = 6; // rows per floor

export function bigFactory({machines = 4000, seed = 7} = {}) {
    const rnd = randomFrom(seed);
    const fx = loadFixtures();
    const out = {...demoStatic(fx), ...fx, getSessionInfo: {SessionName: DEMO_WORLD, IsPaused: false}};
    const lists = {getFactory: [], getExtractor: [], getGenerators: [], getStorageInv: [], getBelts: [], getPipes: [], getCables: [], getPowerPoles: [], getTrainRails: [], getTrains: [], getTrainStation: [], getResourceNode: []};
    let id = 0;
    const add = (list, prefix, o) => lists[list].push({...o, ID: `${prefix}_${++id}`});
    const at = (x, y, z = 0) => ({x, y, z, rotation: 0});
    const spline = (pts) => pts.map(([x, y, z = 0]) => ({x, y, z}));
    /** A belt or pipe from a to b as the game stores one: an L with rounded corner points. */
    const bend = (a, b, z) => {
        const pts = [[a[0], a[1], z]];
        for (let k = 1; k <= 4; k++) pts.push([a[0] + (b[0] - a[0]) * Math.sin((k * Math.PI) / 10), a[1] + (b[1] - a[1]) * (1 - Math.cos((k * Math.PI) / 10)), z]);
        pts.push([b[0], b[1], z]);
        return spline(pts);
    };
    const machine0 = fx.getFactory[0];
    const sites = [];
    let left = machines;
    while (left > 0) {
        // A few very large sites, many small ones.
        const n = Math.min(left, Math.round(20 + 700 * rnd() ** 4));
        sites.push({n, x: -260000 + 600000 * rnd(), y: -300000 + 600000 * rnd()});
        left -= n;
    }
    for (const site of sites) {
        const [name, cls, recipe, input, step] = KINDS[Math.floor(rnd() * KINDS.length)];
        const row = 3200;
        for (let i = 0; i < site.n; i++) {
            const col = i % FLOOR;
            const r = Math.floor(i / FLOOR) % ROWS;
            const z = Math.floor(i / (FLOOR * ROWS)) * 1200;
            const x = site.x + col * step;
            const y = site.y + r * row;
            const roll = rnd();
            const blocked = roll < 0.12;
            const idle = roll >= 0.12 && roll < 0.2;
            const dark = roll > 0.995;
            add('getFactory', `Build_${cls}_C`, {
                ...machine0, Name: name, ClassName: `Build_${cls}_C`, location: at(x, y, z), Recipe: recipe,
                production: [{...machine0.production[0], Name: recipe, Amount: blocked ? 100 : 1, CurrentProd: 20}],
                ingredients: [{...machine0.ingredients[0], Name: input, Amount: idle ? 0 : 50, CurrentConsumed: 20}],
                OutputInventory: [{Name: recipe, Amount: blocked ? 100 : 5, MaxAmount: 100}],
                InputInventory: [{Name: input, Amount: idle ? 0 : 50, MaxAmount: 100}],
                Productivity: blocked || idle ? 0 : 70 + Math.round(30 * rnd()), IsProducing: !blocked && !idle,
                PowerInfo: {...machine0.PowerInfo, CircuitID: dark ? -1 : 0, CircuitGroupID: dark ? -1 : 0},
            });
            // Two manifolds along the row, a feeder each, and lifts and links between them.
            const lanes = [[y - 900, z], [y + 900, z]];
            for (const [ly, lz] of lanes) {
                add('getBelts', 'Build_ConveyorBeltMk3_C', {Name: 'Conveyor Belt Mk.3', ItemsPerMinute: 270, SplineData: spline([[x, ly, lz], [x + step * 0.5, ly, lz], [x + step, ly, lz]])});
                add('getBelts', 'Build_ConveyorBeltMk3_C', {Name: 'Conveyor Belt Mk.3', ItemsPerMinute: 270, SplineData: bend([x, ly], [x + 200, y + (ly < y ? -350 : 350)], lz)});
                add('getBelts', 'Build_ConveyorLiftMk3_C', {Name: 'Conveyor Lift Mk.3', ItemsPerMinute: 270, location0: at(x + 100, ly, lz), location1: at(x + 100, ly + 60, lz + 400)});
            }
            if (i % 2) add('getPipes', 'Build_Pipeline_C', {Name: 'Pipeline Mk.1', SplineData: bend([x, y], [x + step * 2, y + 1300], z)});
            add('getCables', 'Build_PowerLine_C', {Name: 'Power Line', location0: at(x, y, z), location1: at(x + step / 2, y + 400, z + 300)});
            if (i % 2) {
                add('getPowerPoles', 'Build_PowerPoleMk1_C', {Name: 'Power Pole Mk.1', location: at(x + step / 2, y + 400, z + 300)});
                add('getCables', 'Build_PowerLine_C', {Name: 'Power Line', location0: at(x + step / 2, y + 400, z + 300), location1: at(x + step * 2.5, y + 400, z + 300)});
                const full = rnd() < 0.05;
                add('getStorageInv', 'Build_StorageContainerMk1_C', {Name: 'Storage Container', location: at(x + 300, y + 1500, z), Inventory: [{Name: recipe, Amount: full ? 4800 : 1200, MaxAmount: 200}], Slots: 24, SlotsUsed: full ? 24 : 12});
            }
            if (i % 9 === 0) add('getGenerators', 'Build_GeneratorCoal_C', {...fx.getGenerators[0], Name: 'Coal Generator', LoadPercentage: rnd() < 0.9 ? 80 : 0, location: at(x, y + 30000, z), PowerInfo: {CircuitID: 0, CircuitGroupID: 0}});
            if (i % 11 === 0) add('getExtractor', 'Build_MinerMk2_C', {...machine0, Name: 'Miner Mk.2', Recipe: 'Iron Ore', location: at(x - 8000, y - 12000, z), Productivity: 100, IsProducing: true, PowerInfo: {...machine0.PowerInfo, CircuitID: 0}});
        }
        // A train line from the site before this one: pieces of 12 m, a few curve points each.
        const prev = sites[sites.indexOf(site) - 1];
        if (prev) {
            const n = Math.round(Math.hypot(prev.x - site.x, prev.y - site.y) / 5000);
            const p = (k) => [prev.x + ((site.x - prev.x) * k) / n, prev.y + ((site.y - prev.y) * k) / n + 9000 * Math.sin((k / n) * Math.PI * 2)];
            for (let k = 0; k < n; k++) add('getTrainRails', 'Build_RailroadTrack_C', {Name: 'Railway', SplineData: spline([p(k), p(k + 0.33), p(k + 0.66), p(k + 1)])});
        }
        add('getTrainStation', 'Build_TrainStation_C', {Name: `Site ${sites.indexOf(site) + 1}`, location: at(site.x - 3000, site.y - 3000)});
        add('getTrains', 'BP_Train_C', {...fx.getTrains[0], Name: `Train ${sites.indexOf(site) + 1}`, ForwardSpeed: 90, Docking: 'TDS_None', location: at(site.x - 20000 * rnd(), site.y - 20000 * rnd())});
    }
    const RES = [['Iron Ore', 'Solid'], ['Copper Ore', 'Solid'], ['Limestone', 'Solid'], ['Coal', 'Solid'], ['Crude Oil', 'Liquid'], ['Nitrogen Gas', 'Gas']];
    for (let i = 0; i < 600; i++) {
        const [Name, ResourceForm] = RES[i % RES.length];
        add('getResourceNode', 'node', {Name, ResourceForm, Purity: ['Pure', 'Normal', 'Impure'][i % 3], NodeType: 'Node', Exploited: i % 2 === 0, location: at(-300000 + 700000 * rnd(), -350000 + 700000 * rnd())});
    }
    return {...out, ...lists};
}

/** fetchFn for startCore: trains move a little on every ask, so every poll changes the picture as in the game. */
export function bigFetch(opts) {
    const data = bigFactory(opts);
    let n = 0;
    return async (endpoint) => {
        if (endpoint !== 'getTrains') return structuredClone(data[endpoint] ?? []);
        n++;
        return data.getTrains.map((t) => ({...t, location: {...t.location, x: t.location.x + n * 800}}));
    };
}
