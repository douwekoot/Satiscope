// A small map of one area (the Dashboard's problem detail, the Transport train detail). It draws with the Map page's
// own scene (map/MapCanvas.jsx drawScene), so it has the same background image, markers, layers and problem styling.
import {useEffect, useMemo, useRef} from 'react';
import {Button} from 'antd';
import {AimOutlined, ZoomInOutlined, ZoomOutOutlined} from '@ant-design/icons';
import {useStaticLayers} from '../companion.jsx';
import {useStore} from '../store.js';
import {useWorldBg} from './worldbg.js';
import {drawScene, prepStatic, problemIdsOf} from './MapCanvas.jsx';
import {onMoves} from '../moves.js';

const LAYERS0 = ['machines', 'generators', 'extractors', 'storage', 'belts', 'rails', 'trains', 'stations', 'nodes', 'pipes', 'hypertubes'];
const prepped = new WeakMap();
const prepOnce = (st) => {
    if (!st) return prepStatic(null);
    if (!prepped.has(st)) prepped.set(st, prepStatic(st));
    return prepped.get(st);
};

/* box = [x, y, w, h] in metres; focus = machines and trains = trains to ring; picked = the selected machine. */
export default function MiniMap({M, focus = [], trains = [], box, picked, label, hiLines, extraLayers = [], labels}) {
    const canvas = useRef(null);
    const wrap = useRef(null);
    const st = useStaticLayers();
    const S = useMemo(() => prepOnce(st), [st]);
    const [layers] = useStore('sc-map-layers', LAYERS0);
    const [mode] = useStore('sc-map-bg', 'dark');
    const bg = useWorldBg(mode);
    const L = useMemo(() => new Set([...layers.filter((l) => l !== 'grid' && l !== 'areas' && l !== 'areaboxes' && l !== 'drawings' && l !== 'pins' && l !== 'players'), ...extraLayers]), [layers, extraLayers.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
    const problemIds = useMemo(() => problemIdsOf(M), [M]);
    const ringIds = useMemo(() => new Set([...focus.map((x) => x.id), ...trains.map((x) => x.id)]), [focus, trains]);
    const props = {
        M,
        S,
        layers: L,
        onlyProblems: false,
        problemIds,
        bg,
        mode,
        ringIds,
        selId: picked?.id ?? null,
        pins: [],
        hiLines
    };

    // The view starts fitted to the box; wheel and buttons zoom, dragging pans. It resets when the box changes.
    const view = useRef({f: 1, dx: 0, dy: 0});
    const boxKey = box.join(',');
    const lastKey = useRef(boxKey);
    if (lastKey.current !== boxKey) {
        lastKey.current = boxKey;
        view.current = {f: 1, dx: 0, dy: 0};
    }
    const base = () => {
        const r = wrap.current.getBoundingClientRect();
        return Math.min(r.width / box[2], r.height / box[3]);
    };
    const zoomBy = (k, at) => {
        const v = view.current;
        const r = wrap.current.getBoundingClientRect();
        const b = base();
        const f = Math.max(0.5, Math.min(40, v.f * k));
        const ax = at ? at[0] : r.width / 2;
        const ay = at ? at[1] : r.height / 2;
        const wx = (ax - r.width / 2) / (b * v.f) + box[0] + box[2] / 2 + v.dx;
        const wy = (ay - r.height / 2) / (b * v.f) + box[1] + box[3] / 2 + v.dy;
        v.dx = wx - (ax - r.width / 2) / (b * f) - (box[0] + box[2] / 2);
        v.dy = wy - (ay - r.height / 2) / (b * f) - (box[1] + box[3] / 2);
        v.f = f;
        drawRef.current();
    };
    const draw = () => {
        const cv = canvas.current;
        const el = wrap.current;
        if (!cv || !el) return;
        const r = el.getBoundingClientRect();
        const w = Math.max(1, r.width);
        const h = Math.max(1, r.height);
        const dpr = window.devicePixelRatio || 1;
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
            cv.width = Math.round(w * dpr);
            cv.height = Math.round(h * dpr);
        }
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        // Fit the box like an SVG viewBox with "meet": the whole box is visible, centred.
        const scale = Math.min(w / box[2], h / box[3]) * view.current.f;
        drawScene(ctx, {
            cx: box[0] + box[2] / 2 + view.current.dx,
            cy: box[1] + box[3] / 2 + view.current.dy,
            scale
        }, w, h, props);
        if (labels) {
            const taken = [];
            const X = (x) => (x - (box[0] + box[2] / 2 + view.current.dx)) * scale + w / 2;
            const Y = (y) => (y - (box[1] + box[3] / 2 + view.current.dy)) * scale + h / 2;
            ctx.font = '12px Roboto, sans-serif';
            ctx.textBaseline = 'middle';
            for (const l of [...labels].sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0))) {
                const x = X(l.xy[0]) + 10, y = Y(l.xy[1]), tw = ctx.measureText(l.name).width;
                const r = [x - 3, y - 9, tw + 6, 18];
                if (x < 0 || y < 9 || x + tw > w - 40 || y > h - 9 || taken.some((q) => r[0] < q[0] + q[2] && q[0] < r[0] + r[2] && r[1] < q[1] + q[3] && q[1] < r[1] + r[3])) continue;
                taken.push(r);
                ctx.fillStyle = 'rgba(26,26,28,.85)';
                ctx.fillRect(...r);
                ctx.fillStyle = l.main ? '#f5f5f5' : '#a3a3a3';
                ctx.fillText(l.name, x, y);
            }
        }
    };
    const drawRef = useRef(draw);
    drawRef.current = draw;
    useEffect(() => {
        drawRef.current();
    });
    useEffect(() => onMoves(() => drawRef.current()), []);
    useEffect(() => {
        const cv = canvas.current;
        if (!cv) return undefined;
        const onWheel = (e) => {
            e.preventDefault();
            const r = cv.getBoundingClientRect();
            zoomBy(e.deltaY > 0 ? 1 / 1.2 : 1.2, [e.clientX - r.left, e.clientY - r.top]);
        };
        cv.addEventListener('wheel', onWheel, {passive: false});
        return () => cv.removeEventListener('wheel', onWheel);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const drag = useRef(null);
    const onDown = (e) => {
        cv0(e).setPointerCapture?.(e.pointerId);
        drag.current = {x: e.clientX, y: e.clientY, dx: view.current.dx, dy: view.current.dy};
    };
    const cv0 = (e) => e.currentTarget;
    const onMove = (e) => {
        const d = drag.current;
        if (!d) return;
        const sc = base() * view.current.f;
        view.current.dx = d.dx - (e.clientX - d.x) / sc;
        view.current.dy = d.dy - (e.clientY - d.y) / sc;
        drawRef.current();
    };
    const onUp = () => {
        drag.current = null;
    };
    useEffect(() => {
        const el = wrap.current;
        if (!el) return undefined;
        const ro = new ResizeObserver(() => drawRef.current());
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    return (
        <div ref={wrap} style={{position: 'relative', width: '100%', aspectRatio: `${box[2]} / ${box[3]}`}}>
            <canvas ref={canvas} role="img" aria-label={label || 'Map of the area'}
                    style={{display: 'block', width: '100%', height: '100%', cursor: 'grab', touchAction: 'none'}}
                    onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}/>
            <div style={{position: 'absolute', top: 8, right: 8, display: 'flex', flexDirection: 'column', gap: 4}}>
                <Button size="small" icon={<ZoomInOutlined/>} aria-label="Zoom in" onClick={() => zoomBy(1.5)}/>
                <Button size="small" icon={<ZoomOutOutlined/>} aria-label="Zoom out" onClick={() => zoomBy(1 / 1.5)}/>
                <Button size="small" icon={<AimOutlined/>} aria-label="Fit to the problem" onClick={() => {
                    view.current = {f: 1, dx: 0, dy: 0};
                    drawRef.current();
                }}/>
            </div>
        </div>
    );
}
