import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {LiveSource, MOD_HOST, REQUIRED_ENDPOINTS, probeModInfo} from '../src/livesource.js';
import {FrmError} from '../src/frm.js';
import {Poller, FAST_ENDPOINTS} from '../src/poller.js';
import {startCore} from '../src/core.js';

const offline = (e) => new FrmError(`${e}: ECONNREFUSED`, {endpoint: e, kind: 'offline'});
const httpErr = (e, code = 500) => new FrmError(`${e}: HTTP ${code}`, {endpoint: e, kind: 'http'});
const FRM_HOST = 'http://127.0.0.1:8080';

const completeModInfo = (endpoints = REQUIRED_ENDPOINTS) => ({mod: '0.2.0', schema: 1, endpoints});

test('mod complete and FRM present: only the mod is read, FRM gets zero requests', async () => {
    const calls = [];
    const fetchFn = async (endpoint, {host}) => {
        calls.push({host, endpoint});
        if (host === MOD_HOST) {
            if (endpoint === 'getSatiscopeInfo') return completeModInfo(['getPower', 'getSessionInfo']);
            if (endpoint === 'getSessionInfo') return {SessionName: 'ModWorld', IsPaused: false};
            return [{CircuitGroupID: 0, PowerConsumed: 10, PowerCapacity: 50}];
        }
        throw new Error(`FRM must not be called (got ${host}/${endpoint})`);
    };

    const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getPower', 'getSessionInfo']});
    const p = new Poller({
        host: FRM_HOST,
        endpoints: ['getPower', 'getSessionInfo'],
        fetchFn: src.fetch,
        beforePoll: () => src.choose(),
    });
    await p.pollOnce();
    assert.equal(src.current, 'mod');
    assert.ok(calls.every((c) => c.host === MOD_HOST), `unexpected hosts: ${JSON.stringify(calls)}`);
    assert.equal(calls.filter((c) => c.endpoint === 'getSatiscopeInfo').length, 1, 'probed once per session');
    // Second poll in same session does not re-probe getSatiscopeInfo
    await p.pollOnce();
    assert.equal(calls.filter((c) => c.endpoint === 'getSatiscopeInfo').length, 1);
    assert.equal(calls.filter((c) => c.host === FRM_HOST).length, 0);
});

test('mod present but incomplete, unknown schema, or rubbish: falls back to FRM', async () => {
    const cases = [
        {label: 'no endpoints (0.1.0)', reply: {mod: '0.1.0', schema: 1}},
        {label: 'missing one endpoint', reply: {mod: '0.2.0', schema: 1, endpoints: ['getPower']}},
        {label: 'unknown schema', reply: {mod: '0.2.0', schema: 99, endpoints: ['getPower', 'getSessionInfo']}},
        {label: 'rubbish string', reply: 'not-an-object'},
        {label: 'rubbish array', reply: [{schema: 1}]},
        {label: 'null', reply: null},
    ];
    for (const c of cases) {
        const hosts = [];
        const fetchFn = async (endpoint, {host}) => {
            hosts.push(`${host}/${endpoint}`);
            if (host === MOD_HOST) return c.reply;
            if (endpoint === 'getSessionInfo') return {SessionName: 'FrmWorld', IsPaused: false};
            return [{CircuitGroupID: 0}];
        };
        const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getPower', 'getSessionInfo']});
        assert.deepEqual(await src.fetch('getPower'), [{CircuitGroupID: 0}], c.label);
        assert.equal(src.current, 'frm', c.label);
        assert.ok(hosts.includes(`${FRM_HOST}/getPower`), c.label);
        assert.ok(!hosts.includes(`${MOD_HOST}/getPower`), `${c.label}: must not read data from rejected mod`);
    }
});

test('no mod: FRM works as today, including WebSocket push accept()', async () => {
    const fetchFn = async (endpoint, {host}) => {
        if (host === MOD_HOST) throw offline(endpoint);
        if (endpoint === 'getSessionInfo') return {SessionName: 'FrmWorld', IsPaused: false};
        return [{CircuitGroupID: 1}];
    };
    const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getPower', 'getSessionInfo']});
    await src.choose();
    assert.equal(src.selected, 'frm');
    // Push data accepted when FRM is selected
    const pushed = src.accept('getPower', [{CircuitGroupID: 2}]);
    assert.deepEqual(pushed, [{CircuitGroupID: 2}]);
    assert.equal(src.current, 'frm');

    // Push data refused when mod is active
    const modSrc = new LiveSource({
        frmHost: FRM_HOST,
        requiredEndpoints: ['getPower'],
        fetchFn: async (e, {host}) => (host === MOD_HOST && e === 'getSatiscopeInfo' ? completeModInfo(['getPower']) : [{CircuitGroupID: 9}]),
    });
    await modSrc.choose();
    assert.equal(modSrc.current, 'mod');
    assert.throws(() => modSrc.accept('getPower', [{CircuitGroupID: 1}]), {kind: 'stale'});
});

