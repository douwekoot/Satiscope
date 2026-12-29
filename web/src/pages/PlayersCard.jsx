// Who plays, on the Multiplayer page: every player on the world map, with where they are or when they were last seen.
// Hover shows the play time the companion counted (src/players.js); a click on an online player opens the Map there.
import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Card, Tooltip} from 'antd';
import {useCompanion} from '../companion.jsx';
import {buildModel} from '../model.jsx';
import {cellOf, WORLD} from '../map/MapCanvas.jsx';
import {useWorldBg} from '../map/worldbg.js';
import {useStore} from '../store.js';
import {duration, when} from '../shared.js';

const WW = WORLD.x1 - WORLD.x0;
const WH = WORLD.y1 - WORLD.y0;
const NEAR = 1200; // metres: the map shows at least this much, so one player still has recognisable land around them
const LABEL = [130, 40]; // room a name takes beside its marker, in px

/* The factory area a player stands in, else the map grid cell. */
function placeOf(p, areas) {
    const [x, y] = p.xy;
    const a = areas.find((q) => x >= q.box[0] && x <= q.box[2] && y >= q.box[1] && y <= q.box[3]);
    return a ? a.name : cellOf(x, y);
}

/** The part of the world that holds every player: {x, y, k}, its top left corner in metres and the px per metre. */
export function viewOf(players, w, h) {
    const xs = players.map((p) => p.xy[0]);
    const ys = players.map((p) => p.xy[1]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    const k = Math.max(w / WW, h / WH, Math.min((w - 2 * LABEL[0]) / Math.max(NEAR, x1 - x0), (h - 2 * LABEL[1]) / Math.max(NEAR, y1 - y0)));
    const fit = (mid, size, lo, hi) => Math.max(lo, Math.min(hi - size, mid - size / 2));
    return {x: fit((x0 + x1) / 2, w / k, WORLD.x0, WORLD.x1), y: fit((y0 + y1) / 2, h / k, WORLD.y0, WORLD.y1), k};
}

/** Screen places, top to bottom. A name that would cover an earlier one moves down with its marker. */
export function placeMarkers(players, view, w, h) {
    const out = [];
    const sorted = players.map((p) => ({p, sx: (p.xy[0] - view.x) * view.k, sy: (p.xy[1] - view.y) * view.k})).sort((a, b) => a.sy - b.sy);
    for (const m of sorted) {
        const left = m.sx > w - LABEL[0];
        let y = Math.max(20, m.sy);
        for (const o of out) if (Math.abs(o.sx - m.sx) < LABEL[0] && y - o.sy < LABEL[1]) y = Math.max(y, o.sy + LABEL[1]);
        out.push({p: m.p, sx: Math.max(18, Math.min(w - 18, m.sx)), sy: Math.min(h - 20, y), left});
    }
    return out;
}

function PlayerMap({players, areas, go}) {
    const box = useRef(null);
    const canvas = useRef(null);
    const [[w, h], setSize] = useState([0, 0]);
    const [mode] = useStore('sc-map-bg', 'dark');
    const bg = useWorldBg(mode);
    useLayoutEffect(() => {
        const f = () => setSize([box.current.clientWidth, box.current.clientHeight]);
        f();
        const ro = new ResizeObserver(f);
        ro.observe(box.current);
        return () => ro.disconnect();
    }, []);
    const view = w && h ? viewOf(players, w, h) : null;
    useLayoutEffect(() => {
        if (!view) return;
        const dpr = window.devicePixelRatio || 1;
        const cv = canvas.current;
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
        const ctx = cv.getContext('2d');
        ctx.scale(dpr, dpr);
        const bmp = bg.bitmap && ((bg.smaller || []).findLast((b) => b.width / WW >= view.k * dpr) || bg.bitmap);
        if (bmp) {
            const kx = bmp.width / WW;
            const ky = bmp.height / WH;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(bmp, (view.x - WORLD.x0) * kx, (view.y - WORLD.y0) * ky, (w / view.k) * kx, (h / view.k) * ky, 0, 0, w, h);
        }
        ctx.strokeStyle = 'rgba(245,245,245,.1)';
        ctx.beginPath();
        for (let i = 0; i <= 8; i++) {
            const x = Math.round((WORLD.x0 + (WW * i) / 8 - view.x) * view.k) + 0.5;
            const y = Math.round((WORLD.y0 + (WH * i) / 8 - view.y) * view.k) + 0.5;
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
        }
        ctx.stroke();
    }, [view?.x, view?.y, view?.k, w, h, bg.bitmap]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <div className="plmap" ref={box}>
            <canvas ref={canvas} aria-hidden="true"/>
            {view ? placeMarkers(players, view, w, h).map(({p, sx, sy, left}) => {
                const Tag = p.online ? 'button' : 'div';
                return (
                    <Tooltip key={p.name} title={p.totalMs == null ? null : <>{duration(p.todayMs)} today<br/>{duration(p.totalMs)} in total</>}>
                        <Tag className={`plmark${p.online ? '' : ' off'}${left ? ' left' : ''}`} style={{left: sx, top: sy}}
                             {...(p.online ? {type: 'button', onClick: () => go('map', `player:${p.name}`), 'aria-label': `Show ${p.name} on the map`} : null)}>
                            <b aria-hidden="true">{[...p.name][0]?.toUpperCase()}</b>
                            <span><span>{p.name}</span><span className="sub">{p.online ? placeOf(p, areas) : p.lastSeen ? when(p.lastSeen) : 'Offline'}</span></span>
                        </Tag>
                    </Tooltip>
                );
            }) : null}
        </div>
    );
}

export default function PlayersCard({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const n = M.players.filter((p) => p.online).length;
    const shown = M.players.filter((p) => p.xy.every(Number.isFinite));
    return (
        <Card size="small" className="plcard" title="Players" extra={M.players.length ? <span className="sub num">{n} of {M.players.length} online</span> : null}>
            {shown.length ? <PlayerMap players={shown} areas={M.areas} go={go}/>
                : <div className="sub frnone">No players yet. They show up once the game runs.</div>}
        </Card>
    );
}
