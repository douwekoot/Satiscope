// Small rules the pages share (web/src/shared.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hotkeyOf, isLoadError, itemsHeld, trainState} from '../web/src/shared.js';
import {liveLayers} from '../src/geometry.js';

test('trainState: a train left standing after driving it by hand is parked, not stopped', () => {
    const t = {speed: 0, docked: false};
    assert.equal(trainState(t), 'stopped');
    assert.equal(trainState({...t, manual: true}), 'saved');
    assert.equal(trainState({...t, manual: true, speed: 40}), 'moving');
    assert.equal(trainState({...t, manual: true, derailed: true}), 'derailed');
    assert.equal(trainState({...t, docked: true}), 'docked');
});

test('itemsHeld: every item in a container, its stacks added up', () => {
    const Inventory = [...Array.from({length: 12}, (_, i) => ({Name: `Item ${i}`, Amount: 10 + i})), {Name: 'Item 0', Amount: 100}];
    const [box] = liveLayers({getStorageInv: [{ID: 's1', Name: 'Storage', location: {x: 0, y: 0, z: 0}, Inventory}]}).storage;
    const held = itemsHeld(box.stock);
    assert.equal(held.length, 12);
    assert.deepEqual(held[0], {item: 'Item 0', n: 110});
    assert.deepEqual(itemsHeld(undefined), []);
});

test('hotkeyOf: reads the key where Shift or Alt makes it type something else', () => {
    const e = (key, code, mods) => hotkeyOf({key, code, ...mods});
    const CA = {ctrlKey: true, altKey: true};
    assert.equal(e('m', 'KeyM', CA), 'Ctrl+Alt+M');
    assert.equal(e('\u00b5', 'KeyM', CA), 'Ctrl+Alt+M');
    assert.equal(e('!', 'Digit1', {ctrlKey: true, shiftKey: true}), 'Ctrl+Shift+1');
    assert.equal(e('F8', 'F8', {shiftKey: true}), 'Shift+F8');
    assert.equal(e('a', 'KeyQ', {ctrlKey: true}), 'Ctrl+A', 'the letter the layout types goes first');
    assert.equal(e('m', 'KeyM', {}), null);
    assert.equal(e('Control', 'ControlLeft', {ctrlKey: true}), null);
    assert.equal(e('Enter', 'Enter', {ctrlKey: true}), null);
});

test('isLoadError: a page file that could not be loaded, in the words of each browser', () => {
    for (const m of ['Failed to fetch dynamically imported module: http://127.0.0.1:8091/app/assets/Map-1.js', 'error loading dynamically imported module: x',
        'Importing a module script failed.', 'Unable to preload CSS for /app/assets/Map-1.css']) assert.ok(isLoadError(new TypeError(m)), m);
    assert.ok(!isLoadError(new TypeError("Cannot read properties of undefined (reading 'x')")));
    assert.ok(!isLoadError(null));
});