test('neither mod nor FRM: stays on save and backs off without tight probing', async () => {
    let modProbes = 0;
    const fetchFn = async (endpoint, {host}) => {
        if (host === MOD_HOST && endpoint === 'getSatiscopeInfo') modProbes++;
        throw offline(endpoint);
    };
    const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getPower', 'getSessionInfo']});
    const p = new Poller({
        host: FRM_HOST,
        endpoints: ['getPower', 'getSessionInfo', 'getFactory'],
        backoffStartMs: 20,
        backoffMaxMs: 80,
        fetchFn: src.fetch,
        beforePoll: () => src.choose(),
    });
    p.on('offline', () => src.onOffline());
    const d1 = await p.pollOnce();
    const d2 = await p.pollOnce();
    assert.equal(src.current, 'save');
    assert.equal(d1, 20);
    assert.equal(d2, 40);
    assert.equal(modProbes, 2, 'at most one mod probe per backoff cycle');
});

test('mod disappears mid-session: no snapshot mixes data from two sources and kept answers are dropped', async () => {
    let modUp = true;
    let modFailAfterFirst = false;
    const fetchFn = async (endpoint, {host}) => {
        if (host === MOD_HOST) {
            if (!modUp) throw offline(endpoint);
            if (endpoint === 'getSatiscopeInfo') return completeModInfo(['getSessionInfo', 'getFactory', 'getPower']);
            if (modFailAfterFirst && endpoint !== 'getSessionInfo') throw offline(endpoint);
            if (endpoint === 'getSessionInfo') return {SessionName: 'W', IsPaused: false};
            return [{ID: `mod-${endpoint}`, source: 'mod'}];
        }
        if (endpoint === 'getSessionInfo') return {SessionName: 'W', IsPaused: false};
        return [{ID: `frm-${endpoint}`, source: 'frm'}];
    };

    const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getSessionInfo', 'getFactory', 'getPower']});
    const p = new Poller({
        host: FRM_HOST,
        endpoints: ['getSessionInfo', 'getFactory', 'getPower'],
        fetchFn: src.fetch,
        beforePoll: () => src.choose(),
    });
    src.on('switch', () => p.resetSource());
    p.on('offline', () => src.onOffline());

    const snaps = [];
    p.on('snapshot', (s) => snaps.push(s));

    // Poll 1: clean mod snapshot (populates KEEP for getFactory)
    await p.pollOnce();
    assert.equal(src.current, 'mod');
    assert.equal(snaps.length, 1);
    assert.equal(snaps[0].data.getFactory[0].source, 'mod');

    // Poll 2: mod dies mid-cycle after getSessionInfo -> must emit offline, NOT a partial/mixed snapshot
    modFailAfterFirst = true;
    await p.pollOnce();
    assert.equal(src.current, 'save');
    assert.equal(snaps.length, 1, 'half-mod cycle was dropped');
    assert.deepEqual(p.kept, {}, 'KEEP cache cleared');

    // Poll 3: mod still down -> switches to FRM cleanly, never mixes mod getFactory from KEEP
    modUp = false;
    await p.pollOnce();
    assert.equal(src.current, 'frm');
    assert.equal(snaps.length, 2);
    assert.equal(snaps[1].data.getFactory[0].source, 'frm');
    assert.equal(snaps[1].data.getPower[0].source, 'frm');
    assert.deepEqual(p.history, [snaps[1]], 'mod history cleared on the switch');
});

