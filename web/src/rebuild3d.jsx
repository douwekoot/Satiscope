// Rebuild layout in 3D (three.js, a chunk of its own): the floors stacked, every machine as the model from your own game, or
// as the Map's drawn shape without one. The same angle, labels and picking as IsoView, which stands in without WebGL.
import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {isoFrame, outputOf} from './rebuild.js';
import {C} from './theme.js';
import {kindOfBuilding, planTurn} from './map/buildings3d.js';
import {MODEL_BASE, modelNamed, shapeOf} from './map/models.js';
import {IsoView} from './rebuildview.jsx';

const TILT = Math.asin(1 / Math.sqrt(3)); // true isometric
const SCALE = Math.sqrt(1.5); // metres to the drawing's units, the same as iso() in rebuildview.jsx
const MIN_DETAIL = 1.2; // below this many px per metre a machine is a box
const FADED = 0.18;
const PICKED = '#6fc3d9';

const boxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5); // from its corner
const at = (x, y, z, w, h, d) => new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z);

function createLayout(canvas) {
    const renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: true});
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 8000);
    scene.add(new THREE.AmbientLight('#ffffff', 1));
    const sun = new THREE.DirectionalLight('#ffffff', 3.8);
    sun.position.set(0.9, 1.3, 0.35);
    scene.add(sun);
    const used = []; // what this drawing made, freed before the next one
    const shared = new Set(); // shapes that outlive this page; they hold on to every renderer that drew them
    let group = null, pickable = [], turn = 0;

    const clear = () => {
        if (group) scene.remove(group);
        for (const x of used.splice(0)) x.dispose();
        pickable = [];
    };
    const keep = (x) => { used.push(x); return x; };
    const faded = (Material, opts, fade) => keep(new Material({...opts, ...(fade ? {transparent: true, opacity: FADED, depthWrite: false} : {})}));
    const many = (geo, material, matrices, color) => {
        shared.add(geo);
        const m = keep(new THREE.InstancedMesh(geo, material, matrices.length));
        matrices.forEach((x, i) => m.setMatrixAt(i, x));
        if (color) matrices.forEach((_, i) => m.setColorAt(i, new THREE.Color(color)));
        m.frustumCulled = false;
        group.add(m);
        return m;
    };

    /* One row of machines on the floor at height z. */
    function row(r, building, own, z, on, fade, detail) {
        const kind = kindOfBuilding(null, building);
        const mats = r.machines.map((m) => {
            if (own && detail) {
                const {min, max} = own.boundingBox;
                const mid = new THREE.Vector3((min.x + max.x) / 2, 0, (min.z + max.z) / 2);
                return new THREE.Matrix4().makeTranslation(m.x + r.w / 2, z, m.y + r.d / 2)
                    .multiply(new THREE.Matrix4().makeRotationY(planTurn([max.x - min.x, max.z - min.z], [r.w, r.d])))
                    .multiply(new THREE.Matrix4().makeTranslation(-mid.x, 0, -mid.z));
            }
            return at(m.x, z, m.y, r.w, r.h, r.d);
        });
        if (own && detail) many(own, faded(THREE.MeshLambertMaterial, {color: MODEL_BASE}, fade), mats, on ? '#5fb9d2' : '#ffffff');
        else if (detail) {
            // The drawn shape, stretched to the machine's own size.
            const {body, state} = shapeOf(kind);
            body.computeBoundingBox();
            state.computeBoundingBox();
            const box = body.boundingBox.clone().union(state.boundingBox);
            const size = box.getSize(new THREE.Vector3());
            const fit = mats.map((m) => m.clone().multiply(new THREE.Matrix4().makeScale(1 / size.x, 1 / size.y, 1 / size.z))
                .multiply(new THREE.Matrix4().makeTranslation(-box.min.x, -box.min.y, -box.min.z)));
            const paint = faded(THREE.MeshBasicMaterial, {vertexColors: true}, fade);
            many(body, paint, fit, on ? '#7fd0e6' : '#ffffff');
            many(state, paint, fit, on ? C.tealLit : '#a3a3a3');
        } else many(boxGeo, faded(THREE.MeshLambertMaterial, {color: on ? C.tealLit : MODEL_BASE}, fade), mats);
        // Clicks hit the box, never the triangles.
        const hit = many(boxGeo, keep(new THREE.MeshBasicMaterial({colorWrite: false, depthWrite: false})), r.machines.map((m) => at(m.x, z, m.y, r.w, r.h, r.d)));
        hit.userData.key = r.key;
        pickable.push(hit);
        // One manifold in (whole) and one out (dashed) per rank of machines.
        const whole = [], dashes = [];
        r.machines.filter((_, i) => i % r.per === 0).forEach((m, rank) => {
            const end = r.x + Math.min(r.per, r.count - rank * r.per) * (r.w + 2) - 2;
            whole.push(at(r.x - 3, z, m.y - 2.5, end - r.x + 3, 0.4, 0.9));
            for (let x = r.x; x < end + 3; x += 3) dashes.push(at(x, z, m.y + r.d + 1.5, Math.min(2, end + 3 - x), 0.4, 0.9));
        });
        many(boxGeo, faded(THREE.MeshBasicMaterial, {color: C.text4}, fade), whole);
        many(boxGeo, faded(THREE.MeshBasicMaterial, {color: C.text2}, fade), dashes);
    }

    return {
        /* Draws the layout and answers how many buildings had a model of their own. */
        async draw({layout, buildings, picked, floor, box, gap, size: [width, height]}) {
            const mine = ++turn;
            const kinds = [...new Set(buildings.values())];
            const models = new Map(await Promise.all(kinds.map(async (b) => [b, await modelNamed(b)])));
            if (mine !== turn) return null;
            clear();
            group = new THREE.Group();
            const scale = Math.min(width / box[2], height / box[3]);
            const {w, d} = layout;
            layout.floors.forEach((f, n) => {
                const z = n * gap;
                const fade = floor !== 'All' && floor !== f.floor;
                many(boxGeo, faded(THREE.MeshLambertMaterial, {color: '#26262b'}, fade), [at(0, z - 1.5, 0, w, 1.45, d)]);
                const points = [];
                for (let x = 8; x < w; x += 8) points.push(x, z, 0, x, z, d);
                for (let y = 8; y < d; y += 8) points.push(0, z, y, w, z, y);
                const grid = keep(new THREE.BufferGeometry()).setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
                group.add(new THREE.LineSegments(grid, faded(THREE.LineBasicMaterial, {color: '#45454c'}, fade)));
                for (const r of f.rows) row(r, buildings.get(r.key), models.get(buildings.get(r.key)), z, picked === r.key, fade, !fade && scale >= MIN_DETAIL);
            });
            scene.add(group);
            // The drawing's box (as in IsoView) in the middle of the canvas.
            renderer.setPixelRatio(Math.min(3, window.devicePixelRatio || 1));
            renderer.setSize(width, height, false);
            Object.assign(camera, {left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2, zoom: scale * SCALE});
            camera.position.setFromSphericalCoords(4000, Math.PI / 2 - TILT, Math.PI / 4);
            camera.lookAt(0, 0, 0);
            camera.updateMatrixWorld();
            const side = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
            const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
            camera.position.addScaledVector(side, (box[0] + box[2] / 2) / SCALE).addScaledVector(up, -(box[1] + box[3] / 2) / SCALE);
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            renderer.render(scene, camera);
            return [...models.values()].filter(Boolean).length;
        },
        /* A plan without lines: an empty picture. */
        empty() {
            turn++;
            clear();
            renderer.render(scene, camera);
        },
        pick(x, y) { // 0 to 1 over the canvas
            const ray = new THREE.Raycaster();
            ray.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
            return ray.intersectObjects(pickable, false)[0]?.object.userData.key ?? null;
        },
        dispose() {
            turn++;
            clear();
            for (const geo of shared) geo.dispose(); // uploaded again when next drawn
            renderer.dispose();
            renderer.forceContextLoss(); // else the browser keeps the graphics context until it runs out of them
        },
    };
}

