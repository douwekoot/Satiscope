import test from 'node:test';
import assert from 'node:assert/strict';
import {DETAIL0, bandOf, cellSize, gridGroups, isStopped, levelOf, mapProblems, mergeDetail, nameSpot, placeClear, planOf, plateShown, scaleFor, turnBetween} from '../web/src/map/zoom.js';

const machine = (id, x, y, extra) => ({id, name: 'Smelter', state: 'producing', area: 'A1', xy: [x, y], ...extra});
const model = (over) => {
    const M = {
        areas: [{id: 'A1', name: 'Iron factory', box: [0, 0, 200, 100], machines: 5}],
        machines: [machine('m1', 10, 10), machine('m2', 12, 11), machine('m3', 14, 12), machine('m4', 150, 80, {state: 'unpowered'}),
            machine('m5', 16, 13, {state: 'blocked'})],
        extractors: [], generators: [], storage: [{id: 's1', used: 24, slots: 24, full: true, area: 'A1', xy: [20, 20]}],
        trains: [{id: 't1', name: 'Train 1', speed: 0, docked: false, derailed: true, xy: [900, 900]}],
        doctor: [
            {key: 'supply-a', sev: 'orange', root: true, area: 'A1', areaName: 'Iron factory', where: 'Smelter', title: 'Input short', item: 'Iron Ore', machines: [{id: 'm1'}]},
            {key: 'supply-b', sev: 'orange', root: false, area: 'A1', areaName: 'Iron factory', where: 'Smelter', title: 'Input short', item: 'Iron Plate', machines: [{id: 'm2'}]},
            {key: 'blocked-a', sev: 'blocked', root: true, area: 'A1', areaName: 'Iron factory', where: 'Smelter', title: 'Backed up', item: 'Iron Ingot', machines: [{id: 'm5'}]},
        ],
        ...over,
    };
    M.docPoints = (d) => d.machines.map((x) => M.machines.find((m) => m.id === x.id)?.xy).filter(Boolean);
    return M;
};

test('bands follow the two thresholds', () => {
    assert.equal(bandOf(0.1, DETAIL0), 'overview');
    assert.equal(bandOf(0.45, DETAIL0), 'area');
    assert.equal(bandOf(1.59, DETAIL0), 'area');
    assert.equal(bandOf(1.6, DETAIL0), 'detail');
});

test('saved settings are clamped and filled in; the detail threshold never sits below the machine threshold', () => {
    const d = mergeDetail({machinesFrom: 2.5, detailFrom: 1, cluster: 9999, problems: {full: false}});
    assert.equal(d.detailFrom, 2.5);
    assert.equal(d.cluster, 120);
    assert.equal(d.problems.full, false);
    assert.equal(d.problems.power, true);
    assert.deepEqual(mergeDetail(null), DETAIL0);
    assert.equal(mergeDetail({cluster: 'x'}).cluster, DETAIL0.cluster);
});

test('grouping is fixed to the world: the cell only changes at a power of two', () => {
    assert.equal(cellSize(44, levelOf(0.5)), cellSize(44, levelOf(0.99)));
    assert.notEqual(cellSize(44, levelOf(0.99)), cellSize(44, levelOf(1)));
    const a = planOf(model(), 0.6, DETAIL0);
    const b = planOf(model(), 0.9, DETAIL0);
    assert.deepEqual(a.badges.map((x) => x.id), b.badges.map((x) => x.id));
    assert.equal(gridGroups([{xy: [1, 1]}, {xy: [2, 2]}, {xy: [500, 1]}], 50).length, 2);
});

test('problems: root causes only, backed up grouped per area, switched-off types left out', () => {
    const keys = mapProblems(model(), DETAIL0.problems).map((p) => p.key).sort();
    assert.deepEqual(keys, ['backed:A1', 'derail:t1', 'doc:supply-a', 'full:s1', 'power:m4']);
    const few = mapProblems(model(), {...DETAIL0.problems, supply: false, full: false, backed: false, derail: false});
    assert.deepEqual(few.map((p) => p.key), ['power:m4']);
});

