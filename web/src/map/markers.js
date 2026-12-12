// Map marker glyphs ("Beacons"): healthy things are small and quiet, problems get a larger pictogram on a stem,
// trains are a locomotive badge and players a coloured helmet badge. Every draw function takes the canvas context and
// the marker's screen position and returns [dy, r], the centre offset and radius a ring around the marker should use.
// Orange only marks selection and attention (stopped train); red only no power and derailed (docs/design-system.md 4.6).
import {C} from '../theme.js';
import {tablerPaths} from '../tabler.jsx';

const TAU = 6.2832;
const halo = (ctx, w = 3) => {
    ctx.lineJoin = 'round';
    ctx.lineWidth = w;
    ctx.strokeStyle = C.ground;
    ctx.stroke();
};
const bolt = (ctx, x, y, r) => {
    ctx.beginPath();
    [[0.2, -1], [-0.7, 0.15], [-0.05, 0.15], [-0.25, 1], [0.7, -0.2], [0.05, -0.2]].forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo'](x + a * r, y + b * r));
    ctx.closePath();
};
const mark = (ctx, ch, x, y, col) => {
    ctx.fillStyle = col;
    ctx.font = '700 13px Roboto, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(ch, x, y);
};

/** A pictogram on a stem: the head floats above the point so a problem stays visible among healthy dots. */
function flag(ctx, x, y, col, glyph) {
    const hy = y - 9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, hy);
    ctx.lineWidth = 3;
    ctx.strokeStyle = C.ground;
    ctx.stroke();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = col;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, hy, 6.5, 0, TAU);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = C.ground;
    ctx.stroke();
    glyph(hy);
    return [-9, 8];
}

/** Machine: tiny dot (running solid, idle dashed ring, blocked heavy ring); no power is a red bolt flag. */
export function drawMachine(ctx, mc, x, y, scale) {
    if (mc.state === 'unpowered') {
        const r = flag(ctx, x, y, C.red, (hy) => {
            bolt(ctx, x, hy, 4);
            ctx.fillStyle = C.ink;
            ctx.fill();
        });
        if (scale > 0.3) mark(ctx, '†', x + 9, y - 10, C.red);
        return r;
    }
    ctx.beginPath();
    ctx.arc(x, y, 2.8, 0, TAU);
    if (mc.state === 'blocked') {
        ctx.fillStyle = C.ground;
        ctx.fill();
        ctx.lineWidth = 1.9;
        ctx.strokeStyle = C.text2;
        ctx.stroke();
    } else if (mc.state === 'idle') {
        ctx.fillStyle = C.ground;
        ctx.fill();
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = C.text3;
        ctx.setLineDash([1.6, 1.6]);
        ctx.stroke();
        ctx.setLineDash([]);
    } else {
        ctx.fillStyle = C.text2;
        ctx.fill();
        halo(ctx, 1.6);
    }
    return [0, 8];
}

