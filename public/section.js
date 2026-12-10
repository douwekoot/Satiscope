// Section: a full-screen side view of a building with elevator floors, in place of the map.
// Toolbar "Section" toggles it. Look from any side, zoom and pan like the map, hover a machine for what it is,
// click it for the usual details entry, click a floor label to focus that floor (same as its Work sheet row).
// Shares map.js globals: data, listOf, STATE, T, el, $, store, select, selected, focus, setFocus, sheetInset, sheetTop.
'use strict';

const SIDES = {
    // right: screen-right direction in world x/y; near: direction toward the viewer (larger = nearer, drawn later)
    south: {right: [1, 0], near: [0, 1]},
    west: {right: [0, 1], near: [-1, 0]},
    north: {right: [-1, 0], near: [0, -1]},
    east: {right: [0, -1], near: [1, 0]},
};
const sec = {
    open: store.get('sectionOpen', false),
    side: SIDES[store.get('sectionSide', '')] ? store.get('sectionSide') : null, // null: across the long side
    view: null, // { cu, cz, scale } in metres, scale = px per metre
    viewFor: '', // area id + side the view was fitted for
    stamp: '',
    hover: null,
    labels: [], // floor label hit boxes from the last draw
};
const scanvas = $('section');
const sctx = scanvas.getContext('2d');

// The building: the selected area if it has elevator floors, else the hub, else the first such area.
function sectionArea() {
    const stacked = listOf('areas').filter((a) => a.namedFloors && a.floors?.filter((f) => f.box).length >= 2);
    if (selected?.key === 'areas') {
        const a = stacked.find((x) => x.id === selected.item.id);
        if (a) {
            sec.area = a.id;
            return a;
        }
    }
    if (sec.area) {
        const a = stacked.find((x) => x.id === sec.area);
        if (a) return a;
    }
    return stacked.find((a) => a.hub) || stacked[0] || null;
}

const sideOf = (a) => sec.side || (a.box[2] - a.box[0] >= a.box[3] - a.box[1] ? 'south' : 'west');

// Project a building: floors (slabs), items sorted far to near, shafts. Metres throughout.
function project(a, side) {
    const {right, near} = SIDES[side];
    const U = (x, y) => (x * right[0] + y * right[1]) / 100;
    const D = (x, y) => (x * near[0] + y * near[1]) / 100;
    const floors = a.floors.filter((f) => f.box);
    const floorOf = new Map(floors.flatMap((f, i) => f.ids.map((id) => [id, i])));
    const items = ['factories', 'storage'].flatMap((key) => listOf(key)
        .filter((p) => floorOf.has(p.id) && Number.isFinite(p.z))
        .map((p) => ({key, p, u: U(p.x, p.y), z: p.z / 100, d: D(p.x, p.y), floor: floorOf.get(p.id)})))
        .sort((m, n) => m.d - n.d);
    const slabs = floors.map((f, i) => {
        const [x0, y0, x1, y1] = f.box;
        const us = [U(x0, y0), U(x1, y0), U(x0, y1), U(x1, y1)];
        return {f, i, u0: Math.min(...us) - 3, u1: Math.max(...us) + 3, z: f.heightM};
    });
    const shafts = (a.lifts || []).map((l) => ({u: U(l.x, l.y), stops: l.stops}));
    return {floors, items, slabs, shafts};
}

function fitSection() {
    const a = sectionArea();
    if (!a) return;
    const {items, slabs} = project(a, sideOf(a));
    const us = [...items.map((m) => m.u), ...slabs.flatMap((s) => [s.u0, s.u1])];
    const zs = [...items.map((m) => m.z), ...slabs.map((s) => s.z)];
    const [u0, u1, z0, z1] = [Math.min(...us), Math.max(...us), Math.min(...zs) - 4, Math.max(...zs) + 8];
    const {l, t, r, b} = frame();
    const pad = 40;
    const scale = Math.min((r - l - 2 * pad) / Math.max(1, u1 - u0), (b - t - 2 * pad - 30) / Math.max(1, z1 - z0));
    sec.view = {cu: (u0 + u1) / 2, cz: (z0 + z1) / 2, scale: Math.max(0.2, scale)};
    sec.viewFor = `${a.id}|${sideOf(a)}`;
    sec.dirty = true;
}

