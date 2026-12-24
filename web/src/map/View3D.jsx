// The Map in 3D: the machines of the newest save at their real heights, belts between them, the Predicted speed on
// every machine. A second view of the same map page (MapPage.jsx switches between this and MapCanvas); a machine is
// picked the same way and opens the same card.
//
// Buildings: the models taken from your own game (src/gamemodels.js, served from
// %APPDATA%/Satiscope/assets/models) when there are any, else shapes drawn from boxes and cylinders (buildings3d.js).
// One instanced mesh per building kind keeps a big factory smooth.
import {forwardRef, useEffect, useImperativeHandle, useRef} from 'react';
import * as THREE from 'three';
import {MapControls} from 'three/addons/controls/MapControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {C} from '../theme.js';
import {SHAPES, STATE_COLOR, beltSegments, portSides, turnOf as turnFor, unitsOf} from './buildings3d.js';
import {loadOf} from './flowcore.js';

const ROLE = {body: '#5a5a62', trim: '#8a8a93', light: '#c4c4ca', void: '#0b0b0d', state: '#ffffff'};
const DIM_BODY = '#3a3a40';
const MODEL_BASE = '#8a867f';
const LOD_ZOOM = 1.2; // below this many px per metre a model is drawn as its box
const DIM_STATE = '#3a3a40';
// How a model's front turns against the building's turn in the save. Checked by eye against the game, see docs/3d-view.md.
const POLAR = 0.85;
const AZIMUTH = -0.6;

// ---- geometry of the drawn shapes (built once per kind)
const tone = (g, hex) => {
    const n = g.attributes.normal;
    const c = new Float32Array(n.count * 3);
    const col = new THREE.Color(hex);
    for (let k = 0; k < n.count; k++) {
        const f = n.getY(k) > 0.5 ? 1 : 0.55 + 0.2 * Math.abs(n.getX(k));
        c.set([col.r * f, col.g * f, col.b * f], k * 3);
    }
    return g.setAttribute('color', new THREE.BufferAttribute(c, 3));
};
function partGeo([t, role, x, y, z, a, b, c, turn = 0]) {
    let g;
    if (t === 'b') {
        g = new THREE.BoxGeometry(a, b, c);
        if (turn) g.rotateZ(turn);
        g.translate(x, y + b / 2, z);
    } else if (t === 'c') {
        g = new THREE.CylinderGeometry(a, a, b, 14).translate(x, y + b / 2, z);
    } else if (t === 'cx') {
        g = new THREE.CylinderGeometry(a, a, b, 12).rotateZ(Math.PI / 2).translate(x, y + a, z);
    } else {
        g = new THREE.CylinderGeometry(a, a, b, 12).rotateX(Math.PI / 2).translate(x, y + a, z);
    }
    g.deleteAttribute('uv');
    return tone(g.index ? g.toNonIndexed() : g, ROLE[role]);
}
const shapeCache = new Map();
function shapeOf(kind) {
    if (!shapeCache.has(kind)) {
        const parts = SHAPES[kind];
        shapeCache.set(kind, {
            body: mergeGeometries(parts.filter((p) => p[1] !== 'state').map(partGeo)),
            state: mergeGeometries(parts.filter((p) => p[1] === 'state').map(partGeo)),
            gauge: parts.filter((p) => p[1] !== 'void').reduce((h, p) => Math.max(h, p[3] + (p[0] === 'b' || p[0] === 'c' ? p[6] : 0)), 0),
        });
    }
    return shapeCache.get(kind);
}

