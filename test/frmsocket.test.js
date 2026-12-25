import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FrmSocket, parsePush, wsUrlOf} from '../src/frmsocket.js';
import {Poller} from '../src/poller.js';
import {FrmSource} from '../src/source.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* A stand-in for the WebSocket client: records what is sent, lets the test open, push and close it. */
function fakeWs() {
    const made = [];
    class Ws {
        constructor(url) {
            this.url = url;
            this.sent = [];
            made.push(this);
        }

        send(t) {
            this.sent.push(JSON.parse(t));
        }

        close() {
            this.closed = true;
        }

        open() {
            this.onopen?.();
        }

        push(endpoint, data) {
            this.onmessage?.({data: JSON.stringify({endpoint, data})});
        }

        drop() {
            this.onclose?.();
        }
    }
    return {Ws, made};
}

test('frmsocket: the ws address, and pushes with FRM\'s trailing comma are read', () => {
    assert.equal(wsUrlOf('http://127.0.0.1:8080'), 'ws://127.0.0.1:8080/');
    assert.equal(wsUrlOf('http://127.0.0.1:8080/'), 'ws://127.0.0.1:8080/');
    assert.deepEqual(parsePush('{"endpoint": "getPower", "data": [{"a": 1}],}'), {endpoint: 'getPower', data: [{a: 1}]});
    assert.equal(parsePush('nonsense'), null);
    assert.equal(parsePush('{"data": []}'), null);
});

test('frmsocket: subscribes once with the array form, and a cycle completes when every endpoint arrived', () => {
    const {Ws, made} = fakeWs();
    const s = new FrmSocket({host: 'http://h:1', endpoints: ['a', 'b'], WebSocketImpl: Ws});
    const cycles = [];
    s.on('cycle', (c) => cycles.push(c));
    s.start();
    made[0].open();
    assert.deepEqual(made[0].sent, [{action: 'subscribe', endpoints: ['a', 'b']}]);
    made[0].push('a', [{x: 1}]);
    assert.equal(cycles.length, 0);
    made[0].push('b', [{y: 2}]);
    made[0].push('zzz', [{}]); // not asked for: ignored
    assert.equal(cycles.length, 1);
    assert.deepEqual(cycles[0].data, {a: [{x: 1}], b: [{y: 2}]});
    s.stop();
    assert.ok(made[0].closed);
});

test('frmsocket: a quiet burst ends the cycle, a repeated endpoint starts the next, bad data is an error', async () => {
    const {Ws, made} = fakeWs();
    const s = new FrmSocket({host: 'http://h:1', endpoints: ['a', 'b', 'c'], burstMs: 20, WebSocketImpl: Ws});
    const cycles = [];
    s.on('cycle', (c) => cycles.push(c));
    s.start();
    made[0].open();
    made[0].push('a', [{n: 1}]);
    made[0].push('b', 'not a list');
    made[0].push('a', [{n: 2}]);
    assert.equal(cycles.length, 1);
    assert.deepEqual(cycles[0].data, {a: [{n: 1}]});
    assert.match(cycles[0].errors.b.message, /expected a list/);
    await sleep(40);
    assert.equal(cycles.length, 2);
    assert.deepEqual(cycles[1].data, {a: [{n: 2}]});
    s.stop();
});

test('frmsocket: reconnects after the socket drops', async () => {
    const {Ws, made} = fakeWs();
    const s = new FrmSocket({host: 'http://h:1', endpoints: ['a'], WebSocketImpl: Ws, backoffStartMs: 5});
    let closes = 0;
    s.on('close', () => closes++);
    s.start();
    made[0].open();
    made[0].drop();
    assert.equal(closes, 1);
    await sleep(20);
    assert.equal(made.length, 2);
    s.stop();
});

