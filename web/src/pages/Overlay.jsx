/* The minimap overlay: a small window above the game (electron/main.cjs opens it at #/overlay). No page chrome. The map
   is centred on the player at a fixed width in metres and cannot be panned; it is the Map page's own canvas.
   Settings come from /api/settings (the Overlay section on the Settings page); the window itself is sized, placed and
   made click-through by the desktop app. */
import {worldKey} from '../worldscope.js';
import {forwardRef, useEffect, useMemo, useRef, useState} from 'react';
import {Button, Space} from 'antd';
import {CloseOutlined, MinusOutlined, PlusOutlined} from '@ant-design/icons';
import {useCompanion, useStaticLayers} from '../companion.jsx';
import {buildModel} from '../model.jsx';
import {useStore} from '../store.js';
import MapCanvas, {FILTERS0, cellOf, mergeFilters, prepStatic, problemIdsOf} from '../map/MapCanvas.jsx';
import {areaKey, useCategories} from '../map/cats.jsx';
import {resolveNetworks, useNetworks} from '../map/networks.jsx';
import {usePins} from '../map/pins.jsx';
import {useAreaIcons, useMapDetail} from '../map/areaicon.jsx';
import {useNodeIcons} from '../map/nodeicons.js';
import {useWorldBg} from '../map/worldbg.js';
import {turnBetween} from '../map/zoom.js';
import {LAYERS0} from '../shared.js';
import {useMotion} from '../motion.js';
import {moved, onMoves} from '../moves.js';

const NONE = new Set();
const OVERLAY0 = {enabled: true, size: 260, viewM: 800, shape: 'round', clickThrough: false, turn: false};
const VIEW_STEP = 1.25;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const postOverlay = (patch) => fetch('/api/settings', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({overlay: patch}),
}).catch(() => {});

/* The overlay's options, read now and again whenever the companion says they changed. */
export function useOverlayOptions() {
    const [o, setO] = useState(OVERLAY0);
    useEffect(() => {
        let dead = false;
        const read = () => fetch('/api/settings').then((r) => r.json()).then((d) => {
            if (!dead && d.overlay) setO({...OVERLAY0, ...d.overlay});
        }).catch(() => {});
        read();
        const id = setInterval(read, 2000);
        return () => {
            dead = true;
            clearInterval(id);
        };
    }, []);
    return o;
}

/* Facing arrow in the middle of the overlay: the player is always there. angle = degrees clockwise from the top. */
const Facing = forwardRef(function Facing(_p, ref) {
    return (
        <svg ref={ref} className="mmfacing" viewBox="-12 -12 24 24" aria-hidden="true">
            <path d="M0 -10 L7 7 L0 3 L-7 7Z" fill="#f5f5f5" stroke="#1a1a1c" strokeWidth="1.4" strokeLinejoin="round"/>
        </svg>
    );
});

