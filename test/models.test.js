import {test} from 'node:test';
import assert from 'node:assert/strict';
import {balance} from '../src/model.js';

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
