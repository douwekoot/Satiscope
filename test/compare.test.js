import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareAnswers, formatReport, runCompare} from '../src/compare.js';
import {startCore} from '../src/core.js';
import {MOD_HOST, REQUIRED_ENDPOINTS} from '../src/livesource.js';
import {loadFixtures} from './fixtures/load.js';

const copy = (v) => structuredClone(v);
const differs = (r) => r.onlyMod.length + r.onlyFrm.length + r.fields.length;

test('the recorded answers compared with themselves do not differ', () => {
    for (const [endpoint, answer] of Object.entries(loadFixtures())) {
        const r = compareAnswers(endpoint, copy(answer), answer, answer);
        assert.equal(differs(r), 0, `${endpoint}: ${JSON.stringify(r.fields.slice(0, 2))}`);
    }
});

test('a value that moved between the two FRM answers does not differ; one outside them does', () => {
    const row = (Productivity, extra = {}) => [{
        ID: 'a', Name: 'Smelter', location: {x: 1, y: 2, z: 3}, IsProducing: true, Productivity, ...extra,
    }];
    assert.equal(differs(compareAnswers('getFactory', row(50), row(40), row(60))), 0);
    assert.equal(differs(compareAnswers('getFactory', row(61), row(40), row(60))), 0, 'within 1 percent');
    const r = compareAnswers('getFactory', row(80, {IsProducing: false}), row(40), row(60));
    assert.deepEqual(r.fields.map((f) => f.path), ['IsProducing', 'Productivity']);
    assert.deepEqual(r.fields[1].values, [{row: 'a', at: 'Productivity', mod: 80, frm: 60}]);
});

test('ids of circuits are exact, list items match by name in any order, and missing fields are listed', () => {
    const machine = (production, CircuitID) => [{ID: 'a', production, PowerInfo: {CircuitID}}];
    const both = [{Name: 'Iron Plate', MaxProd: 20}, {Name: 'Screw', MaxProd: 40}];
    assert.equal(differs(compareAnswers('getFactory', machine(JSON.stringify([...both].reverse()), 3), machine(both, 3), machine(both, 3))), 0);
    const r = compareAnswers('getFactory', machine([both[0]], 4), machine(both, 3), machine(both, 3));
    assert.deepEqual(r.fields.map((f) => f.path), ['PowerInfo.CircuitID', 'production[].MaxProd', 'production[].Name']);
    assert.equal(r.fields[1].values[0].mod, null);
    assert.equal(r.fields[1].values[0].at, 'production[Screw].MaxProd');
});

test('rows only one side has are listed, rows that came or went between the FRM answers are not', () => {
    const rows = (...ids) => ids.map((ID) => ({ID}));
    const r = compareAnswers('getStorageInv', rows('a', 'm'), rows('a', 'f', 'gone'), rows('a', 'f', 'new'));
    assert.deepEqual([r.rows, r.onlyMod, r.onlyFrm], [1, ['m'], ['f']]);
});

test('belts are compared by their two ends, whichever points lie between', () => {
    const at = (x) => ({x, y: 0, z: 0});
    const frm = [{ID: 'b', location0: at(0), location1: at(1000)}];
    const same = [{ID: 'b', SplineData: [at(1000), at(400), at(20)]}];
    assert.equal(differs(compareAnswers('getBelts', same, frm, frm)), 0);
    const moved = [{ID: 'b', location0: at(0), location1: at(5000)}];
    assert.deepEqual(compareAnswers('getBelts', moved, frm, frm).fields.map((f) => f.path), ['ends']);
});

const fake = (answers, listed) => async (endpoint) => {
    if (endpoint === 'getSatiscopeInfo') return [{mod: '0.2.0', schema: 1, endpoints: listed}];
    if (!(endpoint in answers)) throw new Error(`${endpoint}: HTTP 404`);
    return copy(answers[endpoint]);
};

test('a run lists what is not in the mod and what did not answer', async () => {
    const session = [{SessionName: 'A', IsPaused: true}];
    const report = await runCompare({
        mod: fake({getSessionInfo: session, getPower: [], getTrains: []}, ['getSessionInfo', 'getPower', 'getTrains']),
        frm: fake({getSessionInfo: session, getPower: [{CircuitGroupID: 1}]}),
        endpoints: ['getSessionInfo', 'getPower', 'getTrains', 'getDrone'],
    });
    assert.deepEqual(report.notInMod, ['getDrone']);
    assert.deepEqual(Object.keys(report.errors), ['getTrains']);
    assert.match(report.errors.getTrains, /^FRM: /);
    assert.deepEqual(report.endpoints.getPower.onlyFrm, ['1']);
    assert.match(formatReport(report).join('\n'), /getPower: 0 in both, 1 differences/);
    await assert.rejects(runCompare({
        mod: fake({getSessionInfo: [{SessionName: 'B'}]}, []),
        frm: fake({getSessionInfo: session}),
        endpoints: [],
    }), /different worlds/);
});

test('the companion reads FRM one request at a time while it compares', async (t) => {
    let inFrm = 0;
    let most = 0;
    const fetchFn = async (endpoint, {host}) => {
        if (host !== MOD_HOST) {
            most = Math.max(most, ++inFrm);
            await new Promise((r) => setImmediate(r));
            inFrm--;
        }
        if (endpoint === 'getSatiscopeInfo') return {mod: '0.2.0', schema: 1, endpoints: REQUIRED_ENDPOINTS};
        return endpoint === 'getSessionInfo' ? {SessionName: 'A', IsPaused: false} : [];
    };
    const core = await startCore({host: 'http://127.0.0.1:8080', intervalS: 60, port: 0, demo: true, enableMod: true, fetchFn, alerts: {}});
    t.after(() => core.stop());
    const report = await core.compare();
    assert.equal(Object.keys(report.endpoints).length, REQUIRED_ENDPOINTS.length);
    assert.equal(most, 1);
});
