import test from 'node:test';
import assert from 'node:assert/strict';
import {SHAPES, beltSegments, classNamed, faceOut, heightOf, kindOfBuilding, planTurn, turnSpeed, turned, unitsOf} from '../web/src/map/buildings3d.js';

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

test('an off-centre point of an exported model lands where Unreal puts it, turned and not mirrored', async () => {
    const {turnOf, toScene, turned} = await import('../web/src/map/buildings3d.js');
    const THREE = await import('three');
    // An asymmetric stand-in: three marks of an L on a machine's own axes (Unreal metres: x forward, y right, z up).
    const marks = [[1, 2, 3], [4, 2, 3], [1, 6, 3], [1, 2, 9]];
    const pos = [10, 20, 30];
    for (const yaw of [0, 0.7, Math.PI / 2, -2.4]) {
        const ue = marks.map(([x, y, z]) => [pos[0] + x * Math.cos(yaw) - y * Math.sin(yaw), pos[1] + x * Math.sin(yaw) + y * Math.cos(yaw), pos[2] + z]);
        const want = ue.map(toScene);
        // What the exporter writes (the same swap) placed the way View3D places it.
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turnOf(yaw, true));
        const got = marks.map((m) => {
            const v = new THREE.Vector3(...toScene(m)).applyQuaternion(q).add(new THREE.Vector3(...toScene(pos)));
            return [v.x, v.y, v.z];
        });
        got.forEach((g, i) => g.forEach((c, k) => assert.ok(Math.abs(c - want[i][k]) < 1e-9, `yaw ${yaw} mark ${i}`)));
        // The pure helper agrees with three's own rotation.
        marks.forEach((m, i) => {
            const t = turned(toScene(m), turnOf(yaw, true)).map((c, k) => c + toScene(pos)[k]);
            t.forEach((c, k) => assert.ok(Math.abs(c - want[i][k]) < 1e-9));
        });
        // Handedness: the signed volume of the three edges keeps its sign (a mirror would flip it), measured in the scene.
        const edge = (a, b) => want[a].map((c, k) => want[b][k] - c);
        const det = (u, v, w) => u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]);
        const ref = (a, b) => marks[b].map((c, k) => c - marks[a][k]);
        const sceneVol = det(edge(0, 1), edge(0, 2), edge(0, 3));
        const ueVol = det(ref(0, 1), ref(0, 2), ref(0, 3));
        assert.ok(Math.sign(sceneVol) === -Math.sign(ueVol), 'the swap of y and z turns left-handed into right-handed, once');
    }
});

test('a belt end at an output port meets the model\'s port, and portSides reads the opposite sides', async () => {
    const {turnOf, toScene, turned, portSides} = await import('../web/src/map/buildings3d.js');
    // A machine long on Y: input at local (0, -4.5), output at (0, +4.5), yaw 30 degrees, at (100, 50).
    const yaw = Math.PI / 6;
    const at = (lx, ly) => [100 + lx * Math.cos(yaw) - ly * Math.sin(yaw), 50 + lx * Math.sin(yaw) + ly * Math.cos(yaw)];
    const out = at(0, 4.5);
    const model = turned(toScene([0, 4.5, 0]), turnOf(yaw, true));
    assert.ok(Math.abs(model[0] + 100 - out[0]) < 1e-9 && Math.abs(model[2] + 50 - out[1]) < 1e-9);
    const F = {units: [{id: 'm', xy: [100, 50], p: {cls: 'C', yaw}}], belts: [{from: 'm', to: 'a', p: Float32Array.from([...out, 0, 0])}, {from: 'b', to: 'm', p: Float32Array.from([0, 0, ...at(0, -4.5)])}]};
    const r = portSides(F).C;
    assert.equal(r.out.deg, 90);
    assert.equal(r.in.deg, -90);
    assert.equal(r.opposite, true);
});

test('classNamed: the class of a building by its name in the game', () => {
    const all = ['Build_StorageContainerMk1_C', 'Build_SmelterMk1_C', 'Build_ConstructorMk1_C', 'Build_OilRefinery_C', 'Build_Packager_C', 'Build_HadronCollider_C', 'Build_QuantumEncoder_C'];
    assert.equal(classNamed('Smelter', all), 'Build_SmelterMk1_C');
    assert.equal(classNamed('Constructor', all), 'Build_ConstructorMk1_C'); // also the name of something every object has
    assert.equal(classNamed('Refinery', all), 'Build_OilRefinery_C');
    assert.equal(classNamed('Packager', all), 'Build_Packager_C');
    assert.equal(classNamed('Particle Accelerator', all), 'Build_HadronCollider_C');
    assert.equal(classNamed('Quantum Encoder', all), 'Build_QuantumEncoder_C');
    assert.equal(classNamed('Assembler', all), null);
    assert.equal(classNamed('A mod machine', all), null);
});

test('faceOut: triangles that face against their normals are turned around, the others stay', () => {
    const up = [0, 1, 0, 0, 1, 0, 0, 1, 0];
    const wrong = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]); // faces down
    const right = [0, 0, 0, 0, 0, 1, 1, 0, 0];
    assert.equal(faceOut(wrong, new Float32Array(up)), true);
    assert.deepEqual([...wrong], right);
    assert.equal(faceOut(wrong, new Float32Array(up)), false);
    assert.deepEqual([...wrong], right);
});

test('planTurn: belts leave towards +z on a floor plan', () => {
    const near = (p, q) => p.forEach((v, i) => assert.ok(Math.abs(v - q[i]) < 1e-9, `${p} is ${q}`));
    // A long machine (6 by 9 m) gives at the -Y end of the game, -z in the scene.
    near(turned([0, 0, -4.5], planTurn([6, 9], [6, 9])), [0, 0, 4.5]);
    // One that lies the other way gives at its front, +X.
    near(turned([10, 0, 0], planTurn([20, 10], [10, 20])), [0, 0, 10]);
});

test('a right-drag turns at full speed zoomed out and slower the closer you are, down to a floor', () => {
    assert.equal(turnSpeed(0.1), 1);
    assert.equal(turnSpeed(16), 0.5);
    assert.equal(turnSpeed(1000), 0.35);
});