// Side-view locomotive facing right; fx = -1 mirrors it.
function loco(ctx, x, y, s, fx, col) {
    const body = [[-9, -6], [-1, -6], [-1, -2], [6, -2], [9.5, 1], [9.5, 4.5], [-9, 4.5]];
    ctx.beginPath();
    body.forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo'](x + a * s * fx, y + (b - 1) * s));
    ctx.closePath();
    halo(ctx, 3.2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.fillRect(x + (fx > 0 ? -7.5 : 3.5) * s, y - 6.8 * s, 4 * s, 2.3 * s);
    ctx.fillRect(x - 9 * s, y + 1.2 * s, 18.5 * s, 0.9 * s);
    for (const w of [-6, 0, 6]) {
        ctx.beginPath();
        ctx.arc(x + w * s, y + 5.4 * s, 2 * s, 0, TAU);
        halo(ctx, 2.8);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.fillStyle = C.ink;
        ctx.beginPath();
        ctx.arc(x + w * s, y + 5.4 * s, 0.7 * s, 0, TAU);
        ctx.fill();
    }
}

// Last known direction of travel per train (east or west), derived from successive positions: no heading in the data.
const facing = new Map();

function faceOf(id, xy) {
    const f = facing.get(id);
    if (!f) {
        facing.set(id, {x: xy[0], fx: 1});
        return 1;
    }
    const dx = xy[0] - f.x;
    if (Math.abs(dx) > 1) {
        f.fx = dx < 0 ? -1 : 1;
        f.x = xy[0];
    }
    return f.fx;
}

/** Train: moving = locomotive badge, parked = small square, stopped = orange pause flag §, derailed = red cross flag ‡.
 * A train from a save has no speed: drawn as parked, never as stopped. */
export function drawTrain(ctx, t, x, y) {
    const stopped = !t.derailed && !t.speed && !t.docked && !t.saved;
    if (t.derailed) {
        flag(ctx, x, y, C.red, (hy) => {
            ctx.lineWidth = 2;
            ctx.strokeStyle = C.ink;
            ctx.beginPath();
            ctx.moveTo(x - 3, hy - 3);
            ctx.lineTo(x + 3, hy + 3);
            ctx.moveTo(x + 3, hy - 3);
            ctx.lineTo(x - 3, hy + 3);
            ctx.stroke();
        });
        mark(ctx, '‡', x + 9, y - 10, C.red);
        return [-9, 8];
    }
    if (stopped) {
        flag(ctx, x, y, C.orange, (hy) => {
            ctx.fillStyle = C.ink;
            ctx.fillRect(x - 3, hy - 3.4, 2.2, 6.8);
            ctx.fillRect(x + 0.8, hy - 3.4, 2.2, 6.8);
        });
        mark(ctx, '§', x + 9, y - 10, C.orange);
        return [-9, 8];
    }
    if (t.speed > 0) {
        const fx = faceOf(t.id, t.xy);
        ctx.beginPath();
        ctx.arc(x, y, 9.5, 0, TAU);
        ctx.fillStyle = C.ground;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = C.text;
        ctx.stroke();
        loco(ctx, x, y - 0.5, 0.5, fx, C.text);
        return [0, 12];
    }
    ctx.beginPath();
    ctx.rect(x - 3, y - 3, 6, 6);
    ctx.fillStyle = C.text3;
    ctx.fill();
    halo(ctx, 1.6);
    return [0, 8];
}

/** Vehicle: moving = filled circle, docked or waiting = hollow square, stuck = orange triangle, no fuel = orange diamond. */
export function drawVehicle(ctx, v, x, y) {
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (v.state === 'stuck') {
        ctx.moveTo(x, y - 6);
        ctx.lineTo(x + 5.5, y + 4.5);
        ctx.lineTo(x - 5.5, y + 4.5);
        ctx.closePath();
        ctx.fillStyle = C.orange;
        ctx.fill();
    } else if (v.state === 'nofuel') {
        ctx.moveTo(x, y - 6);
        ctx.lineTo(x + 5.5, y);
        ctx.lineTo(x, y + 6);
        ctx.lineTo(x - 5.5, y);
        ctx.closePath();
        ctx.fillStyle = C.orange;
        ctx.fill();
    } else if (v.state === 'moving') {
        ctx.arc(x, y, 4.2, 0, TAU);
        ctx.fillStyle = C.text2;
        ctx.fill();
    } else {
        ctx.rect(x - 4, y - 4, 8, 8);
        ctx.strokeStyle = C.text2;
        ctx.stroke();
    }
    halo(ctx, 1.4);
    return [0, 9];
}

export function drawStation(ctx, x, y) {
    ctx.beginPath();
    ctx.roundRect(x - 6.5, y - 3.8, 13, 7.6, 2);
    ctx.fillStyle = C.surface;
    ctx.fill();
    halo(ctx, 3);
    ctx.fillStyle = C.surface;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = C.text;
    ctx.stroke();
    ctx.fillStyle = C.text;
    ctx.fillRect(x - 4, y - 1, 8, 2);
    return [0, 11];
}

export function drawGenerator(ctx, g, x, y) {
    bolt(ctx, x, y, 5.5);
    halo(ctx, 3);
    if (g.state === 'producing') {
        ctx.fillStyle = C.text2;
        ctx.fill();
    } else {
        ctx.fillStyle = C.ground;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = C.text3;
        ctx.stroke();
    }
    return [0, 10];
}

/** Extractor: a small rounded badge with a glyph, so miners and pumps read as what they are. Miners point down into the
 ground, pumps and wells are a drop. Running = light badge, idle = hollow dashed, backed up = hollow solid, no power = red bolt flag. */
const extractorPaths = {};
const extractorIcon = (e) => (extractorPaths[/water|oil|well|fracking|pump/i.test(e.name) ? 'drop' : 'miner'] ??= tablerPaths(/water|oil|well|fracking|pump/i.test(e.name) ? 'droplet' : 'arrow-bar-down').map((d) => new Path2D(d)));

export function drawExtractor(ctx, e, x, y) {
    if (e.state === 'unpowered') {
        const r = flag(ctx, x, y, C.red, (hy) => {
            bolt(ctx, x, hy, 4);
            ctx.fillStyle = C.ink;
            ctx.fill();
        });
        mark(ctx, '†', x + 9, y - 10, C.red);
        return r;
    }
    const on = e.state === 'producing';
    ctx.beginPath();
    ctx.roundRect(x - 6.5, y - 6.5, 13, 13, 3);
    ctx.fillStyle = on ? C.text2 : C.ground;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = on ? C.ground : e.state === 'blocked' ? C.text2 : C.text3;
    if (!on && e.state !== 'blocked') ctx.setLineDash([2, 1.6]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.save();
    ctx.translate(x - 4.6, y - 4.6);
    ctx.scale(9.2 / 24, 9.2 / 24);
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = on ? C.ink : C.text2;
    for (const p of extractorIcon(e)) ctx.stroke(p);
    ctx.restore();
    return [0, 10];
}

/** Power switch: a small box with a connector at each end (the A side and the B side); a priority switch has a bar over it.
 Open = hollow (the two sides are apart), closed = filled. */
export function drawSwitch(ctx, sw, x, y) {
    ctx.beginPath();
    ctx.roundRect(x - 7, y - 4.5, 14, 9, 2);
    ctx.fillStyle = sw.on ? C.text2 : C.ground;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = C.text;
    ctx.stroke();
    ctx.fillStyle = C.text;
    ctx.beginPath();
    ctx.arc(x - 7, y, 1.8, 0, TAU);
    ctx.arc(x + 7, y, 1.8, 0, TAU);
    ctx.fill();
    if (sw.priority) {
        ctx.beginPath();
        ctx.moveTo(x - 5, y - 7.5);
        ctx.lineTo(x + 5, y - 7.5);
        ctx.lineWidth = 2;
        ctx.strokeStyle = C.text;
        ctx.stroke();
    }
    return [0, 10];
}

/** Power poles: a pole is a small post (dot in a ring), a wall outlet a small square with a notch, a tower a larger mast. */
export function drawPole(ctx, form, x, y) {
    if (form === 'tower') {
        ctx.beginPath();
        ctx.moveTo(x, y - 7);
        ctx.lineTo(x + 5.5, y + 5);
        ctx.lineTo(x - 5.5, y + 5);
        ctx.closePath();
        ctx.fillStyle = C.ground;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = C.text;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - 3, y + 1);
        ctx.lineTo(x + 3, y + 1);
        ctx.moveTo(x, y - 3);
        ctx.lineTo(x, y + 5);
        ctx.lineWidth = 1.3;
        ctx.stroke();
    } else if (form === 'outlet') {
        ctx.beginPath();
        ctx.rect(x - 2.5, y - 2.5, 5, 5);
        ctx.fillStyle = C.text3;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = C.ground;
        ctx.stroke();
    } else {
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, TAU);
        ctx.fillStyle = C.ground;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = C.text2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 1, 0, TAU);
        ctx.fillStyle = C.text2;
        ctx.fill();
    }
}

