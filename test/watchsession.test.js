import {test} from 'node:test';
import assert from 'node:assert/strict';
import {companionState, loadedWorld, WindowRule} from '../src/watchsession.js';

const run = async (reply, ownChild = false) => {
    let asked = 0;
    const state = (port) => companionState(port, {fetchFn: reply});
    const r = await loadedWorld({port: 1, ownChild, state, askFrm: async () => (asked++, 'FromFrm')});
    return {...r, asked};
};
const refused = async () => { throw Object.assign(new TypeError('fetch failed'), {cause: {code: 'ECONNREFUSED'}}); };
const answers = (body) => async () => ({ok: true, json: async () => body});

test('watcher: a running companion is asked instead of FRM', async () => {
    assert.deepEqual(await run(answers({online: true, health: {world: 'W'}})), {session: 'W', companion: true, asked: 0});
    assert.deepEqual(await run(answers({online: true, health: {world: 'Shown'}, world: {followed: 'Played'}})), {session: 'Played', companion: true, asked: 0});
    assert.equal((await run(answers({online: false, frmOnline: true, world: {followed: 'Played'}}))).session, 'Played', 'another world is shown');
    assert.deepEqual(await run(answers({online: false, health: {world: 'W'}})), {session: null, companion: true, asked: 0});
});

test('watcher: FRM is asked only when nothing listens on the port and no companion of its own is starting', async () => {
    assert.deepEqual(await run(refused), {session: 'FromFrm', companion: false, asked: 1});
    assert.equal((await run(refused, true)).asked, 0);
    assert.equal((await run(async () => { throw new DOMException('slow', 'TimeoutError'); })).asked, 0);
    assert.equal((await run(async () => ({ok: false}))).asked, 0);
});

test('watcher: no new window in a world where you closed your own, until another world or game start', () => {
    const rule = new WindowRule();
    assert.equal(rule.opens('A'), true);
    rule.seen('A');
    assert.equal(rule.opens('A'), false);
    assert.equal(rule.opens('B'), true);
    rule.reset();
    assert.equal(rule.opens('A'), true);
});
