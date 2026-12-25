import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {HistoryStore, metricsOf, cleanHistorySettings, METRICS} from '../src/history.js';
import {analyze} from '../src/analysis.js';
import {CompanionServer} from '../src/server.js';
import {AlertEngine} from '../src/alerts.js';
import {DEFAULTS, loadConfig} from '../src/config.js';
import {seedDemoHistory} from '../src/demo.js';
import {loadFixtures} from './fixtures/load.js';
import {startCore} from '../src/core.js';

const DAY = 86400000;
const MIN = 60000;
const T0 = Date.UTC(2026, 0, 10, 12, 0, 0);
const summary = () => analyze([{time: T0, data: loadFixtures(), errors: {}}]);
const row = (n) => ({
    powerUsedMW: n,
    powerCapacityMW: 100,
    machinesTotal: 10,
    topItem: 'Iron Plate',
    topItemNetPerMin: n
});

function request(port, method, p, body, headers = {}) {
    return new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({
            host: '127.0.0.1', port, path: p, method, headers: {
                Host: `127.0.0.1:${port}`,
                ...(data ? {'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`} : {}),
                ...headers,
            }
        }, (res) => {
            let b = '';
            res.on('data', (c) => (b += c));
            res.on('end', () => resolve({status: res.statusCode, body: b, json: () => JSON.parse(b)}));
        });
        req.on('error', reject);
        if (data) req.write(data);
        req.end();
    });
}

test('history: metricsOf turns a Summary into a compact row', () => {
    const m = metricsOf(summary());
    assert.deepEqual(Object.keys(m), Object.keys(METRICS));
    assert.ok(m.powerCapacityMW > 0);
    assert.equal(m.machinesTotal, 40);
    assert.ok(Number.isInteger(m.storageFull));
    assert.equal(typeof m.topItem, 'string');
    const empty = metricsOf(analyze([]));
    assert.equal(empty.powerUsedMW, null);
    assert.equal(empty.topItem, null);
});

test('history: a database from an older version gets the newer columns and keeps its rows', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hist-'));
    const file = path.join(dir, 'old.sqlite');
    const db = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(file);
    db.exec('CREATE TABLE samples (t INTEGER PRIMARY KEY, powerUsedMW REAL)');
    db.exec(`INSERT INTO samples (t, powerUsedMW) VALUES (${T0 - MIN}, 5)`);
    db.close();
    const s = new HistoryStore({file, sampleSeconds: 60, now: () => T0});
    s.insertRow(T0, {powerUsedMW: 6, powerMaxMW: 9});
    assert.deepEqual(s.db.prepare('SELECT powerMaxMW FROM samples ORDER BY t').all().map((r) => r.powerMaxMW), [null, 9]);
    s.close?.();
});

test('history: samples at most once per sampleSeconds, even across a restart', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hist-'));
    const file = path.join(dir, 'h.sqlite');
    let now = T0;
    const s = new HistoryStore({file, sampleSeconds: 60, now: () => now});
    const sum = summary();
    assert.equal(s.record(sum, T0), true);
    assert.equal(s.record(sum, T0 + 30000), false, 'inside the interval');
    assert.equal(s.record(sum, T0 + 59999), false);
    assert.equal(s.record(sum, T0 + 60000), true);
    assert.equal(s.info().samples, 2);
    s.close();
    const again = new HistoryStore({file, sampleSeconds: 60, now: () => T0 + 61000});
    assert.equal(again.record(sum, T0 + 61000), false, 'restart keeps the last sample time');
    assert.equal(again.record(sum, T0 + 120000), true);
    assert.equal(again.info().storage, 'file');
    assert.ok(again.info().sizeBytes > 0);
    again.close();
});

