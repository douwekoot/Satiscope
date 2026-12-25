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

test('storage that stays full is one event, whatever pauses or gaps come between', () => {
    const w = new EventWatch();
    const all = {events: [], ended: []};
    let t = 0;
    const poll = (ids, opts = {}) => {
        const r = w.update({time: (t += 30 * S), live: live(['a']), health: {storageFullIds: ids}, ...opts});
        all.events.push(...r.events);
        all.ended.push(...r.ended);
    };
    for (let i = 0; i < 6; i++) poll(['s1']);
    poll(['s1'], {paused: true});
    for (let i = 0; i < 6; i++) poll(['s1']);
    t += 3600 * S;
    for (let i = 0; i < 6; i++) poll(['s1']);
    assert.deepEqual([all.events.length, all.ended.length], [1, 0]);
    poll([]);
    assert.equal(all.ended.length, 1);
});

test('train visits are measured with a poll a minute when the watch is told so', () => {
    const w = new EventWatch({gapMs: 150 * S});
    const visits = [];
    let t = 0;
    const poll = (to, docked) => visits.push(...w.update({time: (t += 61 * S), live: live(['a'], {trains: [{id: 1, name: 'T', to, speed: docked ? 0 : 20, docked, route: ['A', 'B']}]})}).visits);
    for (const [to, docked] of [['A', false], ['B', true], ['B', false], ['A', true], ['A', false]]) poll(to, docked);
    assert.deepEqual(visits.map((v) => v.stop), ['B']);
});

test('storage counts as full after two minutes, and a removal is its own event', () => {
    const w = new EventWatch();
    let t = 0;
    const full = [];
    for (let i = 0; i < 6; i++) {
        t += 30 * S;
        full.push(w.update({time: t, live: live(['a', 'b']), health: {storageFullIds: ['s1']}}).events.map((e) => [e.kind, e.name, e.t]));
    }
    // First seen at 30 s, so it is full for two minutes at 150 s; the event is dated from the first sight.
    assert.deepEqual(full, [[], [], [], [], [['full', 'Store', 30 * S]], []]);
    const events = [];
    for (let i = 0; i < 40; i++) events.push(...w.update({time: (t += 10 * S), live: live(['a'])}).events);
    assert.deepEqual(events.map((e) => [e.kind, e.delta]), [['removed', -1]]);
});

test('vehicles and drones get visits too, marked by kind; a drone counts no waiting', () => {
    const w = new EventWatch();
    let t = 0;
    const visits = [];
    const poll = (to, atStop) => visits.push(...w.update({time: (t += 10000), live: live(['a'], {vehicles: [
        {id: 'v', type: 'Truck', name: 'Truck 1', stops: ['A', 'B'], nextName: to, docking: atStop, speed: atStop ? 0 : 40, auto: true},
        {id: 'd', type: 'Drone', name: 'Drone 1', stops: ['A', 'B'], nextName: to, flying: !atStop, speed: 0, auto: true},
    ]})}).visits);
    for (const [to, atStop] of [['A', false], ['B', true], ['B', false], ['B', true], ['A', false]]) poll(to, atStop);
    assert.deepEqual(visits.map((v) => [v.train, v.stop, v.travel, v.wait, v.load]), [['vehicle:v', 'B', 10, 0, 10], ['drone:d', 'B', 10, 0, 10]]);
});
