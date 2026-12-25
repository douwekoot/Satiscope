// Layout and trace behind the Flow page (web/src/flowlayout.js), on a small line, a loop, the demo and a late-game factory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {graphOf, layoutFlow, linksOf, traceOf} from '../web/src/flowlayout.js';
import {DEMO_LINES} from '../src/demolines.js';
import {lateGame} from './helpers/lategame.js';

const SIZE = {w: 1200, h: 600, labelW: 130, minPitch: 160};
const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const node = (g, name) => g.nodes.find((n) => n.name === name);
const PLATES = [
    {name: 'Iron Ingot', in: [['Iron Ore', 60]], out: [['Iron Ingot', 60]]},
    {name: 'Iron Plate', in: [['Iron Ingot', 45]], out: [['Iron Plate', 30]]},
];
const RAW = (name, made) => ({name, made, raw: true});

/* Nothing lies outside the picture and nothing in a column overlaps. */
function sound(l) {
    const cols = new Map();
    for (const n of l.nodes) {
        assert.ok(n.x >= 0 && n.x < l.w && n.y - n.top >= -0.01 && n.y + n.h <= l.h + 0.01, `${n.name} is inside`);
        cols.set(n.col, [...(cols.get(n.col) ?? []), n]);
    }
    for (const c of cols.values()) {
        c.sort((a, b) => a.y - b.y);
        c.slice(1).forEach((n, i) => assert.ok(c[i].y + c[i].h <= n.y - n.top + 0.01, `${c[i].name} and ${n.name}`));
    }
    assert.ok(l.bottom <= l.h + 0.01, 'loops are inside');
    for (const x of l.links) assert.doesNotMatch(x.d(), /NaN|undefined/);
}

test('flow layout: a line with two products splits what it takes in; the generators are a node of their own', () => {
    const links = linksOf([
        {name: 'Fuel', in: [['Crude Oil', 60]], out: [['Fuel', 40], ['Polymer Resin', 20]]},
        {name: 'Generators', sink: true, in: [['Fuel', 40]], out: [['Uranium Waste', 10]]},
    ]);
    const v = (from, to) => links.find((l) => l.from === from && l.to === to)?.v;
    near(v('Crude Oil', 'Fuel'), 40);
    near(v('Crude Oil', 'Polymer Resin'), 20);
    assert.equal(v('Fuel', 'Generators'), 40);
    assert.equal(v('Generators', 'Uranium Waste'), 10);
});

test('flow layout: what nobody takes, what is not made here and what is mined', () => {
    const g = graphOf([RAW('Iron Ore', 60), {name: 'Iron Ingot', made: 60}, {name: 'Iron Plate', made: 30}], PLATES);
    assert.deepEqual(g.nodes.map((n) => [n.name, n.col]).sort(), [['Iron Ingot', 1], ['Iron Ore', 0], ['Iron Plate', 2]]);
    assert.equal(node(g, 'Iron Ingot').rest, 15);
    assert.equal(node(g, 'Iron Ore').mined, 60);
    const area = graphOf([{name: 'Iron Plate', made: 30}, {name: 'Iron Ingot', made: 10}], [PLATES[1]]);
    assert.equal(node(area, 'Iron Ingot').gap, 35);
    assert.deepEqual(traceOf(area, 'Iron Plate', {local: true}).start, [{name: 'Iron Ingot', perMin: 45}]);
    // Rounding is neither a surplus nor a shortage.
    const close = graphOf([RAW('Iron Ore', 60.4), {name: 'Iron Ingot', made: 45.5}, {name: 'Iron Plate', made: 30}], PLATES);
    assert.equal(node(close, 'Iron Ore').rest, 0);
    assert.equal(node(close, 'Iron Ingot').rest, 0);
});