// ---- exported models: index.json says which building classes have one
let modelIndex = null;
const modelCache = new Map();
const loader = new GLTFLoader();
const modelsReady = () => {
    modelIndex ??= fetch('/assets/models/index.json').then((r) => (r.ok ? r.json() : {models: {}})).then((j) => j.models ?? {}, () => ({}))
        .then((models) => {
            if (!Object.keys(models).length) modelIndex = null; // not extracted yet: ask again next time
            return models;
        });
    return modelIndex;
};
/** One merged geometry for a class (all meshes of the exported scene, in place), or null when there is none. */
function modelOf(cls) {
    if (!modelCache.has(cls)) {
        modelCache.set(cls, modelsReady().then(async (idx) => {
            const file = idx[cls]?.file;
            if (!file || !/^[\w-]+\.glb$/.test(file)) return null;
            const gltf = await loader.loadAsync(`/assets/models/${file}`);
            gltf.scene.updateMatrixWorld(true);
            const parts = [];
            gltf.scene.traverse((o) => {
                if (!o.isMesh) return;
                const g = o.geometry.clone();
                g.applyMatrix4(o.matrixWorld);
                for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
                if (!g.attributes.normal) g.computeVertexNormals();
                parts.push(g.index ? g.toNonIndexed() : g);
            });
            if (!parts.length) return null;
            const geo = mergeGeometries(parts);
            geo.computeBoundingBox();
            const size = geo.boundingBox.getSize(new THREE.Vector3());
            if (Math.max(size.x, size.y, size.z) > 100) geo.scale(0.01, 0.01, 0.01); // exported in centimetres
            geo.computeBoundingBox();
            return geo;
        }).catch(() => null).then((geo) => {
            if (!geo) modelCache.delete(cls); // may appear later
            return geo;
        }));
    }
    return modelCache.get(cls);
}

const dimmed = (u, lit, onlyProblems) => (lit && !lit.has(u.id)) || (onlyProblems && u.state === 'full');

