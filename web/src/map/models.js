// What stands for a building in the 3D views (map/View3D.jsx and rebuild3d.jsx): the model taken from your own game when there
// is one, else the shape drawn from boxes and cylinders (buildings3d.js).
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {SHAPES, classNamed, faceOut} from './buildings3d.js';

const ROLE = {body: '#5a5a62', trim: '#8a8a93', light: '#c4c4ca', void: '#0b0b0d', state: '#ffffff'};
export const MODEL_BASE = '#8a867f'; // the game's machines are mid grey, not white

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
export function shapeOf(kind) {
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
export function modelOf(cls) {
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
            faceOut(geo.attributes.position.array, geo.attributes.normal.array);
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

/** The model of a building known by its name in the game ("Smelter"), or null. */
export const modelNamed = async (building) => {
    const cls = classNamed(building, Object.keys(await modelsReady()));
    return cls ? modelOf(cls) : null;
};