// Free space for the drawing: right of the health sheet, left of the Work/Layers sheet, under the bar,
// above the 3D models strip.
const rightInset = () => (!$('workSheet').hidden || !$('layersSheet').hidden ? (innerWidth <= 760 ? 0 : 332) : 0);

function frame() {
    const bar = $('sectionBar').getBoundingClientRect();
    const models = $('sectionModels');
    return {
        l: sheetInset(),
        t: Math.max(sheetTop() + 62, bar.bottom + 12),
        r: innerWidth - rightInset(),
        b: models.hidden ? innerHeight : models.getBoundingClientRect().top
    };
}

const scx = (u) => {
    const {l, r} = frame();
    return (u - sec.view.cu) * sec.view.scale + (l + r) / 2;
};
const scy = (z) => {
    const {t, b} = frame();
    return (t + b) / 2 - (z - sec.view.cz) * sec.view.scale;
};
const swu = (px) => {
    const {l, r} = frame();
    return (px - (l + r) / 2) / sec.view.scale + sec.view.cu;
};
const swz = (py) => {
    const {t, b} = frame();
    return ((t + b) / 2 - py) / sec.view.scale + sec.view.cz;
};
const ruleSoft = () => getComputedStyle(document.documentElement).getPropertyValue('--rule-soft').trim() || T['--muted'];
const glyphR = () => Math.min(10, Math.max(2.5, 1.6 * sec.view.scale));

function knockText(text, x, y, font, fill, align = 'left') {
    sctx.font = font;
    sctx.textAlign = align;
    sctx.lineJoin = 'round';
    sctx.lineWidth = 3;
    sctx.strokeStyle = T['--ink'];
    sctx.strokeText(text, x, y);
    sctx.fillStyle = fill;
    sctx.fillText(text, x, y);
}

function glyph(m, x, y, r) {
    if (m.key === 'storage') {
        const unused = m.p.use === 'empty' || m.p.use === 'stale';
        sctx.beginPath();
        sctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
        if (unused) {
            sctx.lineWidth = 1.2;
            sctx.strokeStyle = T['--m-storage'];
            sctx.stroke();
        } else {
            sctx.fillStyle = T['--m-storage'];
            sctx.fill();
        }
        return;
    }
    const st = STATE[m.p.state] || STATE.off;
    const c = T[st.token];
    sctx.beginPath();
    if (st.shape === 'square') {
        sctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
        sctx.fillStyle = c;
        sctx.fill();
        return;
    }
    if (st.shape === 'ring') {
        sctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
        sctx.lineWidth = 1.5;
        sctx.strokeStyle = c;
        sctx.stroke();
        return;
    }
    if (st.shape === 'target') {
        sctx.arc(x, y, r * 0.95, 0, Math.PI * 2);
        sctx.lineWidth = 1.2;
        sctx.strokeStyle = c;
        sctx.stroke();
        sctx.beginPath();
        sctx.arc(x, y, r * 0.4, 0, Math.PI * 2);
        sctx.fillStyle = c;
        sctx.fill();
        return;
    }
    sctx.arc(x, y, st.shape === 'small' ? r * 0.5 : r * 0.9, 0, Math.PI * 2);
    sctx.fillStyle = c;
    sctx.fill();
}

// Machine groups for labels: same kind and recipe on the same floor, split where they are 12 m+ apart.
function groupsOf(items) {
    const by = new Map();
    for (const m of items) {
        if (m.key !== 'factories') continue;
        const k = `${m.floor}|${m.p.kind}|${m.p.recipe || ''}`;
        if (!by.has(k)) by.set(k, []);
        by.get(k).push(m);
    }
    const out = [];
    for (const list of by.values()) {
        list.sort((m, n) => m.u - n.u);
        let run = [list[0]];
        for (const m of list.slice(1)) {
            if (m.u - run.at(-1).u > 12) {
                out.push(run);
                run = [];
            }
            run.push(m);
        }
        out.push(run);
    }
    return out;
}

