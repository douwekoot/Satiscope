import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {readdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createDemoServerApi, DEMO_ADDRESS, DEMO_FINGERPRINT, DEMO_SERVER_WORLD} from '../src/demoserver.js';
import {cleanServerSettings, parseSaveTime, parseState, ServerWatch} from '../src/serverwatch.js';
import {DiskCopies, folderOf, MemoryCopies} from '../src/servercopies.js';
import {memoryServerStore, ServerError} from '../src/dedicated.js';

function setup({players = 2, config = {}, token = 'secret-token-123'} = {}) {
    let t = Date.UTC(2026, 0, 5, 12);
    const clock = () => t;
    const api = createDemoServerApi({now: clock, players, awayMs: 30000});
    const alerts = [];
    const persisted = [];
    const conn = {...DEMO_ADDRESS, fingerprint: DEMO_FINGERPRINT, token};
    const watch = new ServerWatch({
        config: {...DEMO_ADDRESS, fingerprint: DEMO_FINGERPRINT, autoRestart: true, backup: {enabled: false}, ...config},
        tokens: memoryServerStore(conn), apiFor: () => api, probe: async () => DEMO_FINGERPRINT, copies: new MemoryCopies(),
        persist: (b) => persisted.push(JSON.stringify(b)), alert: (l) => alerts.push(...l), now: clock, retryMs: 0,
    });
    const step = async (ms = 10000) => {
        t += ms;
        await watch.tick();
    };
    const names = () => api.calls.map((c) => c[0]);
    return {watch, api, alerts, persisted, step, names};
}

test('polls the server, and the token stays out of what the page and the settings get', async () => {
    const {watch, persisted, step} = setup();
    await step();
    const info = watch.info();
    assert.equal(info.reach, 'ok');
    assert.equal(info.state.players, 2);
    assert.equal(info.options.autosaveSec, 300);
    assert.ok(info.saves.some((s) => s.auto));
    watch.settings({backup: {keep: 3}});
    assert.doesNotMatch(JSON.stringify(info) + persisted.join(''), /secret-token-123/);
});

test('restart needs the auto-restart statement, a confirmation and the player count you saw', async () => {
    const {watch, api, step, names} = setup({config: {autoRestart: false}});
    await step();
    assert.throws(() => watch.restart({when: 'now', players: 2, confirm: true}), /starts again by itself/);
    watch.settings({autoRestart: true});
    assert.throws(() => watch.restart({when: 'now', players: 2}), /confirmed/);
    for (const seen of [1, 3]) await assert.rejects(watch.restart({when: 'now', players: seen, confirm: true}), /players changed/);
    assert.ok(!names().includes('Shutdown') && !names().includes('SaveGame'));
    await watch.restart({when: 'now', players: 2, confirm: true});
    const order = names();
    assert.ok(order.indexOf('SaveGame') < order.lastIndexOf('EnumerateSessions'));
    assert.equal(order.at(-1), 'Shutdown');
    assert.equal(watch.reach(), 'restarting');
    await assert.rejects(watch.save(), /still restarting/);
    await step();
    await step(40000);
    assert.equal(watch.reach(), 'ok');
    assert.ok(api.world.saves.some((s) => s.saveName.startsWith('Satiscope ')));
});

test('no shutdown or load when the save does not show up', async () => {
    const {watch, api, step, names} = setup();
    await step();
    const call = api.call.bind(api);
    api.call = (fn, data) => (fn === 'SaveGame' ? Promise.resolve(null) : call(fn, data));
    await assert.rejects(watch.restart({when: 'now', players: 2, confirm: true}), /does not list the save/);
    const key = watch.info().saves.find((s) => s.name === 'Before coal power').key;
    await assert.rejects(watch.load({key, players: 2, confirm: true}), /does not list the save/);
    assert.ok(!names().includes('Shutdown') && !names().includes('LoadGame'));
});

test('load saves the current world first, and only one action runs at a time', async () => {
    const {watch, step, names} = setup();
    await step();
    const key = watch.info().saves.find((s) => s.name === 'Before coal power').key;
    const first = watch.load({key, players: 2, confirm: true});
    await assert.rejects(watch.save(), /still running/);
    await first;
    assert.ok(names().indexOf('SaveGame') < names().indexOf('LoadGame'));
    assert.equal(watch.reach(), 'loading');
});

test('restart when empty waits for two empty polls and gives up if someone joins during the save', async () => {
    const {watch, api, step, names} = setup();
    await step();
    await watch.restart({when: 'empty', confirm: true});
    await step();
    api.world.players = 0;
    await step();
    assert.ok(!names().includes('Shutdown'));
    const call = api.call.bind(api);
    api.call = async (fn, data) => {
        const r = await call(fn, data);
        if (fn === 'SaveGame') api.world.players = 1;
        return r;
    };
    await step();
    assert.ok(names().includes('SaveGame') && !names().includes('Shutdown'));
    assert.ok(watch.info().waiting);
    api.call = call;
    api.world.players = 0;
    await step();
    await step();
    assert.ok(names().includes('Shutdown'));
    assert.equal(watch.info().waiting, null);
});

