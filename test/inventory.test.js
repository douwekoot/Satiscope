import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {demoInventory, inventoryFromSaveObjects, shapeInventory} from '../src/inventory.js';
import {ShareGate} from '../src/share.js';

test('shapeInventory keeps ordered slots, free counts, equipment, and Depot upload rates', () => {
    const out = shapeInventory(
        [{
            ID: 'p1', Name: 'Alex', Online: true, SlotsTotal: 4, SlotsUsed: 2,
            Slots: [
                {Index: 0, ClassName: 'Desc_Cement_C', Name: 'Concrete', Amount: 500, MaxAmount: 500},
                {Index: 1, ClassName: null, Name: null, Amount: 0, MaxAmount: null},
                {Index: 2, ClassName: 'Desc_Computer_C', Name: 'Computer', Amount: 12, MaxAmount: 50},
                {Index: 3, ClassName: null, Name: null, Amount: 0, MaxAmount: null},
            ],
            Equipment: {Hands: {ClassName: 'BP_Eq_Xeno_C', Name: 'Xeno-Basher'}, Body: null, Head: null, Legs: null},
        }],
        {
            Researched: true, Built: true,
            Items: [{ClassName: 'Desc_Computer_C', Name: 'Computer', Amount: 92, Limit: 150, UploadRate: 15}],
        },
        {source: 'mod', lastSeen: {Alex: 1234}},
    );
    assert.equal(out.players[0].slots.length, 4);
    assert.equal(out.players[0].slotsFree, 2);
    assert.equal(out.players[0].slots[1].name, null);
    assert.equal(out.players[0].equipment.hands.name, 'Xeno-Basher');
    assert.equal(out.depot.items[0].uploadRate, 15);
});

test('shapeInventory strips online status and upload rate on saves', () => {
    const out = shapeInventory(
        [{ID: 'p1', Name: 'Alex', Online: true, Slots: [{Index: 0, Name: 'Wire', Amount: 100}]}],
        {Researched: true, Built: true, Items: [{ClassName: 'Desc_Wire_C', Name: 'Wire', Amount: 100, Limit: 500, UploadRate: 60}]},
        {source: 'save', saveTime: 999},
    );
    assert.equal(out.players[0].online, null);
    assert.equal(out.depot.items[0].uploadRate, null);
});

test('inventoryFromSaveObjects extracts ordered player stacks, equipment, and stored depot items', () => {
    const objects = [
        {
            instanceName: 'Persistent_Level:PersistentLevel.Char_Player_C_1.inventory',
            typePath: '/Script/FactoryGame.FGInventoryComponent',
            properties: {
                mInventoryStacks: {
                    values: [
                        {properties: {Item: {value: {itemReference: {pathName: 'Desc_OreIron_C'}}}, NumItems: {value: 40}}},
                        {properties: {Item: {value: {itemReference: {pathName: ''}}}, NumItems: {value: 0}}},
                    ],
                },
            },
        },
        {
            instanceName: 'Persistent_Level:PersistentLevel.Char_Player_C_1.arms',
            typePath: '/Script/FactoryGame.FGInventoryComponentEquipment',
            properties: {
                mInventoryStacks: {
                    values: [{properties: {Item: {value: {itemReference: {pathName: 'Desc_XenoZapper_C'}}}, NumItems: {value: 1}}}],
                },
            },
        },
        {
            instanceName: 'Persistent_Level:PersistentLevel.Char_Player_C_1',
            typePath: '/Game/FactoryGame/Character/Player/Char_Player.Char_Player_C',
            properties: {
                mCachedPlayerName: {value: 'Sam'},
                mInventory: {value: {pathName: 'Persistent_Level:PersistentLevel.Char_Player_C_1.inventory'}},
                mArmsEquipmentSlot: {value: {pathName: 'Persistent_Level:PersistentLevel.Char_Player_C_1.arms'}},
            },
        },
        {
            typePath: '/Script/FactoryGame.FGCentralStorageSubsystem',
            properties: {
                mStoredItems: {values: [{properties: {ItemClass: {value: {pathName: 'Desc_Cement_C'}}, Amount: {value: 300}}}]},
            },
        },
    ];
    const raw = inventoryFromSaveObjects(objects);
    assert.equal(raw.players[0].Name, 'Sam');
    assert.equal(raw.players[0].Slots.length, 2);
    assert.equal(raw.players[0].Slots[1].Amount, 0);
    assert.equal(raw.players[0].Equipment.Hands.ClassName, 'Desc_XenoZapper_C');
    assert.equal(raw.depot.Items[0].Amount, 300);
    assert.equal(raw.depot.Items[0].Limit, null);
});

