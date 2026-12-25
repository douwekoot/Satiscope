import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Poller} from '../src/poller.js';
import {loadFixtures, makeSnapshot} from './fixtures/load.js';

const EPS = ['a', 'b', 'c'];
const mk = (fetchFn, opts = {}) =>
    new Poller({host: 'x', endpoints: EPS, intervalMs: 5, backoffStartMs: 10, backoffMaxMs: 40, fetchFn, ...opts});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('fixtures load as fresh copies', () => {
    const a = loadFixtures();
    a.getPower.length = 0;
    assert.ok(loadFixtures().getPower.length > 0);
    assert.deepEqual(Object.keys(makeSnapshot()), ['time', 'durationMs', 'data', 'errors']);
});

test('history never exceeds historySize', async () => {
    const p = mk(async (e) => ({e}), {historySize: 3});
    for (let i = 0; i < 8; i++) await p.pollOnce();
    assert.equal(p.history.length, 3);
    assert.equal(p.latest, p.history.at(-1));
});

test('partial failures map endpoint -> message string', async () => {
    const p = mk(async (e) => {
        if (e === 'b') throw new Error('b: boom');
        return {ok: e};
    });
    const delay = await p.pollOnce();
    assert.equal(delay, 5);
    assert.deepEqual(p.latest.errors, {b: 'b: boom'});
    assert.deepEqual(Object.keys(p.latest.data), ['a', 'c']);
});

test('all-fail: offline once, retry each time with doubling capped delay; recovery emits online and resets', async () => {
    let fail = true;
    const p = mk(async () => {
        if (fail) throw new Error('down');
        return {};
    });
    const events = [];
    p.on('offline', () => events.push('offline'));
    p.on('online', () => events.push('online'));
    const delays = [];
    p.on('retry', ({delayMs}) => {
        events.push('retry');
        delays.push(delayMs);
    });
    for (let i = 0; i < 5; i++) await p.pollOnce();
    assert.deepEqual(delays, [10, 20, 40, 40, 40]);
    assert.equal(events.filter((e) => e === 'offline').length, 1);
    assert.equal(events.filter((e) => e === 'retry').length, 5);
    assert.equal(p.history.length, 0);
    fail = false;
    assert.equal(await p.pollOnce(), 5);
    assert.equal(events.filter((e) => e === 'online').length, 1);
    assert.equal(p.backoffMs, 10);
    fail = true;
    await p.pollOnce();
    assert.equal(delays.at(-1), 10);
    assert.equal(events.filter((e) => e === 'offline').length, 2);
});

test('start() with slow fetchFn never overlaps cycles; stop() halts', async () => {
    let active = 0, maxActive = 0, calls = 0;
    const p = mk(async () => {
        calls++;
        active++;
        maxActive = Math.max(maxActive, active);
        await sleep(15);
        active--;
        return {};
    }, {intervalMs: 1});
    p.start();
    p.start();
    await sleep(120);
    p.stop();
    assert.ok(calls > EPS.length, 'multiple cycles ran');
    assert.equal(maxActive, 1, 'one request in flight');
    await sleep(40);
    const after = calls;
    await sleep(60);
    assert.equal(calls, after, 'no cycles after stop');
});

test('push: after a lost connection no snapshot carries the previous world', async () => {
    const socket = Object.assign(new EventEmitter(), {available: true, connected: true, lastCycle: 0, start() {}, stop() {}});
    let world = 'One';
    const p = mk(async (e) => (e === 'c' ? {world} : {}), {socket, intervalMs: 1000, staleMs: 15000});
    const push = () => {
        socket.lastCycle = Date.now();
        socket.emit('cycle', {time: Date.now(), data: {a: 1, b: 1}, errors: {}});
    };
    const seen = [];
    p.on('snapshot', (s) => s.via === 'push' && seen.push(s.data.c?.world));
    p.start();
    await sleep(20);
    push();
    socket.connected = false;
    socket.emit('close');
    world = 'Two';
    socket.connected = true;
    push();
    push();
    await sleep(20);
    push();
    p.stop();
    assert.deepEqual(seen, ['One', 'Two']);
});

const err = (kind) => Object.assign(new Error(kind), {kind});

test('two requests in a row without an answer end the cycle as offline, with nothing of it kept', async () => {
    for (const kind of ['timeout', 'offline']) {
        const asked = [];
        const p = new Poller({host: 'x', endpoints: ['a', 'b', 'c', 'd', 'e'], fetchFn: async (e) => {
            asked.push(e);
            if (e !== 'a') throw err(kind);
            return [];
        }});
        const events = [];
        for (const n of ['offline', 'snapshot', 'online']) p.on(n, () => events.push(n));
        await p.pollOnce();
        assert.deepEqual(asked, ['a', 'b', 'c']);
        assert.deepEqual(events, ['offline']);
    }
});

test('a failed getFactory keeps its last answer for a while, never one of another world', async () => {
    let world = 'One', fail = false;
    const p = new Poller({host: 'x', intervalMs: 5, endpoints: ['getFactory', 'getPower', 'getSessionInfo'], fetchFn: async (e) => {
        if (fail && e !== 'getSessionInfo') throw err(e === 'getFactory' ? 'timeout' : 'http');
        return e === 'getSessionInfo' ? {SessionName: world} : [{world}];
    }});
    await p.pollOnce();
    fail = true;
    await p.pollOnce();
    assert.deepEqual(p.latest.data.getFactory, [{world: 'One'}]);
    assert.equal(p.latest.errors.getFactory, 'timeout');
    assert.ok(!('getPower' in p.latest.data));
    world = 'Two';
    await p.pollOnce();
    assert.ok(!('getFactory' in p.latest.data));
    world = 'One';
    p.kept.getFactory.time -= 61000;
    await p.pollOnce();
    assert.ok(!('getFactory' in p.latest.data));
});