test('history: retention prunes on write; 0 days keeps and records nothing', () => {
    let now = T0;
    const s = new HistoryStore({retentionDays: 2, sampleSeconds: 10, now: () => now});
    s.insertRow(T0 - 3 * DAY, row(1));
    s.insertRow(T0 - 1 * DAY, row(2));
    assert.equal(s.info().samples, 2);
    now = T0;
    assert.equal(s.record(summary(), T0), true);
    const info = s.info();
    assert.equal(info.samples, 2, 'the 3-day-old row is gone');
    assert.equal(info.oldest, T0 - DAY);
    s.setOptions({retentionDays: 1});
    assert.equal(s.info().samples, 2, 'exactly one day old is kept');
    s.setOptions({retentionDays: 0});
    assert.equal(s.info().samples, 0, 'off removes everything');
    assert.equal(s.active, false);
    assert.equal(s.record(summary(), T0 + DAY), false);
    s.setOptions({retentionDays: 5, enabled: false});
    assert.equal(s.record(summary(), T0 + DAY), false, 'disabled');
    s.setOptions({enabled: true});
    assert.equal(s.record(summary(), T0 + DAY), true);
});

test('history: query buckets by step (avg, max for incidents), picks the biggest item, validates input', () => {
    const s = new HistoryStore({now: () => T0 + 10 * MIN});
    for (let i = 0; i < 10; i++) {
        s.insertRow(T0 + i * MIN, {
            ...row(i),
            trainsDerailed: i === 3 ? 1 : 0,
            topItemNetPerMin: i === 4 ? -50 : i,
            topItem: i === 4 ? 'Screw' : 'Iron Plate'
        });
    }
    const q = s.query({
        from: T0,
        to: T0 + 10 * MIN,
        stepSeconds: 300,
        metrics: ['powerUsedMW', 'trainsDerailed', 'topItem', 'topItemNetPerMin']
    });
    assert.equal(q.stepSeconds, 300);
    assert.equal(q.t.length, 2);
    assert.deepEqual(q.series.powerUsedMW, [2, 7]); // avg of 0..4 and 5..9
    assert.deepEqual(q.series.trainsDerailed, [1, 0]);
    assert.deepEqual(q.series.topItem, ['Screw', 'Iron Plate']);
    assert.deepEqual(q.series.topItemNetPerMin, [-50, 9]);
    assert.equal(Object.keys(q.series).length, 4);
    // default step = the sample interval, all metrics
    const all = s.query({from: T0, to: T0 + 10 * MIN});
    assert.equal(all.t.length, 10);
    assert.deepEqual(Object.keys(all.series), Object.keys(METRICS));
    // a wide range gets a step big enough for at most 2000 points
    assert.ok(s.query({from: T0 - 30 * DAY, to: T0}).stepSeconds >= 1296);
    assert.throws(() => s.query({from: T0, to: T0 - 1}), RangeError);
    assert.throws(() => s.query({metrics: ['nope']}), /unknown metric/);
    assert.throws(() => s.query({stepSeconds: -5}), RangeError);
    assert.throws(() => s.query({from: 'x'}), RangeError);
    s.close();
});

test('history: cleanHistorySettings validates and clamps nothing silently', () => {
    assert.deepEqual(cleanHistorySettings({enabled: false, retentionDays: 7, sampleSeconds: 120}), {
        enabled: false,
        retentionDays: 7,
        sampleSeconds: 120
    });
    assert.deepEqual(cleanHistorySettings({retentionDays: 0}), {retentionDays: 0});
    assert.deepEqual(cleanHistorySettings({junk: 1}), {}, 'unknown keys are ignored');
    for (const bad of [
        null, [], 'x', {enabled: 'yes'}, {retentionDays: -1}, {retentionDays: 3651}, {retentionDays: 1.5}, {retentionDays: '7'},
        {retentionDays: null}, {retentionDays: true}, {sampleSeconds: 9}, {sampleSeconds: 3601},
    ]) assert.throws(() => cleanHistorySettings(bad), Error, JSON.stringify(bad));
});

