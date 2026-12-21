// Writes a factory model (see src/flowsolve.js) as parsed save objects, the way the game saves it: every belt its own
// object, joined port to port. Reading it back with src/flowgraph.js must give the same factory.
import {RecipeBook} from '../../src/recipes.js';

const P = 'Persistent_Level:PersistentLevel.';
const ref = (name) => ({value: {levelName: 'Persistent_Level', pathName: name ? P + name : ''}});
const cls = (name) => ({value: {levelName: '', pathName: name ? `/Game/X/${name}.${name}` : ''}});
export const TIER = {60: 1, 120: 2, 270: 3, 480: 4, 780: 5, 1200: 6};
const CLASS = {
    machine: 'Build_ConstructorMk1_C', extractor: 'Build_MinerMk1_C', splitter: 'Build_ConveyorAttachmentSplitter_C',
    merger: 'Build_ConveyorAttachmentMerger_C', smart: 'Build_ConveyorAttachmentSplitterSmart_C',
    priority: 'Build_ConveyorAttachmentMergerPriority_C', sink: 'Build_ResourceSink_C',
};

/** Collects save objects: buildings with ports, belts between them, pipes. */
export class SaveWriter {
    constructor() {
        this.objects = [];
        this.n = 0;
        this.ports = new Map(); // port name -> component object
    }

    building(clsName, {id = `${clsName}_${++this.n}`, props = {}, ports = [], powered = true} = {}) {
        this.objects.push({typePath: `/Game/X/${clsName.replace(/_C$/, '')}.${clsName}`, instanceName: P + id, transform: {translation: {x: this.n * 800, y: 0, z: 0}}, properties: props});
        for (const p of ports) this.port(id, p);
        if (powered !== null) this.objects.push({
            typePath: '/Script/FactoryGame.FGPowerConnectionComponent', instanceName: `${P}${id}.PowerInput`,
            properties: powered ? {mWires: {values: [ref('Build_PowerLine_C_1').value]}} : {},
        });
        return id;
    }

    port(id, {name, dir, index, net, type = 'FGFactoryConnectionComponent'}) {
        const properties = {};
        if (dir) properties.mDirection = {value: {name: 'EFactoryConnectionDirection', value: `EFactoryConnectionDirection::FCD_${dir}`}};
        if (index) properties.mInventoryAccessIndex = {value: index};
        if (net !== undefined) properties.mPipeNetworkID = {value: net};
        const c = {typePath: `/Script/FactoryGame.${type}`, instanceName: `${P}${id}.${name}`, properties};
        this.objects.push(c);
        this.ports.set(`${id}.${name}`, c);
    }

    join(a, b, both = true) {
        this.ports.get(a).properties.mConnectedComponent = ref(b);
        if (both) this.ports.get(b).properties.mConnectedComponent = ref(a);
    }

    part(name, type, properties) {
        this.objects.push({typePath: `/Script/FactoryGame.${type}`, instanceName: P + name, properties});
    }

    circuit(n, parts) {
        this.part(`Circuit_${n}`, 'FGPowerCircuit', {mCircuitID: {value: n}, mComponents: {values: parts.map((x) => ref(x).value)}});
    }

    /** One belt or lift; returns its id. */
    belt(tier, {lift = false, reversed = false} = {}) {
        const c = lift ? `Build_ConveyorLiftMk${tier}_C` : `Build_ConveyorBeltMk${tier}_C`;
        return this.building(c, {
            powered: null, props: lift && reversed ? {mIsReversed: {value: true}} : {},
            ports: [{name: 'ConveyorAny0', dir: 'INPUT'}, {name: 'ConveyorAny1', dir: 'OUTPUT'}],
        });
    }

    inventory(name, stacks) {
        this.objects.push({
            typePath: '/Script/FactoryGame.FGInventoryComponent', instanceName: P + name,
            properties: {mInventoryStacks: {values: stacks.map(([item, n]) => ({properties: {Item: {value: {itemReference: cls(item).value}}, NumItems: {value: n}}}))}},
        });
        return ref(name);
    }
}