test('a rejected token stops every call and drops the planned restart', async () => {
    const {watch, api, step, names} = setup();
    await step();
    await watch.restart({when: 'empty', confirm: true});
    api.world.error = new ServerError('unauthorized', 'no', 401);
    await step();
    const before = names().length;
    await step();
    assert.equal(names().length, before);
    assert.equal(watch.reach(), 'blocked');
    assert.equal(watch.info().waiting, null);
    await assert.rejects(watch.save(), /rejected the token/);
});

test('unreachable and slow are noticed once each', async () => {
    const {watch, api, alerts, step} = setup();
    await step();
    api.world.tickRate = 8.6;
    for (let i = 0; i < 10; i++) await step();
    assert.equal(watch.reach(), 'slow');
    api.world.down = true;
    for (let i = 0; i < 6; i++) await step();
    assert.equal(watch.reach(), 'off');
    assert.deepEqual(alerts.map((a) => a.kind), ['serverSlow', 'serverOff']);
    const h = watch.history('3h');
    assert.equal(h.points.length, 96);
    assert.ok(h.minutes.off >= 1 && h.minutes.slow >= 1);
});

test('upload gets its own name on the server and never asks it to load by itself', async () => {
    const {watch, api, step, names} = setup();
    watch.d.localWorlds = async () => [{name: 'Old', time: 1, file: 'x/Before coal power.sav'}];
    await step();
    const r = await watch.upload({world: 'Old'});
    assert.equal(r.name, 'Before coal power (2)');
    assert.ok(!names().includes('LoadGame'));
    await assert.rejects(watch.upload({world: 'Old', load: true}), /confirmed/);
    assert.ok(api.world.saves.some((s) => s.saveName === r.name));
});

test('backups on disk rotate only their own files, one folder per session', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'sc-copies-'));
    try {
        assert.notEqual(folderOf('a/b'), folderOf('a:b'));
        const copies = new DiskCopies(dir);
        const add = (time) => copies.add({session: 'CON.x', name: 'auto', time}, async (f) => writeFileSync(f, 'x'));
        for (const t of [1000000000000, 1100000000000, 1200000000000]) assert.equal(await add(t), true);
        assert.equal(await add(1200000000000), false);
        const folder = path.join(dir, folderOf('CON.x'));
        writeFileSync(path.join(folder, 'mine.sav'), 'keep');
        await copies.rotate('CON.x', 1);
        assert.equal((await readdir(folder)).length, 2);
        assert.equal(readFileSync(path.join(folder, 'mine.sav'), 'utf8'), 'keep');
        assert.equal(await copies.fileOf('../../etc'), null);
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
});

test('settings and answers are read strictly or leniently where the sources differ', () => {
    assert.throws(() => cleanServerSettings({backup: {intervalMin: 1}}), /15 to 1440/);
    assert.deepEqual(cleanServerSettings({host: 'x', fingerprint: 'y', autoRestart: true}), {autoRestart: true});
    assert.equal(parseState({ServerGameState: {ActiveSessionName: DEMO_SERVER_WORLD, NumConnectedPlayers: 3}}).players, 3);
    assert.equal(parseSaveTime('2024.09.28-04.00.32'), Date.UTC(2024, 8, 28, 4, 0, 32));
});

test('probes FRM on the server host and refreshes on demand', async () => {
    let frm = false;
    let opened = 0;
    const {watch, step} = setup();
    watch.d.probeFrm = async () => frm;
    watch.d.installFrm = async () => ({opened: ++opened > 0});
    await step();
    assert.equal(watch.info().frm, false);
    assert.equal(watch.info().canInstallFrm, true);
    frm = true;
    await step(10000);
    assert.equal(watch.info().frm, false); // cached until LISTS_MS or refresh
    const info = await watch.refresh();
    assert.equal(info.frm, true);
    assert.deepEqual(await watch.installFrm(), {opened: true});
    assert.equal(opened, 1);
});

test('back and full alerts, uptime, and the admin actions', async () => {
    const {watch, api, alerts, step, names} = setup({players: 4, config: {alerts: {full: true}}});
    await step();
    api.world.down = true;
    for (let i = 0; i < 6; i++) await step();
    api.world.down = false;
    await step();
    assert.deepEqual(alerts.map((a) => a.kind), ['serverFull', 'serverOff', 'serverBack', 'serverFull']);
    const info = watch.info();
    assert.ok(info.uptime.day.outages >= 1 && info.uptime.day.percent < 100);
    assert.equal(info.players.limit, 4);
    await watch.rename({name: 'Base'});
    assert.throws(() => watch.rename({name: ''}), /1 to 64/);
    assert.ok(names().includes('RenameServer'));
    await assert.rejects(watch.applyAdvanced({settings: {'FG.GameRules.NoPower': true}, confirm: true}), /achievements/);
    await watch.applyAdvanced({settings: {'FG.GameRules.NoPower': true}, enable: true, confirm: true});
    assert.equal(api.world.advanced.settings['FG.GameRules.NoPower'], 'True');
    assert.throws(() => watch.applyAdvanced({settings: {'bad key': 1}, confirm: true}), /Unknown setting/);
});

