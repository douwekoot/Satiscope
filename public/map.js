// Canvas map: pan (drag / arrow keys), zoom (wheel / pinch / + -), click or Enter for details, toggleable layers.
// Data: /api/static (geometry), /api/live (machines, trains, players), /api/status (health), /api/events (SSE).
'use strict';

// Game world bounds (cm) covered by the 5000 x 5000 in-game map image.
const WORLD = {x0: -324698.832, x1: 425301.832, y0: -375000, y1: 375000};

const LAYERS = [
    // key, label, kind: 'line' | 'point' | 'area', colour token (null: coloured per item)
    ['areas', 'Work areas', 'area', '--text', false],
    ['powerLines', 'Power lines', 'line', '--m-power', false],
    ['pipes', 'Pipes', 'line', '--m-pipe', true],
    ['belts', 'Belts', 'line', '--m-belt', true],
    ['rails', 'Rails', 'line', '--m-rail', true],
    ['hypertubes', 'Hypertubes', 'line', '--m-tube', true],
    ['resourceNodes', 'Resource nodes', 'point', '--m-node', true],
    ['powerPoles', 'Power poles', 'point', '--m-pole', false],
    ['hyperEntrances', 'Hypertube entrances', 'point', '--m-tube', true],
    ['storage', 'Storage', 'point', '--m-storage', true],
    ['stations', 'Train stations', 'point', '--text', true],
    ['generators', 'Generators', 'point', null, true],
    ['extractors', 'Extractors', 'point', null, true],
    ['factories', 'Factories', 'point', null, true],
    ['trains', 'Trains', 'point', '--text', true],
    ['players', 'Player', 'point', '--text', true],
];
// Machine states: colour AND shape, so a state reads without hue. Marks match the sheet and the notes.
const STATES = [
    ['producing', 'Producing', '--m-producing', 'dot', ''],
    ['blocked', 'Backed up, output full', '--m-blocked', 'target', ''],
    ['idle', 'Idle, no input', '--m-idle', 'ring', ''],
    ['paused', 'Paused', '--m-paused', 'square', ''],
    ['unpowered', 'No power', '--fault', 'dot', MARKS.power],
    ['off', 'Not configured', '--m-off', 'small', ''],
];
const STATE = Object.fromEntries(STATES.map(([k, label, token, shape, mark]) => [k, {label, token, shape, mark}]));
const PURITY_SIZE = {Impure: 2.5, Normal: 3.5, Pure: 4.5};
const MACHINE_LAYERS = ['factories', 'extractors'];
// Work phases; the server sends them with labels for the configured plan (src/areas.js phasesOf). Fallback:
const PHASES = [
    ['power', 'Power: own circuit and battery bank per factory'],
    ['floors', 'Clear unused floors and storage'],
    ['stock', 'Outposts'],
    ['ore', 'Miners: connect idle ones, replace Mk.1'],
    ['fix', 'Fix inefficient factories'],
];
const AREA_PAD = 2500; // world units (25 m) around the outermost machine

const store = {
    get(k, d) {
        try {
            const v = localStorage.getItem(k);
            return v === null ? d : JSON.parse(v);
        } catch {
            return d;
        }
    },
    set(k, v) {
        try {
            localStorage.setItem(k, JSON.stringify(v));
        } catch { /* ignore */
        }
    },
};
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
};

const canvas = $('map');
const ctx = canvas.getContext('2d');
const data = {static: {}, live: {}};
const on = {...Object.fromEntries(LAYERS.map(([k, , , , d]) => [k, d])), ...store.get('layers', {})};
const hiddenKinds = new Set(store.get('hiddenKinds', []));
let view = store.get('view2', null); // v2: centred beside the sheet. { cx, cy, scale } scale = px per world unit
let autoView = !view; // true until the user pans or zooms: keep fitting to the data and the window
let dirty = true;
let selected = null;
let focus = null; // id of the sheet row whose things are highlighted on the map
let status = {};
let prevOnline = false;
let staticError = ''; // why /api/static failed, shown in the source title and the Notes empty line
let T = {}; // resolved colour tokens

// ---------- theme ----------
function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const keys = ['--ink', '--text', '--muted', '--attn', '--fault', '--m-water', '--m-land-lo', '--m-land-hi', '--m-node',
        ...LAYERS.map((l) => l[3]).filter(Boolean), ...STATES.map((s) => s[2])];
    T = Object.fromEntries(keys.map((k) => [k, cs.getPropertyValue(k).trim()]));
}

const hexRgb = (h) => {
    const s = h.replace('#', '');
    return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
};

// ---------- world background ----------
// The in-game map, re-inked into the sheet's palette once per theme: water and void go deep, land lifts by brightness.
// Decoding and re-inking (16M pixels) run in a worker (ink.js), so the page stays responsive while it loads.
let worldBg = null;
let worldBlob = null;
let inkSeq = 0;
const inker = new Worker('ink.js');
inker.onmessage = ({data: d}) => {
    if (d.seq !== inkSeq) {
        d.bitmap?.close();
        return;
    } // a newer theme is on its way
    if (d.error) {
        console.warn('World map:', d.error);
        return;
    }
    worldBg?.close?.();
    worldBg = d.bitmap;
    dirty = true;
};
// Optional image: `npm run map:fetch`; without it the map draws on the plain ground.
fetch('assets/world-map.jpg').then((r) => (r.ok ? r.blob() : null)).then((b) => {
    worldBlob = b;
    inkWorld();
}).catch(() => {
});

function inkWorld() {
    if (!worldBlob || !T['--m-water']) return;
    inker.postMessage({
        seq: ++inkSeq, blob: worldBlob, size: 4096,
        water: hexRgb(T['--m-water']), lo: hexRgb(T['--m-land-lo']), hi: hexRgb(T['--m-land-hi'])
    });
}

// ---------- view ----------
function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (autoView) fit();
    dirty = true;
}

// Leave room for the sheet when centring, so fitted content is not hidden under it.
// On wide screens the sheet sits left; on narrow screens it sits on top.
const narrow = () => innerWidth <= 760;
const sheetInset = () => ($('sheet').hidden || narrow() ? 0 : $('sheet').offsetWidth);
const sheetTop = () => ($('sheet').hidden || !narrow() ? 0 : $('sheet').offsetHeight);
const midX = () => sheetInset() + (innerWidth - sheetInset()) / 2;
const midY = () => sheetTop() + (innerHeight - sheetTop()) / 2;
const sx = (x) => (x - view.cx) * view.scale + midX();
const sy = (y) => (y - view.cy) * view.scale + midY();
const wx = (px) => (px - midX()) / view.scale + view.cx;
const wy = (py) => (py - midY()) / view.scale + view.cy;

// Offline players (FRM says online: false) are left off the map entirely. Save players carry no flag and stay.
const listOf = (key) => {
    const list = data.static[key] || data.live[key] || [];
    return key === 'players' ? list.filter((p) => p.online !== false) : list;
};

// Fit to everything, or only to the given points (a focused row), never closer than the Player zoom.
function fit(only = null) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const grow = (x, y) => {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
    };
    if (only) for (const p of only) grow(p.x, p.y);
    else {
        for (const [k, , kind] of LAYERS) {
            for (const p of listOf(k)) {
                if (p.path) grow(p.path[0], p.path[1]); else grow(p.x, p.y);
            }
        }
    }
    if (x0 === Infinity) ({x0, y0, x1, y1} = WORLD);
    const pad = narrow() ? 20 : 48, w = innerWidth - sheetInset(), h = innerHeight - sheetTop() - (narrow() ? 56 : 0);
    const scale = Math.min((w - 2 * pad) / Math.max(1, x1 - x0), (h - 2 * pad) / Math.max(1, y1 - y0));
    view = {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale: only ? Math.min(scale, 0.02) : scale};
    dirty = true;
}

let saveTimer;

function saveView() {
    autoView = false;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.set('view2', view), 300);
}

function zoomAt(px, py, factor) {
    const x = wx(px), y = wy(py);
    view.scale = Math.min(2, Math.max(1e-4, view.scale * factor));
    view.cx = x - (px - midX()) / view.scale;
    view.cy = y - (py - midY()) / view.scale;
    saveView();
    dirty = true;
}

function pan(dx, dy) {
    view.cx -= dx / view.scale;
    view.cy -= dy / view.scale;
    saveView();
    dirty = true;
}