test('history: config defaults and merge', () => {
    assert.deepEqual(DEFAULTS.history, {enabled: true, retentionDays: 30, sampleSeconds: 60});
    const dir = mkdtempSync(path.join(tmpdir(), 'hist-'));
    const file = path.join(dir, 'c.json');
    writeFileSync(file, JSON.stringify({history: {retentionDays: 7}}));
    assert.deepEqual(loadConfig(file).history, {enabled: true, retentionDays: 7, sampleSeconds: 60});
    const example = JSON.parse(readFileSync(new URL('../companion.config.example.json', import.meta.url), 'utf8'));
    assert.deepEqual(example.history, DEFAULTS.history);
});

test('history: endpoints /api/history and /api/history/info', async (t) => {
    const store = new HistoryStore({now: () => T0 + 10 * MIN});
    for (let i = 0; i < 10; i++) store.insertRow(T0 + i * MIN, row(i));
    const srv = new CompanionServer({port: 0, history: store, fetchFn: async () => []});
    const addr = await srv.listen();
    srv.port = addr.port;
    t.after(() => srv.close());
    const port = addr.port;

    const info = (await request(port, 'GET', '/api/history/info')).json();
    assert.equal(info.samples, 10);
    assert.equal(info.retentionDays, 30);
    assert.equal(info.newest, T0 + 9 * MIN);

    const r = await request(port, 'GET', `/api/history?from=${T0}&to=${T0 + 10 * MIN}&step=300&metrics=powerUsedMW,machinesTotal`);
    assert.equal(r.status, 200);
    const h = r.json();
    assert.deepEqual(h.series.powerUsedMW, [2, 7]);
    assert.deepEqual(Object.keys(h.series), ['powerUsedMW', 'machinesTotal']);
    // ISO dates work too
    const iso = (await request(port, 'GET', `/api/history?from=${new Date(T0).toISOString()}&to=${new Date(T0 + 10 * MIN).toISOString()}&metrics=powerUsedMW`)).json();
    assert.equal(iso.t.length, 10);
    assert.equal((await request(port, 'GET', '/api/history?metrics=bogus')).status, 400);
    assert.equal((await request(port, 'GET', '/api/history?from=yesterday')).status, 400);
    assert.equal((await request(port, 'GET', '/api/history?step=abc')).status, 400);
    assert.equal((await request(port, 'GET', '/api/history', undefined, {Host: 'evil.example'})).status, 403);

    const none = new CompanionServer({port: 0, fetchFn: async () => []});
    const a2 = await none.listen();
    none.port = a2.port;
    t.after(() => none.close());
    assert.equal((await request(a2.port, 'GET', '/api/history')).status, 503);
    assert.equal((await request(a2.port, 'GET', '/api/history/info')).status, 503);
});

