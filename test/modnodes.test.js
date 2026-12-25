import test from 'node:test';
import assert from 'node:assert/strict';
import {HYDRO_NODES, nodesHere} from '../web/src/modnodes.js';

const names = ['Iron Ore', 'Geyser', 'Thorium', ...HYDRO_NODES];

test('a world without mod nodes lists none of them', () => {
    assert.deepEqual(nodesHere(names, new Set(['Iron Ore'])), ['Iron Ore', 'Geyser']);
});

test('a mod node is listed where the world has it', () => {
    assert.deepEqual(nodesHere(names, new Set(['Water Dam Node'])), ['Iron Ore', 'Geyser', 'Water Dam Node']);
});
