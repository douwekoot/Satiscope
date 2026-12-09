// Minimap overlay options (the small always-on-top window, electron/main.cjs + web/src/pages/Overlay.jsx).
// Pure: defaults and validation (tested in test/overlay.test.js). The window itself is electron/overlaywin.cjs.

export const OVERLAY_DEFAULTS = {
    enabled: false, // shown now; the hotkey flips it
    hotkey: 'Ctrl+Alt+M',
    corner: 'tl', // tl, tr, bl, br
    monitor: 'cursor', // 'cursor' = the display the mouse is on when the overlay opens, 'primary'
    size: 240, // px, the window is square
    opacity: 85, // percent
    viewM: 1600, // metres of map across the window
    shape: 'square', // round, square
    clickThrough: true, // mouse clicks pass to the game
    turn: true, // the map turns so the player faces up (else north is up)
};

export const CORNERS = ['tl', 'tr', 'bl', 'br'];
export const SHAPES = ['round', 'square'];
const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Super'];
const KEY = /^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4]))$/;

/** An Electron accelerator we accept: one or more of Ctrl/Alt/Shift/Super, then one letter, digit or F-key. */
export function validHotkey(s) {
    if (typeof s !== 'string') return false;
    const parts = s.split('+');
    if (parts.length < 2 || parts.length > 4) return false;
    const key = parts.pop();
    return KEY.test(key) && parts.every((m) => MODIFIERS.includes(m)) && new Set(parts).size === parts.length;
}

/** Validates an `overlay` settings change (known keys only). Throws with a short message. */
export function cleanOverlaySettings(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected an object');
    const out = {};
    const bool = (k) => {
        if (!(k in input)) return;
        if (typeof input[k] !== 'boolean') throw new Error(`${k} must be true or false`);
        out[k] = input[k];
    };
    const whole = (k, lo, hi) => {
        if (!(k in input)) return;
        const v = input[k];
        if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`${k} must be a whole number from ${lo} to ${hi}`);
        out[k] = v;
    };
    const oneOf = (k, list) => {
        if (!(k in input)) return;
        if (!list.includes(input[k])) throw new Error(`${k} must be one of ${list.join(', ')}`);
        out[k] = input[k];
    };
    bool('enabled');
    bool('clickThrough');
    bool('turn');
    whole('size', 160, 600);
    whole('opacity', 30, 100);
    whole('viewM', 100, 8000);
    oneOf('corner', CORNERS);
    oneOf('shape', SHAPES);
    oneOf('monitor', ['cursor', 'primary']);
    if ('hotkey' in input) {
        if (!validHotkey(input.hotkey)) throw new Error('hotkey must be like Ctrl+Alt+M (Ctrl, Alt, Shift or Super, then a letter, digit or F-key)');
        out.hotkey = input.hotkey;
    }
    return out;
}