test('flow trace: the share of every ribbon that ends in an item, and the raw items it needs', () => {
    const g = graphOf([RAW('Iron Ore', 60), {name: 'Iron Ingot', made: 60}, {name: 'Iron Plate', made: 30}], PLATES);
    const t = traceOf(g, 'Iron Plate');
    near(t.up.get('Iron Ore|Iron Ingot'), 0.75);
    near(t.start[0].perMin, 45);
    assert.deepEqual([...traceOf(g, 'Iron Ore').down], [['Iron Ore|Iron Ingot', true], ['Iron Ingot|Iron Plate', false]]);
    assert.equal(traceOf(g, 'Nothing').start.length, 0);
});

test('flow trace: a loop is counted until it settles', () => {
    // Half of the Plastic goes back into Rubber, so the oil in it comes round again.
    const g = graphOf([RAW('Oil', 90), {name: 'Rubber', made: 100}, {name: 'Plastic', made: 50}], [
        {name: 'Rubber', in: [['Oil', 90], ['Plastic', 25]], out: [['Rubber', 100]]},
        {name: 'Plastic', in: [['Rubber', 60]], out: [['Plastic', 50]]},
    ]);
    assert.equal(g.links.filter((l) => l.loop).length, 1);
    const t = traceOf(g, 'Plastic');
    near(t.share.get('Rubber'), 0.6);
    near(t.start[0].perMin, 54);
    near(traceOf(g, 'Rubber').share.get('Plastic'), 0.5);
    sound(layoutFlow(g, SIZE));
});

test('flow layout: a mined item stays on the left when a machine gives some of it back', () => {
    const g = graphOf([RAW('Water', 180), RAW('Bauxite', 120), {name: 'Alumina Solution', made: 120}, {name: 'Aluminum Scrap', made: 180}], [
        {name: 'Alumina Solution', in: [['Bauxite', 120], ['Water', 180]], out: [['Alumina Solution', 120]]},
        {name: 'Aluminum Scrap', in: [['Alumina Solution', 120]], out: [['Aluminum Scrap', 180], ['Water', 60]]},
    ]);
    assert.equal(node(g, 'Water').col, 0);
    assert.deepEqual(g.links.filter((l) => l.loop).map((l) => l.to), ['Water']);
    near(traceOf(g, 'Aluminum Scrap').start.find((s) => s.name === 'Water').perMin, 120);
    sound(layoutFlow(g, SIZE));
});

test('flow layout: the demo and a late-game factory fit, and a big one gets a larger picture', () => {
    const made = new Map();
    for (const l of DEMO_LINES) for (const [n, v] of [...l.in, ...l.out]) made.set(n, Math.max(made.get(n) ?? 0, v));
    const demo = layoutFlow(graphOf([...made].map(([name, v]) => ({name, made: v})), DEMO_LINES), SIZE);
    sound(demo);
    assert.equal(demo.h, 600);
    const big = lateGame();
    const l = layoutFlow(graphOf(big.items, big.lines), SIZE);
    assert.ok(l.nodes.length > 80 && l.links.some((x) => x.loop));
    assert.ok(l.w > SIZE.w && l.h > SIZE.h);
    sound(l);
});

test('flow layout: new amounts keep every item in its place, and a stopped line only takes itself away', () => {
    const a = lateGame(), b = lateGame({scale: 1.2});
    const first = layoutFlow(graphOf(a.items, a.lines), SIZE);
    const again = layoutFlow(graphOf(a.items, a.lines), SIZE);
    assert.deepEqual(again.order, first.order, 'the same factory gives the same picture');
    const second = layoutFlow(graphOf(b.items, b.lines), SIZE, first.order);
    assert.deepEqual(second.order, first.order);
    const gone = (list) => list.filter((x) => x.name !== 'Rifle Ammo');
    const third = layoutFlow(graphOf(gone(a.items), gone(a.lines)), SIZE, first.order);
    const kept = third.order.map((c) => new Set(c));
    assert.deepEqual(third.order, first.order.map((c, i) => c.filter((k) => kept[i].has(k))));
    sound(second);
    sound(third);
});

test('flow layout: nothing at all, and one item alone', () => {
    assert.deepEqual(graphOf([], []).nodes, []);
    const one = layoutFlow(graphOf([RAW('Iron Ore', 60)], []), SIZE);
    assert.equal(one.nodes.length, 1);
    sound(one);
});
