// The scale of the server Performance chart (web/src/server/tickscale.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tickScale} from '../web/src/server/tickscale.js';

test('the scale is 0 to 30 and grows for a faster server or more players', () => {
    assert.deepEqual(tickScale([]), [0, 10, 20, 30]);
    assert.deepEqual(tickScale([{tick: 30, players: 4}, {tick: null, players: null}]), [0, 10, 20, 30]);
    assert.deepEqual(tickScale([{tick: 60, players: 2}]), [0, 20, 40, 60]);
    assert.deepEqual(tickScale([{tick: 30, players: 31}]), [0, 20, 40, 60]);
    assert.ok(tickScale([{tick: 120.4, players: 2}]).at(-1) >= 120.4);
});
