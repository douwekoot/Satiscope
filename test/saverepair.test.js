import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Parser} from '@etothepii/satisfactory-file-parser';
import {bodyDiff, inspectSave, movePlayerToHub, playersOf, removePlayer} from '../src/saverepair.js';
import {RepairRefused, SaveRepair} from '../src/repairservice.js';
import {entity, ghostParts, madeUpSave, ref} from './helpers/madeupsave.js';

const read = async (file) => Parser.ParseSave('World', new Uint8Array(await readFile(file)).buffer, {throwErrors: true});

test('lists players and the HUB in metres', async () => {
    const {file} = await madeUpSave();
    const info = await inspectSave(file);
    assert.deepEqual(info.hub, {x: 1000, y: 2000, z: 30});
    assert.deepEqual(info.players.map((p) => p.id), ['Char_Player_C_1', 'Char_Player_C_2']);
});

test('moves one player into a copy and leaves everything else alone', async () => {
    const {dir, file} = await madeUpSave();
    const original = await readFile(file);
    const r = await movePlayerToHub({srcFile: file, playerId: 'Char_Player_C_1', outDir: dir});
    assert.deepEqual(r.to, {x: 1000, y: 2000, z: 35});
    assert.deepEqual(await readFile(file), original);
    assert.deepEqual(await readFile(r.backup), original);
    assert.ok(!(await readdir(dir)).some((f) => f.endsWith('.tmp')));
    const before = await read(file), after = await read(r.file);
    const [hub, moved, other] = after.levels.Persistent_Level.objects;
    assert.deepEqual(moved.transform.translation, {x: 100000, y: 200000, z: 3500});
    assert.deepEqual(hub, before.levels.Persistent_Level.objects[0]);
    assert.deepEqual(other, before.levels.Persistent_Level.objects[2]);
});

test('an unknown player writes nothing', async () => {
    const {dir, file} = await madeUpSave();
    await assert.rejects(movePlayerToHub({srcFile: file, playerId: 'nobody', outDir: dir}), /no player/);
    assert.deepEqual(await readdir(dir), ['World.sav']);
});

test('body differences are counted with their span', () => {
    assert.deepEqual(bodyDiff(Buffer.from([1, 2, 3, 4]), Buffer.from([1, 9, 3, 9])), {count: 2, span: 3});
    assert.equal(bodyDiff(Buffer.from([1]), Buffer.from([1, 2])).count, Infinity);
});

test('the service lists saves, reads one in a worker and refuses names outside the list', async () => {
    const {dir, file} = await madeUpSave();
    const backups = {root: await mkdtemp(path.join(tmpdir(), 'repair-backups-')), problem: () => null};
    const service = new SaveRepair({saveDir: dir, backups});
    assert.deepEqual((await service.list()).saves.map((s) => s.id), ['World.sav']);
    const both = await Promise.all([service.inspect('World.sav'), service.inspect('World.sav')]);
    assert.deepEqual(both.map((i) => i.players.length), [2, 2]);
    await assert.rejects(service.inspect('../World.sav'), RepairRefused);
    const r = await service.move('World.sav', 'Char_Player_C_1');
    assert.equal(r.name, 'World (repaired)');
    assert.equal((await readdir(path.join(backups.root, 'before-repair'))).length, 1);
    assert.ok((await readFile(file)).length);
});

test('removes a player with their inventory and player state, and nothing else', async () => {
    const {dir, file} = await madeUpSave(ghostParts());
    const original = await readFile(file);
    const r = await removePlayer({srcFile: file, playerId: 'Char_Player_C_1', outDir: dir});
    assert.equal(r.removed, 3);
    assert.deepEqual(await readFile(file), original);
    assert.deepEqual(await readFile(r.backup), original);
    const names = (await read(r.file)).levels.Persistent_Level.objects.map((o) => o.instanceName.split('.').pop());
    assert.deepEqual(names, ['Hub', 'Char_Player_C_2']);
});

test('refuses a removal when something that stays points to the player', async () => {
    const driver = entity('/Game/FactoryGame/Buildable/Factory/Seat/Build_Seat.Build_Seat_C', 'Seat', 0, 0, 0,
        {mDriver: {...ref('Char_Player_C_1'), name: 'mDriver'}});
    const {dir, file} = await madeUpSave([...ghostParts(), driver]);
    await assert.rejects(removePlayer({srcFile: file, playerId: 'Char_Player_C_1', outDir: dir}), /Build_Seat_C still points/);
    assert.deepEqual(await readdir(dir), ['World.sav']);
});