export function drawStorage(ctx, st, x, y) {
    ctx.beginPath();
    ctx.rect(x - 2, y - 2, 4, 4);
    ctx.fillStyle = st.full ? C.text : C.text3;
    ctx.fill();
    halo(ctx, 1.4);
    return [0, 7];
}

// One colour per player: solid mid tones, never the attention orange or the problem red.
const PLAYER_COLORS = ['#2f9e6a', '#3b82c4', '#8b5cc4', '#1fa3a3', '#d4579c', '#a3892f', '#5b6fd6', '#7aa22f'];
export const playerColor = (name = '') => {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return PLAYER_COLORS[h % PLAYER_COLORS.length];
};

/** Player: a round badge in the player's colour with a light rim and a helmeted head and shoulders. */
export function drawPlayer(ctx, p, x, y) {
    const col = playerColor(p.name);
    const R = 8;
    ctx.beginPath();
    ctx.arc(x, y, R, 0, TAU);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#f1f1f1';
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, R - 0.6, 0, TAU);
    ctx.clip();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(x - 6, y + 8);
    ctx.quadraticCurveTo(x - 6, y + 2.4, x, y + 2.4);
    ctx.quadraticCurveTo(x + 6, y + 2.4, x + 6, y + 8);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y - 0.6, 2.7, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y - 1.4, 3.7, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(x - 4.8, y - 1.5, 9.6, 1.1);
    ctx.fillStyle = col;
    ctx.fillRect(x - 0.6, y - 5, 1.2, 1.6);
    ctx.restore();
    return [0, 11];
}

/** Resource node: colour per resource, shape per form (solid circle, liquid diamond, gas square, other triangle), size per
 *  purity (Pure also gets an outer ring), a dot when a miner stands on it. A two-letter code shows once zoomed in.
 *  Returns the radius. */