// ---------- drawing ----------
function lineBox(l) {
    if (!l.box) {
        let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
        for (let i = 0; i < l.path.length; i += 2) {
            x0 = Math.min(x0, l.path[i]);
            x1 = Math.max(x1, l.path[i]);
            y0 = Math.min(y0, l.path[i + 1]);
            y1 = Math.max(y1, l.path[i + 1]);
        }
        l.box = [x0, y0, x1, y1];
    }
    return l.box;
}

const MIN_STEP = 0.7; // px: line points closer than this to the previous drawn point are skipped
const kindVisible = (p) => !p.kind || !hiddenKinds.has(p.kind);
const zoomK = () => Math.min(2.2, Math.max(0.8, view.scale * 400));

function pointSize(key, p) {
    const z = zoomK();
    if (key === 'resourceNodes') return (PURITY_SIZE[p.purity] || 3.5) * z;
    if (key === 'players') return 8;
    if (key === 'trains') return 5.5;
    if (key === 'powerPoles') return 1.4 * z;
    if (key === 'stations') return 4.5 * z;
    if (key === 'storage') return 2.4 * z;
    return 3 * z;
}

const stuckTrains = () => new Set([...(status.health?.trains?.stuck || []), ...(status.health?.trains?.derailed || [])]);
const newlyFull = () => new Set(status.health?.storageNew || []);

// ---------- focus: a sheet row highlights its things on the map ----------
// Row id -> which layers to look in and which items match. Same rules as the counts in the sheet.
const FOCUS = {
    ...Object.fromEntries(STATES.map(([k]) => [`st-${k}`, {
        keys: MACHINE_LAYERS,
        test: (p) => (p.state || 'off') === k
    }])),
    'lg-moving': {keys: ['trains'], test: (p) => Math.abs(p.speed || 0) > 1},
    'lg-stopped': {keys: ['trains'], test: (p, s) => p.derailed || s.stuck.has(p.id) || s.stuck.has(p.name)},
    'lg-new': {keys: ['storage'], test: (p, s) => s.filled.has(p.id)},
    'lg-full': {keys: ['storage'], test: (p, s) => s.full.has(p.id)},
};
// Floor rows of the floor-stack section add their own entries (fl-<area>-<i>) when the Work sheet renders.
const syncFloorFocus = () => {
    for (const n of document.querySelectorAll('[data-focus]')) n.classList.toggle('on', n.dataset.focus === focus);
};

function focusTest() {
    const f = FOCUS[focus];
    if (!f) return null;
    const s = {stuck: stuckTrains(), filled: newlyFull(), full: new Set(status.health?.storageFullIds || [])};
    return {keys: f.keys, test: (p) => f.test(p, s)};
}

function setFocus(id) {
    focus = focus === id ? null : id;
    for (const tr of document.querySelectorAll('tr.pick')) tr.setAttribute('aria-pressed', String(tr.id === focus));
    syncFloorFocus();
    const fx = focusTest();
    if (fx && view) {
        // Bring the matches into view only when none is on screen already; otherwise leave the view alone.
        const pts = fx.keys.flatMap((k) => listOf(k).filter(fx.test));
        const onScreen = (p) => sx(p.x) >= sheetInset() && sx(p.x) <= innerWidth && sy(p.y) >= sheetTop() && sy(p.y) <= innerHeight;
        if (pts.length && !pts.some(onScreen)) {
            fit(pts);
            saveView();
        }
    }
    dirty = true;
}

function drawPlayer(x, y, r) {
    ctx.save();
    const a = ctx.globalAlpha; // dimmed while a sheet row is focused
    ctx.globalAlpha = a * 0.16;
    ctx.fillStyle = T['--text'];
    ctx.beginPath();
    ctx.arc(x, y, r * 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = a;
    ctx.lineWidth = 2;
    ctx.strokeStyle = T['--text'];
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y - r * 1.4);
    ctx.lineTo(x + r, y + r);
    ctx.lineTo(x, y + r * 0.45);
    ctx.lineTo(x - r, y + r);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = T['--ink'];
    ctx.stroke();
    ctx.fillStyle = T['--text'];
    ctx.fill();
    ctx.restore();
}

function drawMark(x, y, r, mark, alpha = 1) {
    ctx.globalAlpha = alpha;
    ctx.font = `800 ${Math.round(12 + zoomK() * 2)}px Archivo, "Segoe UI", sans-serif`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = T['--ink'];
    ctx.strokeText(mark, x + r + 2, y - r - 1);
    ctx.fillStyle = T['--attn'];
    ctx.fillText(mark, x + r + 2, y - r - 1);
    ctx.globalAlpha = 1;
}

const TOKEN = Object.fromEntries(LAYERS.map(([k, , , token]) => [k, token]));

function drawPoint(key, token, p, marks, stuck, filled) {
    const x = sx(p.x), y = sy(p.y), r = pointSize(key, p);
    if (key === 'players') {
        drawPlayer(x, y, r);
        return;
    }
    if (key === 'trains') {
        const bad = p.derailed || stuck.has(p.id) || stuck.has(p.name);
        ctx.beginPath();
        ctx.moveTo(x, y - r);
        ctx.lineTo(x + r, y);
        ctx.lineTo(x, y + r);
        ctx.lineTo(x - r, y);
        ctx.closePath();
        ctx.fillStyle = p.derailed ? T['--fault'] : T['--text'];
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = T['--ink'];
        ctx.stroke();
        if (bad) marks.push([x, y, r, MARKS.train, ctx.globalAlpha]);
        return;
    }
    if (key === 'stations') {
        ctx.fillStyle = T['--ink'];
        ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = T['--text'];
        ctx.strokeRect(x - r, y - r, 2 * r, 2 * r);
        return;
    }
    if (key === 'storage') {
        // Unused storage (empty, or unchanged for 30+ min) is drawn hollow: same square, no fill.
        if (p.use) {
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = T[token];
            ctx.strokeRect(x - r + 0.6, y - r + 0.6, 2 * r - 1.2, 2 * r - 1.2);
        } else {
            ctx.fillStyle = T[token];
            ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
        }
        if (filled.has(p.id)) marks.push([x, y, r, MARKS.storage, ctx.globalAlpha]);
        return;
    }
    if (key === 'resourceNodes') {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = T['--m-node'];
        ctx.fill();
        if (p.exploited) {
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = T['--text'];
            ctx.stroke();
        }
        return;
    }
    if (key === 'generators' || MACHINE_LAYERS.includes(key)) {
        const st = STATE[p.state] || STATE.off;
        const c = T[st.token];
        if (st.shape === 'ring') {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = c;
            ctx.stroke();
        } else if (st.shape === 'target') {
            ctx.beginPath();
            ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
            ctx.fillStyle = c;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(x, y, r + 0.5, 0, Math.PI * 2);
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = c;
            ctx.stroke();
        } else if (st.shape === 'square') {
            ctx.fillStyle = c;
            ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
        } else {
            ctx.beginPath();
            ctx.arc(x, y, st.shape === 'small' ? r * 0.6 : r, 0, Math.PI * 2);
            ctx.fillStyle = c;
            ctx.fill();
        }
        if (p.state === 'unpowered') marks.push([x, y, r, st.mark, ctx.globalAlpha]);
        return;
    }
    ctx.fillStyle = T[token];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
}

const areaBox = (a) => [a.box[0] - AREA_PAD, a.box[1] - AREA_PAD, a.box[2] + AREA_PAD, a.box[3] + AREA_PAD];
// Checked-off work tasks, kept in this browser. Area ids renumber and task text carries live numbers, so a check
// stores the task key plus the area's centre and matches any area whose box (plus 150 m) holds that centre.
const CHECK_PAD = 15000;
let checks = store.get('workChecks', []);
const checkOf = (a, t) => {
    const [x0, y0, x1, y1] = areaBox(a);
    return checks.find((c) => c.key === t.key && c.x >= x0 - CHECK_PAD && c.x <= x1 + CHECK_PAD && c.y >= y0 - CHECK_PAD && c.y <= y1 + CHECK_PAD);
};
const isDone = (a, t) => !!t.key && !!checkOf(a, t);
const openTasks = (a) => (a.tasks || []).filter((t) => !isDone(a, t));

function setDone(a, t, done) {
    checks = checks.filter((c) => c !== checkOf(a, t));
    if (done) checks.push({key: t.key, x: a.x, y: a.y, at: Date.now()});
    store.set('workChecks', checks);
    workKey = '';
    renderWork();
    if (selected?.key === 'areas') showDetails();
    dirty = true;
}

