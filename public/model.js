// 3D model of one outpost: how it is built now (models/<slug>/as-built.json, from the save + live rates)
// and, optionally, a hand-made rebuild design (models/<slug>/rebuild.json). Page: /model?f=<slug>.
// Game axes x east, y south, z up (metres) map to three.js x, z, y.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

const $ = (id) => document.getElementById(id);
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const params = new URLSearchParams(location.search);
const slug = (params.get('f') || '').replace(/[^\w-]/g, '');
// embed=1: shown inside the map's Section view (an iframe). Narrower sheet, the back link opens the full page instead.
const embed = params.get('embed') === '1';
if (embed) {
    document.documentElement.classList.add('embed');
    Object.assign($('back'), {textContent: 'Full page', target: '_blank', rel: 'noopener'});
}
const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const RAW = new Set(['Iron Ore', 'Copper Ore', 'Limestone', 'Coal', 'Caterium Ore', 'Raw Quartz', 'Sulfur', 'Bauxite', 'Uranium', 'SAM', 'Crude Oil', 'Water', 'Nitrogen Gas']);

// Footprints (w across local x, d across local y, h) for designs that give only a kind.
const SIZES = {
    Smelter: [6, 9, 9],
    Foundry: [10, 9, 9],
    Constructor: [8, 10, 8],
    Assembler: [10, 15, 11],
    Manufacturer: [18, 20, 12],
    Refinery: [10, 20, 31],
    Packager: [8, 8, 12],
    Blender: [18, 16, 15],
    Splitter: [2, 2, 2],
    Merger: [2, 2, 2],
    Storage: [5, 10, 4],
    'Industrial Fluid Buffer': [8, 8, 12],
    'Fluid Buffer': [4, 4, 6],
    'Pipeline Pump': [2, 2, 2],
};
const sizeOf = (kind) => SIZES[kind] || SIZES[Object.keys(SIZES).find((k) => String(kind).includes(k))] || [4, 4, 4];

// ---- scene ----
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 5000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(0.6, 1, 0.35);
scene.add(sun);

const ink = {};

function readInks() {
    for (const k of ['m-water', 'm-land-lo', 'm-land-hi', 'm-belt', 'm-pipe', 'm-pole', 'm-storage', 'm-producing', 'm-blocked', 'm-idle', 'm-paused', 'm-off', 'fault', 'attn', 'rule', 'text', 'muted']) ink[k] = css(`--${k}`);
    scene.background = new THREE.Color(ink['m-water']);
}

readInks();

const mats = new Map();
const mat = (color, opacity = 1) => {
    const k = `${color}|${opacity}`;
    if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({
        color: new THREE.Color(color),
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 1
    }));
    return mats.get(k);
};
const V = (x, y, z) => new THREE.Vector3(x, z, y);
const box = new THREE.BoxGeometry(1, 1, 1);

// One box: size [w, d, h], at [x, y, z], pivot 'bottom' (machines, walls) or 'center' (foundations).
function boxMesh(size, at, yaw, material, pivot = 'bottom') {
    const m = new THREE.Mesh(box, material);
    m.scale.set(size[0], size[2], size[1]);
    m.position.copy(V(at[0], at[1], at[2] + (pivot === 'bottom' ? size[2] / 2 : 0)));
    m.rotation.y = (-(yaw || 0) * Math.PI) / 180;
    return m;
}

// Many boxes of one look: instanced.
function instanced(items, material, pivot) {
    const im = new THREE.InstancedMesh(box, material, items.length);
    const mtx = new THREE.Matrix4();
    items.forEach((b, i) => {
        const m = boxMesh(b.size, b.at, b.yaw, material, pivot);
        im.setMatrixAt(i, mtx.compose(m.position, m.quaternion, m.scale));
    });
    im.instanceMatrix.needsUpdate = true;
    return im;
}

function tube(points, radius, material) {
    const path = new THREE.CurvePath();
    for (let i = 1; i < points.length; i++) path.add(new THREE.LineCurve3(V(...points[i - 1]), V(...points[i])));
    return new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(2, points.length * 2), radius, 6, false), material);
}

function ring(mesh, color) {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({color: new THREE.Color(color)}));
    e.scale.setScalar(1.04);
    mesh.add(e);
}