test('the last player cannot be removed', async () => {
    const {dir, file} = await madeUpSave();
    await removePlayer({srcFile: file, playerId: 'Char_Player_C_1', outDir: dir});
    const one = path.join(dir, 'World (repaired).sav');
    await assert.rejects(removePlayer({srcFile: one, playerId: 'Char_Player_C_2', outDir: dir}), /only player/);
});

// Inventories as the parser reads them; no file is written.
test('counts what each player carries', () => {
    const pawn = (name) => ({typePath: '/Game/FactoryGame/Character/Player/Char_Player.Char_Player_C', instanceName: name,
        transform: {translation: {x: 0, y: 0, z: 0}}});
    const inventory = (parent, list) => ({parentEntityName: parent, properties: {mInventoryStacks: {values: list.map(([cls, n]) => ({
        properties: {Item: {value: {itemReference: {pathName: `/Game/x/${cls}.${cls}`}}}, NumItems: {value: n}}
    }))}}});
    const objects = [pawn('a'), pawn('b'), inventory('a', [['Desc_IronPlate_C', 20], ['Desc_Wire_C', 5]]),
        inventory('a', [['Desc_Wire_C', 30]])];
    assert.deepEqual(playersOf({levels: {l: {objects}}}).players.map((p) => p.items),
        [{total: 55, top: [{name: 'Wire', n: 35}, {name: 'Iron Plate', n: 20}]}, {total: 0, top: []}]);
});

test('after another save folder is chosen, repair lists the saves of that one', async () => {
    const {WorldViews} = await import('../src/worldviews.js');
    const {WorldStore} = await import('../src/worlds.js');
    const {dir} = await madeUpSave();
    const old = await mkdtemp(path.join(tmpdir(), 'repair-old-'));
    const repair = new SaveRepair({saveDir: old});
    const server = {saveDir: old, repair, broadcast() {}, status() {}, refreshStatic: async () => {}};
    await new WorldViews(server, {store: new WorldStore()}).folder(dir);
    assert.deepEqual((await repair.list()).saves.map((s) => s.name), ['World']);
});

test('takes equipment and per-player list entries with the player, and names the new save in its header', async () => {
    const [inventory, state] = ghostParts();
    const at = (name) => ({levelName: 'Persistent_Level', pathName: `Persistent_Level:PersistentLevel.${name}`});
    const gun = entity('/Game/FactoryGame/Equipment/BuildGun/BP_BuildGun.BP_BuildGun_C', 'BuildGun', 0, 0, 0);
    gun.parentObject = at('Char_Player_C_1');
    const stats = entity('/Script/FactoryGame.FGStatisticsSubsystem', 'Statistics', 0, 0, 0, {
        mPlayers: {type: 'ObjectArrayProperty', ueType: 'ArrayProperty', name: 'mPlayers', flags: 0,
            propertyTagType: {name: 'ArrayProperty', children: [{name: 'ObjectProperty', children: []}]},
            values: [at('BP_PlayerState_C_1'), at('Seat')]}
    });
    const {dir, file} = await madeUpSave([inventory, state, gun, stats]);
    const r = await removePlayer({srcFile: file, playerId: 'Char_Player_C_1', outDir: dir});
    assert.equal(r.removed, 4);
    const after = await read(r.file);
    assert.equal(after.header.saveName, 'World (repaired)');
    const objects = after.levels.Persistent_Level.objects;
    assert.deepEqual(objects.map((o) => o.instanceName.split('.').pop()), ['Hub', 'Char_Player_C_2', 'Statistics']);
    assert.deepEqual(objects[2].properties.mPlayers.values, [at('Seat')]);
});

// FicsIt-Wiremod writes an empty string in a text as one zero byte; the parser on its own writes none.
test('rewrites a text with a zero-byte empty string as it was', async () => {
    const sign = entity('/Game/FactoryGame/Buildable/Factory/SignDigital/Build_Sign.Build_Sign_C', 'Sign', 0, 0, 0, {
        mName: {type: 'TextProperty', ueType: 'TextProperty', name: 'mName', flags: 0,
            propertyTagType: {name: 'TextProperty', children: []},
            value: {flags: 0, historyType: 0, namespace: '', key: 'k', value: '', emptyTerminated: [0]}}
    });
    const {file} = await madeUpSave([sign]); // the first call of writeSave has patched the parser by now
    await inspectSave(file);
    const value = (await read(file)).levels.Persistent_Level.objects[3].properties.mName.value;
    assert.deepEqual(value.emptyTerminated, [0]);
    await movePlayerToHub({srcFile: file, playerId: 'Char_Player_C_1', outDir: path.dirname(file)}); // byte check passes
});
