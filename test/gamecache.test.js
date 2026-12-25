import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Doctor} from '../src/doctor.js';
import {SinkWatch} from '../src/sink.js';
import {CompanionServer} from '../src/server.js';
import {loadFixtures} from './fixtures/load.js';
import {StorageWatch} from '../src/areas.js';
import {clearLastStates, loadStaticCache, loadWorldState, saveLastState, saveStaticCache} from '../src/laststate.js';

const round = (x) => JSON.parse(JSON.stringify(x)); // as it comes back from the file
const HOUR = 3600000;

test('the doctor carries its waiting over a restart, and an empty first poll forgets nothing', () => {
    const d = new Doctor();
    d.restore(round({time: 100000, seen: [['a', 40000]], last: {diagnoses: [{key: 'a'}], filling: [], pending: 0, pendingKeys: []}}));
    d.update({}, [], {paused: true, now: 100000 + HOUR});
    assert.equal(d.last.diagnoses.length, 1);
    d.update({getFactory: []}, [], {now: 100000 + HOUR + 5000});
    assert.equal(d.firstSeen.get('a'), 40000 + HOUR); // still 60 s old: the hour off does not count
});

test('the Sink shows the last rate after a restart until it has measured one', () => {
    const data = (total) => ({getResourceSink: [{TotalPoints: total, PointsToCoupon: 600}]});
    const a = new SinkWatch();
    for (let t = 0; t <= 60000; t += 10000) a.update(data(1000 + t / 100), t);
    const b = new SinkWatch();
    b.restore(round(a.memory()));
    const first = b.update(data(1700), HOUR);
    assert.deepEqual([first.perMin, first.etaMin, first.asOf], [600, 1, 60000]);
    let last;
    for (let t = HOUR; t <= HOUR + 60000; t += 10000) last = b.update(data(1700 + (t - HOUR) / 50), t);
    assert.deepEqual([last.perMin, last.asOf], [1200, undefined]);
});

test('time the companion was off is not time a storage stood unchanged', () => {
    const list = [{ID: 's', Inventory: [{Name: 'Iron Plate', Amount: 5}]}];
    const a = new StorageWatch();
    a.update(list, 0);
    a.update(list, 600000);
    const b = new StorageWatch();
    b.restore(round(a.memory()));
    assert.equal(b.update(list, 600000 + HOUR).get('s').unchangedMin, 10);
});

test('saved states and map caches are per world, and Clear removes them all', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'sc-cache-'));
    const file = path.join(dir, 'last-state.json');
    await saveLastState({time: 1, world: 'A', live: {}}, file);
    await saveStaticCache(file, 'A', {getDropPod: [1]});
    assert.deepEqual(loadStaticCache(file, 'A'), {getDropPod: [1]});
    assert.equal(loadStaticCache(file, 'B'), null);
    saveLastState({time: 2, world: 'B', live: {}}, file); // still on its way when Clear is pressed
    await clearLastStates(file);
    assert.equal(loadWorldState(file, 'A') ?? loadWorldState(file, 'B'), null);
    assert.equal(existsSync(path.join(dir, 'last-states')), false);
    await rm(dir, {recursive: true, force: true});
});

test('a restarted companion keeps the doctor\'s waiting, and Clear cache starts it over', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'sc-cache-'));
    const opts = {cacheFile: path.join(dir, 'last-state.json'), port: 0, fetchFn: async () => [], doctor: {persistMs: 60000}};
    const {data} = {data: loadFixtures()};
    const poll = (server, time) => server.updateSnapshot({data, time, errors: {}}, '', {world: 'A', paused: false});
    const first = new CompanionServer(opts);
    first.online = true;
    poll(first, 1000);
    const waiting = first.live.doctor.pending + first.live.doctor.diagnoses.length;
    await saveStaticCache(opts.cacheFile, 'A', {}); // queued after the state write
    const second = new CompanionServer(opts);
    second.online = true;
    poll(second, HOUR);
    assert.ok(waiting > 0, 'the fixtures have something to diagnose');
    assert.equal(second.doctor.firstSeen.values().next().value, HOUR); // saved at once, so it had waited 0 ms
    await second.clearCache();
    assert.equal(loadWorldState(opts.cacheFile, 'A'), null);
    assert.equal(second.doctor.firstSeen.size, 0);
    await rm(dir, {recursive: true, force: true});
});