const STATE_INK = {
    producing: 'm-producing',
    blocked: 'm-blocked',
    idle: 'm-idle',
    paused: 'm-paused',
    off: 'm-off',
    unpowered: 'fault'
};
const short = (b) => b.state !== 'blocked' && b.state !== 'unpowered' && Number.isFinite(b.productivity) && b.productivity < 80;

const pickable = [];

function builtGroup(m) {
    const g = new THREE.Group();
    const by = (t) => m.buildings.filter((b) => b.t === t);
    if (by('foundation').length) g.add(instanced(by('foundation'), mat(ink['m-land-hi']), 'center'));
    if (by('ramp').length) g.add(instanced(by('ramp'), mat(ink['m-land-hi']), 'center'));
    if (by('wall').length) g.add(instanced(by('wall'), mat(ink.rule, 0.35), 'bottom'));
    if (by('pillar').length) g.add(instanced(by('pillar'), mat(ink.rule), 'bottom'));
    for (const b of m.buildings) {
        if (['foundation', 'ramp', 'wall', 'pillar', 'deco'].includes(b.t)) continue;
        let color = ink['m-off'];
        if (b.t === 'machine' || b.t === 'extractor' || b.t === 'generator') color = ink[STATE_INK[b.state] || 'm-off'];
        else if (b.t === 'storage') color = ink['m-storage'];
        else if (b.t === 'power') color = ink['m-pole'];
        else if (b.t === 'junction' || b.t === 'support') color = ink['m-belt'];
        const mesh = boxMesh(b.size, b.at, b.yaw, mat(color));
        if (short(b)) ring(mesh, ink.attn);
        if (b.t === 'machine' || b.t === 'extractor' || b.t === 'generator' || b.t === 'storage') {
            mesh.userData = b;
            pickable.push(mesh);
        }
        g.add(mesh);
    }
    for (const l of m.lines) g.add(tube(l.p, l.t === 'pipe' ? 0.6 : 0.4, mat(l.t === 'pipe' ? ink['m-pipe'] : ink['m-belt'])));
    return g;
}

function rebuildGroup(d) {
    const g = new THREE.Group();
    const F = d.floor || {};
    const grid = F.grid || 8;
    const nx = Math.ceil((F.w || 64) / grid), ny = Math.ceil((F.d || 64) / grid);
    const slabs = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) slabs.push({
        size: [grid - 0.15, grid - 0.15, 1],
        at: [i * grid + grid / 2, j * grid + grid / 2, -0.5],
        yaw: 0
    });
    g.add(instanced(slabs, mat(ink['m-land-hi']), 'center'));
    for (const m of [...(d.machines || []), ...(d.parts || [])]) {
        const line = (d.lines || []).find((l) => l.kind === m.kind && l.recipe === m.recipe);
        const f = (m.clock ?? line?.clock ?? 100) / 100;
        const rates = line && {
            out: Object.entries(line.out || {}).map(([k, v]) => [k, v * f]),
            in: Object.entries(line.in || {}).map(([k, v]) => [k, v * f])
        };
        const b = {
            ...m,
            size: m.size || sizeOf(m.kind),
            at: [m.x, m.y, m.z || 0],
            planned: true,
            clock: m.clock ?? line?.clock,
            rates
        };
        const isPart = !(d.machines || []).includes(m);
        const mesh = boxMesh(b.size, b.at, m.yaw, mat(isPart ? ink['m-belt'] : m.kind === 'Storage' ? ink['m-storage'] : ink['m-idle']));
        if (!isPart) {
            mesh.userData = b;
            pickable.push(mesh);
        }
        g.add(mesh);
    }
    for (const b of d.belts || []) if (b.path?.length >= 2) g.add(tube(b.path, b.pipe ? 0.6 : 0.4, mat(b.pipe ? ink['m-pipe'] : ink['m-belt'])));
    return g;
}

function fit(group) {
    const bb = new THREE.Box3().setFromObject(group);
    const c = bb.getCenter(new THREE.Vector3());
    const r = Math.max(20, bb.getSize(new THREE.Vector3()).length() / 2);
    const dist = r / Math.sin((camera.fov * Math.PI) / 360);
    camera.position.copy(c).add(new THREE.Vector3(0.55, 0.6, 0.6).normalize().multiplyScalar(dist * 0.9));
    camera.near = dist / 200;
    camera.far = dist * 10;
    camera.updateProjectionMatrix();
    controls.target.copy(c);
    controls.update();
}