test('history: /api/settings reads and changes history (same-origin JSON only, validated, saved)', async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hist-'));
    const file = path.join(dir, 'config.json');
    writeFileSync(file, JSON.stringify({port: 9000, history: {retentionDays: 30}}));
    const store = new HistoryStore({now: () => T0});
    store.insertRow(T0 - 10 * DAY, row(1));
    const srv = new CompanionServer({port: 0, history: store, alertEngine: new AlertEngine(), settingsFile: file});
    const addr = await srv.listen();
    srv.port = addr.port;
    t.after(() => srv.close());
    const port = addr.port;

    const got = (await request(port, 'GET', '/api/settings')).json();
    assert.deepEqual(got.history, {enabled: true, retentionDays: 30, sampleSeconds: 60});
    assert.deepEqual(got.defaults.history, DEFAULTS.history);

    assert.equal((await request(port, 'POST', '/api/settings', {history: {retentionDays: 7}}, {Origin: 'https://evil.example'})).status, 403);
    assert.equal((await request(port, 'POST', '/api/settings', {history: {retentionDays: 7}}, {Origin: ''})).status, 403);
    assert.equal((await request(port, 'POST', '/api/settings', {history: {retentionDays: 7}}, {'Content-Type': 'text/plain'})).status, 403);
    for (const bad of [{retentionDays: -1}, {retentionDays: 'x'}, {sampleSeconds: 5}, {enabled: 1}, null]) {
        assert.equal((await request(port, 'POST', '/api/settings', {history: bad})).status, 400, JSON.stringify(bad));
    }
    assert.equal((await request(port, 'POST', '/api/settings', {})).status, 400, 'nothing to change');
    // a bad history part rejects the whole post: alerts are not applied either
    assert.equal((await request(port, 'POST', '/api/settings', {
        alerts: {fuse: false},
        history: {retentionDays: -1}
    })).status, 400);
    assert.equal(srv.alertEngine.opts.fuse, true);
    assert.equal(store.opts.retentionDays, 30);

    const ok = await request(port, 'POST', '/api/settings', {history: {retentionDays: 7, sampleSeconds: 120}});
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json().history, {enabled: true, retentionDays: 7, sampleSeconds: 120});
    assert.equal(store.info().samples, 0, 'rows older than the new retention are pruned');
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(saved.history, {enabled: true, retentionDays: 7, sampleSeconds: 120});
    assert.equal(saved.port, 9000, 'other settings stay');

    // alerts and history in one post
    const both = await request(port, 'POST', '/api/settings', {alerts: {fuse: false}, history: {enabled: false}});
    assert.equal(both.status, 200);
    assert.equal(both.json().alerts.fuse, false);
    assert.equal(both.json().history.enabled, false);

    // without a history store the change is refused
    const bare = new CompanionServer({port: 0, alertEngine: new AlertEngine()});
    const a2 = await bare.listen();
    bare.port = a2.port;
    t.after(() => bare.close());
    assert.equal((await request(a2.port, 'POST', '/api/settings', {history: {retentionDays: 7}})).status, 409);
});