test('late answer from the old source after a switch is ignored', async () => {
    let resolveSlow;
    let markStarted;
    const started = new Promise((r) => (markStarted = r));
    const slowMod = new Promise((r) => (resolveSlow = r));
    let modReady = true;
    const fetchFn = async (endpoint, {host}) => {
        if (host === MOD_HOST) {
            if (!modReady) throw offline(endpoint);
            if (endpoint === 'getSatiscopeInfo') return completeModInfo(['getPower']);
            markStarted();
            return slowMod;
        }
        return [{CircuitGroupID: 7, from: 'frm'}];
    };

    const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getPower']});
    await src.choose();
    assert.equal(src.current, 'mod');

    // Start a slow mod request and wait until it is actually in flight
    const inFlight = src.fetch('getPower');
    await started;
    // Before it resolves, source goes offline and switches to FRM
    modReady = false;
    src.onOffline();
    const frmData = await src.fetch('getPower');
    assert.equal(src.current, 'frm');
    assert.equal(frmData[0].from, 'frm');

    // Now the old mod response arrives late: must be rejected as stale, not overwrite active source
    resolveSlow([{CircuitGroupID: 1, from: 'mod-late'}]);
    await assert.rejects(inFlight, {kind: 'stale'});
    assert.equal(src.current, 'frm');
});

test('one mod endpoint fails: health/quarantine tracks it and it is never taken from FRM', async () => {
    let frmCalls = 0;
    const fetchFn = async (endpoint, {host}) => {
        if (host === FRM_HOST) {
            frmCalls++;
            return [{from: 'frm'}];
        }
        if (endpoint === 'getSatiscopeInfo') return completeModInfo(['getPower', 'getTrains']);
        if (endpoint === 'getTrains') throw httpErr(endpoint, 500);
        return [{CircuitGroupID: 0}];
    };

    const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getPower', 'getTrains']});
    assert.deepEqual(await src.fetch('getPower'), [{CircuitGroupID: 0}]);
    await assert.rejects(src.fetch('getTrains'), {kind: 'http'});
    assert.equal(src.current, 'mod');
    assert.equal(frmCalls, 0, 'FRM must not fill a failing mod endpoint');
    assert.deepEqual(src.info().map((i) => [i.endpoint, i.kind]), [['getTrains', 'http']]);

    src.quarantine('getTrains', 'bad data');
    await assert.rejects(src.fetch('getTrains'), {kind: 'quarantined'});
    assert.equal(frmCalls, 0);
});

test('world change causes live source to be chosen again', async () => {
    let modReady = false;
    let world = 'WorldA';
    let probes = 0;
    const fetchFn = async (endpoint, {host}) => {
        if (host === MOD_HOST) {
            if (endpoint === 'getSatiscopeInfo') {
                probes++;
                if (!modReady) throw offline(endpoint);
                return completeModInfo(['getSessionInfo', 'getPower']);
            }
            if (endpoint === 'getSessionInfo') return {SessionName: world, IsPaused: false};
            return [{CircuitGroupID: 1, via: 'mod'}];
        }
        if (endpoint === 'getSessionInfo') return {SessionName: world, IsPaused: false};
        return [{CircuitGroupID: 1, via: 'frm'}];
    };

    const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getSessionInfo', 'getPower']});
    const p = new Poller({
        host: FRM_HOST,
        endpoints: ['getSessionInfo', 'getPower'],
        fetchFn: src.fetch,
        beforePoll: () => src.choose(),
    });
    src.on('switch', () => p.resetSource());

    // World A starts on FRM (mod not ready)
    await p.pollOnce();
    assert.equal(src.current, 'frm');
    assert.equal(probes, 1);

    // Same world next poll: does not re-probe mod
    await p.pollOnce();
    assert.equal(probes, 1);

    // World changes to WorldB, and mod is now ready
    world = 'WorldB';
    modReady = true;
    src.onWorldChange();
    await p.pollOnce();
    assert.equal(probes, 2);
    assert.equal(src.current, 'mod');
    assert.equal(p.latest.data.getPower[0].via, 'mod');
    assert.equal(p.history.length, 1, 'old FRM history dropped on switch');
});

test('--demo is unchanged, probes no real mod port, and /api/status reports source', async (t) => {
    let probed8093 = false;
    const origFetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', async (url, opts) => {
        if (String(url).includes('8093')) probed8093 = true;
        return origFetch(url, opts);
    });
    const core = await startCore({host: 'http://127.0.0.1:1', intervalS: 60, port: 0, demo: true, alerts: {}});
    t.after(() => core.stop());
    if (!core.poller.latest) await new Promise((r) => core.poller.once('snapshot', r));
    assert.equal(probed8093, false, '--demo must never probe 127.0.0.1:8093');
    const st = core.server.status();
    assert.equal(st.mode, 'demo');
    assert.equal(st.source, 'frm');
});

