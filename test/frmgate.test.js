import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {FrmGate} from '../src/frmgate.js';
import {FrmSource} from '../src/source.js';
import {fetchEndpoint, setGate} from '../src/frm.js';

// The gate's own wait timer is unref'd (it must not keep the app alive), so a test that only waits on it would end
// with an empty event loop and be cancelled. This ref'd timer keeps the loop alive for the whole file.
const keepAlive = setInterval(() => {}, 1000);
after(() => clearInterval(keepAlive));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* A stand-in for FrmSocket: `connected`, `lastCycle`, events `cycle` and `close`. */
function fakeSocket({connected = true, ago = 0} = {}) {
    const s = new EventEmitter();
    s.connected = connected;
    s.lastCycle = Date.now() - ago;
    s.burst = () => {
        s.lastCycle = Date.now();
        s.emit('cycle', {});
    };
    return s;
}

test('without a live socket requests run at once', async () => {
    const gate = new FrmGate({socket: fakeSocket({connected: false})});
    assert.equal(await gate.run(async () => 'ok'), 'ok');
});

test('requests run one at a time, in order', async () => {
    const gate = new FrmGate({socket: fakeSocket({connected: false})});
    let open = 0;
    let peak = 0;
    const order = [];
    const req = (n) => gate.run(async () => {
        peak = Math.max(peak, ++open);
        await sleep(5);
        order.push(n);
        open--;
    });
    await Promise.all([req(1), req(2), req(3), req(4)]);
    assert.equal(peak, 1);
    assert.deepEqual(order, [1, 2, 3, 4]);
});

test('while FRM pushes, a request right after a burst runs at once', async () => {
    const gate = new FrmGate({socket: fakeSocket({ago: 20}), windowMs: 250});
    const t0 = Date.now();
    await gate.run(async () => {});
    assert.ok(Date.now() - t0 < 100);
});

test('while FRM pushes, a request mid-cycle waits for the next burst to end', async () => {
    const socket = fakeSocket({ago: 600});
    const gate = new FrmGate({socket, windowMs: 250});
    let ran = false;
    const p = gate.run(async () => {
        ran = true;
    });
    await sleep(30);
    assert.equal(ran, false, 'held while a push may be about to start');
    socket.burst();
    await p;
    assert.equal(ran, true);
});

test('queued requests share one quiet gap, then the next one waits for the next burst', async () => {
    const socket = fakeSocket({ago: 600});
    const gate = new FrmGate({socket, windowMs: 80});
    const ran = [];
    const reqs = [1, 2, 3].map((n) => gate.run(async () => {
        ran.push(n);
        if (n === 2) await sleep(120); // runs past the window
    }));
    await sleep(20);
    socket.burst();
    await sleep(40);
    assert.deepEqual(ran, [1, 2], 'the first two start inside the gap');
    await sleep(150);
    assert.deepEqual(ran, [1, 2], 'the third waits for another burst');
    socket.burst();
    await Promise.all(reqs);
    assert.deepEqual(ran, [1, 2, 3]);
});

test('a socket that closes releases waiting requests', async () => {
    const socket = fakeSocket({ago: 600});
    const gate = new FrmGate({socket, windowMs: 250});
    const p = gate.run(async () => 'done');
    await sleep(20);
    socket.connected = false;
    socket.emit('close');
    assert.equal(await p, 'done');
});

test('a socket that goes quiet never leaves a request stuck', async () => {
    const socket = fakeSocket({ago: 600});
    const gate = new FrmGate({socket, windowMs: 250, staleMs: 700});
    const t0 = Date.now();
    assert.equal(await gate.run(async () => 'late'), 'late');
    assert.ok(Date.now() - t0 < 1000);
});

test('a failed request does not block the ones behind it', async () => {
    const gate = new FrmGate({socket: fakeSocket({connected: false})});
    const bad = gate.run(async () => {
        throw new Error('boom');
    });
    await assert.rejects(bad, /boom/);
    assert.equal(await gate.run(async () => 'next'), 'next');
});

test('every request to the gated FRM goes through the gate, whoever sends it', async (t) => {
    t.mock.method(globalThis, 'fetch', async (url) => Response.json([{url}]));
    const calls = [];
    setGate('http://127.0.0.1:18080', {run: (fn) => (calls.push('gated'), fn())});
    t.after(() => setGate('http://127.0.0.1:18080', null));
    await new FrmSource({host: 'http://localhost:18080'}).fetch('getPower');
    await fetchEndpoint('getSessionInfo', {host: 'http://127.0.0.1:18080'});
    await fetchEndpoint('getSessionInfo', {host: 'http://10.255.0.9:18080'});
    assert.deepEqual(calls, ['gated', 'gated']);
});

test('a push that is still coming in holds a request, also right after the one before it', async () => {
    const socket = fakeSocket({ago: 20});
    socket.receiving = true;
    const gate = new FrmGate({socket, windowMs: 250});
    let ran = false;
    const p = gate.run(async () => { ran = true; });
    await sleep(20);
    assert.equal(ran, false);
    socket.burst(); // a new push followed at once: still receiving
    await sleep(20);
    assert.equal(ran, false);
    socket.receiving = false;
    socket.burst();
    await p;
    assert.equal(ran, true);
});

test('right after connecting, before the first burst, requests wait for it', async () => {
    const socket = fakeSocket({ago: Date.now()}); // lastCycle 0
    socket.lastCycle = 0;
    socket.connectedAt = Date.now() - 2000;
    const gate = new FrmGate({socket});
    assert.equal(gate.pushing, true);
    let ran = false;
    const p = gate.run(async () => { ran = true; });
    await sleep(30);
    assert.equal(ran, false);
    socket.burst();
    await p;
    assert.equal(ran, true);
});