function createEngine(host, canvas, labels, handlers) {
    const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(C.ground);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 24000);
    scene.add(new THREE.AmbientLight('#ffffff', 1.0));
    const sun = new THREE.DirectionalLight('#ffffff', 1.7);
    sun.position.set(-0.4, 1, 0.6);
    scene.add(sun);
    const controls = new MapControls(camera, canvas);
    Object.assign(controls, {enableDamping: false, zoomToCursor: true, minZoom: 0.02, maxZoom: 60, maxPolarAngle: 1.45});
    controls.listenToKeyEvents(canvas);

    const S = {units: [], belts: [], areas: [], props: {}, meshes: [], pickable: [], rings: null, beltLines: null, flat: null, built: 0, size: [1, 1]};
    const V = new THREE.Vector3();
    const Q = new THREE.Quaternion();
    const M4 = new THREE.Matrix4();
    const UP = new THREE.Vector3(0, 1, 0);
    const K = new THREE.Color();
    const K2 = new THREE.Color();
    let frame = 0;
    const render = () => {
        frame = 0;
        renderer.render(scene, camera);
        placeLabels();
    };
    const want = () => { frame ||= requestAnimationFrame(render); };

    const spot = (x, y, z) => V.set(x, z, y);
    // Exported models keep Unreal's axes (x forward, y to the side, z up), so their front is +X; the hand-built shapes face +Z.
    const turnOf = (u, own) => turnFor(u.yaw, own);
    const place = (target, zoom) => {
        controls.target.copy(target);
        camera.position.setFromSphericalCoords(9000, POLAR, AZIMUTH).add(target);
        camera.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, zoom));
        camera.updateProjectionMatrix();
        controls.update();
        want();
    };
    const view = () => ({cx: controls.target.x, cy: controls.target.z, scale: camera.zoom});
    const lod = () => {
        const near = camera.zoom >= LOD_ZOOM;
        for (const g of S.groups ?? []) if (g.proxy && g.body.visible !== near) { g.body.visible = near; g.proxy.visible = !near; }
    };
    controls.addEventListener('change', () => { lod(); want(); });
    let viewTimer = 0;
    controls.addEventListener('end', () => handlers.onView?.(view()));
    controls.addEventListener('change', () => {
        clearTimeout(viewTimer);
        viewTimer = setTimeout(() => handlers.onView?.(view()), 400);
    });

    /** Fits a list of [x, y] points (metres) into the window, leaving `beside` px at the sides. */
    const fit = (pts, max = 12, beside = {}) => {
        if (!pts.length) return;
        camera.updateMatrixWorld();
        const r = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const u = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        let [a, b, c, d] = [Infinity, -Infinity, Infinity, -Infinity];
        const mid = new THREE.Vector3();
        for (const [x, y, z = 0] of pts) {
            const p = new THREE.Vector3(x, z, y);
            const px = p.dot(r);
            const py = p.dot(u);
            [a, b, c, d] = [Math.min(a, px), Math.max(b, px), Math.min(c, py), Math.max(d, py)];
            mid.add(p.multiplyScalar(1 / pts.length));
        }
        const [w, h] = S.size;
        const left = beside.left ?? 0;
        const right = beside.right ?? 0;
        const zoom = Math.min(max, (w - left - right - 80) / Math.max(1, b - a), (h - 80) / Math.max(1, d - c));
        // Move the middle so the picture sits in the space the cards leave.
        mid.addScaledVector(r, -(left - right) / 2 / zoom);
        place(mid, zoom);
    };
    const wholeMap = () => fit(S.units.map((u) => [u.x, u.y, u.z]), 3);

    // ---- what stands in the scene
    const clearMeshes = () => {
        for (const m of S.meshes) {
            scene.remove(m);
            m.dispose?.();
        }
        S.meshes = [];
        S.pickable = [];
    };
    const instanced = (geo, material, n) => {
        const m = new THREE.InstancedMesh(geo, material, Math.max(1, n));
        m.count = n;
        m.frustumCulled = false;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(m);
        S.meshes.push(m);
        return m;
    };
    // One material each for as long as the view is open: the scene is rebuilt on every poll, and three.js never frees a
    // material or geometry by itself.
    const vertexMat = new THREE.MeshBasicMaterial({vertexColors: true});
    const modelMat = new THREE.MeshLambertMaterial({color: MODEL_BASE}); // the game's machines are mid grey, not white
    const plainMat = new THREE.MeshBasicMaterial({color: '#ffffff'});
    const beltMat = new THREE.LineBasicMaterial({vertexColors: true});
    const ringMat = new THREE.MeshBasicMaterial({color: C.tealLit, side: THREE.DoubleSide, depthTest: false});
    const edgeMat = new THREE.LineBasicMaterial({color: C.line});
    const floorMat = new THREE.MeshBasicMaterial({color: '#5a5a63', transparent: true, opacity: 0.16, depthWrite: false});
    const boxes = new Map(); // a model's geometry -> its box and its plate
    const boxesOf = (own) => {
        if (!boxes.has(own)) {
            const size = own.boundingBox.getSize(new THREE.Vector3());
            const mid = own.boundingBox.getCenter(new THREE.Vector3());
            boxes.set(own, {
                size,
                box: new THREE.BoxGeometry(size.x, size.y, size.z).translate(mid.x, mid.y, mid.z),
                plate: new THREE.BoxGeometry(Math.max(6, size.x), 0.4, Math.max(6, size.z)).translate(0, 0.2, 0),
            });
        }
        return boxes.get(own);
    };
    const gaugeGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const ringGeo = new THREE.RingGeometry(5.6, 6.6, 40).rotateX(-Math.PI / 2);
    const planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

    async function build() {
        const token = ++S.built;
        const groups = new Map(); // key -> {kind, geo, lit, units}
        const classes = [...new Set(S.units.map((u) => u.cls).filter(Boolean))];
        const models = new Map((await Promise.all(classes.map(async (c) => [c, await modelOf(c)]))).filter(([, g]) => g));
        if (token !== S.built) return;
        for (const u of S.units) {
            const own = models.get(u.cls);
            const key = own ? `m:${u.cls}` : `s:${u.kind}`;
            if (!groups.has(key)) groups.set(key, {key, own, kind: u.kind, units: []});
            groups.get(key).units.push(u);
        }
        clearMeshes();
        S.groups = [];
        for (const g of groups.values()) {
            const shape = g.own ? null : shapeOf(g.kind);
            const n = g.units.length;
            const body = instanced(g.own ?? shape.body, g.own ? modelMat : vertexMat, n);
            let plate;
            let reach;
            let proxy = null;
            if (g.own) {
                const b = boxesOf(g.own);
                proxy = instanced(b.box, modelMat, n);
                body.visible = camera.zoom >= LOD_ZOOM;
                proxy.visible = !body.visible;
                plate = instanced(b.plate, plainMat, n);
                reach = Math.min(12, b.size.y);
            } else {
                plate = instanced(shape.state, vertexMat, n);
                reach = Math.min(shape.gauge, 8);
            }
            const gauge = instanced(gaugeGeo, plainMat, n);
            g.units.forEach((u, i) => {
                spot(u.x, u.y, u.z);
                Q.setFromAxisAngle(UP, turnOf(u, !!g.own));
                M4.compose(V, Q, new THREE.Vector3(1, 1, 1));
                body.setMatrixAt(i, M4);
                proxy?.setMatrixAt(i, M4);
                plate.setMatrixAt(i, M4);
                // The gauge stands at the back corner: as tall as the machine at full speed, filled to the predicted speed.
                const at = new THREE.Vector3(6.6, 0, -5.8).applyQuaternion(Q).add(V);
                gauge.setMatrixAt(i, M4.compose(at, Q, new THREE.Vector3(1, Math.max(0.15, reach * (u.state === 'off' ? 0.2 : u.rate)), 1)));
            });
            body.userData = {units: g.units};
            plate.userData = {units: g.units};
            if (proxy) proxy.userData = {units: g.units};
            S.pickable.push(proxy ?? body, plate); // a model is picked by its box, never by its triangles
            S.groups.push({units: g.units, body, proxy, plate, gauge, own: !!g.own});
        }
        paint();
        want();
    }

    /** Colours and what is shown: dimming, the way to a cause, the floor shown. */
    function paint() {
        const {flowWay, floorIds, onlyProblems} = S.props;
        const lit = flowWay?.units?.size ? flowWay.units : null;
        for (const g of S.groups ?? []) {
            g.units.forEach((u, i) => {
                const dim = dimmed(u, lit, onlyProblems);
                const hide = floorIds && !floorIds.has(u.id);
                const st = STATE_COLOR[u.state] ?? STATE_COLOR.none;
                const tint = hide ? '#000000' : dim ? DIM_BODY : g.own ? K.set('#ffffff').lerp(K2.set(st), 0.38) : '#ffffff';
                g.body.setColorAt(i, K.set(tint));
                // Seen from far away the box carries the state: mostly the state colour, so it reads at a few pixels.
                g.proxy?.setColorAt(i, hide ? K.set('#000000') : dim ? K.set(DIM_BODY) : K.set('#ffffff').lerp(K2.set(st), 0.8));
                g.plate.setColorAt(i, K.set(dim ? DIM_STATE : STATE_COLOR[u.state] ?? STATE_COLOR.none));
                g.gauge.setColorAt(i, K.set(dim ? DIM_STATE : STATE_COLOR[u.state] ?? STATE_COLOR.none));
                if (hide) { // collapse what the floor filter hides
                    for (const m of [g.body, g.proxy, g.plate, g.gauge].filter(Boolean)) {
                        m.getMatrixAt(i, M4);
                        M4.scale(V.set(0, 0, 0));
                        m.setMatrixAt(i, M4);
                    }
                }
            });
            for (const m of [g.body, g.proxy, g.plate, g.gauge].filter(Boolean)) {
                m.instanceMatrix.needsUpdate = true;
                if (m.instanceColor) m.instanceColor.needsUpdate = true;
            }
        }
        paintBelts();
        paintRings();
        want();
    }
    // Hidden units keep a zero-size matrix until the next build; a rebuild happens on every new answer, and floors change
    // rarely, so build again when the floor filter changes.

    function paintBelts() {
        if (S.beltLines) {
            scene.remove(S.beltLines);
            S.beltLines.geometry.dispose();
            S.beltLines = null;
        }
        const {flowWay, floorIds} = S.props;
        if (floorIds) return;
        const segs = [];
        S.belts.forEach((b, i) => {
            const on = flowWay?.belts?.has(b.i ?? i);
            const hex = b.cause ? C.orange : on ? C.text : flowWay ? '#2a2a2e' : loadOf(b) >= 0.95 ? C.text : loadOf(b) >= 0.02 ? C.text4 : C.line;
            for (const s of beltSegments(b)) segs.push([s, hex]);
        });
        if (!segs.length) return;
        const pos = new Float32Array(segs.length * 6);
        const col = new Float32Array(segs.length * 6);
        segs.forEach(([s, hex], i) => {
            pos.set([s[0], s[2], s[1], s[3], s[5], s[4]], i * 6);
            K.set(hex);
            col.set([K.r, K.g, K.b, K.r, K.g, K.b], i * 6);
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        S.beltLines = new THREE.LineSegments(geo, beltMat);
        S.beltLines.frustumCulled = false;
        scene.add(S.beltLines);
    }

    function paintRings() {
        if (S.rings) {
            scene.remove(S.rings);
            S.rings.dispose();
            S.rings = null;
        }
        const ids = new Set([...(S.props.ringIds ?? []), ...(S.props.selId != null ? [S.props.selId] : [])]);
        const at = S.units.filter((u) => ids.has(u.id)).slice(0, 300);
        if (!at.length) return;
        const m = new THREE.InstancedMesh(ringGeo, ringMat, at.length);
        at.forEach((u, i) => m.setMatrixAt(i, M4.setPosition(spot(u.x, u.y, u.z + 0.2))));
        m.renderOrder = 10;
        m.frustumCulled = false;
        scene.add(m);
        S.rings = m;
    }

    // ---- area outlines, floors and names
    function paintAreas() {
        if (S.flat) {
            scene.remove(S.flat);
            S.flat.traverse((o) => { if (o.geometry !== planeGeo) o.geometry?.dispose(); });
        }
        const grp = new THREE.Group();
        for (const a of S.areas) {
            const [x0, y0, x1, y1] = a.box;
            const zs = S.units.filter((u) => u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1).map((u) => u.z);
            const z0 = zs.length ? Math.min(...zs) - 0.3 : 0;
            const loop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => new THREE.Vector3(x, z0, y))), edgeMat);
            grp.add(loop);
            const levels = a.levels?.length > 1 ? a.levels : [];
            for (const l of levels) {
                const p = new THREE.Mesh(planeGeo, floorMat);
                p.scale.set(x1 - x0, 1, y1 - y0);
                p.position.set((x0 + x1) / 2, l.z0 - 0.2, (y0 + y1) / 2);
                grp.add(p);
            }
            a.z0 = z0;
        }
        scene.add(grp);
        S.flat = grp;
        labels.replaceChildren();
        S.labels = S.areas.filter((a) => a.name).map((a) => {
            const el = document.createElement('div');
            el.className = 'view3d-name';
            el.textContent = a.name;
            labels.append(el);
            return {el, at: new THREE.Vector3((a.box[0] + a.box[2]) / 2, (a.z0 ?? 0) + 1, a.box[1]), box: a.box};
        });
    }
    function placeLabels() {
        const [w, h] = S.size;
        for (const l of S.labels ?? []) {
            V.copy(l.at).project(camera);
            const x = (V.x * 0.5 + 0.5) * w;
            const y = (-V.y * 0.5 + 0.5) * h;
            const show = x > -50 && x < w + 50 && y > 0 && y < h && camera.zoom > 0.25;
            l.el.style.display = show ? '' : 'none';
            if (show) l.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -110%)`;
        }
    }

    // ---- picking: a click that did not drag
    const ray = new THREE.Raycaster();
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY, e.button]; });
    canvas.addEventListener('pointerup', (e) => {
        if (!down || down[2] !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
        const r = canvas.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        let best = null;
        for (const m of S.pickable) {
            for (const hit of ray.intersectObject(m, false)) {
                if (hit.instanceId == null) continue;
                const u = m.userData.units[hit.instanceId];
                if (S.props.floorIds && !S.props.floorIds.has(u.id)) continue;
                if (!best || hit.distance < best.d) best = {d: hit.distance, u};
            }
        }
        handlers.onPick?.(best ? best.u.unit.o : null);
    });

    const resize = () => {
        const w = host.clientWidth || 1;
        const h = host.clientHeight || 1;
        S.size = [w, h];
        renderer.setSize(w, h, false);
        Object.assign(camera, {left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2});
        camera.updateProjectionMatrix();
        want();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    return {
        /** New data: the machines and belts of a prediction, the area boxes. */
        data(F, areas) {
            S.units = unitsOf(F);
            S.belts = F?.belts ?? [];
            S.areas = (areas ?? []).filter((a) => a.box);
            S.lastF = F;
            paintAreas();
            build();
        },
        style(props) {
            const rebuild = props.floorIds !== S.props.floorIds;
            S.props = props;
            paint();
            if (rebuild && S.groups?.length) build();
        },
        start(initial) {
            if (initial?.scale) place(new THREE.Vector3(initial.cx, 0, initial.cy), initial.scale);
            else wholeMap();
        },
        flyTo(points, zoom, beside) { fit(points.map(([x, y]) => [x, y, zOf(x, y)]), zoom ?? 12, beside); },
        centerOn([x, y]) { place(new THREE.Vector3(x, controls.target.y, y), camera.zoom); },
        zoom(f) { place(controls.target.clone(), camera.zoom * f); handlers.onView?.(view()); },
        whole: wholeMap,
        view,
        ports: () => portSides(S.lastF),
        stats: () => ({units: S.units.length, groups: (S.groups ?? []).length, models: (S.groups ?? []).filter((g) => g.own).length}),
        dispose() {
            ro.disconnect();
            cancelAnimationFrame(frame);
            clearTimeout(viewTimer);
            S.built++; // a build still waiting for its models stops
            clearMeshes();
            S.beltLines?.geometry.dispose();
            S.rings?.dispose();
            S.flat?.traverse((o) => o.geometry?.dispose());
            for (const b of boxes.values()) { b.box.dispose(); b.plate.dispose(); }
            for (const x of [vertexMat, modelMat, plainMat, beltMat, ringMat, edgeMat, floorMat, gaugeGeo, ringGeo]) x.dispose();
            controls.dispose();
            renderer.dispose();
        },
    };
    function zOf(x, y) {
        let best = null;
        for (const u of S.units) {
            const d = Math.hypot(u.x - x, u.y - y);
            if (!best || d < best.d) best = {d, z: u.z};
        }
        return best?.z ?? 0;
    }
}

const View3D = forwardRef(function View3D({F, M, flowWay, floorIds, ringIds, selId, onlyProblems, onPick, onView, initialView}, ref) {
    const host = useRef(null);
    const canvas = useRef(null);
    const names = useRef(null);
    const engine = useRef(null);
    const handlers = useRef({});
    handlers.current = {onPick, onView};
    useImperativeHandle(ref, () => ({
        flyTo: (...a) => engine.current?.flyTo(...a),
        centerOn: (...a) => engine.current?.centerOn(...a),
        zoomTo: (...a) => engine.current?.flyTo(...a),
        zoom: (f) => engine.current?.zoom(f),
        whole: () => engine.current?.whole(),
        view: () => engine.current?.view(),
    }));
    useEffect(() => {
        const e = createEngine(host.current, canvas.current, names.current, {onPick: (o) => handlers.current.onPick?.(o), onView: (v) => handlers.current.onView?.(v)});
        engine.current = e;
        window.__view3d = e; // browser tests
        e.data(F, M.areas);
        e.start(initialView);
        return () => {
            e.dispose();
            engine.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => { engine.current?.data(F, M.areas); }, [F, M.areas]);
    useEffect(() => { engine.current?.style({flowWay, floorIds, ringIds, selId, onlyProblems}); }, [flowWay, floorIds, ringIds, selId, onlyProblems]);
    return (
        <div className="view3d" ref={host} data-view="3d">
            <canvas ref={canvas} tabIndex={0} aria-label="The factories in 3D, with every machine at its height. Every machine is also in the lists."/>
            <div className="view3d-names" ref={names} aria-hidden="true"/>
        </div>
    );
});

export default View3D;
