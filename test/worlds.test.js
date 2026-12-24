import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parseSaveHeader} from '../src/saveheader.js';
import {chooseOwner, detectPlaying, FRESH_SAVE_MS, WorldStore} from '../src/worlds.js';
import {HistoryStore} from '../src/history.js';
import {loadWorldState, saveLastState} from '../src/laststate.js';
import {CompanionServer} from '../src/server.js';
import {staticLayers} from '../src/geometry.js';

const dir = () => mkdtempSync(path.join(tmpdir(), 'sc-worlds-'));
const int = (n) => {
    const b = Buffer.alloc(4);
    b.writeInt32LE(n);
    return b;
};
const str = (s) => Buffer.concat([int(s.length + 1), Buffer.from(`${s}\0`, 'latin1')]);
const header = (session) => Buffer.concat([int(14), int(52), int(1), str('save'), str('Persistent_Level'), str(''),
    str(session), int(6300), Buffer.alloc(8), Buffer.alloc(1), int(40), str(''), int(1), str('abc')]);

test('the save header names the world, its play time and whether it is modded', () => {
    assert.deepEqual(parseSaveHeader(header('Fresh start')),
        {sessionName: 'Fresh start', saveName: 'save', saveId: 'abc', playSeconds: 6300, modded: true, mods: []});
    assert.equal(parseSaveHeader(Buffer.from('not a save')), null);
});

test('the played world comes from live data, else from a save written since the game started', () => {
    const now = 10_000_000;
    const worlds = [{name: 'B', time: now - 60000}, {name: 'A', time: now - 9_000_000}];
    assert.deepEqual(detectPlaying({online: true, liveName: 'A', running: true, worlds, now}), {playing: 'A', source: 'live'});
    assert.deepEqual(detectPlaying({online: false, running: false, worlds, now}), {playing: null, source: null});
    assert.deepEqual(detectPlaying({online: false, running: true, since: now - 120000, worlds, now}), {playing: 'B', source: 'save'});
    assert.deepEqual(detectPlaying({online: false, running: true, since: now - 1000, worlds, now}), {playing: null, source: 'wait'});
    assert.deepEqual(detectPlaying({online: false, running: true, since: null, worlds, now: now + FRESH_SAVE_MS}), {playing: null, source: 'wait'});
});

test('the owner of the older data is chosen once, and survives an unreadable file', () => {
    assert.equal(chooseOwner({lastWorld: 'Seen', worlds: [{name: 'Long', playSeconds: 9}]}), 'Seen');
    assert.equal(chooseOwner({worlds: [{name: 'Short', playSeconds: 1}, {name: 'Long', playSeconds: 9}]}), 'Long');
    const file = path.join(dir(), 'worlds.json');
    const a = new WorldStore(file);
    a.ensureOwner('Old');
    a.ensureOwner('New');
    writeFileSync(file, '{broken');
    assert.equal(new WorldStore(file).owner, 'Old'); // from the .bak
    writeFileSync(`${file}.bak`, '{broken');
    const lost = new WorldStore(file);
    assert.equal(lost.ensureOwner('New'), null);
});

test('history from before worlds is copied first, then belongs to the owner world', () => {
    const file = path.join(dir(), 'history.sqlite');
    const {DatabaseSync} = process.getBuiltinModule('node:sqlite');
    const old = new DatabaseSync(file);
    old.exec('CREATE TABLE samples (t INTEGER PRIMARY KEY, powerUsedMW REAL)');
    const now = Date.now();
    old.prepare('INSERT INTO samples VALUES (?, ?)').run(now - 120000, 7);
    old.close();
    const h = new HistoryStore({file});
    h.owner = 'Old';
    const copy = file.replace('.sqlite', '.pre-worlds.sqlite');
    assert.ok(existsSync(copy));
    h.insertRow(now - 60000, {powerUsedMW: 3}, 'New');
    const used = (world) => h.query({from: now - 3600000, to: now, world, stepSeconds: 1, metrics: ['powerUsedMW']}).series.powerUsedMW;
    assert.deepEqual(used('Old'), [7]);
    assert.deepEqual(used('New'), [3]);
    assert.equal(h.deleteWorld('New'), 1);
    assert.deepEqual(used('Old'), [7]);
    h.close();
    const before = new DatabaseSync(copy, {readOnly: true});
    assert.equal(before.prepare('SELECT COUNT(*) AS n FROM samples').get().n, 1);
    before.close();
});

test('each world keeps its own last state, and the file from before is copied once', async () => {
    const file = path.join(dir(), 'last-state.json');
    writeFileSync(file, JSON.stringify({v: 1, time: 1, world: 'Old', live: {n: 1}}));
    await saveLastState({time: 2, world: 'New', live: {n: 2}}, file);
    assert.equal(loadWorldState(file, 'New').live.n, 2);
    assert.ok(existsSync(file.replace('.json', '.pre-worlds.json')));
    await saveLastState({time: 3, world: 'Old', live: {n: 3}}, file);
    assert.equal(loadWorldState(file, 'Old').live.n, 3);
    assert.equal(loadWorldState(file, 'New').live.n, 2);
});

test('a nameless last-state does not hide the world when a per-world state exists', async () => {
    const file = path.join(dir(), 'last-state.json');
    const live = {factories: [], extractors: [], generators: [], storage: [], trains: [], stations: [], players: [], areas: []};
    await saveLastState({time: 10_000, world: 'Main', live, health: {world: 'Main'}}, file);
    await saveLastState({time: 15_000, world: null, live, health: {world: null}}, file);
    const srv = new CompanionServer({
        port: 0,
        cacheFile: file,
        fetchFn: async () => {
            throw new Error('offline');
        },
        loadSave: async () => ({
            file: 'Main.sav',
            time: 9_000,
            header: {sessionName: 'Main'},
            static: staticLayers({}),
        }),
        worlds: {
            store: new WorldStore(null),
            list: async () => [{name: 'Main', time: 9_000, files: [], playSeconds: 100, modded: false}],
        },
    });
    srv.loadCached();
    assert.equal(srv.status().world.shown, null);
    await srv.getStatic();
    assert.equal(srv.status().world.shown, 'Main');
    assert.equal(srv.status().last.world, 'Main');
});

test('without a world column, deleting a world leaves the item history alone', () => {
    const h = new HistoryStore();
    h.db.prepare('INSERT INTO item_samples (item, t, world, made, used) VALUES (?, ?, ?, ?, ?)').run('Wire', 1000, 'Other', 1, 1);
    h.worlds = false;
    h.deleteWorld('New');
    assert.equal(h.db.prepare('SELECT COUNT(*) AS n FROM item_samples').get().n, 1);
    h.close();
});
