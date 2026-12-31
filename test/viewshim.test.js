// What the viewer at view.satiscope.app (web/view/shim.js) tells the app, above all when there is nothing to show: the app
// must hear that the share is off or the link is over, or it stays on its loading screen.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RELAY_HOST, makeHost, until, webSocketTo, world} from './helpers/relayfake.js';

const RELAY = `https://${RELAY_HOST}`;
const RETRY_MS = 30000; // src/relayview.js waits this long while the host does not share

/** A browser that opens `link`: its own copy of the shim, so every visit starts fresh. */
async function visit(w, host, link, tag) {
    const kept = new Map();
    globalThis.localStorage = {getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v)};
    const page = {
        location: {hash: `#h=${host.shareId}&t=${link.token}`, pathname: '/', href: `${RELAY}/`, origin: RELAY},
        history: {replaceState() {}},
        fetch: async () => new Response('', {status: 404}),
    };
    globalThis.window = page;
    globalThis.WebSocket = webSocketTo(w);
    await import(`../web/view/shim.js?${tag}`);
    const stream = new page.EventSource();
    const heard = [];
    stream.onopen = () => heard.push('open');
    stream.onerror = () => heard.push('error');
    const status = async (p) => (await page.fetch(p)).status;
    return {page, heard, status};
}

// The shim waits on timers for a relay that says nothing, and the relay client retries after half a minute: here they
// must neither keep the test running nor make it wait.
const timers = {setTimeout, setInterval};
for (const [name, real] of Object.entries(timers)) {
    globalThis[name] = (fn, ms, ...args) => {
        const timer = real(fn, ms === RETRY_MS ? 20 : ms, ...args);
        if (ms >= 500) timer.unref();
        return timer;
    };
}

async function shared() {
    const w = world();
    const host = await makeHost(w);
    await host.connect();
    const link = await host.addLink();
    await host.publish();
    const send = async () => {
        await host.put('head', {status: {online: true, world: 'World A', time: w.clock.t}}, {save: true});
        await host.put('live', {}, {save: true});
    };
    await send();
    const off = () => w.share.message(host.ws, JSON.stringify({type: 'off'}));
    return {w, host, link, send, off};
}

test('viewer: a share that is off at the first visit is reported, not waited for', async () => {
    const {w, host, link, off} = await shared();
    await off();
    const v = await visit(w, host, link, 'off');
    await until(() => v.heard.length, 'the stream');
    assert.deepEqual(v.heard, ['error']);
    assert.equal(await v.status('/share/me'), 200); // a guest page, so the app keeps asking and says Sharing stopped
    assert.equal(await v.status('/api/status'), 503);
});

test('viewer: a link that is over is reported as such', async () => {
    const {w, host} = await shared();
    const stranger = await host.addLink(); // never published
    const v = await visit(w, host, stranger, 'gone');
    await until(() => v.heard.length, 'the stream');
    assert.deepEqual(v.heard, ['error']);
    assert.equal(await v.status('/share/me'), 200);
    assert.equal(await v.status('/api/status'), 401);
});

test('viewer: sharing switched off while a friend watches, and on again', async () => {
    const {w, host, link, send, off} = await shared();
    const v = await visit(w, host, link, 'live');
    await until(() => v.heard.length, 'the stream');
    assert.deepEqual(v.heard, ['open']);
    assert.equal(await v.status('/api/status'), 200);

    await off();
    await until(() => v.heard.length === 2, 'the loss');
    assert.equal(v.heard[1], 'error');
    assert.equal(await v.status('/api/status'), 503);

    await host.publish();
    await send();
    await until(() => v.heard.length === 3, 'the return');
    assert.equal(v.heard[2], 'open');
    assert.equal(await v.status('/api/status'), 200);
});