function drawSection() {
    sec.dirty = false;
    const W = innerWidth, H = innerHeight;
    sctx.fillStyle = T['--ink'];
    sctx.fillRect(0, 0, W, H);
    const a = sectionArea();
    syncBar(a);
    if (!a) {
        // Two short lines centred in the free space, so the message never runs under a sheet.
        const {l, r} = frame(), x = (l + r) / 2;
        const loaded = MACHINE_LAYERS.some((k) => (data.live[k] || []).length);
        knockText('No building with elevator floors.', x, H / 2 - 9, '700 13px Archivo, "Segoe UI", sans-serif', T['--text'], 'center');
        knockText(loaded ? 'Floors are named after Personnel Elevator stops.' : 'The section appears once machine data has loaded.',
            x, H / 2 + 11, '400 12px Archivo, "Segoe UI", sans-serif', T['--muted'], 'center');
        return;
    }
    const side = sideOf(a);
    if (!sec.view || sec.viewFor !== `${a.id}|${side}`) fitSection();
    const {items, slabs, shafts} = project(a, side);
    const fr = frame();
    const focused = focus?.startsWith(`fl-${a.id}-`) ? Number(focus.slice(`fl-${a.id}-`.length)) : null;
    const dim = (i) => (focused !== null && i !== focused ? 0.22 : 1);

    // Height rules: the step keeps them at least 36 px apart.
    const step = [2, 5, 10, 25, 50, 100].find((s) => s * sec.view.scale >= 36) || 100;
    sctx.lineWidth = 1;
    for (let z = Math.ceil(swz(H) / step) * step; z <= swz(fr.t); z += step) {
        const y = Math.round(scy(z)) + 0.5;
        sctx.strokeStyle = ruleSoft();
        sctx.globalAlpha = 1;
        sctx.beginPath();
        sctx.moveTo(fr.l, y);
        sctx.lineTo(fr.r, y);
        sctx.stroke();
        knockText(`${z} m`, fr.r - 8, y - 4, '400 11px Archivo, "Segoe UI", sans-serif', T['--muted'], 'right');
    }
    // Elevator shafts with a tick per stop.
    sctx.strokeStyle = T['--muted'];
    for (const s of shafts) {
        const x = Math.round(scx(s.u)) + 0.5;
        sctx.beginPath();
        sctx.moveTo(x, scy(Math.min(...s.stops)));
        sctx.lineTo(x, scy(Math.max(...s.stops)));
        sctx.stroke();
        for (const z of s.stops) {
            sctx.beginPath();
            sctx.moveTo(x - 5, scy(z));
            sctx.lineTo(x + 5, scy(z));
            sctx.stroke();
        }
    }
    // Slabs.
    for (const s of slabs) {
        sctx.globalAlpha = focused === s.i ? 1 : 0.55 * dim(s.i);
        sctx.lineWidth = focused === s.i ? 3 : 2;
        sctx.strokeStyle = T['--text'];
        const y = scy(s.z);
        sctx.beginPath();
        sctx.moveTo(scx(s.u0), y);
        sctx.lineTo(scx(s.u1), y);
        sctx.stroke();
    }
    // Items, far to near, standing on their own height.
    const r = glyphR();
    for (const m of items) {
        sctx.globalAlpha = dim(m.floor);
        glyph(m, scx(m.u), scy(m.z) - r, r);
    }
    sctx.globalAlpha = 1;
    // Selection ring (Paper Accent Rule).
    const sel = selected && items.find((m) => m.p.id === selected.item?.id);
    if (sel) {
        sctx.beginPath();
        sctx.arc(scx(sel.u), scy(sel.z) - r, r + 5, 0, Math.PI * 2);
        sctx.lineWidth = 4;
        sctx.strokeStyle = T['--ink'];
        sctx.stroke();
        sctx.lineWidth = 2;
        sctx.strokeStyle = T['--text'];
        sctx.stroke();
    }

    // Labels: floor labels first (always), then machine groups where they fit without overlap.
    const taken = [];
    const free = (x0, y0, x1, y1) => !taken.some((b) => x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]);
    sec.labels = [];
    const floorFont = '700 12px Archivo, "Segoe UI", sans-serif';
    const subFont = '400 11px Archivo, "Segoe UI", sans-serif';
    for (const s of [...slabs].sort((p, q) => q.z - p.z)) {
        const {f} = s;
        const name = f.name ? `${f.number} ${f.name}` : 'Floor';
        const sub = [`${f.heightM} m`, f.machines && `${f.producing}/${f.machines} producing`, f.storages && `${f.storageEmpty + f.storageStale}/${f.storages} storage unused`].filter(Boolean).join(' · ');
        sctx.font = floorFont;
        const w1 = sctx.measureText(name).width;
        sctx.font = subFont;
        const w2 = sctx.measureText(sub).width;
        let x = Math.max(fr.l + 8, scx(s.u0)), y = scy(s.z) + 15;
        const w = w1 + 8 + w2;
        // Slide down a line at a time if another floor's label is there.
        for (let k = 0; k < 3 && !free(x - 2, y - 12, x + w + 2, y + 4); k++) y += 15;
        taken.push([x - 2, y - 12, x + w + 2, y + 4]);
        sec.labels.push({id: `fl-${a.id}-${s.i}`, box: [x - 2, y - 12, x + w + 2, y + 4]});
        const alpha = focused === null || focused === s.i ? 1 : 0.4;
        sctx.globalAlpha = alpha;
        knockText(name, x, y, floorFont, T['--text']);
        knockText(sub, x + w1 + 8, y, subFont, T['--muted']);
    }
    sctx.globalAlpha = 1;
    if (r >= 3.5) {
        const groupFont = '600 11px Archivo, "Segoe UI", sans-serif';
        sctx.font = groupFont;
        const groups = groupsOf(items).sort((p, q) => q.length - p.length);
        for (const g of groups) {
            const p = g[0].p;
            const text = `${g.length > 1 ? `${g.length} × ` : ''}${p.kind}${p.recipe && p.recipe !== p.kind ? ` · ${p.recipe}` : ''}`;
            const w = sctx.measureText(text).width;
            const x = scx((g[0].u + g.at(-1).u) / 2) - w / 2;
            const y = Math.min(...g.map((m) => scy(m.z))) - 2 * r - 6;
            if (x < fr.l || x + w > fr.r || y < fr.t + 12 || !free(x - 2, y - 11, x + w + 2, y + 3)) continue;
            taken.push([x - 2, y - 11, x + w + 2, y + 3]);
            sctx.globalAlpha = dim(g[0].floor) < 1 ? 0.3 : 1;
            knockText(text, x, y, groupFont, T['--text']);
        }
        sctx.globalAlpha = 1;
    }
    // Hover: what the thing is, beside the cursor.
    const h = sec.hover && items.find((m) => m.p.id === sec.hover.id);
    if (h) {
        const p = h.p;
        const lines = h.key === 'storage'
            ? [p.name || 'Storage', `${p.used ?? '?'} of ${p.slots ?? '?'} slots${p.use === 'empty' ? ' · empty' : p.use === 'stale' ? ' · unchanged' : ''}`]
            : [`${p.kind || p.name}${p.recipe ? ` · ${p.recipe}` : ''}`, `${(STATE[p.state] || STATE.off).label}${Number.isFinite(p.productivity) ? ` · ${p.productivity}%` : ''}`];
        const x = scx(h.u) + r + 10, y = scy(h.z) - r - 6;
        knockText(lines[0], x, y, '700 12px Archivo, "Segoe UI", sans-serif', T['--text']);
        knockText(lines[1], x, y + 15, '400 11px Archivo, "Segoe UI", sans-serif', T['--muted']);
    }
}