// Live data is the truth: a check whose task the data no longer reports is dropped, so a problem that comes back shows again.
function pruneChecks(areas) {
    if (!status.online || !areas.length) return;
    const keep = checks.filter((c) => areas.some((a) => (a.tasks || []).some((t) => checkOf(a, t) === c)));
    if (keep.length !== checks.length) {
        checks = keep;
        store.set('workChecks', checks);
    }
}

// Area label above the box's top-left corner: code, name, open task count. Paper ink on an ink knock-out.
function drawAreaLabel(x, y, a) {
    const n = openTasks(a).length;
    const text = `${a.id}  ${a.name}${n ? `  ·  ${n}` : ''}`;
    ctx.font = `700 ${n ? 12 : 11}px Archivo, "Segoe UI", sans-serif`;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = T['--ink'];
    ctx.strokeText(text, x, y - 5);
    ctx.fillStyle = n ? T['--text'] : T['--muted'];
    ctx.fillText(text, x, y - 5);
}

function draw() {
    dirty = false;
    ctx.fillStyle = T['--m-water'] || '#000'; // open sea beyond the image edge, so the image has no visible seam
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    if (!view) return;
    if (worldBg) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(worldBg, sx(WORLD.x0), sy(WORLD.y0), (WORLD.x1 - WORLD.x0) * view.scale, (WORLD.y1 - WORLD.y0) * view.scale);
    }
    const vx0 = wx(-20), vy0 = wy(-20), vx1 = wx(innerWidth + 20), vy1 = wy(innerHeight + 20);
    const lw = Math.min(3, Math.max(0.6, view.scale * 150));
    const marks = [];
    const labels = [];
    const stuck = stuckTrains();
    const filled = newlyFull();
    const fx = focusTest();
    ctx.globalAlpha = fx ? 0.3 : 1; // a focused row dims everything it does not match
    for (const [key, , kind, token] of LAYERS) {
        if (!on[key]) continue;
        const list = listOf(key);
        if (kind === 'area') {
            for (const a of list) {
                const [x0, y0, x1, y1] = areaBox(a);
                if (x1 < vx0 || x0 > vx1 || y1 < vy0 || y0 > vy1) continue;
                const work = openTasks(a).length > 0;
                ctx.save();
                ctx.strokeStyle = T['--text'];
                ctx.globalAlpha = work ? 0.85 : 0.4;
                ctx.lineWidth = 1;
                ctx.setLineDash(work ? [] : [3, 4]);
                ctx.strokeRect(Math.round(sx(x0)) + 0.5, Math.round(sy(y0)) + 0.5, Math.round((x1 - x0) * view.scale), Math.round((y1 - y0) * view.scale));
                ctx.restore();
                labels.push([sx(x0), sy(y0), a]);
            }
            continue;
        }
        if (kind === 'line') {
            ctx.strokeStyle = T[token];
            ctx.lineWidth = key === 'rails' ? lw * 1.6 : lw;
            // Zoomed out, thousands of belt points share a pixel: skip points closer than MIN_STEP px to the last one
            // drawn (the end point always stays), so the stroke looks the same at a fraction of the cost.
            const k = view.scale, ox = midX() - view.cx * k, oy = midY() - view.cy * k;
            ctx.beginPath();
            for (const l of list) {
                const [x0, y0, x1, y1] = lineBox(l);
                if (x1 < vx0 || x0 > vx1 || y1 < vy0 || y0 > vy1) continue;
                const p = l.path, n = p.length;
                let lx = p[0] * k + ox, ly = p[1] * k + oy;
                ctx.moveTo(lx, ly);
                for (let i = 2; i < n; i += 2) {
                    const x = p[i] * k + ox, y = p[i + 1] * k + oy;
                    if (i < n - 2 && Math.abs(x - lx) + Math.abs(y - ly) < MIN_STEP) continue;
                    ctx.lineTo(x, y);
                    lx = x;
                    ly = y;
                }
            }
            ctx.stroke();
            continue;
        }
        for (const p of list) {
            if (p.x < vx0 || p.x > vx1 || p.y < vy0 || p.y > vy1 || !kindVisible(p)) continue;
            if (fx && fx.keys.includes(key) && fx.test(p)) continue; // drawn on top, undimmed, below
            drawPoint(key, token, p, marks, stuck, filled);
        }
    }
    ctx.globalAlpha = 1;
    // Focused row: its matches at full strength with a paper ring, even when their layer or type is hidden.
    const rings = [];
    if (fx) {
        for (const key of fx.keys) {
            for (const p of listOf(key)) {
                if (p.x < vx0 || p.x > vx1 || p.y < vy0 || p.y > vy1 || !fx.test(p)) continue;
                drawPoint(key, TOKEN[key], p, marks, stuck, filled);
                rings.push([sx(p.x), sy(p.y), pointSize(key, p) + 5]);
            }
        }
    }
    for (const m of marks) drawMark(...m);
    for (const l of labels) drawAreaLabel(...l);
    if (rings.length) {
        ctx.beginPath();
        for (const [x, y, r] of rings) {
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.lineWidth = 4;
        ctx.strokeStyle = T['--ink'];
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.strokeStyle = T['--text'];
        ctx.stroke();
    }
    if (alertMarks.length) {
        // The shown alert's things: a wide double ring each, in the selection's ink and paper, so they read at any zoom.
        ctx.beginPath();
        for (const p of alertMarks) {
            ctx.moveTo(sx(p.x) + 15, sy(p.y));
            ctx.arc(sx(p.x), sy(p.y), 15, 0, Math.PI * 2);
        }
        ctx.lineWidth = 6;
        ctx.strokeStyle = T['--ink'];
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = T['--text'];
        ctx.stroke();
    }
    if (selected?.key === 'areas') {
        const [x0, y0, x1, y1] = areaBox(selected.item);
        ctx.strokeStyle = T['--text'];
        ctx.lineWidth = 2;
        ctx.strokeRect(sx(x0) - 1, sy(y0) - 1, (x1 - x0) * view.scale + 2, (y1 - y0) * view.scale + 2);
    } else if (selected && selected.key !== 'alert') {
        ctx.strokeStyle = T['--text'];
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (selected.item.path) {
            const p = selected.item.path;
            ctx.moveTo(sx(p[0]), sy(p[1]));
            for (let i = 2; i < p.length; i += 2) ctx.lineTo(sx(p[i]), sy(p[i + 1]));
        } else {
            ctx.arc(sx(selected.item.x), sy(selected.item.y), 11, 0, Math.PI * 2);
        }
        ctx.stroke();
    }
}

(function loop() {
    if (dirty && T['--ink']) draw();
    requestAnimationFrame(loop);
})();

// ---------- picking ----------
function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function pick(px, py, reach = 0) {
    let best = null;
    // Points first (top layers last in LAYERS, so iterate in reverse), then lines.
    for (const [key, , kind] of [...LAYERS].reverse()) {
        if (!on[key] || kind !== 'point') continue;
        for (const p of listOf(key)) {
            if (!kindVisible(p)) continue;
            const d = Math.hypot(sx(p.x) - px, sy(p.y) - py);
            if (d <= Math.max(8, pointSize(key, p) + 3, reach) && (!best || d < best.d)) best = {key, item: p, d};
        }
        if (best) return best;
    }
    let area = null;
    if (on.areas) {
        // A label wins outright; otherwise the smallest box around the point, after lines.
        const x = wx(px), y = wy(py);
        for (const a of listOf('areas')) {
            const [x0, y0, x1, y1] = areaBox(a);
            const onLabel = px >= sx(x0) && px <= sx(x0) + 180 && py >= sy(y0) - 18 && py <= sy(y0);
            if (onLabel) return {key: 'areas', item: a, d: 0};
            if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
                const size = (x1 - x0) * (y1 - y0);
                if (!area || size < area.size) area = {key: 'areas', item: a, d: 0, size};
            }
        }
    }
    for (const [key, , kind] of [...LAYERS].reverse()) {
        if (!on[key] || kind !== 'line') continue;
        const r = Math.max(5, reach) / view.scale, x = wx(px), y = wy(py); // reach in world units, for a quick box test
        for (const l of data.static[key] || []) {
            const [x0, y0, x1, y1] = lineBox(l);
            if (x < x0 - r || x > x1 + r || y < y0 - r || y > y1 + r) continue;
            for (let i = 2; i < l.path.length; i += 2) {
                const d = segDist(px, py, sx(l.path[i - 2]), sy(l.path[i - 1]), sx(l.path[i]), sy(l.path[i + 1]));
                if (d <= Math.max(5, reach) && (!best || d < best.d)) best = {key, item: l, d};
            }
        }
        if (best) return best;
    }
    return area;
}

