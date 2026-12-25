import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {flowView, viewOf} from '../src/flowview.js';
import {FlowRunner} from '../src/flowrun.js';
import {createDemoFlow, demoFlowModel} from '../src/demoflow.js';
import {RecipeBook} from '../src/recipes.js';
import {CompanionServer} from '../src/server.js';
import {causeGroups, flowPlan, livePick, loadOf, pointsOf, prepFlow, samePick, wayOfGroup, wayOfMachine} from '../web/src/map/flowcore.js';
import {saveOf} from './helpers/savefactory.js';

const demoView = () => {
    const {lines, ...model} = demoFlowModel();
    return viewOf(model, new RecipeBook(), (id) => lines.get(id) ?? []);
};
const byTitle = (v, t) => v.causes.find((c) => c.title === t);

test('the view names what holds each machine back, and the way there', () => {
    const v = demoView();
    const belt = byTitle(v, 'Mk.2 belt full at 120 /min');
    assert.equal(belt.slows.length, 4);
    assert.equal(belt.text, 'This Mk.2 belt is full at 120 /min with more Iron Ingot waiting.');
    assert.equal(v.belts[belt.belt].flow, 120);
    assert.equal(v.belts[belt.belt].state, 'full');
    const rod = byTitle(v, 'Not enough Iron Rod');
    assert.equal(rod.text, 'The only source of Iron Rod, a Constructor Mk1 at 100% clock, already runs at full speed: 15 /min.');
    const rotor = v.machines[rod.slows[0]];
    assert.equal(rotor.rate, 0.75);
    assert.equal(rotor.state, 'slow');
    assert.deepEqual(rotor.limit, ['in', 'Iron Rod']);
    assert.deepEqual(rotor.in, [['Iron Rod', 20, 15], ['Screws', 100, 75]]);
    assert.equal(rod.way.length, 1);
    assert.equal(v.belts[rod.way[0].belt].items[0][0], 'Iron Rod');
});

test('a machine without power is a cause of its own and does not count itself', () => {
    const v = demoView();
    const c = byTitle(v, 'Miner Mk.1 without power');
    assert.equal(c.kind, 'unpowered');
    assert.equal(c.node, 'demo-miner-2');
    assert.equal(c.slows.length, 6);
    assert.ok(!c.slows.includes('demo-miner-2'));
    assert.equal(v.machines['demo-miner-2'].state, 'unpowered');
    for (const id of c.slows) {
        assert.equal(v.machines[id].next, 'demo-miner-2');
        assert.ok(v.machines[id].way.length > 0);
    }
});

test('every number in the view is finite and every belt knows its items', () => {
    const v = demoView();
    assert.doesNotMatch(JSON.stringify(v), /null,null|NaN|undefined/);
    assert.equal(v.counts.full + v.counts.slow + v.counts.waiting + v.counts.unpowered + v.counts.off, Object.keys(v.machines).length);
    for (const b of v.belts) assert.ok(Math.abs(b.items.reduce((a, [, n]) => a + n, 0) - b.flow) < 0.05, b.name);
});

test('the view of a save keeps the save\'s ids and belt positions', () => {
    const maker = (id, needs, makes) => ({id, kind: needs.length ? 'machine' : 'extractor', in: needs, out: makes, off: null});
    const {objects, book, ids} = saveOf({
        nodes: [maker('M', [], [['ore', 30]]), maker('A', [['ore', 60]], [['ingot', 60]]), {id: 'K', kind: 'sink'}],
        edges: [{id: 'x', from: 'M', to: 'A', cap: 60}, {id: 'y', from: 'A', to: 'K', cap: 60}],
    });
    const v = flowView(objects, book);
    const a = v.machines[ids.get('A')];
    assert.equal(a.rate, 0.5);
    assert.deepEqual(a.in, [['ore', 60, 30]]);
    assert.equal(v.causes[a.cause].kind, 'made');
    assert.deepEqual(v.causes[a.cause].ends, [ids.get('M')]);
    for (const b of v.belts) assert.ok(b.p.length >= 2 && b.p.every(Number.isFinite));
});

const M = {
    machines: [{id: 'Build_AssemblerMk1_C_2145118762', name: 'Assembler', recipe: 'Rotor', area: 'A1', xy: [0, 0]}, {id: 'new', name: 'Smelter', recipe: 'Iron Ingot', area: 'A1', xy: [1, 1]}],
    extractors: [], generators: [{id: 'gen', name: 'Coal-Powered Generator', xy: [5, 5]}], areas: [{id: 'A1', box: [-1000, 0, 0, 9000]}],
};