test('overview: areas become icons that carry their problems; backed up is left out, loose problems stay', () => {
    const p = planOf(model(), 0.2, DETAIL0);
    assert.equal(p.band, 'overview');
    assert.equal(p.badges.length, 0);
    assert.equal(p.icons.length, 1);
    assert.equal(p.icons[0].count, 3); // no power, supply root, full storage
    assert.equal(p.icons[0].red, true);
    assert.deepEqual(p.marks.map((k) => k.list[0].key), ['derail:t1']);
    assert.ok(['m1', 'm2', 'm3', 'm4', 'm5', 's1'].every((id) => p.hidden.has(id)));
});

test('area band: healthy machines merge, problems stay marked and backed up appears', () => {
    const p = planOf(model(), 0.6, DETAIL0);
    assert.equal(p.icons.length, 0);
    assert.equal(p.badges.length, 1);
    assert.equal(p.badges[0].n, 4); // m1 m2 m3 m5; m4 has no power and is a problem mark
    assert.ok(p.marks.flatMap((k) => k.list).some((q) => q.type === 'backed'));
    assert.ok(p.diagIds.has('m1'));
});

test('detail band shows single machines; kept ids are never merged or hidden', () => {
    const d = planOf(model(), 2, DETAIL0);
    assert.equal(d.badges.length, 0);
    assert.deepEqual([...d.hidden].sort(), ['m4', 's1', 't1']); // drawn by the problem marks instead
    const o = planOf(model(), 0.2, DETAIL0, {keep: new Set(['m1', 'm4'])});
    assert.ok(!o.hidden.has('m1'));
    assert.ok(o.marks.some((k) => k.list[0].key === 'power:m4'));
    assert.equal(o.icons[0].count, 2);
});

test('an area left off the map keeps its problems visible', () => {
    const p = planOf(model(), 0.2, DETAIL0, {iconArea: () => false});
    assert.equal(p.icons.length, 0);
    assert.ok(p.marks.flatMap((k) => k.list).some((q) => q.key === 'power:m4'));
});

test('overview: dense cluster of areas spreads icons and loose marks so none overlap', () => {
    const scale = 0.1;
    const dense = model({
        areas: [
            {id: 'A1', name: 'Main hub', box: [0, 0, 100, 100], machines: 20},
            {id: 'A2', name: 'Copper', box: [40, 20, 120, 100], machines: 8},
            {id: 'A3', name: 'Iron', box: [20, 40, 100, 120], machines: 4},
            {id: 'A4', name: 'Concrete', box: [30, 30, 90, 90], machines: 2},
        ],
        trains: [{id: 't1', name: 'Train 1', speed: 0, docked: false, derailed: true, xy: [55, 55]}],
    });
    const p = planOf(dense, scale, DETAIL0);
    assert.equal(p.icons.length, 4);
    const hub = p.icons.find((i) => i.area.id === 'A1');
    assert.deepEqual(hub.xy, [50, 50]); // largest area stays anchored at its box centre
    for (let i = 0; i < p.icons.length; i++) {
        for (let j = i + 1; j < p.icons.length; j++) {
            const distPx = Math.hypot(p.icons[i].xy[0] - p.icons[j].xy[0], p.icons[i].xy[1] - p.icons[j].xy[1]) * scale;
            assert.ok(distPx >= 37.9, `expected >= 38 px between area icons, got ${distPx}`);
        }
        for (const mk of p.marks) {
            const distPx = Math.hypot(p.icons[i].xy[0] - mk.xy[0], p.icons[i].xy[1] - mk.xy[1]) * scale;
            assert.ok(distPx >= 33.9, `expected >= 34 px between area icon and loose mark, got ${distPx}`);
        }
    }
});