export default function Layout3D(props) {
    const {layout, lines, picked, floor, onPick} = props;
    const host = useRef(null), canvas = useRef(null), engine = useRef(null);
    const [size, setSize] = useState(null);
    const [flat, setFlat] = useState(false);
    const [models, setModels] = useState(null);
    const frame = isoFrame(layout);

    useEffect(() => {
        try {
            engine.current = createLayout(canvas.current);
        } catch {
            setFlat(true); // no WebGL
            return undefined;
        }
        const ro = new ResizeObserver(([e]) => setSize([Math.round(e.contentRect.width), Math.round(e.contentRect.height)]));
        ro.observe(host.current);
        return () => {
            ro.disconnect();
            engine.current.dispose();
        };
    }, []);
    // Only what is drawn: the page renders again on every poll.
    const drawn = JSON.stringify([layout, picked, floor, size, lines.map((l) => [l.key, l.building])]);
    useEffect(() => {
        if (!size?.[0] || !size[1]) return;
        if (!frame) {
            engine.current.empty();
            return;
        }
        engine.current.draw({layout, buildings: new Map(lines.map((l) => [l.key, l.building])), picked, floor, size, ...frame})
            .then((n) => { if (n !== null) setModels(n); });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [drawn]);

    if (flat) return <IsoView {...props}/>;
    const pick = (e) => {
        const r = canvas.current.getBoundingClientRect();
        return engine.current.pick((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    };
    const byKey = new Map(lines.map((l) => [l.key, l]));
    return (
        <div className="rb3d" ref={host} data-models={models ?? undefined}>
            <canvas ref={canvas} role="img" aria-label={`The rebuild on ${layout.floors.length} floors`}
                    onClick={(e) => { const key = pick(e); if (key) onPick(key); }}
                    onPointerMove={(e) => { e.currentTarget.style.cursor = pick(e) ? 'pointer' : ''; }}/>
            {frame ? (
                <svg viewBox={frame.box.join(' ')} aria-hidden="true">
                    {layout.floors.map((f, n) => <FloorLabel key={f.floor} f={f} at={frame.label(n)} unit={frame.unit} byKey={byKey} picked={picked}
                                                            faded={floor !== 'All' && floor !== f.floor}/>)}
                </svg>
            ) : null}
        </div>
    );
}

function FloorLabel({f, at: [x, y], unit, byKey, picked, faded: off}) {
    return (
        <g textAnchor="end" fontSize={unit} opacity={off ? FADED : 1}>
            <text x={x} y={y - f.rows.length * unit * 1.3} fill={C.text}>Floor {f.floor}</text>
            {f.rows.map((r, i) => (
                <text key={r.key} x={x} y={y - (f.rows.length - 1 - i) * unit * 1.3} fill={picked === r.key ? PICKED : C.text3} fontSize={unit * 0.9}>
                    {r.count} × {outputOf(byKey.get(r.key))}
                </text>
            ))}
        </g>
    );
}