const LAYER_NAME = Object.fromEntries(LAYERS.map(([k, label]) => [k, label]));

function areaRows(a) {
    const rows = [];
    const add = (k, v, cls = '') => v !== undefined && v !== null && v !== '' && rows.push([k, String(v), cls]);
    const ROLE = {production: 'Production', power: 'Power plant', mining: 'Mining outpost'};
    add('Area', `${a.id} · ${a.hub ? 'Hub' : ROLE[a.role] || a.role}`);
    const c = a.counts || {};
    const parts = STATES.filter(([k]) => c[k]).map(([k, label]) => `${c[k]} ${label.split(',')[0].toLowerCase()}`);
    if (a.machines) add('Machines', `${a.machines}${parts.length ? `: ${parts.join(', ')}` : ''}`, c.unpowered ? 'fault' : '');
    if (a.productivityPct !== null && a.productivityPct !== undefined && a.factories) add('Productive', `${a.productivityPct}% average, ${a.starved} of ${a.factories} short of input`);
    if (a.generators) add('Generators', `${a.generators}, ${fmtInt(a.genMw)} MW capacity`);
    if (a.peakMw) add('Power', `${fmtInt(a.mw)} MW now, ${fmtInt(a.peakMw)} MW peak`);
    if (a.floors?.length > 1) {
        add('Floors', a.floors.map((f) => {
            const parts = [f.machines && `${f.producing}/${f.machines} producing`, f.storages && `${f.storageEmpty + f.storageStale}/${f.storages} storage unused`].filter(Boolean);
            return `${f.name ? `${f.number} ${f.name}` : `${f.heightM} m`}: ${parts.join(', ')}`;
        }).join(' · '));
    }
    const st = a.storage;
    if (st?.storages) add('Storage', `${st.storages}, ${st.storageEmpty + st.storageStale} unused (${st.storageEmpty} empty, ${st.storageStale} unchanged)`);
    if (a.makes?.length) add('Makes', a.makes.join(', '));
    if (a.takes?.length) add('Takes in', a.takes.join(', '));
    if (a.role === 'production' && !a.hub && a.flows) {
        const per = (n) => n.toLocaleString('en-US', {maximumFractionDigits: 1});
        a.flows.recipes.forEach((l, i) => rows.push([i ? '' : 'Recipes', `${l.count} × ${l.kind}: ${l.recipe}, ${per(l.perMin)}/min`, '']));
        add('Needs', a.flows.in.map((x) => `${x.name} ${per(x.perMin)}`).join(', '));
        add('Delivers', a.flows.out.map((x) => `${x.name} ${per(x.perMin)}`).join(', '));
    }
    (a.tasks || []).forEach((t, i) => rows.push([i ? '' : 'To do', isDone(a, t) ? `Done: ${t.text}` : t.text, isDone(a, t) ? 'task done' : 'task']));
    if (!a.tasks?.length) add('To do', 'Nothing for this area.');
    add('Position', `${Math.round(a.x / 100)} m, ${Math.round(a.y / 100)} m`);
    return rows;
}

function detailRows({key, item: p, alert}) {
    if (key === 'areas') return areaRows(p);
    if (key === 'alert') return alertRows(alert);
    const rows = alert ? alertRows(alert) : [];
    const add = (k, v, cls = '') => v !== undefined && v !== null && v !== '' && rows.push([k, String(v), cls]);
    add('Layer', LAYER_NAME[key]);
    if (p.recipe) add('Recipe', p.recipe);
    if (p.state) add('State', STATE[p.state]?.label || p.state, p.state === 'unpowered' ? 'fault' : '');
    if (p.productivity !== undefined) add('Productivity', `${p.productivity}%`);
    if (p.speed !== undefined && key !== 'trains') add('Clock speed', `${p.speed}%`);
    if (p.load !== undefined) add('Load', `${p.load}%`);
    if (p.purity) add('Purity', p.purity);
    if (p.exploited !== undefined) add('Exploited', p.exploited ? 'Yes' : 'No');
    if (p.slots) add('Slots used', `${p.used} of ${p.slots}`);
    if (key === 'storage' && p.unchangedMin !== undefined) {
        add('Use', p.use === 'empty' ? 'Empty: unused' : p.use === 'stale' ? `Unused: unchanged for ${fmtInt(p.unchangedMin)} min`
            : p.unchangedMin ? `In use, last change ${fmtInt(p.unchangedMin)} min ago` : 'In use');
    }
    if (p.contents?.length) add('Contents', p.contents.join(', '));
    if (key === 'trains') {
        add('Heading to', p.to);
        add('Speed', `${p.speed} km/h`);
        if (p.derailed) add('Status', 'Derailed', 'fault');
        else if (p.docked) add('Status', 'Docked');
        else if (stuckTrains().has(p.id)) add('Status', 'Stopped', 'fault');
    }
    if (p.ipm) add('Items per min', Math.round(p.ipm));
    if (p.hp !== undefined) add('Health', p.hp);
    if (p.x !== undefined) add('Position', `${Math.round(p.x / 100)} m, ${Math.round(p.y / 100)} m`);
    return rows;
}

function showDetails() {
    const box = $('details');
    box.hidden = !selected;
    if (!selected) return;
    $('detailsTitle').textContent = selected.alert?.title || selected.item.name || LAYER_NAME[selected.key];
    $('detailsBody').replaceChildren(...detailRows(selected).map(([k, v, cls]) =>
        el('tr', {className: cls.startsWith('task') ? 'task' : ''}, el('td', {
            className: 'lbl',
            textContent: k
        }), el('td', {className: `val ${cls}`, textContent: v}))));
}

function select(hit) {
    if (!hit?.alert) alertMarks = []; // closing the entry or picking something else ends the alert view
    selected = hit;
    showDetails();
    dirty = true;
}

// ---------- input ----------
let drag = null;
const pointers = new Map();

function endPointer(e, click) {
    pointers.delete(e.pointerId);
    canvas.classList.remove('dragging');
    if (click && drag && !drag.moved && view) select(pick(e.clientX, e.clientY));
    if (!pointers.size) drag = null;
}

canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
    drag = {x: e.clientX, y: e.clientY, moved: pointers.size > 1};
});
canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !view || !drag) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)[1];
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(a.x - b.x, a.y - b.y);
        if (before > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, after / before);
        drag.moved = true;
        return;
    }
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) {
        drag.moved = true;
        canvas.classList.add('dragging');
    }
    pan(e.clientX - prev.x, e.clientY - prev.y);
});
canvas.addEventListener('pointerup', (e) => endPointer(e, true));
canvas.addEventListener('pointercancel', (e) => endPointer(e, false));
canvas.addEventListener('lostpointercapture', (e) => {
    if (pointers.has(e.pointerId)) endPointer(e, false);
});
canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (view) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
}, {passive: false});
canvas.addEventListener('keydown', (e) => {
    if (!view) return;
    const step = e.shiftKey ? 240 : 80;
    const keys = {
        ArrowLeft: () => pan(step, 0),
        ArrowRight: () => pan(-step, 0),
        ArrowUp: () => pan(0, step),
        ArrowDown: () => pan(0, -step),
        '+': () => zoomAt(midX(), midY(), 1.25),
        '=': () => zoomAt(midX(), midY(), 1.25),
        '-': () => zoomAt(midX(), midY(), 0.8),
        Enter: () => select(pick(midX(), midY(), 40)),
    };
    if (keys[e.key]) {
        e.preventDefault();
        keys[e.key]();
    }
});
addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (selected) {
        select(null);
        canvas.focus();
    } else if (focus) setFocus(focus);
});
addEventListener('resize', resize);
$('fit').onclick = () => {
    fit();
    saveView();
};
$('me').onclick = () => {
    const p = listOf('players')[0];
    if (p && view) {
        view.cx = p.x;
        view.cy = p.y;
        view.scale = Math.max(view.scale, 0.02);
        saveView();
        dirty = true;
    }
};
$('detailsClose').onclick = () => {
    select(null);
    canvas.focus();
};

function toggle(button, panel, storeKey) {
    const set = (open) => {
        panel.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        store.set(storeKey, open);
        dirty = true;
    };
    set(store.get(storeKey, !panel.hidden));
    button.onclick = () => set(panel.hidden);
}

