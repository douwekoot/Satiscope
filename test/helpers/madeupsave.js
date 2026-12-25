import {mkdtemp, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {SaveComponent, SaveEntity} from '@etothepii/satisfactory-file-parser';
import {writeSave} from '../../src/saverepair.js';

// A made-up save, written by the parser itself. It proves the repair logic, not that the parser matches the game.
export function entity(typePath, name, x, y, z, properties = {}) {
    const o = new SaveEntity(typePath, 'Persistent_Level', `Persistent_Level:PersistentLevel.${name}`);
    Object.assign(o, {flags: 0, saveCustomVersion: 46, shouldMigrateObjectRefsToPersistent: false, needTransform: true,
        properties, specialProperties: {type: 'EmptySpecialProperties'}, trailingData: []});
    o.transform.translation = {x, y, z};
    return o;
}

export const ref = (name) => ({type: 'ObjectProperty', ueType: 'ObjectProperty', name: 'mOwnedPawn', flags: 0,
    propertyTagType: {name: 'ObjectProperty', children: []},
    value: {levelName: 'Persistent_Level', pathName: `Persistent_Level:PersistentLevel.${name}`}});

// Player 1 as the game is expected to hold one: an inventory component and a player state that points to the character.
export function ghostParts() {
    const pawn = 'Persistent_Level:PersistentLevel.Char_Player_C_1';
    const inventory = new SaveComponent('/Script/FactoryGame.FGInventoryComponent', 'Persistent_Level', `${pawn}.inventory`, pawn);
    Object.assign(inventory, {flags: 0, saveCustomVersion: 46, shouldMigrateObjectRefsToPersistent: false,
        properties: {}, specialProperties: {type: 'EmptySpecialProperties'}, trailingData: []});
    const state = entity('/Game/FactoryGame/Character/Player/BP_PlayerState.BP_PlayerState_C', 'BP_PlayerState_C_1', 0, 0, 0,
        {mOwnedPawn: ref('Char_Player_C_1')});
    state.specialProperties = {type: 'PlayerSpecialProperties', flag: 25};
    return [inventory, state];
}

export async function madeUpSave(extra = []) {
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