function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
}

addEventListener('resize', resize);

// ---- hover ----
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
const tip = $('tip');
canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(pickable.filter((p) => p.parent?.visible), false)[0];
    if (!hit) {
        tip.hidden = true;
        return;
    }
    const b = hit.object.userData;
    const rows = [b.recipe, b.clock ? `Clock ${b.clock}%` : '', b.state ? `${b.state}${Number.isFinite(b.productivity) ? `, ${b.productivity}% productive` : ''}` : b.planned ? 'Planned' : '',
        ...(b.rates?.out || []).map(([n, v]) => `→ ${n} ${fmt(v)}/min`), ...(b.rates?.in || []).map(([n, v]) => `← ${n} ${fmt(v)}/min`)].filter(Boolean);
    tip.replaceChildren(Object.assign(document.createElement('b'), {textContent: b.kind}), ...rows.map((t) => Object.assign(document.createElement('span'), {textContent: t})));
    tip.style.left = `${e.clientX + 14}px`;
    tip.style.top = `${e.clientY + 14}px`;
    tip.hidden = false;
});
canvas.addEventListener('pointerleave', () => (tip.hidden = true));

// ---- sheet ----
function rows(table, list) {
    table.replaceChildren(...list.map(({mark = '', label, value, cls = ''}) => {
        const tr = document.createElement('tr');
        tr.className = cls;
        const mk = Object.assign(document.createElement('td'), {className: 'mk mark', textContent: mark});
        const lb = Object.assign(document.createElement('td'), {textContent: label});
        const nm = Object.assign(document.createElement('td'), {className: 'num', textContent: value});
        tr.append(mk, lb, nm);
        return tr;
    }));
    if (!list.length) table.replaceChildren(Object.assign(document.createElement('caption'), {
        className: 'empty',
        textContent: 'None'
    }));
}

function legend(items) {
    $('legend').replaceChildren(...items.map(([color, label, kind = '']) => {
        const li = document.createElement('li');
        const i = document.createElement('i');
        i.className = kind;
        if (kind !== 'ring') i.style.background = color;
        li.append(i, document.createTextNode(label));
        return li;
    }));
}

function markdown(el, text) {
    el.replaceChildren();
    let list = null;
    for (const line of String(text).split(/\r?\n/)) {
        const t = line.trim();
        if (!t) {
            list = null;
            continue;
        }
        const h = /^#{1,6}\s+(.*)/.exec(t);
        const li = /^[-*]\s+(.*)/.exec(t);
        if (h) {
            el.append(Object.assign(document.createElement('h3'), {textContent: h[1]}));
            list = null;
        } else if (li) {
            list ??= el.appendChild(document.createElement('ul'));
            list.append(Object.assign(document.createElement('li'), {textContent: li[1].replace(/\*\*|`/g, '')}));
        } else {
            el.append(Object.assign(document.createElement('p'), {textContent: t.replace(/\*\*|`/g, '')}));
            list = null;
        }
    }
}

const views = {};

function show(mode) {
    const v = views[mode];
    if (!v) return;
    for (const [k, x] of Object.entries(views)) x.group.visible = k === mode;
    $('mode-built').setAttribute('aria-pressed', String(mode === 'built'));
    $('mode-rebuild').setAttribute('aria-pressed', String(mode === 'rebuild'));
    $('caption').textContent = v.caption;
    rows($('inputs'), v.inputs);
    rows($('outputs'), v.outputs);
    rows($('machines'), v.machines);
    $('mcount').textContent = v.count;
    legend(v.legend);
    fit(v.group);
    history.replaceState(null, '', `?f=${slug}${mode === 'rebuild' ? '&v=rebuild' : ''}${embed ? '&embed=1' : ''}`);
    if (embed) $('back').href = `/model?f=${slug}${mode === 'rebuild' ? '&v=rebuild' : ''}`;
}

async function getJson(url) {
    const r = await fetch(url);
    return r.ok ? r.json() : null;
}

