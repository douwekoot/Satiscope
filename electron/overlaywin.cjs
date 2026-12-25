// Minimap overlay window geometry: pure helpers for electron/main.cjs (tested in test/overlaywin.test.js).
'use strict';

const MARGIN = 16;

/** Top-left pixel of an overlay of `size` px in a display work area {x, y, width, height}. */
function cornerPosition(area, size, corner) {
    const left = corner === 'tl' || corner === 'bl';
    const top = corner === 'tl' || corner === 'tr';
    return {
        x: Math.round(left ? area.x + MARGIN : area.x + area.width - size - MARGIN),
        y: Math.round(top ? area.y + MARGIN : area.y + area.height - size - MARGIN),
    };
}

/** Window shape for a round overlay: one rectangle per 2 px row, so clicks outside the circle reach the game. */
function circleRects(size) {
    const r = size / 2;
    const rects = [];
    for (let y = 0; y < size; y += 2) {
        const dy = y + 1 - r;
        const half = Math.sqrt(Math.max(0, r * r - dy * dy));
        const x = Math.round(r - half);
        const w = Math.round(half * 2);
        if (w > 0) rects.push({x, y, width: w, height: 2});
    }
    return rects;
}

module.exports = {cornerPosition, circleRects, MARGIN};