// ---------- bar: building name and side ----------
function syncBar(a) {
    $('sectionTitle').textContent = a ? a.name : 'Section';
    const side = a ? sideOf(a) : null;
    for (const b of $('sectionSides').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.side === side));
    const bar = $('sectionBar');
    // No building, no side to look from: the side controls would do nothing.
    $('sectionSides').hidden = !a;
    bar.querySelector('.seen').hidden = !a;
    bar.style.left = `${sheetInset() + 16}px`;
    bar.style.top = `${sheetTop() + 16}px`;
    // Stop short of the toolbar; the side buttons wrap under the name when there is no room beside it.
    const tools = document.querySelector('.tools').getBoundingClientRect();
    bar.style.right = tools.top < 40 ? `${innerWidth - tools.left + 16}px` : '16px';
}

for (const b of $('sectionSides').querySelectorAll('button')) {
    b.onclick = () => {
        sec.side = b.dataset.side;
        store.set('sectionSide', sec.side);
        sec.view = null;
        sec.dirty = true;
        scanvas.focus();
    };
}

// ---------- 3D models of the factories to rebuild ----------
// The list comes from /api/models (committed public/models/<slug>/ with a rebuild design). Picking one shows
// model.html?embed=1 in the strip's upper part; picking it again hides it. The pick is kept across reloads.
const smodels = {list: [], slug: store.get('sectionModel', '')};