test('delete save needs confirm, keeps a copy and refuses the newest save of the loaded world', async () => {
    const {watch, api, step} = setup();
    await step();
    const old = watch.sessions.find((s) => s.name === 'Before coal power');
    const key = `s:${old.session}|${old.name}`;
    assert.throws(() => watch.deleteSave({key}), /confirmed/);
    const newest = watch.newest();
    await assert.rejects(watch.deleteSave({key: `s:${newest.session}|${newest.name}`, confirm: true}), /newest save/);
    await watch.deleteSave({key, confirm: true});
    assert.ok(!api.world.saves.some((s) => s.saveName === old.name));
    assert.ok((await watch.d.copies.list()).some((c) => c.name === old.name));
});

test('deleting an old save keeps its copy, however many newer copies there are', async () => {
    const {watch, api, step} = setup({config: {backup: {enabled: false, keep: 1}}});
    await step();
    const old = watch.sessions.find((s) => s.name === 'Before coal power');
    await watch.d.copies.add({session: old.session, name: 'newer', time: old.time + 86400000});
    await watch.deleteSave({key: `s:${old.session}|${old.name}`, confirm: true});
    assert.ok(!api.world.saves.some((s) => s.saveName === old.name));
    assert.deepEqual((await watch.d.copies.list()).map((c) => c.name), ['newer', old.name]);
});

test('a save whose copy is gone stays on the server', async () => {
    const {watch, api, step} = setup();
    await step();
    const old = watch.sessions.find((s) => s.name === 'Before coal power');
    watch.d.copies.list = async () => [];
    await assert.rejects(watch.deleteSave({key: `s:${old.session}|${old.name}`, confirm: true}), /nothing was deleted/);
    assert.ok(api.world.saves.some((s) => s.saveName === old.name));
});

test('marked copies on disk are not rotated and do not count', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'sc-keep-'));
    const c = new DiskCopies(root);
    const base = Date.UTC(2026, 0, 1);
    const save = (name, day) => ({session: 'S', name, time: base + day * 86400000});
    const put = (s) => c.add(s, async (f) => writeFileSync(f, 'x'));
    await put(save('old', 0));
    await c.mark(save('old', 0));
    for (let i = 1; i <= 4; i++) await put(save(`n${i}`, i));
    await c.rotate('S', 2);
    assert.deepEqual((await c.list()).map((x) => x.name), ['n4', 'n3', 'old']);
    rmSync(root, {recursive: true, force: true});
});

test('a save the server has overwritten since you saw it is not deleted', async () => {
    const {watch, api, step, names} = setup();
    await step();
    const old = watch.sessions.find((s) => s.name.endsWith('_autosave_0'));
    await watch.d.copies.add(old); // the older content of that slot is on the PC already
    await api.call('SaveGame', {saveName: old.name});
    await api.call('SaveGame', {saveName: 'newer'});
    const key = `s:${old.session}|${old.name}`;
    await assert.rejects(watch.deleteSave({key, time: old.time, confirm: true}), /overwritten/);
    await assert.rejects(watch.deleteSave({key, time: old.time, confirm: true}), /overwritten/, 'nor after the list was read again');
    assert.ok(!names().includes('DeleteSaveFile'));
});

test('a server that comes back without a world is not restarting for ever, and a load gets it going', async () => {
    const {watch, api, step, names} = setup({players: 0});
    await step();
    await watch.restart({when: 'now', players: 0, confirm: true});
    api.world.running = false;
    api.world.session = '';
    await step(60000);
    assert.equal(watch.reach(), 'restarting');
    for (let i = 0; i < 6; i++) await step(60000);
    assert.equal(watch.reach(), 'ok');
    assert.match(watch.info().notice, /no world is loaded/);
    const saves = names().filter((n) => n === 'SaveGame').length;
    await watch.load({key: watch.info().saves[0].key, players: 0, confirm: true});
    assert.equal(names().filter((n) => n === 'SaveGame').length, saves, 'there is no world to save first');
    assert.equal(watch.info().notice, null);
    await step(1000);
    api.world.running = true;
    await step(40000);
    assert.equal(watch.reach(), 'ok');
    assert.equal(watch.info().notice, null);
});

test('back is only said when the server is back', async () => {
    const {watch, api, alerts, step} = setup({config: {start: {kind: 'docker', user: 'u', name: 'n'}}});
    watch.d.runStart = async () => {};
    await step();
    api.world.down = true;
    for (let i = 0; i < 4; i++) await step();
    await watch.startServer({confirm: true});
    await step();
    assert.equal(watch.reach(), 'starting');
    assert.deepEqual(alerts.map((a) => a.kind), ['serverOff']);
    api.world.down = false;
    await step();
    assert.deepEqual(alerts.map((a) => a.kind), ['serverOff', 'serverBack']);
    api.world.down = true;
    for (let i = 0; i < 4; i++) await step();
    api.world.error = new ServerError('cert_changed', 'no');
    await step();
    assert.equal(watch.reach(), 'blocked');
    assert.deepEqual(alerts.map((a) => a.kind), ['serverOff', 'serverBack', 'serverOff']);
});