/** A model of random or hand-made nodes and edges as { objects, book, ids: Map model id -> save id }. */
export function saveOf(model, rnd = () => 0.5) {
    const w = new SaveWriter();
    const book = new RecipeBook();
    const ids = new Map();
    const used = new Map(); // model id -> { in: n, out: n } ports given out
    const desc = (i) => `Desc_${i}_C`;
    for (const n of model.nodes) {
        const id = `${CLASS[n.kind]}_${++w.n}`;
        ids.set(n.id, id);
        used.set(n.id, {in: 0, out: 0});
        for (const [i] of [...n.in ?? [], ...n.out ?? []]) book.items.set(desc(i), {name: i, fluid: false, stack: 100});
        const ports = [];
        const wide = ['splitter', 'smart'].includes(n.kind) ? [1, 3] : ['merger', 'priority'].includes(n.kind) ? [3, 1] : [4, 1];
        for (let k = 1; k <= wide[0]; k++) ports.push({name: `Input${k}`, dir: 'INPUT'});
        for (let k = 1; k <= wide[1]; k++) ports.push({name: `Output${k}`, dir: 'OUTPUT', index: k - 1});
        const props = {};
        if (n.kind === 'machine') {
            const recipe = `Recipe_${n.id}_C`;
            book.recipes.set(recipe, {name: n.id, in: n.in.map(([i, v]) => [desc(i), v]), out: n.out.map(([i, v]) => [desc(i), v])});
            props.mCurrentRecipe = cls(recipe);
        } else if (n.kind === 'extractor') book.extractorRates.set(id, {item: n.out[0][0], perMin: n.out[0][1]});
        else if (n.kind === 'smart') props.mSortRules = {
            values: n.rules.map((r) => ({
                properties: {
                    ItemClass: cls({any: 'BP_WildCardDescriptor_C', overflow: 'BP_OverflowDescriptor_C', undefined: 'BP_AnyUndefinedDescriptor_C'}[r.item] ?? desc(r.item)),
                    OutputIndex: {value: Number(r.out.at(-1)) - 1},
                },
            })),
        };
        else if (n.kind === 'priority') props.mInputPriorities = {values: [1, 2, 3].map((k) => n.priorities[`Input${k}`] ?? 0)};
        w.building(CLASS[n.kind], {id, props, ports});
    }
    for (const e of model.edges) {
        // One to three belts per run, one of them the slowest; some are lifts, some links are written on one end only.
        const count = 1 + Math.floor(rnd() * 3);
        const slow = Math.floor(rnd() * count);
        const belts = [];
        for (let k = 0; k < count; k++) belts.push(w.belt(k === slow ? TIER[e.cap] : Math.min(6, TIER[e.cap] + Math.floor(rnd() * 3)), {lift: rnd() < 0.3, reversed: rnd() < 0.5}));
        for (let k = 1; k < count; k++) w.join(`${belts[k - 1]}.ConveyorAny1`, `${belts[k]}.ConveyorAny0`, rnd() < 0.8);
        if (e.from) w.join(`${ids.get(e.from)}.${e.fromPort ?? `Output${++used.get(e.from).out}`}`, `${belts[0]}.ConveyorAny0`);
        if (e.to) w.join(`${belts.at(-1)}.ConveyorAny1`, `${ids.get(e.to)}.${e.toPort ?? `Input${++used.get(e.to).in}`}`);
        ids.set(e.id, belts[0]);
    }
    // The save lists objects in no useful order.
    for (let k = w.objects.length - 1; k > 0; k--) {
        const j = Math.floor(rnd() * (k + 1));
        [w.objects[k], w.objects[j]] = [w.objects[j], w.objects[k]];
    }
    return {objects: w.objects, book, ids};
}
