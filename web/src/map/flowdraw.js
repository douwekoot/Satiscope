// Predicted speed layer on the map canvas: belts by how full they run, a gauge per machine, and the way to a cause.
import {C} from '../theme.js';
import {drawMachine} from './markers.js';
import {loadOf} from './flowcore.js';

const TAU = 6.2832;
// Belts in four steps of brightness and width: [load from, width, colour].
const LOADS = [[0, 1.1, C.line], [0.02, 1.5, C.text4], [0.5, 1.9, C.text3], [0.95, 2.4, C.text]];
const CAUSE = [3, C.orange]; // a belt that holds machines back

/** The path of lines (flat metre paths) on screen, skipping points under a pixel apart. */
function trace(paths, {sx, sy}) {
    const out = new Path2D();
    for (const p of paths) {
        if (p.length < 4) continue;
        let lx = sx(p[0]);
        let ly = sy(p[1]);
        out.moveTo(lx, ly);
        for (let i = 2; i + 1 < p.length; i += 2) {
            const x = sx(p[i]);
            const y = sy(p[i + 1]);
            if (i < p.length - 2 && Math.abs(x - lx) + Math.abs(y - ly) < 0.7) continue;
            out.lineTo(x, y);
            lx = x;
            ly = y;
        }
    }
    return out;
}

const stroke = (ctx, path, width, color, alpha = 1, dash = []) => {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.setLineDash(dash);
    ctx.stroke(path);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
};

/** Every belt by its load; the picked one and the lit way go on top (drawFlowWay). t: { sx, sy, boxInView, alpha }. */
export function drawFlowBelts(ctx, F, t) {
    const by = LOADS.map(() => []);
    const causes = [];
    for (const b of F.belts) {
        if (!t.boxInView(b.box)) continue;
        if (b.cause) {
            causes.push(b.p);
            continue;
        }
        const load = loadOf(b);
        let k = 0;
        while (k + 1 < LOADS.length && load >= LOADS[k + 1][0]) k++;
        by[k].push(b.p);
    }
    by.forEach((paths, k) => {
        if (!paths.length) return;
        const path = trace(paths, t);
        if (t.casing) stroke(ctx, path, LOADS[k][1] + 2, C.ground, t.alpha * 0.7);
        stroke(ctx, path, LOADS[k][1], LOADS[k][2], t.alpha, k ? [] : [2, 3]);
    });
    if (causes.length) stroke(ctx, trace(causes, t), ...CAUSE, t.alpha);
}

/** The way to a cause: belts and pipes in orange, a train ride as a dashed line. */
export function drawFlowWay(ctx, F, way, t) {
    const solid = trace([...[...way.belts].map((i) => F.belts[i].p), ...[...way.pipes].map((id) => F.pipes[id] ?? [])], t);
    const rides = trace(way.trains.map(([a, b]) => [...(F.spots[a] ?? []), ...(F.spots[b] ?? [])]), t);
    stroke(ctx, solid, 5, C.ground);
    stroke(ctx, solid, 3, C.orange);
    stroke(ctx, rides, 4, C.ground);
    stroke(ctx, rides, 2, C.orange, 1, [7, 5]);
}

/**
 * One machine as a gauge: the fill is its speed. Held back = orange with square corners, waiting = grey and round,
 * off = dashed, without a prediction = a hollow dot; no power keeps the map's own sign. Returns [dy, r] for a ring.
 */
export function drawGauge(ctx, u, x, y, scale) {
    if (u.state === 'unpowered') return drawMachine(ctx, {state: 'unpowered'}, x, y, scale);
    if (u.state === 'none') {
        ctx.beginPath();
        ctx.arc(x, y, 2.6, 0, TAU);
        ctx.fillStyle = C.ground;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = C.text4;
        ctx.stroke();
        return [0, 7];
    }
    const k = Math.max(0.45, Math.min(1, scale / 1.6));
    const w = 9 * k;
    const h = 14 * k;
    const r = u.state === 'waiting' ? w / 2 : 1.5 * k;
    const col = u.state === 'slow' ? C.orange : u.state === 'waiting' ? C.text3 : u.state === 'off' ? C.text4 : C.text2;
    const shape = () => {
        ctx.beginPath();
        ctx.roundRect(x - w / 2, y - h / 2, w, h, r);
    };
    shape();
    ctx.lineWidth = 3;
    ctx.strokeStyle = C.ground;
    ctx.stroke();
    ctx.fillStyle = C.ground;
    ctx.fill();
    if (u.state !== 'off' && u.rate > 0) {
        const fill = u.state === 'full' ? 1 : u.rate;
        ctx.save();
        ctx.clip();
        ctx.fillStyle = col;
        ctx.fillRect(x - w / 2, y + h / 2 - h * fill, w, h * fill);
        ctx.restore();
    }
    shape();
    ctx.lineWidth = Math.max(1, 1.4 * k);
    ctx.strokeStyle = col;
    if (u.state === 'off') ctx.setLineDash([2, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
    return [0, h / 2 + 3];
}

/** Where a cause sits, and the steps of one machine's way as numbers. */
export function drawFlowMarks(ctx, F, way, {sx, sy}) {
    for (const [mx, my] of way.marks) {
        const x = sx(mx);
        const y = sy(my);
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, TAU);
        ctx.lineWidth = 5;
        ctx.strokeStyle = C.ground;
        ctx.stroke();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = C.orange;
        ctx.stroke();
    }
    if (way.order.length < 2) return;
    ctx.font = '700 11px Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const taken = [];
    way.order.forEach((id, i) => {
        const u = F.unitById.get(id);
        if (!u) return;
        const x = sx(u.xy[0]) - 15;
        const y = sy(u.xy[1]) - 9;
        if (i && i < way.order.length - 1 && taken.some(([a, b]) => Math.hypot(a - x, b - y) < 17)) return; // the ends always show
        taken.push([x, y]);
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, TAU);
        ctx.fillStyle = C.orange;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = C.ground;
        ctx.stroke();
        ctx.fillStyle = C.ink;
        ctx.fillText(String(i + 1), x, y + 0.5);
    });
    ctx.textAlign = 'start';
}
