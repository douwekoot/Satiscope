import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Parser, SaveComponent, SaveEntity} from '@etothepii/satisfactory-file-parser';
import {bodyDiff, inspectSave, movePlayerToHub, playersOf, removePlayer, writeSave} from '../src/saverepair.js';
import {RepairRefused, SaveRepair} from '../src/repairservice.js';

// A made-up save, written by the parser itself. It proves the repair logic, not that the parser matches the game.
function entity(typePath, name, x, y, z, properties = {}) {
    const o = new SaveEntity(typePath, 'Persistent_Level', `Persistent_Level:PersistentLevel.${name}`);
    Object.assign(o, {flags: 0, saveCustomVersion: 46, shouldMigrateObjectRefsToPersistent: false, needTransform: true,
        properties, specialProperties: {type: 'EmptySpecialProperties'}, trailingData: []});
    o.transform.translation = {x, y, z};
    return o;
}

const ref = (name) => ({type: 'ObjectProperty', ueType: 'ObjectProperty', name: 'mOwnedPawn', flags: 0,
    propertyTagType: {name: 'ObjectProperty', children: []},
    value: {levelName: 'Persistent_Level', pathName: `Persistent_Level:PersistentLevel.${name}`}});

// Player 1 as the game is expected to hold one: an inventory component and a player state that points to the character.
function ghostParts() {
    const pawn = 'Persistent_Level:PersistentLevel.Char_Player_C_1';
    const inventory = new SaveComponent('/Script/FactoryGame.FGInventoryComponent', 'Persistent_Level', `${pawn}.inventory`, pawn);
    Object.assign(inventory, {flags: 0, saveCustomVersion: 46, shouldMigrateObjectRefsToPersistent: false,
        properties: {}, specialProperties: {type: 'EmptySpecialProperties'}, trailingData: []});
    const state = entity('/Game/FactoryGame/Character/Player/BP_PlayerState.BP_PlayerState_C', 'BP_PlayerState_C_1', 0, 0, 0,
        {mOwnedPawn: ref('Char_Player_C_1')});
    state.specialProperties = {type: 'PlayerSpecialProperties', flag: 25};
    return [inventory, state];
}

async function madeUpSave(extra = []) {
    const save = {
        name: 'World',
        header: {
            saveHeaderType: 13, saveVersion: 46, buildVersion: 372858, saveName: 'World', mapName: 'Persistent_Level',
            mapOptions: '', sessionName: 'World', playDurationSeconds: 1, saveDateTime: '1700000000000',
            sessionVisibility: 0, fEditorObjectVersion: 40, rawModMetadataString: '', isModdedSave: 0,
            saveIdentifier: 'x', partitionEnabledFlag: true, consistencyHashBytes: {isValid: false, md5Hash: []},
            creativeModeEnabled: false
        },
        compressionInfo: {packageFileTag: 0x9E2A83C1 | 0, maxUncompressedChunkContentSize: 131072, chunkHeaderVersion: 0x22222222},
        saveBodyValidation: {grids: {}},
        levels: {
            Persistent_Level: {
                name: 'Persistent_Level', collectables: [], writesDestroyedActorsInTOCBlob: false,
                destroyedActorsMap: {},
                objects: [
                    entity('/Game/FactoryGame/Buildable/Factory/TradingPost/Build_TradingPost.Build_TradingPost_C', 'Hub', 100000, 200000, 3000),
                    entity('/Game/FactoryGame/Character/Player/Char_Player.Char_Player_C', 'Char_Player_C_1', -5000, 7000, -90000),
                    entity('/Game/FactoryGame/Character/Player/Char_Player.Char_Player_C', 'Char_Player_C_2', 1000, 2000, 4000),
                    ...extra
                ]
            }
        }
    };
    const dir = await mkdtemp(path.join(tmpdir(), 'repair-'));
    const file = path.join(dir, 'World.sav');
    await writeFile(file, (await writeSave(save)).bytes);
    return {dir, file};
}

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
