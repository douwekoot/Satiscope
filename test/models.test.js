import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync, existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {balance, extractArea, yawOf, slugOf} from '../src/model.js';

const MODELS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models');

test('slugOf and yawOf', () => {
    assert.equal(slugOf('Encased Industrial Beam factory'), 'encased-industrial-beam-factory');
    assert.equal(yawOf({x: 0, y: 0, z: 0, w: 1}), 0);
    assert.equal(yawOf({x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2}), 90);
});

test('balance flags shortfalls, wrong inputs, missed targets, machine counts and belt overloads', () => {
    const ok = {
        target: {'Iron Rod': 15},
        inputs: {'Iron Ore': 30},
        lines: [
            {
                kind: 'Smelter',
                recipe: 'Iron Ingot',
                count: 1,
                clock: 100,
                in: {'Iron Ore': 30},
                out: {'Iron Ingot': 30}
            },
            {
                kind: 'Constructor',
                recipe: 'Iron Rod',
                count: 2,
                clock: 50,
                in: {'Iron Ingot': 15},
                out: {'Iron Rod': 15}
            },
        ],
        belts: [{item: 'Iron Ore', perMin: 30, tier: 1}],
    };
    assert.deepEqual(balance(ok).errors, []);
    const bad = structuredClone(ok);
    bad.lines[1].clock = 150; // rods need 45 ingot, 30 made
    bad.inputs['Iron Ore'] = 40;
    bad.target['Iron Rod'] = 60;
    bad.machines = [{kind: 'Smelter', recipe: 'Iron Ingot'}];
    bad.belts[0].perMin = 90;
    const errs = balance(bad).errors.join('\n');
    assert.match(errs, /Iron Ingot: short/);
    assert.match(errs, /input Iron Ore/);
    assert.match(errs, /target Iron Rod/);
    assert.match(errs, /machines Constructor\|Iron Rod/);
    assert.match(errs, /over Mk1/);
});

test('extractArea: machines, lightweight foundations, belts, live match', () => {
    const objects = [
        {
            typePath: '/x/Build_ConstructorMk1.Build_ConstructorMk1_C',
            instanceName: 'Persistent_Level:PersistentLevel.Build_ConstructorMk1_C_1',
            transform: {translation: {x: 1000, y: 1000, z: 400}, rotation: {x: 0, y: 0, z: 0, w: 1}},
            properties: {mCurrentRecipe: {value: {pathName: '/Game/R/Recipe_IronRod.Recipe_IronRod_C'}}}
        },
        {
            typePath: '/x/Build_ConveyorBeltMk2.Build_ConveyorBeltMk2_C', instanceName: 'b',
            transform: {translation: {x: 0, y: 1000, z: 500}, rotation: {x: 0, y: 0, z: 0, w: 1}},
            properties: {
                mSplineData: {
                    values: [{
                        properties: {
                            Location: {
                                value: {
                                    x: 0,
                                    y: 0,
                                    z: 0
                                }
                            }
                        }
                    }, {properties: {Location: {value: {x: 900, y: 0, z: 0}}}}]
                }
            }
        },
        {typePath: 'far', instanceName: 'f', transform: {translation: {x: 1e6, y: 0, z: 0}}},
        {
            specialProperties: {
                type: 'BuildableSubsystemSpecialProperties', buildables: [
                    {
                        typeReference: {pathName: '/x/Build_Foundation_8x4_01.Build_Foundation_8x4_01_C'},
                        instances: [{
                            transform: {
                                translation: {x: 1000, y: 1000, z: 200},
                                rotation: {x: 0, y: 0, z: 0, w: 1}
                            }
                        }]
                    },
                ]
            }
        },
    ];
    const live = {
        factories: [{
            id: 'Build_ConstructorMk1_C_1',
            kind: 'Constructor',
            recipe: 'Iron Rod',
            state: 'idle',
            productivity: 0,
            speed: 100,
            rates: {out: [['Iron Rod', 15]], in: [['Iron Ingot', 15]]}
        }]
    };
    const m = extractArea(objects, {
        id: 'A9',
        name: 'Rod factory',
        box: [900, 900, 1100, 1100],
        flows: {in: [], out: [], recipes: []}
    }, live, {padCm: 1000});
    assert.equal(m.slug, 'rod-factory');
    assert.deepEqual(m.counts, {machine: 1, foundation: 1});
    const c = m.buildings.find((b) => b.t === 'machine');
    assert.equal(c.state, 'idle');
    assert.equal(c.recipe, 'Iron Rod');
    assert.deepEqual(c.at, [10, 0, 2]); // origin z is the lowest thing: the foundation centre
    assert.equal(m.buildings.find((b) => b.t === 'foundation').kind, 'Foundation 8x4');
    assert.equal(m.lines.length, 1);
    assert.equal(m.lines[0].tier, 2);
});

// Every committed model: as-built.json parses, rebuild.json (when present) balances.
const slugs = existsSync(MODELS) ? readdirSync(MODELS, {withFileTypes: true}).filter((d) => d.isDirectory()).map((d) => d.name) : [];
for (const slug of slugs) {
    test(`model ${slug}`, () => {
        const dir = path.join(MODELS, slug);
        const built = path.join(dir, 'as-built.json');
        assert.ok(existsSync(built), 'as-built.json missing: npm run model:extract -- ' + slug);
        const m = JSON.parse(readFileSync(built, 'utf8'));
        assert.equal(m.slug, slug);
        assert.ok(m.buildings.length > 0);
        const plan = path.join(dir, 'rebuild.json');
        if (!existsSync(plan)) return;
        const d = JSON.parse(readFileSync(plan, 'utf8'));
        assert.ok(Object.keys(d.target || {}).length, 'rebuild.json needs a target');
        assert.ok(Object.keys(d.inputs || {}).length, 'rebuild.json needs inputs');
        assert.deepEqual(balance(d).errors, []);
    });
}

test('extractArea: a base with more pieces than a call takes arguments', () => {
    const objects = Array.from({length: 130000}, (_, i) => ({
        typePath: '/x/Build_ConstructorMk1.Build_ConstructorMk1_C', instanceName: `L.c${i}`,
        transform: {translation: {x: 1000 + (i % 300) * 100, y: 1000 + Math.floor(i / 300) * 100, z: 0}, rotation: {x: 0, y: 0, z: 0, w: 1}}, properties: {},
    }));
    const out = extractArea(objects, {id: 'A1', name: 'Big', box: [0, 0, 100000, 100000]});
    assert.equal(out.buildings.length, 130000);
    assert.deepEqual(out.origin, {x: 1000, y: 1000, z: 0});
    assert.equal(out.size[0], 299);
});