test('history: turning it off with deleteStored deletes everything recorded and keeps the retention', async (t) => {
    const store = new HistoryStore({now: () => T0});
    const fill = () => {
        store.insertRow(T0 - DAY, row(1), 'A');
        store.insertRow(T0 - DAY + MIN, row(1), 'B');
        store.insertItems(T0 - DAY, [{name: 'Iron Plate', made: 1, used: 1}], 'A');
        store.log({events: [{t: T0 - DAY, kind: 'built', name: 'Smelter', ids: []}], visits: [{t: T0 - DAY, train: 't', name: 'T', route: 'r', stop: 's', travel: 1, wait: 1, load: 1}]}, 'A');
    };
    const left = () => ['samples', 'item_samples', 'events', 'visits'].map((x) => Number(store.db.prepare(`SELECT COUNT(*) AS n FROM ${x}`).get().n));
    const srv = new CompanionServer({port: 0, history: store});
    const {port} = await srv.listen();
    srv.port = port;
    t.after(() => srv.close());
    const post = (history) => request(port, 'POST', '/api/settings', {history});
    fill();

    for (const bad of [{deleteStored: true}, {enabled: true, deleteStored: true}, {enabled: false, deleteStored: 1}]) {
        assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal(store.opts.enabled, true);
    assert.equal((await post({enabled: false})).status, 200);
    assert.deepEqual(left(), [2, 1, 1, 1], 'off alone keeps what is stored');

    const r = await post({enabled: false, deleteStored: true});
    assert.equal(r.status, 200);
    assert.deepEqual(r.json().history, {enabled: false, retentionDays: 30, sampleSeconds: 60});
    assert.deepEqual(left(), [0, 0, 0, 0]);

    await post({enabled: true});
    assert.equal(store.active, true);
    assert.equal(store.record(summary(), T0), true, 'it records again when switched on');
});

test('history: demo seed gives a plausible past with every metric', () => {
    const s = new HistoryStore({now: () => T0});
    seedDemoHistory(s, {days: 2, now: T0});
    const info = s.info();
    assert.equal(info.samples, 2 * 1440 + 1);
    const q = s.query({from: T0 - DAY, to: T0, stepSeconds: 3600});
    assert.equal(q.t.length, 25);
    for (const [name, values] of Object.entries(q.series)) assert.ok(values.some((v) => v !== null), name);
    const used = q.series.powerUsedMW;
    assert.ok(Math.max(...used) > Math.min(...used), 'power varies over the day');
    assert.ok(q.series.powerUsedMW.every((v, i) => v <= q.series.powerCapacityMW[i]));
    s.close();
});

test('core: headless run with history in memory records samples and serves the API', async (t) => {
    const lines = [];
    const core = await startCore({
        host: 'http://127.0.0.1:1', intervalS: 5, port: 0, demo: true, log: (l) => lines.push(l),
        history: {sampleSeconds: 10}, alerts: {},
    });
    t.after(() => core.stop());
    // demo seeds the past; the first poll adds a live row
    await new Promise((r) => core.poller.once('snapshot', r));
    const port = core.server.http.address().port;
    core.server.port = port;
    const status = await request(port, 'GET', '/api/status');
    assert.equal(status.status, 200);
    const info = (await request(port, 'GET', '/api/history/info')).json();
    assert.ok(info.samples > 4000);
    assert.ok(lines.every((l) => !/poll \d+ ms/.test(l)), 'no per-poll summary without printSummary');
});

test('history: sessions split at gaps, with per-metric figures and incident stretches', () => {
    const s = new HistoryStore({now: () => T0 + 200 * MIN});
    for (let i = 0; i < 5; i++) s.insertRow(T0 + i * MIN, {powerUsedMW: 100 + i, fuseTripped: i === 1 || i === 2 ? 1 : 0, topItem: 'Screw', topItemNetPerMin: -i});
    for (let i = 0; i < 3; i++) s.insertRow(T0 + (60 + i) * MIN, {powerUsedMW: 200, trainsStuck: 2});
    const {sessions} = s.sessions();
    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].startT, T0 + 60 * MIN); // newest first
    assert.equal(sessions[1].sampleCount, 5);
    assert.equal(sessions[1].activeMs, 5 * MIN);
    assert.deepEqual(sessions[1].metrics.powerUsedMW, {start: 100, end: 104, min: 100, max: 104, avg: 102});
    assert.equal(sessions[1].metrics.trainsStuck, null);
    assert.deepEqual(sessions[1].topItem, {name: 'Screw', netPerMin: -4});
    assert.deepEqual(sessions[1].events, [{kind: 'fuseTripped', from: T0 + MIN, to: T0 + 2 * MIN, max: 1}]);
    assert.deepEqual(sessions[0].events, [{kind: 'trainsStuck', from: T0 + 60 * MIN, to: T0 + 62 * MIN, max: 2}]);
    assert.equal(sessions[0].ongoing, false);
    assert.equal(s.sessions({limit: 1}).sessions.length, 1);
    assert.throws(() => s.sessions({limit: 0}), RangeError);
    s.close();
});

const items = (made, used = 0) => ({items: [{name: 'Iron Plate', prodPerMin: made, consPerMin: used}]});

test('history: item samples average the polls of each 5 minutes', () => {
    let at = T0;
    const h = new HistoryStore({now: () => at});
    for (let i = 0; i <= 30; i++) { // every 10 s for 5 minutes
        at = T0 + i * 10000;
        h.record(items(i < 16 ? 10 : 30, 4), at);
    }
    const s = h.itemSeries({item: 'Iron Plate', from: T0 - MIN, to: at});
    assert.equal(s.stepSeconds, 300);
    assert.deepEqual(s.made, [10, 20]); // the first poll is written at once, then the average of the next 30
    assert.deepEqual(s.used, [4, 4]);
    assert.throws(() => h.itemSeries({from: T0, to: at}), RangeError);
});

