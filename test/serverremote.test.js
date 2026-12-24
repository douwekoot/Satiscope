import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {cleanStart, runStart, sshArgs} from '../src/serverstart.js';
import {ServerFeed} from '../src/serverfeed.js';
import {createDemoServerApi, DEMO_ADDRESS, DEMO_FINGERPRINT} from '../src/demoserver.js';
import {cleanServerSettings, ServerWatch} from '../src/serverwatch.js';
import {MemoryCopies} from '../src/servercopies.js';
import {memoryServerStore} from '../src/dedicated.js';

const START = {kind: 'docker', user: 'satis', name: 'satisfactory', port: 22};

test('start settings reject anything a shell or ssh would read as more than a name', () => {
    assert.deepEqual(cleanStart(START), START);
    assert.equal(cleanStart(null), null);
    for (const bad of [{name: 'a b'}, {name: 'x;reboot'}, {name: '-h'}, {name: '$(id)'}, {user: '-oProxyCommand=x'}, {kind: 'sh'}, {port: 0}]) {
        assert.throws(() => cleanStart({...START, ...bad}));
    }
    assert.throws(() => sshArgs('-oProxyCommand=x', START));
    assert.throws(() => sshArgs('fe80::1%eth0', START));
    assert.throws(() => cleanServerSettings({start: {...START, name: 'x|y'}}));
    const args = sshArgs('10.0.0.5', {...START, kind: 'systemd'});
    assert.deepEqual(args.slice(args.indexOf('--')), ['--', '10.0.0.5', 'sudo', '-n', 'systemctl', 'start', 'satisfactory.service']);
});

test('ssh failures become fixed sentences', async () => {
    const run = (code) => runStart('10.0.0.5', START, {spawnFn: () => {
        const child = new EventEmitter();
        child.kill = () => {
        };
        queueMicrotask(() => child.emit('close', code));
        return child;
    }});
    await run(0);
    await assert.rejects(run(255), /could not log in/);
    await assert.rejects(run(1), /did not start the container/);
});

test('start only runs for a server that does not answer, and needs confirm', async () => {
    let t = Date.UTC(2026, 0, 5, 12);
    const api = createDemoServerApi({now: () => t});
    const started = [];
    const watch = new ServerWatch({
        config: {...DEMO_ADDRESS, fingerprint: DEMO_FINGERPRINT, start: START, backup: {enabled: false}},
        tokens: memoryServerStore({...DEMO_ADDRESS, fingerprint: DEMO_FINGERPRINT, token: 'x'}), apiFor: () => api,
        probe: async () => DEMO_FINGERPRINT, copies: new MemoryCopies(), persist: () => {
        }, now: () => t, retryMs: 0, runStart: async (host, s) => started.push([host, s.name]),
    });
    const step = async () => {
        t += 10000;
        await watch.tick();
    };
    await step();
    await assert.rejects(watch.startServer({confirm: true}), /already running/);
    api.world.down = true;
    await step();
    await step();
    await assert.rejects(watch.startServer({}), /confirmed/);
    assert.equal(watch.info().canStart, true);
    await watch.startServer({confirm: true});
    assert.equal(watch.reach(), 'starting');
    assert.deepEqual(started, [[DEMO_ADDRESS.host, 'satisfactory']]);
    api.world.down = false;
    await step();
    assert.equal(watch.reach(), 'ok');
});

test('the server feed asks one thing at a time and gives up after one unanswered request', async () => {
    let open = 0;
    let most = 0;
    const asked = [];
    let up = false;
    const feed = new ServerFeed({fetchFn: async (e, {host}) => {
        asked.push(e);
        assert.equal(host, 'http://[fd00::2]:8080');
        most = Math.max(most, ++open);
        await new Promise((r) => setImmediate(r));
        open--;
        if (!up) throw Object.assign(new Error('offline'), {kind: 'offline'});
        return e === 'getSessionInfo' ? {SessionName: 'Home'} : [];
    }});
    assert.equal(await feed.poll('fd00::2'), false);
    assert.deepEqual(asked, ['getSessionInfo']);
    up = true;
    assert.equal(await feed.poll('fd00::2'), true);
    assert.equal(most, 1);
    assert.equal(feed.get('Home').live, true);
    assert.equal(feed.get('Other'), null);
});

test('picking the server world shows its live FRM data beside the followed world', async () => {
    const {CompanionServer} = await import('../src/server.js');
    const server = new CompanionServer({port: 0});
    const factory = [{ID: 'a', Name: 'Smelter', ClassName: 'Build_SmelterMk1_C', location: {x: 0, y: 0, z: 0}, PowerInfo: {PowerConsumed: 4, CircuitID: 1}, IsProducing: true, production: [], ingredients: []}];
    const data = {getSessionInfo: [{SessionName: 'Home server', IsPaused: true}], getFactory: factory};
    const bundle = server.dataBundle(data, {time: 1000}, {file: null, time: 1000, rates: 'game'}, [{time: 1000, durationMs: 0, data, errors: {}}]);
    assert.equal(bundle.health.world, 'Home server');
    assert.equal(bundle.health.paused, true);
    assert.equal(bundle.save, null);
    assert.equal(bundle.live.factories.length, 1);
    assert.equal(bundle.live.factories[0].mw, 4);
});

test('a feed that stops answering is left alone after two silent requests', async () => {
    let asked = 0;
    const feed = new ServerFeed({fetchFn: async (e) => {
        asked++;
        if (e === 'getSessionInfo') return [{SessionName: 'S'}];
        throw Object.assign(new Error('no answer'), {kind: 'timeout'});
    }});
    assert.equal(await feed.poll('192.0.2.1'), false);
    assert.equal(asked, 3);
});