toggle($('toggleLayers'), $('layersSheet'), 'layersOpen');
toggle($('toggleSheet'), $('sheet'), 'sheetOpen');
toggle($('toggleWork'), $('workSheet'), 'workOpen');
toggle($('toggleSettings'), $('settingsSheet'), 'settingsOpen');
// Work, Layers and Settings share the top-right spot: opening one closes the others. Opening Work shows the area boxes.
const CORNER = [['toggleWork', 'workSheet'], ['toggleLayers', 'layersSheet'], ['toggleSettings', 'settingsSheet']];
for (const [btn, sheet] of CORNER) {
    $(btn).addEventListener('click', () => {
        if ($(sheet).hidden) return;
        for (const [b, s] of CORNER) if (b !== btn && !$(s).hidden) $(b).click();
    });
}
$('toggleWork').addEventListener('click', () => {
    if (!$('workSheet').hidden && !on.areas) {
        on.areas = true;
        store.set('layers', on);
        syncLayerBoxes();
    }
});

function syncLayerBoxes() {
    for (const b of $('layers').querySelectorAll('input[data-layer]')) b.checked = !!on[b.dataset.layer];
    dirty = true;
}

function focusArea(a) {
    const [x0, y0, x1, y1] = areaBox(a);
    const pad = 80, w = innerWidth - sheetInset() - 340, h = innerHeight - sheetTop();
    autoView = false;
    view = {
        cx: (x0 + x1) / 2,
        cy: (y0 + y1) / 2,
        scale: Math.min(0.05, Math.max(2e-4, Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0))))
    };
    saveView();
    select({key: 'areas', item: a, d: 0});
}