export default function OverlayView() {
    const {live, status} = useCompanion();
    const o = useOverlayOptions();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const st = useStaticLayers();
    const S = useMemo(() => prepStatic(st), [st]);
    const [layers] = useStore('sc-map-layers', LAYERS0);
    const [mode] = useStore('sc-map-bg', 'dark');
    const [fltRaw] = useStore('sc-map-filters', FILTERS0);
    const flt = useMemo(() => mergeFilters(fltRaw), [fltRaw]);
    const [onlyProblems] = useStore('sc-map-only-problems', false);
    const problemIds = useMemo(() => problemIdsOf(M), [M]);
    const bg = useWorldBg(mode);
    const [detail] = useMapDetail();
    const world = worldKey(status) || 'default';
    const [areaIcons] = useAreaIcons(world);
    const [pins] = usePins(world);
    const CATS = useCategories(world);
    const N = useNetworks(world);
    const areaKeys = useMemo(() => [...M.areas.map((a) => areaKey(a.id)), ...pins.filter((p) => p.box && !p.shape).map((p) => p.id)], [M.areas, pins]);
    const areaHidden = useMemo(() => new Set(areaKeys.filter((k) => CATS.isHidden(k))), [areaKeys, CATS.hiddenList, CATS.cats, CATS.of]); // eslint-disable-line react-hooks/exhaustive-deps
    const areaCats = useMemo(() => new Map(areaKeys.map((k) => [k, CATS.catOf(k)?.name]).filter(([, n]) => n)), [areaKeys, CATS.cats, CATS.of]); // eslint-disable-line react-hooks/exhaustive-deps
    const netCtx = useMemo(() => ({machines: [...M.machines, ...M.generators, ...M.extractors, ...M.storage].map((x) => x.xy), switches: M.switches}), [M]);
    const netDraw = useMemo(() => resolveNetworks(S, N.nets, netCtx).filter((n) => !N.hidden.includes(n.id)), [S, N.nets, N.hidden, netCtx]);
    const nodeIcons = useNodeIcons();
    // The player is drawn here as an arrow in the middle, not as a map marker.
    const L = useMemo(() => new Set(layers.filter((l) => l !== 'players')), [layers]);
    const canvas = useRef(null);
    const player = M.players.find((p) => p.online) || M.players[0];
    const px = player?.xy?.[0];
    const py = player?.xy?.[1];
    const facing = player?.rot || 0;
    const scale = o.size / o.viewM; // px per metre
    // The companion's data arrives every half second to 5 s. The view glides between samples instead of jumping:
    // the drawn position and facing ease toward the newest sample. Nothing is predicted: it never goes beyond the data.
    const sm = useRef({s: null, cur: null, rot: null, turn: o.turn});
    sm.current.turn = o.turn;
    const [motion] = useMotion();
    sm.current.still = motion === 'off';
    // Between two snapshots the player's position comes on its own (moves.js).
    const who = useRef(null);
    who.current = player ? {id: player.id, name: player.name} : null;
    useEffect(() => onMoves(() => {
        const p = who.current && moved([who.current], 'players')[0];
        if (p?.xy && sm.current.s) sm.current.s = {x: p.xy[0], y: p.xy[1], r: p.rot || 0, t: performance.now()};
    }), []);
    useEffect(() => {
        if (px == null) return;
        const now = performance.now();
        const m = sm.current;
        m.s = {x: px, y: py, r: facing, t: now};
        if (!m.cur || Math.hypot(m.cur.x - px, m.cur.y - py) > 200) m.cur = {x: px, y: py}; // first sample or a teleport
        if (m.rot == null) m.rot = facing;
    }, [px, py, facing]);
    const big = Math.ceil(o.size * 1.45);
    const mapEl = useRef(null);
    const arrowEl = useRef(null);
    useEffect(() => {
        let id;
        let last = performance.now();
        const loop = (now) => {
            id = requestAnimationFrame(loop);
            const dt = Math.min(0.25, (now - last) / 1000);
            last = now;
            const m = sm.current;
            if (!m.s) return;
            const tx = m.s.x;
            const ty = m.s.y;
            const a = m.still ? 1 : 1 - Math.exp(-dt / 0.22);
            m.cur.x += (tx - m.cur.x) * a;
            m.cur.y += (ty - m.cur.y) * a;
            const dr = turnBetween(m.rot, m.s.r);
            m.rot += dr * (m.still ? 1 : 1 - Math.exp(-dt / 0.1));
            const v = canvas.current?.view();
            if (v && Math.hypot(v.cx - m.cur.x, v.cy - m.cur.y) * v.scale > 0.1) canvas.current.centerOn([m.cur.x, m.cur.y]); // a still player draws nothing
            if (mapEl.current) mapEl.current.style.transform = `rotate(${m.turn ? -m.rot : 0}deg)`;
            if (arrowEl.current) arrowEl.current.style.transform = `rotate(${m.turn ? 0 : m.rot}deg)`;
        };
        id = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(id);
    }, []);
    useEffect(() => {
        if (px != null) canvas.current?.zoomTo([sm.current.cur?.x ?? px, sm.current.cur?.y ?? py], scale);
    }, [px != null, scale, M.machines.length, o.size]);
    // The canvas is wider than the window so a turned map still fills the round or square frame.
    const setView = (f) => postOverlay({viewM: clamp(Math.round(o.viewM * f / 50) * 50, 100, 8000)});
    const cell = px != null ? cellOf(px, py) : null;
    return (
        <div className={`mmroot ${o.shape === 'round' ? 'round' : 'square'}`} style={{width: o.size, height: o.size}}
             onWheel={(e) => setView(e.deltaY < 0 ? 1 / VIEW_STEP : VIEW_STEP)}>
            <div className="mmmap" style={{width: big, height: big, marginLeft: (o.size - big) / 2, marginTop: (o.size - big) / 2}} ref={mapEl}>
                <MapCanvas ref={canvas} M={M} S={S} layers={L} bg={bg} mode={mode} detail={detail} icons={nodeIcons}
                           areaIcons={areaIcons} pins={pins} filters={flt} nets={netDraw} areaHidden={areaHidden} areaCats={areaCats}
                           onlyProblems={onlyProblems} problemIds={problemIds} ringIds={NONE} selId={null}
                           onPick={() => {}}/>
            </div>
            {px != null ? <Facing ref={arrowEl}/> : <div className="mmnone">Waiting for the player</div>}
            {cell ? <span className="mmcell num">{cell} · {o.viewM >= 1000 ? `${(o.viewM / 1000).toFixed(1)} km` : `${o.viewM} m`}</span> : null}
            {o.clickThrough ? null : (
                <Space.Compact orientation="vertical" className="mmctl">
                    <Button size="small" icon={<PlusOutlined/>} aria-label="Zoom in" onClick={() => setView(1 / VIEW_STEP)}/>
                    <Button size="small" icon={<MinusOutlined/>} aria-label="Zoom out" onClick={() => setView(VIEW_STEP)}/>
                    <Button size="small" icon={<CloseOutlined/>} aria-label="Hide overlay" onClick={() => postOverlay({enabled: false})}/>
                </Space.Compact>
            )}
        </div>
    );
}