test('placeClear finds the nearest spot that every obstacle leaves free, as checking every spot would', () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 40; round++) {
        const obs = Array.from({length: 60}, () => [rnd() * 300, rnd() * 300, rnd() < 0.5 ? 26 : 34]);
        const pt = [100 + rnd() * 100, 100 + rnd() * 100];
        const free = (x, y) => obs.every(([a, b, d]) => (x - a) ** 2 + (y - b) ** 2 >= (d * 0.999) ** 2);
        const spots = free(...pt) ? [pt] : [];
        for (const [a, b, d] of obs) {
            const r = d * 1.001;
            const l = Math.hypot(pt[0] - a, pt[1] - b);
            spots.push([a + ((pt[0] - a) / l) * r, b + ((pt[1] - b) / l) * r]);
            for (let k = 0; k < 16; k++) spots.push([a + Math.cos((k * Math.PI) / 8) * r, b + Math.sin((k * Math.PI) / 8) * r]);
            for (const [a2, b2, d2] of obs) {
                const r2 = d2 * 1.001;
                const gap = Math.hypot(a2 - a, b2 - b);
                if (gap < 1e-6 || gap >= r + r2 || gap <= Math.abs(r - r2)) continue;
                const t = (r * r - r2 * r2 + gap * gap) / (2 * gap);
                const h = Math.sqrt(Math.max(0, r * r - t * t));
                for (const side of [1, -1]) spots.push([a + (t * (a2 - a) + side * h * (b2 - b)) / gap, b + (t * (b2 - b) - side * h * (a2 - a)) / gap]);
            }
        }
        const away = ([x, y]) => Math.hypot(x - pt[0], y - pt[1]);
        const want = Math.min(...spots.filter(([x, y]) => free(x, y)).map(away));
        const got = placeClear(pt, obs);
        assert.ok(free(...got));
        assert.ok(Math.abs(away(got) - want) < 1e-6, `round ${round}: ${away(got)} instead of ${want}`);
    }
});

test('a train from a save is parked, not stopped', () => {
    const m = {...model(), trains: [{id: 't1', name: 'Train 1', speed: 0, docked: false, saved: true, xy: [0, 0]}, {id: 't2', name: 'Train 2', speed: 0, docked: false, xy: [9, 9]}]};
    assert.deepEqual(mapProblems(m, DETAIL0.problems).filter((p) => p.type === 'stopped').map((p) => p.ids[0]), ['t2']);
});

test('a train driven by hand that stands still is parked, not stopped', () => {
    const t = {speed: 0, docked: false, derailed: false};
    assert.equal(isStopped(t), true);
    assert.equal(isStopped({...t, manual: true}), false);
});

test('fitting points: the padding is metres around them, never tighter than 150 x 100 m', () => {
    assert.equal(scaleFor([[0, 0]], 60, {w: 1500, h: 1200}), 10);
    assert.equal(scaleFor([[0, 0], [880, 0]], 60, {w: 1500, h: 900}, {left: 400, right: 100}), 1);
    assert.equal(scaleFor([[0, 0], [0, 180]], 10, {w: 3000, h: 450}, {bottom: 50}), 2);
});

test('the name plate of a drawn area shows only when it fits, or the area is picked', () => {
    assert.equal(plateShown(100, 110, {}), true);
    assert.equal(plateShown(100, 109, {}), false);
    assert.equal(plateShown(100, 500, {quiet: true}), false);
    assert.equal(plateShown(100, 20, {on: true, quiet: true}), true);
});

test('turning takes the shortest way round after any number of full turns', () => {
    assert.equal(turnBetween(350, 10), 20);
    assert.equal(turnBetween(10, 350), -20);
    assert.equal(turnBetween(630, 0), 90);
    assert.equal(turnBetween(1440 + 90, 80), -10);
    assert.equal(turnBetween(-730, 0), 10);
});

test('a name takes a spot clear of names and marks, and only an important one covers a mark', () => {
    const names = (s) => s === 'taken';
    const marks = (s) => s === 'marked';
    assert.equal(nameSpot(['taken', 'marked', 'free'], 3, names, marks), 'free');
    assert.equal(nameSpot(['taken', 'marked'], 4, names, marks), 'marked');
    assert.equal(nameSpot(['taken', 'marked'], 3, names, marks), null);
    assert.equal(nameSpot(['taken'], 4, names, marks), null);
});
