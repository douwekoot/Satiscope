// A stand-in for our mod (mod/SatiscopeLink) on a free loopback port: the same endpoints and the same /getChanges
// behaviour (a sequence per world, a short wait for more changes, at most 8 waiting requests). Data is the recorded
// demo factory; `set` changes one answer the way a running game would.
import http from 'node:http';
import {REQUIRED_ENDPOINTS} from '../../src/livesource.js';
import {demoStatic} from '../../src/demo.js';
import {loadFixtures} from '../fixtures/load.js';

export async function createFakeMod({coalesceMs = 20, world = 'Fake World'} = {}) {
    const fixtures = loadFixtures();
    let data, seqs, seq, worldId = 0;
    const waiters = new Set();
    const asked = []; // every endpoint asked for, /getChanges left out

    const newWorld = (name) => {
        worldId++;
        seq = 0;
        seqs = new Map();
        data = new Map(Object.entries({
            ...demoStatic(fixtures), ...fixtures,
            getSessionInfo: {SessionName: name, IsPaused: false},
            getElevators: [], getSwitches: [], getProgression: {}, getCentralStorage: {}, getFluids: {},
        }));
        for (const e of REQUIRED_ENDPOINTS) if (!data.has(e)) data.set(e, []);
        for (const e of data.keys()) seqs.set(e, ++seq);
    };
    newWorld(world);

    const json = (res, body, status = 200) => {
        res.writeHead(status, {'Content-Type': 'application/json'});
        res.end(JSON.stringify(body));
    };
    const answer = (w) => {
        waiters.delete(w);
        clearTimeout(w.timer);
        clearTimeout(w.batch);
        json(w.res, {World: `world-${worldId}`, Seq: seq, Changed: [...seqs].filter(([, s]) => s > w.since).map(([e]) => e).sort()});
    };
    const changed = () => {
        for (const w of waiters) if (seq > w.since) w.batch ??= setTimeout(() => answer(w), coalesceMs);
    };

    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://x');
        const name = url.pathname.slice(1);
        if (name === 'getChanges') {
            let since = Number(url.searchParams.get('since'));
            if (!Number.isInteger(since) || since < 0 || since > seq) since = 0;
            const w = {since, res};
            if (seq > since) return answer(w);
            if (waiters.size >= 8) return json(res, {error: 'too many waiting requests'}, 503);
            w.timer = setTimeout(() => answer(w), Number(url.searchParams.get('wait') ?? 20) * 1000);
            waiters.add(w);
            res.on('close', () => {
                waiters.delete(w);
                clearTimeout(w.timer);
                clearTimeout(w.batch);
            });
            return undefined;
        }
        if (name === 'getSatiscopeInfo') return json(res, {mod: '0.2.0', schema: 1, endpoints: [...data.keys(), 'getChanges']});
        asked.push(name);
        return data.has(name) ? json(res, data.get(name)) : json(res, {error: 'not found'}, 404);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    return {
        host: `http://127.0.0.1:${server.address().port}`,
        asked,
        get waiting() {
            return waiters.size;
        },
        get: (endpoint) => structuredClone(data.get(endpoint)),
        set(endpoint, value) {
            data.set(endpoint, value);
            seqs.set(endpoint, ++seq);
            changed();
        },
        /** Another world is loaded: a new id, the sequence starts over and waiting requests are turned away. */
        loadWorld(name) {
            for (const w of [...waiters]) {
                waiters.delete(w);
                clearTimeout(w.timer);
                clearTimeout(w.batch);
                json(w.res, {error: 'world closing'}, 503);
            }
            newWorld(name);
        },
        async close() {
            for (const w of [...waiters]) answer(w);
            server.closeAllConnections();
            await new Promise((resolve) => server.close(resolve));
        },
    };
}
