// Tests for src/forecast.js and /api/forecast. No network, no game.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {forecastOf, cleanForecastSettings, slopePerHour, FORECAST_DEFAULTS} from '../src/forecast.js';
import {HistoryStore} from '../src/history.js';
import {CompanionServer} from '../src/server.js';
import {DEFAULTS} from '../src/config.js';

const MIN = 60000;
const NOW = Date.UTC(2026, 0, 10, 12, 0, 0);
const series = (n, used, extra = {}) => {
    const t = Array.from({length: n}, (_, i) => NOW - (n - 1 - i) * MIN);
    return {t, series: {powerUsedMW: t.map((_, i) => used(i)), powerCapacityMW: t.map(() => 100), ...extra}};
};
const summaryOf = (used, cap, battery = []) => ({
    power: {consumedMW: used, capacityMW: cap, circuits: [{consumedMW: used, capacityMW: cap, ...battery[0]}]},
});
const run = (data, summary, opts) => forecastOf({data, summary, opts, now: NOW});

test('forecast: slope is least squares per hour', () => {
    assert.equal(Math.round(slopePerHour([0, 3600000, 7200000], [0, 10, 20])), 10);
    assert.equal(slopePerHour([0], [1]), null);
});

test('forecast: rising use gives minutes to the limit and a level', () => {
    // +0.5 MW/min = 30 MW/h, now 50 MW of 100 -> 50 MW headroom -> 100 min
    const d = series(60, (i) => 20.5 + i * 0.5);
    const f = run(d, summaryOf(50, 100));
    assert.equal(f.power.trendMWPerHour, 30);
    assert.equal(f.power.minutesToLimit, 100);
    assert.equal(f.power.level, 'watch');
    assert.equal(f.power.headroomMW, 50);
    assert.match(f.notes.join(' '), /rising 30 MW\/h/);
    assert.equal(run(d, summaryOf(80, 100)).power.level, 'warn'); // 20 MW -> 40 min
    assert.equal(run(d, summaryOf(10, 100)).power.level, 'watch'); // 90 MW -> 180 min, under 240
});

test('forecast: far limit is ok, thresholds follow the settings', () => {
    const d = series(60, (i) => 10 + i * 0.1); // 6 MW/h
    assert.equal(run(d, summaryOf(16, 100)).power.level, 'ok'); // 84 / 6 = 14 h
    assert.equal(run(d, summaryOf(16, 100), {watchMinutes: 900, warnMinutes: 100}).power.level, 'watch');
    assert.equal(run(d, summaryOf(16, 100), {watchMinutes: 900, warnMinutes: 900}).power.level, 'warn');
});

test('forecast: falling or flat use has no time to limit', () => {
    const f = run(series(60, (i) => 80 - i * 0.2), summaryOf(68, 100));
    assert.ok(f.power.trendMWPerHour < 0);
    assert.equal(f.power.minutesToLimit, null);
    assert.equal(f.power.level, 'ok');
    assert.match(f.notes[0], /falling/);
    assert.match(run(series(60, () => 40), summaryOf(40, 100)).notes[0], /steady/);
});

test('forecast: over capacity warns, without a time to limit', () => {
    const f = run(series(60, (i) => 90 + i * 0.2), summaryOf(110, 100));
    assert.equal(f.power.level, 'warn');
    assert.equal(f.power.headroomMW, -10);
    assert.equal(f.power.minutesToLimit, null);
    assert.match(f.notes.join(' '), /10 MW over capacity/);
});

test('forecast: too few samples stays ok', () => {
    const f = run(series(4, (i) => i * 10), summaryOf(30, 100));
    assert.equal(f.power.level, 'ok');
    assert.equal(f.power.samples, 4);
    assert.equal(f.power.trendMWPerHour, null);
    assert.deepEqual(f.notes, ['Not enough history yet']);
});

test('forecast: a factory that just started has no trend until 10 minutes of unbroken history', () => {
    const f = run(series(8, (i) => i * 100), summaryOf(700, 1000)); // 8 samples, 7 min: steep but too short
    assert.equal(f.power.trendMWPerHour, null);
    assert.equal(f.power.minutesToLimit, null);
    assert.deepEqual(f.notes, ['Not enough history yet']);
});

test('forecast: a gap in the history restarts the unbroken run', () => {
    const d = series(40, (i) => 20 + i * 0.1);
    for (let i = 0; i < 20; i++) d.t[i] -= 30 * MIN; // first half is 30 min older than the second: a gap
    const f = run(d, summaryOf(24, 100));
    assert.equal(f.power.samples, 20);
    assert.ok(f.power.trendMWPerHour !== null);
    const short = series(40, (i) => 20 + i * 5);
    for (let i = 0; i < 36; i++) short.t[i] -= 60 * MIN; // only the last 4 samples are unbroken
    assert.equal(run(short, summaryOf(215, 1000)).power.trendMWPerHour, null);
});

test('forecast: rising capacity pushes the limit away', () => {
    const d = series(60, (i) => 20 + i * 0.5);
    d.series.powerCapacityMW = d.t.map((_, i) => 100 + i * 0.5);
    const f = run(d, summaryOf(50, 130));
    assert.equal(f.power.capacityTrendMWPerHour, 30);
    assert.equal(f.power.minutesToLimit, null);
});