let workKey = '';
// Building stock: what each outpost delivers to the hub's stock floor (companion.config.json areas.stockFloor),
// and whether it is there yet. Hidden when no stock floor is set.
function stockBlocks(r) {
    if (!r?.stockFloor || !r.outposts?.length) return [];
    const per = (n) => (n === null ? '' : n.toLocaleString('en-US', {maximumFractionDigits: 1}));
    const rows = r.outposts.flatMap((o) => o.makes.map((x, i) => el('tr', {},
        el('td', {className: 'lbl', textContent: i ? '' : o.name}),
        el('td', {className: 'lbl', textContent: x.name}),
        el('td', {className: 'num', textContent: per(x.perMin)}),
        el('td', {className: 'lbl', textContent: x.held ? 'in storage' : 'not yet'}))));
    return [
        el('h2', {className: 'sec'}, 'Building stock', el('small', {textContent: 'per min, full speed'})),
        el('p', {
            className: 'lede',
            textContent: `What each outpost delivers to ${r.floor || `the ${r.hub || 'hub'}'s ${r.stockFloor}`}. "In storage" means a box on that floor holds it; the map can't follow belts. Click an outpost box for its recipes.`
        }),
        el('table', {className: 'tt'}, el('tbody', {}, ...rows)),
    ];
}

// Floor stack: a side elevation of a multi-floor area. Floors are slabs at their elevator-stop height, spanning
// their machines and storage along the area's long axis; every machine and storage sits at its real height.
function floorStackBlocks(a) {
    const floors = a.floors.filter((f) => f.box);
    if (floors.length < 2) return [];
    const [bx0, by0, bx1, by1] = a.box;
    const alongX = bx1 - bx0 >= by1 - by0; // look across the long side
    const u = (p) => (alongX ? p.x : p.y);
    const ids = new Map(floors.flatMap((f, i) => f.ids.map((id) => [id, i])));
    const items = ['factories', 'storage'].flatMap((k) => listOf(k).filter((p) => ids.has(p.id) && Number.isFinite(p.z)).map((p) => [k, p]));
    const zs = [...items.map(([, p]) => p.z / 100), ...floors.map((f) => f.heightM), ...(a.lifts || []).flatMap((l) => l.stops)];
    const us = [...items.map(([, p]) => u(p)), ...floors.flatMap((f) => (alongX ? [f.box[0], f.box[2]] : [f.box[1], f.box[3]]))];
    const u0 = Math.min(...us) / 100 - 8, u1 = Math.max(...us) / 100 + 8;
    const z0 = Math.min(...zs) - 6, z1 = Math.max(...zs) + 10;
    // Same scale both ways unless that makes the drawing too tall or too flat; then height is stretched or squeezed.
    const W = 264, k = W / (u1 - u0);
    const H = Math.round(Math.min(320, Math.max(120, (z1 - z0) * k)));
    const kz = H / (z1 - z0);
    const X = (m) => ((m - u0) * k).toFixed(1), Y = (m) => (H - (m - z0) * kz).toFixed(1);
    const side = alongX ? 'south' : 'west';
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'stack');
    svg.setAttribute('role', 'img');
    // Clicking the small drawing opens the full Section view of this building.
    svg.addEventListener('click', () => {
        select({key: 'areas', item: a, d: 0});
        if ($('toggleSection').getAttribute('aria-pressed') !== 'true') $('toggleSection').click();
    });
    const hs = floors.map((f) => f.heightM);
    svg.setAttribute('aria-label', `${a.name} seen from the ${side}: ${floors.length} floors from ${Math.min(...hs)} to ${Math.max(...hs)} m.`);
    const add = (tag, attrs, parent = svg) => {
        const n = document.createElementNS(SVG, tag);
        for (const [key, v] of Object.entries(attrs)) n.setAttribute(key, v);
        parent.append(n);
        return n;
    };
    // Height rules every 50 m, muted, with the figure at the right edge (shafts often stand at the left).
    for (let m = Math.ceil(z0 / 50) * 50; m <= z1; m += 50) {
        add('line', {x1: 0, x2: W, y1: Y(m), y2: Y(m), class: 'grid'});
        add('text', {x: W - 1, y: Number(Y(m)) + 9, 'text-anchor': 'end', class: 'grid-label'}).textContent = `${m} m`;
    }
    for (const l of a.lifts || []) {
        const x = Number(X(u(l) / 100));
        add('line', {x1: x, x2: x, y1: Y(Math.min(...l.stops)), y2: Y(Math.max(...l.stops)), class: 'shaft'});
        for (const st of l.stops) add('line', {x1: x - 3, x2: x + 3, y1: Y(st), y2: Y(st), class: 'shaft'});
    }
    floors.forEach((f, i) => {
        const [s0, s1] = alongX ? [f.box[0], f.box[2]] : [f.box[1], f.box[3]];
        add('line', {
            x1: X(s0 / 100 - 3),
            x2: X(s1 / 100 + 3),
            y1: Y(f.heightM),
            y2: Y(f.heightM),
            class: 'slab',
            'data-focus': `fl-${a.id}-${i}`
        });
    });
    for (const [k2, p] of items) {
        const x = Number(X(u(p) / 100)), y = Number(Y(p.z / 100)) - 2.2;
        const g = add('g', {'data-focus': `fl-${a.id}-${ids.get(p.id)}`, class: 'item'});
        if (k2 === 'storage') {
            const unused = p.use === 'empty' || p.use === 'stale';
            add('rect', {
                x: x - 1.8,
                y: y - 1.8,
                width: 3.6,
                height: 3.6,
                style: unused ? 'fill:none;stroke:var(--m-storage);stroke-width:.9' : 'fill:var(--m-storage)'
            }, g);
            continue;
        }
        const st = STATE[p.state] || STATE.off;
        const c = `var(${st.token})`;
        if (st.shape === 'square') add('rect', {
            x: x - 1.8,
            y: y - 1.8,
            width: 3.6,
            height: 3.6,
            style: `fill:${c}`
        }, g);
        else if (st.shape === 'ring') add('circle', {
            cx: x,
            cy: y,
            r: 1.8,
            style: `fill:none;stroke:${c};stroke-width:.9`
        }, g);
        else if (st.shape === 'target') {
            add('circle', {cx: x, cy: y, r: 0.9, style: `fill:${c}`}, g);
            add('circle', {cx: x, cy: y, r: 2.2, style: `fill:none;stroke:${c};stroke-width:.7`}, g);
        } else add('circle', {cx: x, cy: y, r: st.shape === 'small' ? 1.1 : 1.9, style: `fill:${c}`}, g);
    }
    // Floor rows, top floor first, like the building. Each row highlights its floor here and on the map.
    const rows = floors.map((f, i) => [f, i]).sort((p, q) => q[0].heightM - p[0].heightM).map(([f, i]) => {
        const id = `fl-${a.id}-${i}`;
        const set = new Set(f.ids);
        FOCUS[id] = {keys: ['factories', 'storage'], test: (p) => set.has(p.id)};
        const tr = pickRow(row(id,
            el('td', {className: 'lbl'}, f.name ? `${f.number} ${f.name}` : 'Floor', el('span', {
                className: 'h',
                textContent: ` ${f.heightM} m`
            })),
            el('td', {className: 'num', textContent: f.machines ? `${f.producing}/${f.machines}` : '–'}),
            el('td', {
                className: 'num',
                textContent: f.storages ? `${f.storageEmpty + f.storageStale}/${f.storages}` : '–'
            })));
        tr.title = 'Show this floor on the map';
        tr.setAttribute('aria-pressed', String(focus === id));
        return tr;
    });
    const ratio = kz / k;
    const scaleNote = Math.abs(ratio - 1) > 0.05 ? `; height drawn ${ratio > 1 ? 'stretched' : 'squeezed'} ×${ratio.toFixed(1)}` : '';
    return [
        el('h2', {className: 'sec'}, `Floor stack · ${a.name}`, el('small', {textContent: `seen from the ${side}`})),
        el('p', {
            className: 'lede',
            textContent: `Each line is a floor at its elevator stop, as wide as what stands on it; ticked verticals are elevators. Dots are machines and storage at their real height${scaleNote}. Pick a floor to show it on the map.`
        }),
        svg,
        el('table', {className: 'tt floors'},
            el('thead', {}, el('tr', {}, el('th', {textContent: 'Floor'}), el('th', {
                className: 'num',
                textContent: 'Producing'
            }), el('th', {className: 'num', textContent: 'Unused'}))),
            el('tbody', {}, ...rows)),
    ];
}

function renderWork() {
    const areas = listOf('areas');
    pruneChecks(areas);
    const key = JSON.stringify([areas.map((a) => [a.id, a.name, a.box, a.tasks, a.floors, a.lifts]), checks, data.live.stock]);
    if (key === workKey) return;
    workKey = key;
    const total = areas.reduce((n, a) => n + (a.tasks?.length || 0), 0);
    const open = areas.reduce((n, a) => n + openTasks(a).length, 0);
    $('workCount').textContent = areas.length
        ? `${open} open${total > open ? ` · ${total - open} done` : ''} · ${plural(areas.filter((a) => openTasks(a).length).length, 'area')}` : '';
    const watched = data.live.storageWatchMin;
    $('workWatch').textContent = watched === undefined ? ''
        : watched < 30 ? ` Storage counts as unused when it is empty; unchanged storage counts too once it has been watched for 30 min (now ${watched} min).`
            : ' Storage counts as unused when it is empty or unchanged for 30 min. Unused storage is drawn hollow.';
    const blocks = [];
    (data.live.phases || PHASES).forEach(([phase, label], i) => {
        const items = areas.flatMap((a) => (a.tasks || []).filter((t) => t.phase === phase).map((t) => [a, t, isDone(a, t)]));
        if (!items.length) return;
        items.sort((x, y) => x[2] - y[2]); // done tasks sink to the bottom of their phase
        const left = items.filter(([, , d]) => !d).length;
        blocks.push(el('h3', {className: 'phase'}, el('span', {className: 'num', textContent: String(i + 1)}), label,
            left < items.length ? el('small', {textContent: ` ${items.length - left} of ${items.length} done`}) : ''));
        blocks.push(el('ol', {}, ...items.map(([a, t, done]) => {
            const box = el('input', {
                type: 'checkbox',
                checked: done,
                disabled: !t.key,
                title: done ? 'Mark as not done' : 'Mark as done'
            });
            box.setAttribute('aria-label', `Done: ${a.name}, ${t.text}`);
            box.onchange = () => setDone(a, t, box.checked);
            const b = el('button', {type: 'button'},
                el('span', {className: 'code', textContent: a.id}),
                el('span', {}, el('span', {className: 'area', textContent: a.name}), el('span', {
                    className: 'task',
                    textContent: t.text
                })));
            b.onclick = () => focusArea(a);
            return el('li', {className: done ? 'done' : ''}, box, b);
        })));
    });
    // Hub first, then any other building with elevator floors (height gaps alone are usually just terrain).
    const stacked = areas.filter((x) => x.namedFloors && x.floors?.length >= 2).sort((x, y) => (y.hub ? 1 : 0) - (x.hub ? 1 : 0));
    for (const a of stacked) blocks.push(...floorStackBlocks(a));
    blocks.push(...stockBlocks(data.live.stock));
    $('workList').replaceChildren(...blocks);
    syncFloorFocus();
    $('workEmpty').hidden = total > 0;
    $('workEmpty').textContent = areas.length ? 'No work left. Every area passes the checks.' : 'Areas appear once machine data has loaded.';
}

matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    readTheme();
    inkWorld();
    dirty = true;
});

// ---------- sheets (built once; polls only change values) ----------
const SVG = 'http://www.w3.org/2000/svg';

function keyGlyph(shape, token) {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', '-6 -6 12 12');
    s.setAttribute('aria-hidden', 'true');
    if (shape === 'target') {
        const dot = document.createElementNS(SVG, 'circle');
        dot.setAttribute('r', 2.4);
        dot.style.cssText = `fill:var(${token})`;
        const ring = document.createElementNS(SVG, 'circle');
        ring.setAttribute('r', 4.8);
        ring.style.cssText = `fill:none;stroke:var(${token});stroke-width:1.3`;
        s.append(dot, ring);
        return el('span', {className: 'key'}, s);
    }
    const n = document.createElementNS(SVG, shape === 'square' || shape === 'box' ? 'rect' : shape === 'line' ? 'line' : 'circle');
    if (shape === 'line') Object.entries({x1: -6, y1: 0, x2: 6, y2: 0}).forEach(([k, v]) => n.setAttribute(k, v));
    else if (shape === 'square' || shape === 'box') Object.entries({
        x: -4.5,
        y: -4.5,
        width: 9,
        height: 9
    }).forEach(([k, v]) => n.setAttribute(k, v));
    else n.setAttribute('r', shape === 'small' ? 2.5 : 4.5);
    n.style.cssText = shape === 'box' ? `fill:none;stroke:var(${token});stroke-width:1.3` : shape === 'ring' ? `fill:none;stroke:var(${token});stroke-width:1.6`
        : shape === 'line' ? `stroke:var(${token});stroke-width:2.5` : `fill:var(${token})`;
    s.append(n);
    return el('span', {className: 'key'}, s);
}

const cells = {}; // id -> element, for in-place updates
function row(id, ...tds) {
    const tr = el('tr', {id}, ...tds);
    return tr;
}

// A row that highlights its things on the map: click, Enter or Space toggles; Escape clears.
function pickRow(tr) {
    Object.assign(tr, {tabIndex: 0, className: 'pick', title: 'Show on map'});
    tr.setAttribute('role', 'button');
    tr.setAttribute('aria-pressed', 'false');
    tr.onclick = () => setFocus(tr.id);
    tr.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setFocus(tr.id);
        }
    };
    return tr;
}

function buildSheets() {
    $('states').tBodies[0].replaceChildren(...STATES.map(([k, label, token, shape, mark]) => pickRow(row(`st-${k}`,
        el('td', {className: 'key'}, keyGlyph(shape, token)),
        el('td', {className: 'lbl', textContent: label}),
        el('td', {className: 'mk mark', textContent: mark}),
        cells[`st-${k}`] = el('td', {className: 'num', textContent: '–'})))));
    const LOG = [['moving', 'Trains moving', ''], ['stopped', 'Trains stopped or derailed', MARKS.train], ['new', 'Storage just filled', MARKS.storage], ['full', 'Storage full', '']];
    $('logistics').tBodies[0].replaceChildren(...LOG.map(([k, label, mark]) => pickRow(row(`lg-${k}`,
        el('td', {className: 'lbl', textContent: label}),
        el('td', {className: 'mk mark', textContent: mark}),
        cells[`lg-${k}`] = el('td', {className: 'num', textContent: '–'})))));
    $('layers').tBodies[0].replaceChildren(...LAYERS.map(([key, label, kind, token]) => {
        const box = el('input', {type: 'checkbox', checked: !!on[key]});
        box.dataset.layer = key;
        box.onchange = () => {
            on[key] = box.checked;
            store.set('layers', on);
            dirty = true;
        };
        const glyph = token ? keyGlyph(kind === 'line' ? 'line' : kind === 'area' ? 'box' : key === 'storage' || key === 'stations' ? 'square' : 'dot', token)
            : keyGlyph('dot', '--m-producing');
        return row(`ly-${key}`,
            el('td', {className: 'lbl'}, el('label', {}, box, glyph, label)),
            cells[`ly-${key}`] = el('td', {className: 'num', textContent: ''}));
    }));
}

let kindsKey = '';

function renderKinds() {
    const counts = {};
    for (const k of [...MACHINE_LAYERS, 'generators']) for (const p of data.live[k] || []) if (p.kind) counts[p.kind] = (counts[p.kind] || 0) + 1;
    const kinds = Object.keys(counts).sort();
    const key = kinds.join('|');
    if (key !== kindsKey) {
        kindsKey = key;
        $('kinds').tBodies[0].replaceChildren(...kinds.map((kind) => {
            const box = el('input', {type: 'checkbox', checked: !hiddenKinds.has(kind)});
            box.dataset.kind = kind;
            box.onchange = () => {
                if (box.checked) hiddenKinds.delete(kind); else hiddenKinds.add(kind);
                store.set('hiddenKinds', [...hiddenKinds]);
                dirty = true;
            };
            const num = el('td', {className: 'num'});
            num.dataset.kind = kind;
            return el('tr', {}, el('td', {className: 'lbl'}, el('label', {}, box, kind)), num);
        }));
    }
    for (const td of $('kinds').querySelectorAll('td.num')) td.textContent = counts[td.dataset.kind];
    for (const b of $('kinds').querySelectorAll('input')) b.checked = !hiddenKinds.has(b.dataset.kind);
}

$('kindsAll').onclick = () => {
    hiddenKinds.clear();
    store.set('hiddenKinds', []);
    renderKinds();
    dirty = true;
};
$('kindsNone').onclick = () => {
    for (const k of [...MACHINE_LAYERS, 'generators']) for (const p of data.live[k] || []) if (p.kind) hiddenKinds.add(p.kind);
    store.set('hiddenKinds', [...hiddenKinds]);
    renderKinds();
    dirty = true;
};

function setNum(id, n, alert = false, shown = null) {
    const td = cells[id];
    const text = shown ?? (n === null || n === undefined ? '–' : fmtInt(n));
    if (td.textContent !== text && !/^–|^$/.test(td.textContent)) {
        td.classList.remove('changed');
        void td.offsetWidth;
        td.classList.add('changed'); // only values change: a brief settle
    }
    td.textContent = text;
    td.parentElement.classList.toggle('zero', n === 0);
    td.parentElement.classList.toggle('alert', !!alert && n > 0);
}

function renderCounts() {
    const counts = {};
    let any = false;
    for (const k of MACHINE_LAYERS) for (const p of data.live[k] || []) {
        if (p.state) any = true;
        const s = p.state || 'off';
        counts[s] = (counts[s] || 0) + 1;
    }
    // A save holds no machine state, so its counts would all read "not configured": show the total instead.
    const known = any && status.online;
    for (const [k] of STATES) setNum(`st-${k}`, known ? counts[k] || 0 : null, k === 'unpowered');
    const total = MACHINE_LAYERS.reduce((n, k) => n + (data.live[k] || []).length, 0);
    $('stCount').textContent = !known && total ? `${fmtInt(total)} in save · state live only` : 'count';
    for (const [key] of LAYERS) cells[`ly-${key}`].textContent = fmtInt(listOf(key).length);
    renderKinds();
    renderWork();
}

function renderHealth() {
    const h = status.health;
    const p = h?.power;
    const meter = $('pwBar').parentElement;
    if (p && p.capacityMW > 0) {
        const pct = p.usedMW / p.capacityMW;
        $('pwUsed').textContent = fmtInt(p.usedMW);
        $('pwOf').textContent = `of ${fmtInt(p.capacityMW)} MW`;
        $('pwPct').textContent = `${Math.round(pct * 100)}% used`;
        $('pwBar').style.width = `${Math.min(100, pct * 100)}%`;
        $('pwPeak').style.display = 'block';
        $('pwPeak').style.left = `${Math.min(100, (p.peakMW / p.capacityMW) * 100)}%`;
        meter.classList.toggle('hot', pct >= 0.9 || p.fuse);
        const note = $('pwNote');
        note.className = p.fuse ? 'note fault' : 'note';
        note.replaceChildren(...(p.fuse || pct >= 0.9 ? [el('span', {
                className: 'mark',
                textContent: MARKS.power
            })] : []),
            p.fuse ? 'Fuse tripped. Reduce load, then reset it.'
                : `Headroom ${fmtInt(p.capacityMW - p.usedMW)} MW · peak demand ${fmtInt(p.peakMW)} MW`);
    } else {
        $('pwUsed').textContent = '–';
        $('pwOf').textContent = '';
        $('pwPct').textContent = '';
        $('pwBar').style.width = '0';
        $('pwPeak').style.display = 'none';
        meter.classList.remove('hot');
        $('pwNote').className = 'note';
        $('pwNote').textContent = 'Live figures appear while the game is running.';
    }
    const t = h?.trains;
    const trainsTotal = (data.live.trains || []).length;
    setNum('lg-moving', t ? t.moving : null, false,
        t ? `${fmtInt(t.moving)} of ${fmtInt(t.total)}` : trainsTotal ? `– of ${trainsTotal}` : null);
    setNum('lg-stopped', t ? t.stuck.length + t.derailed.length : null, true);
    setNum('lg-new', h ? (h.storageNew || []).length : null, true);
    setNum('lg-full', h ? h.storageFull : null); // full storage is normal when overproducing: count, no alert

    const short = h?.short || [];
    $('short').tBodies[0].replaceChildren(...short.map((s) => el('tr', {},
        el('td', {className: 'lbl', textContent: s.name}),
        el('td', {className: 'num neg', textContent: `−${Math.abs(s.perMin).toLocaleString('en-US')}`}))));
    $('shortEmpty').hidden = short.length > 0;
    $('shortEmpty').textContent = h ? 'Nothing short. Every item is made as fast as it is used.'
        : status.save ? 'Not available from a save file.' : 'Appears while the game is running.';
    // Without the game or a readable save the map is terrain only; say why instead of looking empty.
    $('tipsEmpty').textContent = !status.online && !status.save && staticError
        ? 'The newest save could not be read, so the map shows terrain only. Start the game for live data.'
        : 'Nothing to report.';
    dirty = true; // stopped-train marks may have changed
}

function setStatus(s) {
    status = s || {};
    const src = $('source');
    const h = status.health;
    const saveName = status.save?.file ? String(status.save.file).split(/[\\/]/).pop().replace(/(_autosave)?_?\d*\.sav$/i, '') : '';
    const world = h?.world || saveName || 'Factory';
    const wasOnline = !!prevOnline;
    prevOnline = !!status.online;
    $('world').textContent = world;
    document.title = `${world} · Satiscope`;
    if (status.online && h?.paused) {
        src.textContent = 'Paused';
        src.className = 'source paused';
        src.title = 'Game paused: tips on hold';
    } else if (status.online) {
        src.textContent = `Live · ${fmtTime(Date.now())}`;
        src.className = 'source live';
        src.title = status.summary || '';
    } else if (status.save) {
        src.textContent = `Save · ${fmtTime(status.save.time)}`;
        src.className = 'source save';
        src.title = status.save.file;
    } else {
        src.textContent = 'Offline';
        src.className = 'source';
        src.title = staticError ? `Game not reachable. Save: ${staticError}` : 'Game not reachable';
    }
    renderHealth();
    if (wasOnline !== prevOnline) renderCounts(); // state counts depend on the source
}

const tipsEl = $('tips');
const seenTips = new Set();
let primed = false;

function addTips(items) {
    // Shortages already stand in the Short supply table; notes keep only what the tables cannot say.
    for (const t of items) {
        if (seenTips.has(t.id)) continue; // the whole feed is sent again after viewing another world
        seenTips.add(t.id);
        if (!/^item:/.test(t.topic || '')) tipsEl.prepend(noteItem(t, primed));
    }
    primed = true;
    while (tipsEl.children.length > 8) tipsEl.lastChild.remove();
    $('tipsEmpty').hidden = tipsEl.children.length > 0;
}

// ---------- data ----------
async function loadStatic() {
    try {
        const d = await (await fetch('/api/static')).json();
        if (d.error) throw new Error(d.error);
        data.static = d;
        staticError = '';
    } catch (e) {
        staticError = String(e.message || e);
    }
    // When FRM is down the server fills /api/live from the save while loading static.
    try {
        data.live = await (await fetch('/api/live')).json();
    } catch { /* keep */
    }
    try {
        setStatus(await (await fetch('/api/status')).json());
    } catch { /* keep */
    }
    if (!view || autoView) fit();
    renderCounts();
    dirty = true;
}

function connect() {
    const es = new EventSource('/api/events');
    es.addEventListener('status', (e) => setStatus(JSON.parse(e.data)));
    es.addEventListener('tips', (e) => addTips(JSON.parse(e.data)));
    es.addEventListener('static', () => loadStatic()); // the server finished loading fresh layers (it serves stale ones meanwhile)
    es.addEventListener('live', (e) => {
        data.live = JSON.parse(e.data);
        if (selected?.item.id) {
            const fresh = listOf(selected.key).find((p) => p.id === selected.item.id);
            if (fresh) {
                selected.item = fresh;
                showDetails();
            } else if (selected.key === 'players') select(null); // went offline
            if (fresh && selected.alert) alertMarks = [fresh];
        }
        if (selected?.key === 'alert' && selected.alert.target?.type === 'circuit') {
            alertMarks = circuitThings(selected.alert.target).map(([, p]) => p);
            showDetails();
        }
        renderCounts();
        applyShow();
        dirty = true;
    });
}

// ---------- settings: alerts (Windows notifications shown by the desktop app) ----------
const ALERT_LABELS = [
    ['fuse', 'Fuse tripped'],
    ['batteryLow', 'Batteries running low'],
    ['batteryEmpty', 'Batteries empty'],
    ['derailed', 'Train derailed'],
    ['storageFull', 'Storage just filled up'],
];
let alertSettings = null;
let settingsTimer = null;

function renderSettings() {
    const a = alertSettings;
    const note = $('settingsNote');
    if (!a) {
        note.textContent = 'This companion has no alerts.';
        return;
    }
    const box = (key, label) => {
        const input = el('input', {type: 'checkbox', checked: !!a[key]});
        input.dataset.alert = key;
        input.disabled = key !== 'enabled' && !a.enabled;
        input.onchange = () => changeSettings({...pendingTiming(), [key]: input.checked});
        return el('tr', {className: key !== 'enabled' && !a.enabled ? 'off' : ''}, el('td', {className: 'lbl'}, el('label', {}, input, label)));
    };
    $('alertKinds').tBodies[0].replaceChildren(box('enabled', 'Show alerts'), ...ALERT_LABELS.map(([k, l]) => box(k, l)));
    $('setBattery').value = a.batteryMinutes;
    $('setRemind').value = a.remindMin;
    const [from, to] = (a.quietHours || '23:00-07:00').split('-').map((t) => t.padStart(5, '0'));
    $('setQuiet').checked = !!a.quietHours;
    $('setQuietFrom').value = from;
    $('setQuietTo').value = to;
    for (const id of ['setBattery', 'setRemind', 'setQuiet', 'setQuietFrom', 'setQuietTo']) $(id).disabled = !a.enabled;
    $('setQuietFrom').disabled = $('setQuietTo').disabled = !a.enabled || !a.quietHours;
}

async function changeSettings(change) {
    const note = $('settingsNote');
    try {
        const r = await fetch('/api/settings', {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({alerts: change}),
        });
        const d = await r.json();
        if (d.alerts) alertSettings = d.alerts;
        note.textContent = d.error ? d.error : d.saved ? 'Saved.' : 'Applied until the companion stops (demo or no settings file).';
    } catch (e) {
        note.textContent = `Not saved: ${e.message || e}`;
    }
    renderSettings();
}

// The timing fields as a change, or null when one is invalid (it stays highlighted).
function timingValues() {
    const fields = [$('setBattery'), $('setRemind'), $('setQuietFrom'), $('setQuietTo')];
    if (!fields.every((f) => f.disabled || f.checkValidity())) {
        $('settingsNote').textContent = 'Check the highlighted value.';
        return null;
    }
    const quiet = $('setQuiet').checked && $('setQuietFrom').value && $('setQuietTo').value
        ? `${$('setQuietFrom').value}-${$('setQuietTo').value}` : null;
    return {batteryMinutes: Number($('setBattery').value), remindMin: Number($('setRemind').value), quietHours: quiet};
}

// A typed value waiting for its save goes along with any other change, so a re-render never drops it.
function pendingTiming() {
    if (!settingsTimer) return {};
    clearTimeout(settingsTimer);
    settingsTimer = null;
    return timingValues() || {};
}

function timingChange() {
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
        settingsTimer = null;
        const v = timingValues();
        if (v) changeSettings(v);
    }, 400);
}

for (const id of ['setBattery', 'setRemind', 'setQuietFrom', 'setQuietTo']) $(id).addEventListener('input', timingChange);
$('setQuiet').addEventListener('change', () => {
    $('setQuietFrom').disabled = $('setQuietTo').disabled = !$('setQuiet').checked;
    timingChange();
});

async function loadSettings() {
    try {
        alertSettings = (await (await fetch('/api/settings')).json()).alerts;
    } catch { /* keep */
    }
    renderSettings();
}

// ---------- alert click-through: #show=<alert JSON> ----------
// A Windows toast opens the map with its alert in the hash (electron/notify.cjs showHash): { kind, title, body, target }.
// The detail entry shows the alert; the map rings its target. target {type: 'trains' | 'storage', id} selects that
// thing; {type: 'circuit', id, circuits} rings every machine and generator on the circuit and fits the view to them.
let pendingShow = null;
let alertMarks = []; // things the shown alert is about: ringed on the map until the entry closes
function readShow() {
    const m = /^#show=(.+)$/.exec(location.hash);
    if (!m) return;
    try {
        pendingShow = JSON.parse(decodeURIComponent(m[1]));
    } catch {
        pendingShow = null;
    }
    history.replaceState(null, '', location.pathname + location.search); // a later toast for the same target still navigates
    applyShow();
}

function showLayer(key) {
    if (on[key]) return;
    on[key] = true;
    store.set('layers', on);
    const box = document.querySelector(`input[data-layer="${key}"]`);
    if (box) box.checked = true;
}

function circuitThings(t) {
    const ids = new Set((t.circuits || [t.id]).map(Number));
    return [...MACHINE_LAYERS, 'generators'].flatMap((k) => listOf(k).filter((p) => ids.has(p.circuit)).map((p) => [k, p]));
}

function alertRows(a) {
    const rows = [['Problem', a.body || '', '']];
    const t = a.target || {};
    if (t.type === 'circuit') {
        const things = circuitThings(t);
        rows.push(['Circuit', String(t.id), '']);
        rows.push(['Machines', fmtInt(things.filter(([k]) => k !== 'generators').length), '']);
        rows.push(['Generators', fmtInt(things.filter(([k]) => k === 'generators').length), '']);
        if (Number.isFinite(t.usedMW)) rows.push(['Power', `${fmtInt(t.usedMW)} of ${fmtInt(t.madeMW)} MW made`, '']);
        if (Number.isFinite(t.batteryPct) && t.hasBatteries) rows.push(['Batteries', `${Math.round(t.batteryPct)}%`, '']);
        rows.push(['On the map', 'Ringed', '']);
    }
    return rows;
}

function applyShow() {
    const a = pendingShow;
    if (!a || !view || !data.live.factories) return; // retried when live data arrives
    pendingShow = null;
    // The alert entry takes the right side: close Layers, Work or Settings so nothing sits under it.
    for (const [b, sh] of CORNER) if (!$(sh).hidden) $(b).click();
    const t = a.target || a; // older links carried the bare target
    if (t.type === 'circuit') {
        const things = circuitThings(t);
        for (const [k] of things) showLayer(k);
        alertMarks = things.map(([, p]) => p);
        if (alertMarks.length) {
            fit(alertMarks);
            saveView();
        }
        select({key: 'alert', item: {name: a.title || `Circuit ${t.id}`}, alert: a});
        return;
    }
    const item = listOf(t.type).find((p) => p.id === t.id || p.name === t.id);
    if (!item) return;
    showLayer(t.type);
    view.cx = item.x;
    view.cy = item.y;
    view.scale = Math.max(view.scale, 0.02);
    saveView();
    alertMarks = [item];
    select({key: t.type, item, alert: a.title ? a : null});
}

addEventListener('hashchange', readShow);

readTheme();
buildSheets();
resize(); // fits to the world bounds until data arrives, so the terrain shows at once
document.fonts?.ready.then(() => {
    dirty = true;
});
loadStatic().then(readShow);
loadSettings();
connect();
setInterval(loadStatic, 60 * 1000); // asks the server to refresh expired layers; the static event brings them

// Refresh: the server reloads the layers now; its static event brings them to every open map.
$('refresh').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Refreshing';
    try {
        const r = await (await fetch('/api/refresh')).json();
        if (r.error) throw new Error(r.error);
    } catch (err) {
        staticError = String(err.message || err);
        dirty = true;
    } finally {
        btn.disabled = false;
        btn.textContent = 'Refresh';
    }
});