test('the layer joins the prediction to the live machines', () => {
    const F = prepFlow(demoView(), M);
    assert.equal(F.unitById.get('new').state, 'none'); // built after the save
    assert.equal(F.unitById.get('gen-0').id, 'gen');
    const rotor = F.unitById.get('Build_AssemblerMk1_C_2145118762');
    assert.equal(rotor.o.recipe, 'Rotor');
    assert.equal(rotor.rate, 0.75);
    assert.equal(F.unitById.get('demo-miner-2').o.saved, true); // only in the save
    assert.ok(F.heldByArea.get('A1') > 0);
    assert.equal(loadOf({cap: 120, flow: 60}), 0.5);
    assert.equal(prepFlow(null, M), null);
});

test('causes are listed by the machines they slow, and the way of a machine ends at its cause', () => {
    const v = demoView();
    const F = prepFlow(v, M);
    const groups = causeGroups(F);
    assert.deepEqual(groups.slice(0, 3).map((g) => [g.title, g.slows.size]), [['Miner Mk.1 without power', 6], ['Mk.2 belt full at 120 /min', 4], ['Not enough Iron Rod', 1]]);
    const id = [...groups[0].slows][0];
    const way = wayOfMachine(F, id);
    assert.deepEqual(way.order, [id, 'demo-miner-2']);
    assert.ok(way.belts.size > 0);
    assert.deepEqual(way.marks, [v.machines['demo-miner-2'].xy]);
    const all = wayOfGroup(F, groups[0]);
    assert.equal(all.units.size, 7);
    assert.equal(pointsOf(F, all).length, 8);
    assert.equal(wayOfMachine(F, 'new'), null);
    assert.equal(wayOfMachine(F, 'nothing'), null);
    assert.equal(flowPlan({icons: [{area: {id: 'A1'}, count: 9, red: true}]}, F).icons[0].count, F.heldByArea.get('A1'));
});

test('what is picked is found again in the answer for a newer save, or let go', () => {
    const F = prepFlow(demoView(), M);
    const group = causeGroups(F)[1];
    const open = {id: group.key, kind: 'flowcause', group};
    const v = demoView();
    v.belts.reverse();
    for (const c of v.causes) if (c.belt != null) c.belt = v.belts.length - 1 - c.belt;
    v.causes.reverse();
    const G = prepFlow(v, M);
    const again = samePick(G, open);
    assert.equal(G.causes[again.group.list[0]].title, group.title);
    assert.notDeepEqual(again.group.list, group.list);
    assert.deepEqual(samePick(G, F.belts[0]).ids, F.belts[0].ids);
    assert.notEqual(samePick(G, F.belts[0]).id, F.belts[0].id);
    assert.equal(samePick(prepFlow({...v, causes: []}, M), open), null);
    assert.equal(samePick(null, open), null);
    assert.equal(samePick(null, F.belts[0]), null);
    const train = {id: 't', kind: 'train'};
    assert.equal(samePick(null, train), train);
});

// ---- the runner: a stand-in worker that answers from the file's text ----
const WORKER = new URL(`data:text/javascript,${encodeURIComponent(`
import {readFileSync} from 'node:fs';
import {parentPort, workerData} from 'node:worker_threads';
const text = readFileSync(workerData.file, 'utf8');
if (text === 'hang') setInterval(() => {}, 1000);
else if (text === 'broken') parentPort.postMessage({error: 'broken save'});
else parentPort.postMessage({json: JSON.stringify({text, world: workerData.world, n: Math.random()})});
`)}`);

test('the runner works a save out once, falls back to the save before a broken one, and gives up on time', async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'flowrun-'));
    t.after(() => rm(dir, {recursive: true, force: true}));
    const file = async (name, text) => {
        await writeFile(path.join(dir, name), text);
        return path.join(dir, name);
    };
    const good = {file: await file('good.sav', 'good'), time: 1};
    const bad = {file: await file('bad.sav', 'broken'), time: 2};
    const slow = {file: await file('slow.sav', 'hang'), time: 3};
    const runner = new FlowRunner({worker: WORKER, timeoutMs: 1500});
    t.after(() => runner.close());
    const [a, b] = await Promise.all([runner.get([good], {world: 'W'}), runner.get([good], {world: 'W'})]);
    assert.equal(a.json, b.json);
    assert.equal(JSON.parse(a.json).world, 'W');
    assert.equal((await runner.get([good])).json, a.json);
    const fallback = await runner.get([bad, good]);
    assert.deepEqual([fallback.saved, fallback.json], [1, a.json]);
    assert.equal((await runner.get([bad, good])).json, a.json); // the broken one is not tried again
    await assert.rejects(runner.get([{...bad, time: 9}]), /broken save/);
    await assert.rejects(runner.get([slow]), /too long/);
    await assert.rejects(runner.get([]), /No save/);
});