async function loadModels() {
    try {
        const r = await fetch('/api/models');
        smodels.list = r.ok ? (await r.json()).filter((m) => m.rebuild) : [];
    } catch {
        smodels.list = [];
    }
    if (!smodels.list.some((m) => m.slug === smodels.slug)) smodels.slug = '';
    $('sectionModelPicks').replaceChildren(...smodels.list.map((m) => {
        const b = el('button', {
            type: 'button',
            textContent: m.name.replace(/\s+factory$/i, ''),
            title: m.summary || m.name
        });
        b.dataset.slug = m.slug;
        b.onclick = () => pickModel(smodels.slug === m.slug ? '' : m.slug);
        return b;
    }));
    pickModel(smodels.slug);
}

function pickModel(slug) {
    smodels.slug = slug;
    store.set('sectionModel', slug);
    for (const b of $('sectionModelPicks').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.slug === slug));
    const frameEl = $('sectionModel');
    const src = slug ? `/model?f=${encodeURIComponent(slug)}&v=rebuild&embed=1` : '';
    // Keep the loaded page (and its camera) when only the layout changes.
    if (src && frameEl.dataset.src !== src) {
        frameEl.src = src;
        frameEl.dataset.src = src;
    }
    frameEl.hidden = !slug;
    layoutModels();
}

// Under the section drawing, between the sheets. With a model open it takes about half the free height.
function layoutModels() {
    const box = $('sectionModels');
    box.hidden = !sec.open || !smodels.list.length;
    if (box.hidden) return;
    box.style.left = `${sheetInset()}px`;
    box.style.right = `${rightInset()}px`;
    const top = sheetTop();
    box.style.height = smodels.slug ? `${Math.max(320, Math.round((innerHeight - top) * 0.55))}px` : '';
    // Refit the drawing only when the space left for it changed (not on every selection).
    const key = [box.style.left, box.style.right, box.style.height, innerWidth, innerHeight].join('|');
    if (key !== smodels.layout) {
        smodels.layout = key;
        sec.view = null;
    }
    sec.dirty = true;
}

// ---------- open / close ----------
function setSection(open) {
    sec.open = open;
    store.set('sectionOpen', open);
    scanvas.hidden = !open;
    $('sectionBar').hidden = !open;
    $('map').hidden = open;
    $('me').disabled = open;
    $('toggleSection').setAttribute('aria-pressed', String(open));
    layoutModels();
    if (open) {
        const a = sectionArea();
        if (a) sec.area = a.id;
        sec.view = null;
        sizeSection();
        scanvas.focus();
    } else {
        dirty = true;
        $('map').focus();
    }
}

$('toggleSection').onclick = () => setSection(!sec.open);
const mapFit = $('fit').onclick;
$('fit').onclick = () => (sec.open ? fitSection() : mapFit());

function sizeSection() {
    const dpr = window.devicePixelRatio || 1;
    scanvas.width = Math.round(innerWidth * dpr);
    scanvas.height = Math.round(innerHeight * dpr);
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sec.dirty = true;
}

addEventListener('resize', () => {
    sizeSection();
    layoutModels();
});

// ---------- input: same gestures as the map ----------
function zoomSection(px, py, f) {
    const u = swu(px), z = swz(py);
    sec.view.scale = Math.min(60, Math.max(0.2, sec.view.scale * f));
    sec.view.cu += u - swu(px);
    sec.view.cz += z - swz(py);
    sec.dirty = true;
}

function panSection(dx, dy) {
    sec.view.cu -= dx / sec.view.scale;
    sec.view.cz += dy / sec.view.scale;
    sec.dirty = true;
}