test('forecast: battery draining, charging, idle, none', () => {
    const d = series(10, () => 40, {batteryPct: Array(10).fill(50)});
    const bat = (inMW, outMW) => [{batteryPct: 50, batteryCapacity: 100, batteryInputMW: inMW, batteryOutputMW: outMW}];
    // 100 MWh at 50 % = 50 MWh, net -25 MW -> 120 min
    const dr = run(d, summaryOf(40, 100, bat(0, 25)));
    assert.deepEqual(dr.battery, {state: 'draining', pct: 50, netMW: -25, minutesLeft: 120, minutesToFull: null});
    assert.match(dr.notes.join(' '), /drain empty in 2 h/);
    assert.equal(dr.power.level, 'watch'); // 120 min left, under the 240 min watch line
    assert.equal(run(d, summaryOf(40, 100, bat(0, 25)), {warnMinutes: 180}).power.level, 'warn');
    // net +50 MW, 50 MWh missing -> 60 min
    const ch = run(d, summaryOf(40, 100, bat(50, 0))).battery;
    assert.deepEqual(ch, {state: 'charging', pct: 50, netMW: 50, minutesLeft: null, minutesToFull: 60});
    assert.equal(run(d, summaryOf(40, 100, bat(0, 0))).battery.state, 'idle');
    assert.deepEqual(run(series(10, () => 40), summaryOf(40, 100)).battery, {
        state: 'none',
        pct: null,
        netMW: 0,
        minutesLeft: null,
        minutesToFull: null
    });
});

test('forecast: battery without a live summary uses the percentage slope', () => {
    const down = series(10, () => 40, {batteryPct: Array.from({length: 10}, (_, i) => 60 - i)}); // -1 % per min
    const b = run(down, null).battery;
    assert.equal(b.state, 'draining');
    assert.equal(b.pct, 51);
    assert.equal(b.minutesLeft, 51);
    const up = run(series(10, () => 40, {batteryPct: Array.from({length: 10}, (_, i) => 10 + i)}), null).battery;
    assert.equal(up.state, 'charging');
    assert.equal(up.minutesToFull, 81);
});

test('forecast: settings validation', () => {
    assert.deepEqual(cleanForecastSettings({windowMin: 30, watchMinutes: 300}), {windowMin: 30, watchMinutes: 300});
    assert.throws(() => cleanForecastSettings({windowMin: 5}), /windowMin/);
    assert.throws(() => cleanForecastSettings({windowMin: 30.5}), /windowMin/);
    assert.throws(() => cleanForecastSettings({watchMinutes: '60'}), /watchMinutes/);
    assert.throws(() => cleanForecastSettings({warnMinutes: 300}), /warnMinutes must not/);
    assert.throws(() => cleanForecastSettings([]), /object/);
    assert.deepEqual(cleanForecastSettings({nope: 1}), {});
    assert.deepEqual(DEFAULTS.forecast, FORECAST_DEFAULTS);
});

function request(port, method, p, body) {
    return new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({
            host: '127.0.0.1', port, path: p, method, headers: {
                Host: `127.0.0.1:${port}`,
                ...(data ? {'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`} : {}),
            }
        }, (res) => {
            let b = '';
            res.on('data', (c) => (b += c));
            res.on('end', () => resolve({status: res.statusCode, json: () => JSON.parse(b)}));
        });
        req.on('error', reject);
        if (data) req.write(data);
        req.end();
    });
}

test('forecast: /api/forecast, 503 without history, settings round trip', async (t) => {
    const none = new CompanionServer({port: 0, fetchFn: async () => []});
    const a0 = await none.listen();
    none.port = a0.port;
    t.after(() => none.close());
    assert.equal((await request(a0.port, 'GET', '/api/forecast')).status, 503);

    const store = new HistoryStore();
    const now = Date.now();
    for (let i = 0; i < 30; i++) store.insertRow(now - (30 - i) * MIN, {powerUsedMW: 40 + i, powerCapacityMW: 200});
    const srv = new CompanionServer({port: 0, history: store, fetchFn: async () => []});
    const addr = await srv.listen();
    srv.port = addr.port;
    t.after(() => srv.close());
    const f = (await request(addr.port, 'GET', '/api/forecast')).json();
    assert.equal(f.power.level, 'watch');
    assert.ok(f.power.trendMWPerHour > 50);
    assert.equal(f.power.samples, 30);
    assert.equal(f.battery.state, 'none');

    const s = (await request(addr.port, 'GET', '/api/settings')).json();
    assert.deepEqual(s.forecast, FORECAST_DEFAULTS);
    assert.deepEqual(s.defaults.forecast, FORECAST_DEFAULTS);
    const post = await request(addr.port, 'POST', '/api/settings', {forecast: {windowMin: 30}});
    assert.equal(post.json().forecast.windowMin, 30);
    assert.equal((await request(addr.port, 'GET', '/api/forecast')).json().power.windowMin, 30);
    assert.equal((await request(addr.port, 'POST', '/api/settings', {forecast: {warnMinutes: 999}})).status, 400);
    assert.equal((await request(addr.port, 'POST', '/api/settings', {forecast: {windowMin: 1}})).status, 400);
    const repo = await request(addr.port, 'POST', '/api/settings', {updates: {repo: 'someone/else'}});
    assert.equal(repo.status, 400);
    assert.match(repo.json().error, /config file/);
});

test('forecast: warn and watch start under their minutes, and capacity is over only below zero', () => {
    // +1 MW/min up to `used` of 100 MW: (100 - used) minutes are left.
    const level = (used) => run(series(60, (i) => used - 59 + i), summaryOf(used, 100), {warnMinutes: 20, watchMinutes: 40}).power;
    assert.equal(level(81).level, 'warn');
    assert.equal(level(80).level, 'watch', '20 minutes left is not yet under 20');
    assert.equal(level(60).level, 'ok');
    assert.equal(level(61).level, 'watch');
    const full = run(series(60, () => 100), summaryOf(100, 100));
    assert.equal(full.power.level, 'ok');
    assert.doesNotMatch(full.notes.join(' '), /over capacity/);
});
