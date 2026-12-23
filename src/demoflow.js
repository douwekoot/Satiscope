// --demo stand-in for the factory simulator's saves: the recorded machines have no belts, so a few of them are joined
// into small made-up lines, and the real simulator (src/flowsolve.js, src/flowview.js) works those out.
import {viewSuggest} from './flowadvice.js';
import {suggestFlow} from './flowsuggest.js';
import {viewOf} from './flowview.js';
import {RecipeBook} from './recipes.js';
import {loadFixtures} from '../test/fixtures/load.js';

const DEMO_WORLD = 'Demo world';
const MK1 = 60;
const MK2 = 120;

export function demoFlowModel(fx = loadFixtures()) {
    const nodes = [];
    const edges = [];
    const lines = new Map();
    const heights = new Map(); // belt id -> its height at each point, cm
    const at = new Map(); // node -> [x, y] in cm
    const zOf = new Map(); // node -> height in cm
    const add = (id, kind, x, y, more = {}) => {
        nodes.push({id, kind, x, y, ...more});
        at.set(id, [x, y]);
        zOf.set(id, more.z ?? 0);
        return id;
    };
    // A belt with one corner, from one building to the next. drawn = false: supply that only keeps a machine busy.
    const belt = (from, to, cap = MK1, drawn = true) => {
        const id = `demo-flow-${edges.length}`;
        const [a, b] = [at.get(from.split('.')[0]), at.get(to.split('.')[0])];
        lines.set(id, drawn ? [...a, b[0], a[1], ...b] : []);
        const [za, zb] = [zOf.get(from.split('.')[0]) ?? 0, zOf.get(to.split('.')[0]) ?? 0];
        heights.set(id, [za, za, zb]);
        const [f, fromPort = null] = from.split('.');
        const [t, toPort = null] = to.split('.');
        edges.push({id, from: f, fromPort, to: t, toPort, cap, belts: [id], slowest: id, seen: null});
    };
    const rates = (l, key) => (l ?? []).map((p) => [p.Name, Number(p[key]) || 0]);
    const list = fx.getFactory.filter((f) => f.location);
    const ids = list.map((f) => {
        const clock = (Number(f.ManuSpeed) || 100) / 100;
        return add(f.ID, 'machine', f.location.x, f.location.y, {
            cls: f.ClassName ?? f.Name, z: f.location.z ?? 0, recipe: f.Recipe, clock, measured: Math.min(1, (Number(f.Productivity) || 0) / 100),
            in: rates(f.ingredients, 'MaxConsumed'), out: rates(f.production, 'MaxProd'), off: null,
        });
    });
    const joined = new Set();
    const use = (...of) => of.map((i) => {
        joined.add(ids[i]);
        nodes[i].measured = null; // what was recorded belongs to other belts
        return ids[i];
    });
    const miner = (id, name, item, perMin, x, y, off = null) => add(id, 'extractor', x, y, {cls: name, in: [], out: [[item, perMin]], clock: 1, measured: off ? 0 : 1, off});
    // One belt past a row of machines: a splitter before each (`up` false: a merger after each).
    const row = (from, machines, cap, dy, up = true) => {
        let prev = from;
        machines.forEach((m, i) => {
            const [x, y] = at.get(m);
            const s = add(`demo-${up ? 'splitter' : 'merger'}-${m}`, up ? 'splitter' : 'merger', x + dy, y);
            if (up) belt(prev, s, cap);
            else if (i) belt(prev, s, cap);
            belt(up ? s : m, up ? m : s, MK1);
            prev = s;
        });
        return prev;
    };

    // 1. Iron ingots from six smelters share one Mk.2 belt, which is too slow for them.
    const [ingots, rods] = [use(16, 17, 18, 19, 20, 21), use(5, 11)];
    const mine = at.get(ingots[0]);
    row(miner('demo-miner-1', 'Miner Mk.2', 'Iron Ore', 240, mine[0] - 6000, mine[1]), ingots, 270, -1200);
    const end = row(null, ingots, MK2, 1200, false);
    // 2. The rods for the Rotors come from one Constructor.
    const more = add('demo-splitter-rods', 'splitter', at.get(rods[0])[0] + 1200, at.get(rods[0])[1]);
    belt(end, more, MK2);
    belt(more, rods[0]);
    belt(more, add('demo-store-ingots', 'storage', at.get(rods[0])[0] + 2400, at.get(rods[0])[1] + 1200, {stock: [], room: () => 1e6}), MK2);
    belt(rods[0], rods[1]);
    belt(add('demo-store-screws', 'storage', at.get(rods[1])[0] - 2000, at.get(rods[1])[1] + 1200, {stock: [['Screws', 5000]], room: () => 0}), rods[1], MK2);
    belt(rods[1], add('demo-store-rotors', 'storage', at.get(rods[1])[0] + 2000, at.get(rods[1])[1], {stock: [], room: () => 1e6}));
    // 3. A miner without power stops a row of smelters and the Rotors after them.
    const cold = use(23, 24, 25, 26, 27, 28);
    const [x, y] = at.get(cold[0]);
    row(miner('demo-miner-2', 'Miner Mk.1', 'Iron Ore', 60, x - 4000, y - 1500, 'unpowered'), cold, MK1, -300);
    belt(row(null, cold, MK1, 300, false), add('demo-store-cold', 'storage', x + 5000, y + 1500, {stock: [], room: () => 1e6}));

    // The rest runs on supply of its own.
    list.forEach((f, i) => {
        const n = nodes[i];
        if (joined.has(n.id)) return;
        if (Number(f.PowerInfo?.CircuitID ?? f.CircuitID) < 0 || f.PowerInfo?.CircuitGroupID < 0) n.off = 'unpowered';
        for (const [item, perMin] of n.in) belt(add(`demo-supply-${i}-${item}`, 'storage', n.x, n.y, {stock: [[item, perMin * 100]], room: () => 0}), n.id, 1200, false);
        belt(n.id, add(`demo-sink-${i}`, 'sink', n.x, n.y), 1200, false);
    });
    return {nodes, edges, pipes: [], fluids: [], lines, heights};
}

/** The { get } of src/flowrun.js for --demo; only the recorded world has a prediction. */
export function createDemoFlow({delayMs = 400, now = Date.now()} = {}) {
    const saved = now - 4 * 60000;
    let json = null;
    return {
        async get(files, {world} = {}) {
            if (world !== DEMO_WORLD) throw new Error('No save of this world on this PC');
            if (!json) {
                await new Promise((r) => setTimeout(r, delayMs)); // long enough to see it load
                const {lines, heights, ...model} = demoFlowModel();
                json = JSON.stringify({world, saved, ...viewOf(model, new RecipeBook(), (id) => lines.get(id) ?? [], (id) => heights.get(id) ?? null)});
            }
            return {json, saved};
        },
    };
}

/** The { poll } of src/flowrun.js for --demo: real suggestions for the made-up lines, worked out once. */
export function createDemoSuggest({now = Date.now()} = {}) {
    const saved = now - 4 * 60000;
    let json = null;
    let asked = false;
    return {
        async poll(files, {world, areas = []} = {}) {
            if (world !== DEMO_WORLD) throw new Error('No save of this world on this PC');
            if (!asked) {
                asked = true;
                return {running: true}; // long enough to see it work
            }
            if (!json) {
                const {lines, heights, ...model} = demoFlowModel();
                const book = new RecipeBook();
                json = JSON.stringify({world, saved, ...viewSuggest(suggestFlow(model, book, {budgetMs: 8000}), model, book, {areas})});
            }
            return {json, saved};
        },
    };
}