test('a file that is no save gives an error, not a crash', async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'flowrun-'));
    t.after(() => rm(dir, {recursive: true, force: true}));
    const file = path.join(dir, 'x.sav');
    await writeFile(file, 'not a save');
    const runner = new FlowRunner();
    t.after(() => runner.close());
    await assert.rejects(runner.get([{file, time: 1}], {book: new RecipeBook()}), Error);
    await assert.rejects(runner.get([{file: `${file}.gone`, time: 1}]), /ENOENT/);
});

function get(port, p) {
    return new Promise((resolve, reject) => {
        http.get({host: '127.0.0.1', port, path: p, headers: {Host: `127.0.0.1:${port}`}}, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => resolve({status: res.statusCode, body: JSON.parse(body)}));
        }).on('error', reject);
    });
}

test('GET /api/flow: the prediction, unchanged for a save the page has, 503 without one', async (t) => {
    const port = 18197;
    const srv = new CompanionServer({port, fetchFn: async () => [], flow: createDemoFlow({delayMs: 0}), worlds: null, saveDir: '/nowhere'});
    srv.worlds = {saves: [], view: null, stop() {}}; // the demo has worlds without files
    await srv.listen();
    t.after(() => srv.close());
    assert.equal((await get(port, '/api/flow')).status, 503); // no world on show
    srv.health = {world: 'Demo world'};
    const r = await get(port, '/api/flow');
    assert.equal(r.status, 200);
    assert.equal(r.body.world, 'Demo world');
    assert.ok(r.body.causes.length);
    assert.deepEqual((await get(port, `/api/flow?have=${r.body.saved}`)).body, {unchanged: true});
    srv.flow = null;
    assert.equal((await get(port, '/api/flow')).status, 503);
});

test('machines carry building class, height and turn, and belts carry a height per point', () => {
    const {lines, heights, ...model} = demoFlowModel();
    const v = viewOf(model, new RecipeBook(), (id) => lines.get(id) ?? [], (id) => heights.get(id) ?? null);
    for (const m of Object.values(v.machines)) {
        assert.equal(typeof m.cls, 'string');
        assert.ok(Number.isFinite(m.z));
        assert.ok(Number.isFinite(m.yaw));
    }
    const withZ = v.belts.filter((b) => b.z);
    assert.ok(withZ.length > 0);
    for (const b of withZ) assert.equal(b.z.length, b.p.length / 2);
});

test('what is picked follows the live data, and is gone when it is gone', () => {
    const M = {
        machines: [{id: 'm1', state: 'unpowered', xy: [0, 0]}], extractors: [], storage: [], vehicles: [],
        trains: [{id: 't1', speed: 80, xy: [5, 5]}],
        generators: [{id: 'g2', load: 40, xy: [90, 0]}, {id: 'g1', load: 10, xy: [50, 0]}],
        players: [{name: 'Ada', hp: 50, xy: [3, 3]}],
        stations: [{name: 'Coal', xy: [900, 0]}, {name: 'Coal', xy: [10, 0]}],
        switches: [{id: 'sw-0', on: false, xy: [7, 7]}],
    };
    assert.deepEqual(livePick(M, {id: 'm1', kind: 'machine', state: 'blocked', xy: [0, 0]}), {id: 'm1', kind: 'machine', state: 'unpowered', xy: [0, 0]});
    assert.equal(livePick(M, {id: 't1', kind: 'train', speed: 0, xy: [0, 0]}).speed, 80);
    assert.equal(livePick(M, {id: 'player-Ada', kind: 'player', hp: 100, xy: [0, 0]}).hp, 50);
    const gen = livePick(M, {id: 'gen-0', kind: 'generator', load: 0, xy: [50, 0]});
    assert.deepEqual([gen.id, gen.load], ['gen-1', 10], 'found by place, not by its number in the list');
    assert.equal(livePick(M, {id: 'sw-0', kind: 'switch', on: true, xy: [7, 7]}).on, false);
    assert.deepEqual(livePick(M, {id: 'st-Coal', kind: 'station', xy: [10, 0]}).xy, [10, 0]);
    assert.equal(livePick(M, {id: 'm2', kind: 'machine', xy: [0, 0]}), null);
    const others = [null, {id: 'm9', kind: 'machine', saved: true, xy: [0, 0]}, {id: 'c1', kind: 'cluster', items: []}, {id: 'b1', kind: 'line'}];
    for (const o of others) assert.equal(livePick(M, o), o);
});