test('startCore exposes active source in /api/status (mod -> save -> frm)', async (t) => {
    let modUp = true;
    let frmUp = false;
    const allEps = [...FAST_ENDPOINTS, 'getBelts', 'getPipes', 'getTrainRails', 'getHypertube', 'getCables', 'getPowerPoles', 'getResourceNode', 'getHyperEntrance', 'getPowerSlug', 'getArtifacts', 'getDropPod'];
    const fetchFn = async (endpoint, {host}) => {
        if (host === MOD_HOST) {
            if (!modUp) throw offline(endpoint);
            if (endpoint === 'getSatiscopeInfo') return completeModInfo(allEps);
            if (endpoint === 'getSessionInfo') return {SessionName: 'Alpha', IsPaused: false};
            return [];
        }
        if (!frmUp) throw offline(endpoint);
        if (endpoint === 'getSessionInfo') return {SessionName: 'Alpha', IsPaused: false};
        return [];
    };

    const core = await startCore({
        host: FRM_HOST,
        intervalS: 60,
        port: 0,
        demo: true,
        enableMod: true,
        fetchFn,
        alerts: {},
    });
    t.after(() => core.stop());
    if (!core.poller.latest) await new Promise((r) => core.poller.once('snapshot', r));
    assert.equal(core.server.status().source, 'mod');

    // Mod goes away, FRM not running -> save
    modUp = false;
    await core.poller.pollOnce();
    assert.equal(core.server.status().source, 'save');

    // FRM comes up -> frm
    frmUp = true;
    await core.poller.pollOnce();
    assert.equal(core.server.status().source, 'frm');
});

test('the mod is found when the game starts long after the companion', async (t) => {
    let modUp = false;
    const fetchFn = async (endpoint, {host}) => {
        if (host !== MOD_HOST || !modUp) throw offline(endpoint);
        if (endpoint === 'getSatiscopeInfo') return completeModInfo();
        return endpoint === 'getSessionInfo' ? {SessionName: 'Alpha', IsPaused: false} : [];
    };
    const core = await startCore({host: FRM_HOST, intervalS: 60, port: 0, demo: true, enableMod: true, fetchFn, alerts: {}});
    t.after(() => core.stop());
    if (core.poller.online !== false) await new Promise((r) => core.poller.once('retry', r));
    for (let i = 0; i < 3; i++) await core.poller.pollOnce();
    assert.equal(core.server.status().source, 'save');
    modUp = true;
    await core.poller.pollOnce();
    assert.equal(core.server.status().source, 'mod');
});

test('FRM pushes still count between a world change and the next choice', async () => {
    const fetchFn = async (endpoint, {host}) => {
        if (host === MOD_HOST) throw offline(endpoint);
        return [{a: 1}];
    };
    const src = new LiveSource({frmHost: FRM_HOST, fetchFn});
    await src.fetch('getPower');
    src.onWorldChange();
    assert.deepEqual(src.accept('getPower', [{a: 2}]), [{a: 2}]);
});

test('the same source coming back is not a switch, another one is', async () => {
    let frmUp = true;
    let modUp = false;
    const fetchFn = async (endpoint, {host}) => {
        if (host === MOD_HOST) {
            if (!modUp) throw offline(endpoint);
            return endpoint === 'getSatiscopeInfo' ? completeModInfo(['getPower']) : [{via: 'mod'}];
        }
        if (!frmUp) throw offline(endpoint);
        return [{via: 'frm'}];
    };
    const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getPower']});
    const switches = [];
    src.on('switch', ({from, to}) => switches.push(`${from}>${to}`));
    await src.fetch('getPower');
    frmUp = false;
    src.onOffline();
    await assert.rejects(src.fetch('getPower'));
    src.chooseAgain();
    frmUp = true;
    await src.fetch('getPower');
    assert.deepEqual(switches, [], 'history and map layers of the same source are kept');
    src.onOffline();
    modUp = true;
    assert.equal((await src.fetch('getPower'))[0].via, 'mod');
    assert.deepEqual(switches, ['frm>mod']);
});

test('getSatiscopeInfo with extra endpoints such as getChanges is still accepted', async () => {
    const fetchFn = async (endpoint, {host}) => {
        if (host === MOD_HOST && endpoint === 'getSatiscopeInfo') {
            return completeModInfo(['getPower', 'getSessionInfo', 'getChanges']);
        }
        return endpoint === 'getSessionInfo' ? {SessionName: 'Alpha', IsPaused: false} : [{CircuitGroupID: 0}];
    };
    const src = new LiveSource({frmHost: FRM_HOST, fetchFn, requiredEndpoints: ['getPower', 'getSessionInfo']});
    await src.choose();
    assert.equal(src.selected, 'mod');
});