function hitSection(px, py) {
    const a = sectionArea();
    if (!a || !sec.view) return null;
    const label = sec.labels.find(({box: [x0, y0, x1, y1]}) => px >= x0 && px <= x1 && py >= y0 && py <= y1);
    if (label) return {label};
    const r = glyphR();
    let best = null;
    for (const m of project(a, sideOf(a)).items) {
        const d = Math.hypot(scx(m.u) - px, scy(m.z) - r - py);
        if (d <= r + 4 && (!best || d <= best.d)) best = {m, d}; // later (nearer) wins ties
    }
    return best;
}

const spointers = new Map();
let sdrag = null;
scanvas.addEventListener('pointerdown', (e) => {
    scanvas.setPointerCapture(e.pointerId);
    spointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
    sdrag = {x: e.clientX, y: e.clientY, moved: spointers.size > 1};
});
scanvas.addEventListener('pointermove', (e) => {
    if (!sec.view) return;
    if (!spointers.has(e.pointerId) || !sdrag) {
        const hit = hitSection(e.clientX, e.clientY);
        const id = hit?.m?.p.id || null;
        scanvas.style.cursor = hit ? 'pointer' : '';
        if (id !== (sec.hover?.id || null)) {
            sec.hover = id ? {id} : null;
            sec.dirty = true;
        }
        return;
    }
    const prev = spointers.get(e.pointerId);
    spointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (spointers.size === 2) {
        const [p, q] = [...spointers.values()];
        const other = [...spointers.entries()].find(([id]) => id !== e.pointerId)[1];
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        if (before > 0) zoomSection((p.x + q.x) / 2, (p.y + q.y) / 2, Math.hypot(p.x - q.x, p.y - q.y) / before);
        sdrag.moved = true;
        return;
    }
    if (Math.abs(e.clientX - sdrag.x) + Math.abs(e.clientY - sdrag.y) > 4) {
        sdrag.moved = true;
        scanvas.classList.add('dragging');
    }
    panSection(e.clientX - prev.x, e.clientY - prev.y);
});

function endSectionPointer(e, click) {
    spointers.delete(e.pointerId);
    scanvas.classList.remove('dragging');
    if (click && sdrag && !sdrag.moved) {
        const hit = hitSection(e.clientX, e.clientY);
        if (hit?.label) setFocus(hit.label.id);
        else if (hit?.m) select({key: hit.m.key, item: hit.m.p, d: 0});
        else if (selected) select(null);
        sec.dirty = true;
    }
    if (!spointers.size) sdrag = null;
}

scanvas.addEventListener('pointerup', (e) => endSectionPointer(e, true));
scanvas.addEventListener('pointercancel', (e) => endSectionPointer(e, false));
scanvas.addEventListener('pointerleave', () => {
    if (sec.hover) {
        sec.hover = null;
        sec.dirty = true;
    }
});
scanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (sec.view) zoomSection(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
}, {passive: false});
scanvas.addEventListener('keydown', (e) => {
    if (!sec.view) return;
    const {l, t, r, b} = frame(), cx = (l + r) / 2, cy = (t + b) / 2;
    const step = e.shiftKey ? 240 : 80;
    const keys = {
        ArrowLeft: () => panSection(step, 0),
        ArrowRight: () => panSection(-step, 0),
        ArrowUp: () => panSection(0, step),
        ArrowDown: () => panSection(0, -step),
        '+': () => zoomSection(cx, cy, 1.25),
        '=': () => zoomSection(cx, cy, 1.25),
        '-': () => zoomSection(cx, cy, 0.8),
    };
    if (keys[e.key]) {
        e.preventDefault();
        keys[e.key]();
    }
});

// Redraw when anything it shows changes: live data, focus, selection, sheets opening, theme.
(function sectionLoop() {
    if (sec.open && T['--ink']) {
        const stamp = [focus, selected?.item?.id, selected?.key === 'areas' ? selected.item.id : '', $('workSheet').hidden, $('layersSheet').hidden, $('sheet').hidden, T['--ink']].join('|');
        if (stamp !== sec.stamp) {
            sec.stamp = stamp;
            layoutModels();
        }
        if (sec.live !== data.live) {
            sec.live = data.live;
            sec.dirty = true;
        }
        if (sec.dirty) drawSection();
    }
    requestAnimationFrame(sectionLoop);
})();
sizeSection();
setSection(sec.open);
loadModels();
