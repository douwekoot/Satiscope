// Factory simulator, part 5: the check of one save as text, for scripts/flow-check.js. Pure: no files, no game.
import {flowGraph} from './flowgraph.js';
import {solveFlow} from './flowsolve.js';
import {causeOf} from './flowcause.js';
import {scoreFlow} from './flowscore.js';

const STOCK_MIN = 5; // the game measures productivity over about 5 minutes, so container stock counts for that long
const LABEL = {machine: 'Machines', extractor: 'Extractors', generator: 'Generators'};

/**
 * @param objects parsed save objects; book: RecipeBook; world: session name; saved: time of the save (ms)
 * @param state last known state recorded by the companion ({ time, live }, src/laststate.js) or null
 * @param top how many misses to list; why: a machine id to follow to the cause
 * @returns { text, model, result, score }
 */
export function checkFlow(objects, book, {world = null, saved = null, state = null, top = 15, why = null} = {}) {
    if (state) book.learnLayers(state.live);
    const model = flowGraph(objects, book);
    const started = Date.now();
    const result = solveFlow(model, {horizonMin: STOCK_MIN});
    const seconds = (Date.now() - started) / 1000;
    const score = scoreFlow(model, result);
    const r = model.report;
    const lines = [];
    const say = (t) => lines.push(t);

    const n = (v) => Number(v ?? 0).toLocaleString('en-US');
    const pct = (v) => `${Math.round(v * 100)}%`;
    const item = (c) => book.itemName(c) ?? c;
    const nodes = new Map(model.nodes.map((x) => [x.id, x]));
    const areaOf = (x) => (state?.live?.areas ?? []).find((a) => a.box && x.x >= a.box[0] && x.x <= a.box[2] && x.y >= a.box[1] && x.y <= a.box[3])?.name;
    const nameOf = (id) => {
        const x = nodes.get(id);
        if (!x) return id;
        const what = book.recipes.get(x.recipe)?.name ?? (x.out?.[0] ? item(x.out[0][0]) : book.buildings.get(x.cls)?.name ?? x.cls);
        return `${what}, ${areaOf(x) ?? `${Math.round(x.x / 100)} / ${Math.round(x.y / 100)} m`}`;
    };
    const causeText = (id) => {
        const c = causeOf(model, result, id);
        if (!c) return 'runs at full speed';
        const {root, path: via} = c;
        const text = {
            belt: () => `belt ${root.belt} is full at ${root.cap}/min`,
            pipe: () => `the pipes to it let too little ${item(root.item)} through`,
            made: () => `everything that makes ${root.item ? item(root.item) : 'its input'} runs at full speed`,
            taken: () => `everything that takes ${item(root.item)} has enough`,
            open: () => (root.side === 'in' ? `nothing brings ${item(root.item)}` : `nothing takes ${item(root.item)}`),
            stuck: () => `${item(root.stuck)} blocks belt ${root.belt}`,
            storage: () => `storage for ${item(root.item)} is full`,
            off: () => `${nameOf(root.node)} is off (${root.reason})`,
            loop: () => 'the machines wait for each other',
        }[root.kind]();
        return via.length > 1 ? `${text} (${via.length - 1} ${via.length === 2 ? 'machine' : 'machines'} further on)` : text;
    };

    say(`\n${world ?? 'World without a name'}: ${n(r.counts.machine)} machines, ${n(r.counts.extractor)} extractors, ${n(r.counts.generator)} generators, `
        + `${n(r.counts.runs)} belt runs, ${n(r.counts.pipeNetworks)} pipe networks.`);
    if (state && saved) {
        const min = Math.round((state.time - saved) / 60000);
        say(`Recorded live data from ${Math.abs(min)} min ${min < 0 ? 'before' : 'after'} the save.`);
    } else if (!state) say('No recorded live data for this world, so every resource node is taken as normal purity.');
    say(`Solved in ${seconds.toFixed(1)} s${result.settled ? '' : `, not settled: ${result.moving.length} values still move`}.`);

    for (const [kind, g] of Object.entries(score.groups)) {
        say(`\n${LABEL[kind]} with a measurement: ${n(g.n)}`);
        say(`  ${''.padEnd(24)}${'mean error'.padStart(12)}${'within 10 points'.padStart(20)}`);
        for (const [label, s] of [['Simulator', g.simulator], ['Guess: all at 100%', g.full], ['Guess: all at average', g.average]]) {
            say(`  ${label.padEnd(24)}${`${(s.meanError * 100).toFixed(1)} points`.padStart(12)}${pct(s.near).padStart(20)}`);
        }
        say(`  Under 90%: ${n(g.slow.measured)} in the save, ${n(g.slow.predicted)} predicted, ${n(g.slow.both)} in both.`);
    }
    if (!Object.keys(score.groups).length) say('\nNo machine in this save has a measured productivity.');
    const b = score.belts;
    if (b.n) say(`\nBelts with items on them: ${n(b.n)}. Backed up: ${n(b.full)} in the save, ${n(b.predicted)} predicted, ${n(b.both)} in both. Carrying an item not predicted: ${n(b.wrongItems)}.`);

    const misses = score.rows.filter((x) => Math.abs(x.diff) > 0.1).slice(0, top);
    if (misses.length) {
        say('\nLargest misses (predicted, measured):');
        for (const x of misses) say(`  ${pct(x.predicted).padStart(4)} ${pct(x.measured).padStart(4)}  ${nameOf(x.id)}. Predicted cause: ${causeText(x.id)}. ${x.id}`);
    }
    const gaps = [
        [Object.keys(r.unknownRecipes).length, `unknown recipes: ${Object.keys(r.unknownRecipes).join(', ')}`],
        [Object.keys(r.unknownBuildings).length, `buildings passed through without knowing what they do: ${Object.keys(r.unknownBuildings).join(', ')}`],
        [Object.keys(r.unknownBelts).length, `belts of unknown speed: ${Object.keys(r.unknownBelts).join(', ')}`],
        [r.assumedPurity.length, `${n(r.assumedPurity.length)} extractors taken as normal purity`],
        [r.itemsUnknown.length, `${n(r.itemsUnknown.length)} extractors with an unknown resource`],
        [r.prioritiesNotRead, `${n(r.prioritiesNotRead)} priority mergers without readable priorities`],
        [r.pipesWithoutFluid, `${n(r.pipesWithoutFluid)} pipe networks without a known fluid`],
        [r.looseConnections, `${n(r.looseConnections)} connections to something the save does not hold`],
        [r.stationsPooled, `${n(r.stationsPooled)} vehicle and train stations taken as one shared pool per kind`],
        [r.stationsIdle, `${n(r.stationsIdle)} train platforms no train has used for an hour, taken as out of use`],
        [Object.keys(score.skipped).length, `machines left out: ${Object.entries(score.skipped).map(([k, v]) => `${n(v)} ${k}`).join(', ')}`],
        [score.offButRan, `${n(score.offButRan)} of those were measured running, so the simulator may read them wrong`],
    ].filter(([on]) => on);
    if (gaps.length) say(`\nAssumed or left out:\n${gaps.map(([, t]) => `  ${t}`).join('\n')}`);
    if (why) {
        const c = causeOf(model, result, why);
        say(`\n${nameOf(why)}: ${causeText(why)}`);
        for (const id of c?.path ?? []) say(`  ${pct(result.makers.get(id).rate).padStart(4)}  ${nameOf(id)}  ${id}`);
    }
    return {text: lines.join('\n').trim(), model, result, score};
}
