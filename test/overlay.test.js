// Tests for src/overlay.js (options, hotkey check) and electron/overlaywin.cjs (corner position, round shape).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {OVERLAY_DEFAULTS, cleanOverlaySettings, validHotkey} from '../src/overlay.js';

const {cornerPosition, circleRects} = createRequire(import.meta.url)('../electron/overlaywin.cjs');

test('overlay: a hotkey is modifiers plus one letter, digit or F-key', () => {
    assert.ok(validHotkey('Ctrl+Alt+M'));
    assert.ok(validHotkey('Shift+F9'));
    assert.ok(!validHotkey('M'));
    assert.ok(!validHotkey('Ctrl+Alt'));
    assert.ok(!validHotkey('Ctrl+Ctrl+M'));
    assert.ok(!validHotkey('Ctrl+Enter'));
    assert.ok(!validHotkey(42));
    assert.ok(validHotkey(OVERLAY_DEFAULTS.hotkey));
});

test('overlay: settings changes keep known keys in range and refuse the rest', () => {
    assert.deepEqual(cleanOverlaySettings({size: 300, corner: 'tl', turn: true}), {size: 300, corner: 'tl', turn: true});
    assert.throws(() => cleanOverlaySettings({size: 50}), /size/);
    assert.throws(() => cleanOverlaySettings({opacity: 20}), /opacity/);
    assert.throws(() => cleanOverlaySettings({corner: 'middle'}), /corner/);
    assert.throws(() => cleanOverlaySettings({enabled: 'yes'}), /enabled/);
    assert.throws(() => cleanOverlaySettings({hotkey: 'M'}), /hotkey/);
    assert.throws(() => cleanOverlaySettings([]), /object/);
    assert.deepEqual(cleanOverlaySettings({nope: 1}), {});
});

test('overlay window: each corner sits a margin inside the work area', () => {
    const area = {x: 1920, y: 0, width: 1920, height: 1040};
    assert.deepEqual(cornerPosition(area, 260, 'tl'), {x: 1936, y: 16});
    assert.deepEqual(cornerPosition(area, 260, 'tr'), {x: 1920 + 1920 - 260 - 16, y: 16});
    assert.deepEqual(cornerPosition(area, 260, 'bl'), {x: 1936, y: 1040 - 260 - 16});
    assert.deepEqual(cornerPosition(area, 260, 'br'), {x: 3564, y: 764});
});

test('overlay window: the round shape is a stack of rows that fit inside the square', () => {
    const rows = circleRects(260);
    assert.equal(rows.length, 130);
    for (const r of rows) assert.ok(r.x >= 0 && r.x + r.width <= 260 && r.y + r.height <= 260);
    const mid = rows[65];
    assert.ok(mid.width >= 258);
    assert.ok(rows[0].width < 60);
});
