import test from 'node:test';
import assert from 'node:assert/strict';
import {SHAPES, beltSegments, heightOf, kindOfBuilding, unitsOf} from '../web/src/map/buildings3d.js';

test('kindOfBuilding: the shape of each machine class', () => {
    const c = (cls) => kindOfBuilding(cls);
    assert.equal(c('Build_SmelterMk1_C'), 'Smelter');
    assert.equal(c('Build_ConstructorMk1_C'), 'Constructor');
    assert.equal(c('Build_AssemblerMk1_C'), 'Assembler');
    assert.equal(c('Build_ManufacturerMk1_C'), 'Assembler');
    assert.equal(c('Build_OilRefinery_C'), 'Refinery');
    assert.equal(c('Build_MinerMk2_C'), 'Miner');
    assert.equal(c('Build_GeneratorCoal_C'), 'Generator');
    assert.equal(c('Build_StorageContainerMk1_C'), 'Container');
    assert.equal(c('Build_SomethingFromAMod_C'), 'Generic');
    assert.equal(kindOfBuilding(undefined, 'Smelter'), 'Smelter');
});

test('every shape has one state part, only known roles and a sensible height', () => {
    for (const [kind, parts] of Object.entries(SHAPES)) {
        assert.ok(parts.some((p) => p[1] === 'state'), `${kind} has a state part`);
        for (const p of parts) {
            assert.ok(['b', 'c', 'cx', 'cz'].includes(p[0]), `${kind}: type ${p[0]}`);
            assert.ok(['body', 'trim', 'light', 'void', 'state'].includes(p[1]), `${kind}: role ${p[1]}`);
            assert.ok(p.slice(2, 8).every(Number.isFinite), `${kind}: numbers`);
        }
        const h = heightOf(kind);
        assert.ok(h > 3 && h < 20, `${kind} is ${h} m high`);
    }
});

test('unitsOf keeps the machines the save holds, with place and turn', () => {
    const F = {units: [
        {id: 'a', xy: [10, 20], p: {cls: 'Build_SmelterMk1_C', building: 'Smelter', z: 8, yaw: 1.5, state: 'slow', rate: 0.5}},
        {id: 'b', xy: [30, 40], p: null},
        {id: 'c', xy: [50, 60], p: {cls: 'Build_X_C', building: 'X', state: 'full', rate: 1}},
    ]};
    const u = unitsOf(F);
    assert.equal(u.length, 1);
    assert.deepEqual([u[0].id, u[0].kind, u[0].x, u[0].y, u[0].z, u[0].yaw, u[0].state], ['a', 'Smelter', 10, 20, 8, 1.5, 'slow']);
    assert.deepEqual(unitsOf(null), []);
});

test('beltSegments: along the points, straight up for a lone lift, none without heights', () => {
    assert.deepEqual(beltSegments({p: [0, 0, 10, 0, 10, 5], z: [1, 2, 3]}), [[0, 0, 1, 10, 0, 2], [10, 0, 2, 10, 5, 3]]);
    assert.deepEqual(beltSegments({p: [4, 5], z: [2, 12]}), [[4, 5, 2, 4, 5, 12]]);
    assert.deepEqual(beltSegments({p: [0, 0, 10, 0], z: null}), []);
    assert.deepEqual(beltSegments({p: [0, 0, 10, 0], z: [1]}), []);
});

test('portSides finds the side of a machine its belts arrive on and leave by', async () => {
    const {portSides} = await import('../web/src/map/buildings3d.js');
    const yaw = Math.PI / 2; // the machine turned so its forward points along +y
    const F = {
        units: [{id: 'm', xy: [0, 0], p: {cls: 'Build_X_C', yaw}}],
        belts: [{from: 'm', to: 'x', p: Float32Array.from([0, 5, 9, 9])}, {from: 'y', to: 'm', p: Float32Array.from([9, 9, 0, -5])}],
    };
    const r = portSides(F).Build_X_C;
    assert.equal(r.out.deg, 0); // leaves by its front
    assert.equal(Math.abs(r.in.deg), 180); // arrives at its back
});