test('demoInventory provides complete mock-up shape', () => {
    const d = demoInventory();
    assert.equal(d.players.length, 4);
    assert.equal(d.depot.researched, true);
    assert.ok(d.depot.items.some((i) => i.uploadRate > 0));
});

test('ShareGate never exposes /api/inventory to guests', async () => {
    const gate = new ShareGate({
        host: {
            mode: 'demo', online: true, health: {world: 'Test'}, live: {players: [{name: 'P1', inv: [{Name: 'Iron', Amount: 10}]}]},
            alerts: [], feed: [], serveAsset: async () => false, broadcast: () => {},
        },
        opts: {port: 0, showInventory: true},
    });
    gate.setAddress('https://test.example');
    await gate.start();
    try {
        const res = await new Promise((resolve, reject) => {
            const req = http.request({hostname: '127.0.0.1', port: gate.port, path: '/api/inventory', headers: {Host: 'test.example'}}, (r) => {
                r.resume();
                r.on('end', () => resolve(r.statusCode));
            });
            req.on('error', reject);
            req.end();
        });
        assert.equal(res, 404);
    } finally {
        await gate.close();
    }
});

test('the Depot lists only what it holds or is taking in', () => {
    const out = shapeInventory([], {Items: [{ClassName: 'Desc_Cable_C', Amount: 0, UploadRate: 0}, {ClassName: 'Desc_Wire_C', Amount: 0, UploadRate: 15}, {ClassName: 'Desc_Rotor_C', Amount: 4}]});
    assert.deepEqual(out.depot.items.map((i) => i.className), ['Desc_Wire_C', 'Desc_Rotor_C']);
});

test('the Depot amounts in a save are read', () => {
    const out = inventoryFromSaveObjects([{typePath: '/Script/FactoryGame.FGCentralStorageSubsystem', properties: {
        mStoredItems: {values: [{properties: {ItemClass: {value: {pathName: '/Game/Desc_Nut.Desc_Nut_C'}}, amount: {value: 12}}}]},
    }}]);
    assert.equal(out.depot.Items[0].Amount, 12);
});

test('a save gets its Depot limits from the stacks researched, and drops what is no longer stored', () => {
    const ref = (n) => ({pathName: `/Game/${n}.${n}`});
    const raw = inventoryFromSaveObjects([
        {typePath: '/Script/FactoryGame.FGCentralStorageSubsystem', properties: {mStoredItems: {values: [['Desc_Cement_C', 1000], ['Desc_Wire_C', 0]]
            .map(([c, n]) => ({properties: {ItemClass: {value: ref(c)}, amount: {value: n}}}))}}},
        {typePath: '/Game/BP_SchematicManager.BP_SchematicManager_C', properties: {mPurchasedSchematics: {values: [ref('Research_Alien_CentralStorage_C'), ref('Research_Alien_CentralStackExpansion_01_C')]}}},
    ]);
    const book = {itemName: () => null, amount: (c, n) => n, stackSize: () => 500};
    const out = shapeInventory(raw.players, raw.depot, {source: 'save', book});
    assert.deepEqual(out.depot.items.map((i) => [i.name, i.amount, i.limit]), [['Cement', 1000, 1000]]);
});