test('poller: pushes become snapshots and polling waits while they arrive; history keeps the interval apart', async () => {
    const {Ws, made} = fakeWs();
    const source = new FrmSource({host: 'h', fetchFn: async () => []});
    const socket = new FrmSocket({host: 'http://h:1', endpoints: ['a'], WebSocketImpl: Ws, accept: (e, j) => source.accept(e, j)});
    let polls = 0;
    const p = new Poller({
        host: 'h', endpoints: ['a'], intervalMs: 30, staleMs: 200, socket, fetchFn: async () => {
            polls++;
            return [{polled: true}];
        }
    });
    const feeds = [];
    p.on('feed', (f) => feeds.push(f));
    const snaps = [];
    p.on('snapshot', (s) => snaps.push(s));
    p.start();
    await sleep(5);
    assert.equal(polls, 1); // nothing pushed yet: one ordinary poll
    made[0].open();
    for (let i = 0; i < 5; i++) made[0].push('a', [{i}]); // a fast feed
    assert.deepEqual(feeds, ['push']);
    assert.equal(snaps.at(-1).via, 'push');
    assert.deepEqual(snaps.at(-1).data.a, [{i: 4}]);
    // five pushes within the interval: the poll, then one push slot that the newest keeps replacing
    assert.equal(p.history.length, 2);
    assert.deepEqual(p.history.at(-1).data.a, [{i: 4}]);
    await sleep(60);
    assert.equal(polls, 1); // no polling while pushes are fresh
    made[0].drop();
    assert.equal(feeds.at(-1), 'poll');
    await sleep(60);
    assert.ok(polls > 1);
    p.stop();
});

test('source: pushed data gets the same shape check and quarantine as fetched data', () => {
    const s = new FrmSource({host: 'h', fetchFn: async () => []});
    assert.deepEqual(s.accept('getPower', [{a: 1}, null]), [{a: 1}]);
    assert.throws(() => s.accept('getPower', 'x'), /expected a list/);
    s.quarantine('getPower', 'broken');
    assert.throws(() => s.accept('getPower', [{a: 1}]), /skipped/);
});

test('poller: an endpoint FRM does not push is fetched over HTTP and merged into every push', async () => {
    const {Ws, made} = fakeWs();
    const socket = new FrmSocket({host: 'http://h:1', endpoints: ['a', 'b'], burstMs: 5, WebSocketImpl: Ws});
    const fetched = [];
    const p = new Poller({
        host: 'h', endpoints: ['a', 'b'], intervalMs: 30, staleMs: 90, socket, fetchFn: async (e) => {
            fetched.push(e);
            return [{from: 'http', e}];
        }
    });
    const unpushed = [];
    p.on('unpushed', (l) => unpushed.push(l));
    p.start();
    await sleep(5);
    made[0].open();
    const feed = setInterval(() => made[0].push('a', [{from: 'push'}]), 8); // FRM only ever pushes a
    await sleep(120);
    clearInterval(feed);
    await sleep(10);
    assert.deepEqual(unpushed.at(-1), ['b']);
    assert.ok(fetched.filter((e) => e === 'b').length >= 2, 'b keeps being fetched');
    assert.deepEqual(p.latest.data.a, [{from: 'push'}]);
    assert.deepEqual(p.latest.data.b, [{from: 'http', e: 'b'}]);
    p.stop();
});

test('frmsocket: after one cycle, a cycle is complete when the endpoints FRM pushes have arrived', () => {
    const {Ws, made} = fakeWs();
    const s = new FrmSocket({host: 'http://h:1', endpoints: ['a', 'b', 'never'], burstMs: 10000, WebSocketImpl: Ws});
    const cycles = [];
    s.on('cycle', (c) => cycles.push(c));
    s.start();
    made[0].open();
    made[0].push('a', [{}]);
    made[0].push('b', [{}]);
    made[0].push('a', [{}]); // the second cycle starts: the first one ends without 'never'
    assert.equal(cycles.length, 1);
    made[0].push('b', [{}]); // a and b are what FRM pushes: complete at once
    assert.equal(cycles.length, 2);
    s.stop();
});

test('frmsocket: a pause within a push does not end it', async () => {
    const {Ws, made} = fakeWs();
    const s = new FrmSocket({host: 'http://h:1', endpoints: ['a', 'b'], WebSocketImpl: Ws});
    const cycles = [];
    s.on('cycle', (c) => cycles.push(c));
    s.start();
    made[0].open();
    made[0].push('a', [{n: 1}]);
    await sleep(500);
    assert.equal(cycles.length, 0);
    assert.equal(s.receiving, true);
    made[0].push('b', [{n: 1}]);
    assert.equal(cycles.length, 1);
    assert.equal(s.receiving, false);
    s.stop();
});
