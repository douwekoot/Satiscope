import {test} from 'node:test';
import assert from 'node:assert/strict';
import {components, isReservedNetColor, networkOf, partSeeds, resolveNetworks, safeNetColor} from '../web/src/map/netcore.js';

const line = (id, pts) => {
    const p = Float32Array.from(pts.flat());
    let len = 0;
    for (let i = 2; i < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    return {id, p, len};
};
const world = () => {
    const belts = [line('a', [[0, 0], [50, 0]]), line('b', [[52, 0], [100, 0]]), line('c', [[100, 2], [150, 0]]), line('far', [[500, 500], [600, 500]]), line('d', [[1000, 0], [1040, 0]])];
    return {belts, lineById: new Map(belts.map((l) => [l.id, l]))};
};

test('networks: lines whose ends meet (within a splitter gap) are one network, others are not', () => {
    const S = world();
    assert.deepEqual(networkOf(S, 'belts', 'a').map((l) => l.id).sort(), ['a', 'b', 'c']);
    assert.deepEqual(networkOf(S, 'belts', 'far').map((l) => l.id), ['far']);
});

test('networks: Through machines joins lines that end at the same machine', () => {
    const S = world();
    assert.equal(networkOf(S, 'belts', 'far').length, 1);
    const withMachine = networkOf(S, 'belts', 'c', {machines: [[150, 0], [155, 5]]});
    assert.ok(withMachine.some((l) => l.id === 'a'));
    const S2 = world();
    // a machine between 'c' (ends at 150,0) and 'd' (starts at 1000,0) is too far from both: no join
    assert.deepEqual(networkOf(S2, 'belts', 'd', {machines: [[600, 0]]}).map((l) => l.id), ['d']);
});

test('networks: a saved network follows its lines by position and survives a changed seed', () => {
    const S = world();
    const saved = [{
        id: 'n1',
        name: 'Main',
        color: '#fff',
        layer: 'belts',
        seeds: ['gone', 'b'],
        through: false
    }, {id: 'n2', name: 'Lost', color: '#fff', layer: 'belts', seeds: ['gone'], through: false}];
    const got = resolveNetworks(S, saved, {machines: [], switches: []});
    assert.equal(got.length, 1);
    assert.equal(got[0].lines.length, 3);
    assert.ok(components(S, 'belts', null).comps.length >= 3);
});

test('networks: the two sides of a power switch are separate until it is switched through', () => {
    const cables = [line('a', [[0, 0], [99, 0]]), line('c', [[99, 2], [99, 50]]), line('b', [[101, 0], [200, 0]])];
    const S = {cables, lineById: new Map(cables.map((l) => [l.id, l]))};
    const sw = [{xy: [100, 0], priority: false}, {xy: [900, 900], priority: true}];
    const ids = (o) => networkOf(S, 'cables', 'a', o).map((l) => l.id).sort();
    assert.deepEqual(ids({switches: sw}), ['a', 'c']);
    assert.deepEqual(networkOf(S, 'cables', 'b', {switches: sw}).map((l) => l.id), ['b']);
    assert.deepEqual(ids({switches: sw, throughSwitches: true}), ['a', 'b', 'c']);
    assert.deepEqual(ids({switches: [{xy: [100, 0], priority: true}], throughSwitches: true}), ['a', 'c']); // a priority switch has its own toggle
    assert.deepEqual(ids({switches: [{xy: [100, 0], priority: true}], throughPriority: true}), ['a', 'b', 'c']);
});

test('networks: a custom network is exactly its lines, and linesInBox finds lines by a box', async () => {
    const S = world();
    const got = resolveNetworks(S, [{
        id: 'x',
        name: 'Mine',
        color: '#fff',
        layer: 'belts',
        custom: true,
        lines: ['a', 'far', 'missing']
    }], {machines: [], switches: []});
    assert.deepEqual(got[0].lines.map((l) => l.id), ['a', 'far']);
    const {linesInBox} = await import('../web/src/map/netcore.js');
    S.belts.forEach((l) => {
        l.box = [Math.min(l.p[0], l.p[l.p.length - 2]), Math.min(l.p[1], l.p[l.p.length - 1]), Math.max(l.p[0], l.p[l.p.length - 2]), Math.max(l.p[1], l.p[l.p.length - 1])];
    });
    assert.deepEqual(linesInBox(S, 'belts', [-10, -10, 120, 10]).map((l) => l.id).sort(), ['a', 'b', 'c']);
});

test('networks: power lines with end heights join only when close in 3D (stacked wall outlets stay apart)', () => {
    const cab = (id, pts, z) => ({...line(id, pts), z});
    const cables = [cab('a', [[0, 0], [10, 0]], [0, 5]), cab('b', [[10, 0], [20, 0]], [5, 5]), cab('above', [[10, 1], [20, 1]], [8, 8])];
    const S = {cables, lineById: new Map(cables.map((l) => [l.id, l]))};
    assert.deepEqual(networkOf(S, 'cables', 'a').map((l) => l.id).sort(), ['a', 'b']);
    assert.deepEqual(networkOf(S, 'cables', 'above').map((l) => l.id), ['above']);
});

test('networks: power lines the save lists join by their real net, whatever the distance; switch sides join only when set', () => {
    const cab = (id, pts, extra) => ({...line(id, pts), ...extra});
    const cables = [
        cab('a', [[0, 0], [100, 0]], {n: 1}), cab('b', [[500, 500], [600, 500]], {n: 1}), // far apart, same net
        cab('c', [[101, 0], [200, 0]], {n: 2}), // next to 'a' but another circuit
        cab('p1', [[1000, 0], [1010, 0]], {n: 3, s: [0, ['sw', 0, 1]]}), cab('p2', [[1011, 0], [1020, 0]], {
            n: 4,
            s: [0, ['sw', 1, 1]]
        }),
        cab('new', [[200, 1], [250, 0]]), // not in the save: distance rule, joins 'c'
    ];
    const S = {cables, lineById: new Map(cables.map((l) => [l.id, l]))};
    assert.deepEqual(networkOf(S, 'cables', 'a').map((l) => l.id).sort(), ['a', 'b']);
    assert.deepEqual(networkOf(S, 'cables', 'c').map((l) => l.id).sort(), ['c', 'new']);
    assert.deepEqual(networkOf(S, 'cables', 'p1').map((l) => l.id), ['p1']);
    assert.deepEqual(networkOf(S, 'cables', 'p1', {throughPriority: true}).map((l) => l.id).sort(), ['p1', 'p2']);
});

test('save: wireNetsFromObjects joins wires by shared connector and building, and keeps switch sides apart', async () => {
    const {wireNetsFromObjects} = await import('../src/save.js');
    const P = 'Persistent_Level:PersistentLevel.';
    const comp = (name, wires) => ({
        typePath: '/Script/FactoryGame.FGPowerConnectionComponent',
        instanceName: P + name,
        properties: {mWires: {values: wires.map((w) => ({pathName: P + w}))}}
    });
    const objs = [
        comp('Pole1.PowerConnection', ['W1']), comp('Outlet.PowerConnection', ['W1', 'W2']), comp('Outlet.PowerConnection2', ['W3']), // double outlet: W1..W3 one net
        comp('M.PowerInput', ['W2']), comp('Q.PowerConnection', ['W3']),
        comp('Build_PriorityPowerSwitch_C_1.PowerConnection1', ['W4']), comp('Build_PriorityPowerSwitch_C_1.PowerConnection2', ['W5']),
        comp('R.PowerConnection', ['W4']), comp('S.PowerConnection', ['W5']),
    ];
    const w = wireNetsFromObjects(objs);
    assert.equal(w.W1.n, w.W2.n);
    assert.equal(w.W2.n, w.W3.n);
    assert.notEqual(w.W4.n, w.W5.n);
    assert.deepEqual(w.W4.s[0], ['Build_PriorityPowerSwitch_C_1', 0, 1]);
    assert.deepEqual(w.W5.s[0], ['Build_PriorityPowerSwitch_C_1', 1, 1]);
});

test('networks: reserved orange and red are rejected and shifted to safe colours while presets stay unchanged', () => {
    for (const preset of ['#f5f5f5', '#a3a3a3', '#8fa8c8', '#e3c04d', '#2f9e6a', '#fff']) {
        assert.equal(isReservedNetColor(preset), false, `${preset} should not be reserved`);
        assert.equal(safeNetColor(preset), preset);
    }
    for (const bad of ['#ff6f00', '#ff8326', '#ff4d4f', '#ff0000', '#d9363e']) {
        assert.equal(isReservedNetColor(bad), true, `${bad} should be reserved`);
        const safe = safeNetColor(bad);
        assert.notEqual(safe, bad);
        assert.equal(isReservedNetColor(safe), false, `clamped ${safe} should be safe`);
    }
    const S = world();
    const got = resolveNetworks(S, [{id: 'n1', name: 'Hot', color: '#ff6f00', layer: 'belts', seeds: ['a']}], {machines: [], switches: []});
    assert.equal(isReservedNetColor(got[0].color), false);
});

test('networks: the seeds of lines in several parts bring back every part', () => {
    const many = Array.from({length: 10}, (_, i) => line(`m${i}`, [[i * 50, 0], [i * 50 + 50, 0]]));
    const belts = [...many, line('far', [[500, 500], [600, 500]])];
    const S = {belts, lineById: new Map(belts.map((l) => [l.id, l]))};
    const seeds = partSeeds(S, 'belts', belts);
    assert.equal(seeds.length, 7);
    const [net] = resolveNetworks(S, [{id: 'n', layer: 'belts', color: '#fff', seeds}], {machines: [], switches: []});
    assert.equal(net.lines.length, belts.length);
});