export function drawNode(ctx, n, x, y, scale, col, r0, code, img) {
    const big = scale > 0.22;
    const r = big ? r0 * 1.9 : r0;
    ctx.beginPath();
    if (n.form === 'Liquid') {
        ctx.moveTo(x, y - r * 1.25);
        ctx.lineTo(x + r * 1.1, y);
        ctx.lineTo(x, y + r * 1.25);
        ctx.lineTo(x - r * 1.1, y);
        ctx.closePath();
    } else if (n.form === 'Gas') ctx.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
    else if (n.form === 'Invalid') {
        ctx.moveTo(x, y - r * 1.2);
        ctx.lineTo(x + r * 1.1, y + r * 0.8);
        ctx.lineTo(x - r * 1.1, y + r * 0.8);
        ctx.closePath();
    } else ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = C.ground;
    ctx.stroke();
    if (n.purity === 'Pure') {
        ctx.beginPath();
        ctx.arc(x, y, r + 2, 0, TAU);
        ctx.lineWidth = 1;
        ctx.strokeStyle = col;
        ctx.stroke();
    }
    if (big && img) {
        const k = r * 1.75;
        ctx.drawImage(img, x - k, y - k, k * 2, k * 2);
        code = null;
    } // the game's item image over the shape
    if (big && code) {
        ctx.fillStyle = C.ink;
        ctx.font = '700 9px Roboto, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(code, x, y + 0.5);
        ctx.textAlign = 'start';
    }
    if (n.used) {
        ctx.beginPath();
        ctx.arc(x, y - (big && code ? r + 5 : 0), big && code ? 1.8 : 1.1, 0, TAU);
        ctx.fillStyle = big && code ? C.text : C.ground;
        ctx.fill();
    }
    return r;
}

/** Hypertube entrance: a ring with a chevron. */
export function drawHyperEntrance(ctx, x, y, col) {
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, TAU);
    ctx.fillStyle = C.ground;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = col;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 1.8, y - 2.6);
    ctx.lineTo(x + 1.8, y);
    ctx.lineTo(x - 1.8, y + 2.6);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    return 6;
}

/* Zoomed out (map/zoom.js): problems of a line of machines, merged badges and their counts. */

const dot = (ctx, x, y, r, col) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = col;
    ctx.fill();
};
const circle = (ctx, x, y, r, col, w) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.lineWidth = w;
    ctx.strokeStyle = col;
    ctx.stroke();
};
const pause = (ctx, x, y, col) => {
    ctx.fillStyle = col;
    ctx.fillRect(x - 3, y - 3.5, 2.2, 7);
    ctx.fillRect(x + 0.8, y - 3.5, 2.2, 7);
};

/** A short line of machines (a doctor root cause): ring and dot. Backed-up lines: grey ring with pause bars. */
export function drawLineProblem(ctx, x, y, kind, col) {
    circle(ctx, x, y, 9.5, C.ground, 5);
    dot(ctx, x, y, 9.5, C.ground);
    circle(ctx, x, y, 9.5, col, 2.5);
    if (kind === 'backed') pause(ctx, x, y, col); else dot(ctx, x, y, 3, col);
    return [0, 12];
}

/** The count on a badge or icon: a pill centred on x, y. */
export function drawCount(ctx, x, y, n, fill) {
    const t = n > 99 ? '99+' : String(n);
    ctx.font = '700 11px Roboto, sans-serif';
    const w = Math.max(16, ctx.measureText(t).width + 8);
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 8, w, 16, 8);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.ground;
    ctx.stroke();
    ctx.fillStyle = C.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, x, y + 0.5);
    ctx.textAlign = 'start';
}

const square = (ctx, x, y, stroke, w) => {
    ctx.beginPath();
    ctx.roundRect(x - 11, y - 11, 22, 22, 4);
    ctx.fillStyle = C.raised;
    ctx.fill();
    ctx.lineWidth = w;
    ctx.strokeStyle = stroke;
    ctx.stroke();
};

/** Merged machines ('m'), generators ('g') or storage ('s'): a grey badge with the count. */
export function drawBadge(ctx, x, y, kind, n) {
    square(ctx, x, y, C.line, 1.2);
    if (kind === 'g') {
        bolt(ctx, x, y, 6.5);
        ctx.fillStyle = C.text2;
        ctx.fill();
    } else if (kind === 's') {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = C.text2;
        ctx.strokeRect(x - 6, y - 4, 12, 8);
    } else dot(ctx, x, y, 4.5, C.text2);
    drawCount(ctx, x + 11, y - 11, n, C.text);
}

/** Merged problems: red with † when one of them is no power or a derailed train, grey when all are backed up. */
export function drawProblemBadge(ctx, x, y, n, kind) {
    const col = kind === 'red' ? C.red : kind === 'backed' ? C.text2 : C.orange;
    square(ctx, x, y, col, 2);
    if (kind === 'red') {
        ctx.textAlign = 'center';
        mark(ctx, '†', x, y + 5, col);
        ctx.textAlign = 'start';
    } else if (kind === 'backed') pause(ctx, x, y, col);
    else {
        circle(ctx, x, y, 5.5, col, 1.5);
        dot(ctx, x, y, 2, col);
    }
    drawCount(ctx, x + 11, y - 11, n, col);
}