async function main() {
    resize();
    if (!slug) {
        $('sub').textContent = 'No factory given. Open a model from the Work sheet on the map.';
        return;
    }
    const [built, plan, notes] = await Promise.all([
        getJson(`models/${slug}/as-built.json`),
        getJson(`models/${slug}/rebuild.json`),
        fetch(`models/${slug}/notes.md`).then((r) => (r.ok ? r.text() : null)),
    ]);
    if (!built && !plan) {
        $('sub').textContent = `No model for "${slug}" yet. Run: npm run model:extract -- ${slug}`;
        return;
    }
    const name = built?.name || plan?.name || slug;
    document.title = `${name} · 3D model`;
    $('title').textContent = name;
    $('sub').textContent = [built?.areaId, built ? `${fmt(built.size[0])} × ${fmt(built.size[1])} m, ${fmt(built.size[2])} m high` : ''].filter(Boolean).join(' · ');
    if (built) {
        const f = built.flows || {in: [], out: [], recipes: []};
        const machines = built.buildings.filter((b) => b.t === 'machine');
        views.built = {
            group: builtGroup(built),
            caption: `As built, from ${built.source?.save || 'the save'}${built.source?.extracted ? ` (${new Date(built.source.extracted).toLocaleDateString()})` : ''}. Full-speed rates at the current clocks.`,
            inputs: f.in.map((x) => ({
                label: x.name,
                value: fmt(x.perMin),
                cls: x.raw ? 'raw' : '',
                mark: x.raw ? '' : '*'
            })),
            outputs: f.out.map((x) => ({label: x.name, value: fmt(x.perMin)})),
            machines: f.recipes.map((l) => ({label: `${l.kind}: ${l.recipe}`, value: `${l.count}×`})),
            count: `${machines.length}, ${machines.filter(short).length} short of input`,
            legend: [[ink['m-producing'], 'Producing'], [ink['m-blocked'], 'Backed up'], [ink['m-idle'], 'Idle'], [ink.fault, 'No power'],
                ['', 'Under 80% productive', 'ring'], [ink['m-storage'], 'Storage'], [ink['m-belt'], 'Belt', 'line'], [ink['m-pipe'], 'Pipe', 'line'], [ink['m-land-hi'], 'Foundation']],
        };
        scene.add(views.built.group);
    }
    if (plan) {
        views.rebuild = {
            group: rebuildGroup(plan),
            caption: `Rebuild${plan.floor?.name ? ` on ${plan.floor.name}` : ''}${plan.floor?.w ? `, ${fmt(plan.floor.w)} × ${fmt(plan.floor.d)} m` : ''}. ${plan.summary || ''}`.trim(),
            inputs: Object.entries(plan.inputs || {}).sort((a, b) => RAW.has(b[0]) - RAW.has(a[0]) || b[1] - a[1])
                .map(([k, v]) => ({
                    label: k,
                    value: fmt(v),
                    cls: RAW.has(k) ? 'raw' : '',
                    mark: RAW.has(k) ? '' : '*'
                })),
            outputs: Object.entries(plan.target || {}).map(([k, v]) => ({label: k, value: fmt(v)})),
            machines: (plan.lines || []).map((l) => ({
                label: `${l.kind}: ${l.recipe}${l.clock && l.clock !== 100 ? ` @ ${fmt(l.clock)}%` : ''}`,
                value: `${l.count}×`
            })),
            count: `${(plan.lines || []).reduce((s, l) => s + l.count, 0)}`,
            legend: [[ink['m-idle'], 'Planned machine'], [ink['m-belt'], 'Splitter, merger'], [ink['m-storage'], 'Storage'], [ink['m-belt'], 'Belt', 'line'], [ink['m-pipe'], 'Pipe', 'line'], [ink['m-land-hi'], 'Foundation, 8 m']],
        };
        views.rebuild.group.visible = false;
        scene.add(views.rebuild.group);
    }
    $('mode-built').disabled = !views.built;
    $('mode-rebuild').disabled = !views.rebuild;
    if (!views.rebuild) $('mode-rebuild').title = 'No rebuild design yet';
    $('mode-built').onclick = () => show('built');
    $('mode-rebuild').onclick = () => show('rebuild');
    if (notes) {
        markdown($('notes'), notes);
        $('notes-sec').hidden = false;
    }
    const want = params.get('v');
    show(want === 'rebuild' && views.rebuild ? 'rebuild' : views.built ? 'built' : 'rebuild');
}

matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => location.reload());
renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
});
main();
