import assert from 'node:assert/strict';
import test from 'node:test';
import {EventWatch} from '../src/eventlog.js';
import {HistoryStore} from '../src/history.js';
import {clock, trainStats} from '../web/src/trainstats.js';

const S = 1000;
const live = (ids, extra = {}) => ({machines: ids.map((id) => ({id})), areas: [{name: 'Iron', levels: [{ids}]}], trains: [], storage: [{id: 's1', name: 'Store'}], ...extra});

test('building is one event once it settles; the first poll and failed endpoints add none', () => {
    const w = new EventWatch();
    let t = 0;
    const poll = (l, errors) => w.update({time: (t += 10 * S), live: l, errors});
    assert.deepEqual(poll(live(['a'])).events, []);
    assert.deepEqual(poll(live(['a', 'b'])).events, []);
    assert.deepEqual(poll(live([]), {getFactory: 'down'}).events, []);
    const events = [];
    for (let i = 0; i < 40; i++) events.push(...poll(live(['a', 'b', 'c'])).events);
    assert.deepEqual(events.map((e) => [e.kind, e.name, e.delta]), [['built', 'Iron', 2]]);
});

test('fuse, derail and full storage open once and end', () => {
    const w = new EventWatch();
    let t = 0;
    const poll = (health, trains = []) => w.update({time: (t += 30 * S), live: live(['a'], {trains}), health});
    const bad = {power: {circuits: [{id: 3, fuse: true}]}, storageFullIds: ['s1']};
    const train = [{id: 't', name: 'Coal', derailed: true}];
    const first = poll(bad, train);
    assert.deepEqual(first.events.map((e) => e.kind), ['fuse', 'derailed']);
    for (let i = 0; i < 4; i++) poll(bad, train);
    assert.equal(w.open.get('full:s1').name, 'Store');
    const end = poll({power: {circuits: []}});
    assert.deepEqual(end.ended.map((e) => e.kind).sort(), ['derailed', 'full', 'fuse']);
});

test('a train visit is stored when the train leaves, without the first partial one', () => {
    const w = new EventWatch();
    let t = 0;
    const visits = [];
    const poll = (to, speed, docked, gap = 10) => visits.push(...w.update({time: (t += gap * S), live: live(['a'], {trains: [{id: 1, name: 'T', to, speed, docked, route: ['A', 'B']}]})}).visits);
    const leg = (stop, next) => {
        poll(stop, 20, false);
        poll(stop, 20, false);
        poll(stop, 0, false);
        poll(next, 0, true); // the game moves on to the next stop while docked
        poll(next, 5, false);
    };
    leg('A', 'B');
    leg('B', 'A');
    leg('A', 'B');
    assert.deepEqual(visits.map((v) => v.stop), ['B', 'A']);
    assert.ok(visits.every((v) => v.wait === 10 && v.load === 10 && v.travel > 0));
    poll('B', 0, false, 600); // a gap (game off): nothing is measured across it
    poll('B', 0, true);
    poll('A', 5, false);
    assert.equal(visits.length, 2);
});

test('history keeps events and visits per world and prunes them', () => {
    const now = 100 * 86400000;
    const h = new HistoryStore({now: () => now, retentionDays: 10});
    const e = {t: now - 1000, end: null, kind: 'fuse', name: 'Circuit 1', ids: []};
    h.log({events: [e], visits: [{t: now - 500, train: '1', name: 'T', route: 'A\nB', stop: 'A', travel: 1, wait: 2, load: 3}]}, 'One');
    h.log({ended: [Object.assign(e, {end: now})]}, 'One');
    assert.equal(h.events({world: 'One'}).events[0].end, now);
    assert.equal(h.visits({world: 'One'}).visits.length, 1);
    assert.equal(h.events({world: 'Two'}).events.length, 0);
    h.deleteWorld('One');
    assert.equal(h.visits({world: 'One'}).visits.length, 0);
    h.log({events: [{t: now - 20 * 86400000, kind: 'built', name: 'x'}]});
    h.prune();
    assert.equal(h.events({from: 0}).events.length, 0);
    assert.throws(() => h.events({from: 5, to: 1}), RangeError);
    h.close();
});

test('the stop with long waits is named', () => {
    const visit = (stop, wait, t) => ({t, train: '1', name: 'T', route: 'A\nB', stop, travel: 100, wait, load: 30});
    const d = trainStats([visit('A', 120, 10), visit('B', 10, 20)], 0, 100);
    assert.equal(d.slow.stop, 'A');
    assert.equal(d.routes[0].round, 390);
    assert.equal(clock(130), '2:10');
    assert.equal(trainStats([visit('A', 20, 10), visit('B', 10, 20)], 0, 100).slow, null);
});