test('history: an item missing from a sample counts as 0, and retention removes item samples', () => {
    let at = T0;
    const h = new HistoryStore({now: () => at, retentionDays: 1});
    h.insertItems(T0, [{name: 'Screw', made: 60, used: 0}]);
    h.insertItems(T0 + 5 * MIN, [{name: 'Cable', made: 1, used: 0}]);
    assert.deepEqual(h.itemSeries({item: 'Screw', from: T0 - MIN, to: T0 + 6 * MIN, stepSeconds: 3600}).made, [30]);
    at = T0 + 2 * DAY;
    h.prune();
    assert.deepEqual(h.itemSeries({item: 'Screw', from: T0 - MIN, to: at}).t, []);
});

test('history: recap compares with the week before and with the session before', () => {
    const h = new HistoryStore({now: () => T0});
    const run = (end, minutes, machines, made) => {
        for (let t = end - minutes * MIN; t <= end; t += MIN) h.insertRow(t, {machinesTotal: machines});
        h.insertItems(end, [{name: 'Screw', made, used: 0}]);
    };
    run(T0 - 9 * DAY, 30, 10, 40);
    run(T0 - 2 * DAY, 60, 14, 100);
    run(T0 - MIN, 20, 15, 100);
    const week = h.recap({from: T0 - 7 * DAY, to: T0});
    assert.equal(week.sessions, 2);
    assert.equal(week.current.metrics.machinesTotal.end, 15);
    assert.equal(week.previous.metrics.machinesTotal.end, 10);
    assert.deepEqual(week.items, [{name: 'Screw', made: 100, used: 0, prevMade: 40, prevUsed: 0}]);
    assert.equal(week.days.length, 2);
    const away = h.recap({from: T0 - DAY, to: T0, compare: 'session'});
    assert.equal(away.sessions, 1);
    assert.equal(away.previous.metrics.machinesTotal.end, 14);
    assert.throws(() => h.recap({from: T0, to: T0}), RangeError);
});

test('history: a clock that was ahead does not stop recording once it is set right', () => {
    const h = new HistoryStore({now: () => T0});
    h.record(items(10), T0 + 360 * MIN);
    for (let i = 0; i <= 10; i++) h.record(items(10), T0 + i * MIN);
    assert.equal(h.info().samples, 11);
    assert.equal(h.itemSeries({item: 'Iron Plate', from: T0 - MIN, to: T0 + 11 * MIN}).t.length, 3);
    h.close();
});

test('history: sessions read back only as far as needed; visits say when there are more', () => {
    const h = new HistoryStore({now: () => T0});
    for (const start of [0, 60, 120]) for (let i = 0; i < 5; i++) h.insertRow(T0 + (start + i) * MIN, {machinesTotal: start});
    assert.deepEqual(h.sessions({from: T0 + 62 * MIN}).sessions.map((s) => s.startT), [T0 + 120 * MIN, T0 + 60 * MIN]);
    assert.deepEqual(h.sessions({limit: 1}).sessions.map((s) => [s.startT, s.sampleCount]), [[T0 + 120 * MIN, 5]]);
    assert.throws(() => h.sessions({from: 'x'}), RangeError);
    const visit = {train: '1', name: 'T', route: 'A', stop: 'A', travel: 1, wait: 1, load: 1};
    const add = (n, t) => {
        h.db.exec('BEGIN');
        h.log({visits: Array.from({length: n}, (_, i) => ({...visit, t: t + i}))});
        h.db.exec('COMMIT');
    };
    add(20000, T0 - DAY);
    assert.equal(h.visits().truncated, false);
    add(1, T0 - 2 * DAY);
    const v = h.visits();
    assert.deepEqual([v.truncated, v.visits.length, v.visits[0].t], [true, 20000, T0 - DAY]);
    h.close();
});
