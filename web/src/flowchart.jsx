// The drawing on the Flow page: an SVG on the layout of flowlayout.js. Ribbons are grey; the picked item's share of each is
// teal, as chart.jsx draws its charts by hand (Ant Design has none).
import {memo, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {fmt} from './common.jsx';
import {layoutFlow, traceOf} from './flowlayout.js';
import {C} from './theme.js';

export const RATE = '/min';
export const n1 = (v) => fmt(v, v < 100 ? 1 : 0).replace(/\.0$/, '');
const NW = 14; // width of a node
const SIDE = 16; // width of the box beside a node: not used (hatched, right) or from elsewhere (open, left)
const face = (x0, x1, a, ah, b, bh) => `${x0},${a} ${x1},${b} ${x1},${b + bh} ${x0},${a + ah}`;
const keyOf = (l) => `${l.from}|${l.to}`;

let pen;
const textWidth = (s) => {
    pen ??= document.createElement('canvas').getContext('2d');
    pen.font = '12px Roboto, "Segoe UI", system-ui, sans-serif';
    return pen.measureText(s).width;
};

function useSize() {
    const ref = useRef(null);
    const [s, setS] = useState({w: 0, h: 0});
    useEffect(() => {
        const ro = new ResizeObserver(([e]) => setS({w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height)}));
        ro.observe(ref.current);
        return () => ro.disconnect();
    }, []);
    return [ref, s];
}

/**
 * Fills its box and scrolls inside it when the factory needs more room.
 * graph: graphOf(). info: name -> {value (text), short: null | text}. pick, onPick(name). local: one area, where what is
 * used but not made comes from elsewhere. stacked: the phone picture, names on two lines and `stacked` px high.
 * Mount it anew (key) for another scope: while it stays mounted, every item keeps its place when the amounts change.
 */
export function FlowChart({graph, info, pick, onPick, local, stacked}) {
    const [ref, size] = useSize();
    const scroll = useRef(null);
    const order = useRef(null);
    const [tip, setTip] = useState(null);
    // The room names need: from one column to the next, and to the right of the last one.
    const [between, end] = useMemo(() => {
        // In steps of 12 px, so a digit more does not shift the columns.
        const widest = (list) => Math.ceil((Math.max(0, ...list.map((n) => textWidth(`${n.name}  ${info(n.name).value} ${info(n.name).short ?? ''}`))) + 14) / 12) * 12;
        return [Math.min(widest(graph.nodes), 163), widest(graph.nodes.filter((n) => n.col === graph.nCols - 1))];
    }, [graph, info]);
    const G = useMemo(() => {
        if (!size.w) return null;
        const g = layoutFlow(graph, {
            w: size.w - 2, h: (stacked || size.h) - 2, nodeW: NW, padL: local ? SIDE + 2 : 0,
            ...(stacked ? {labelW: 104, labelH: 34, maxW: 72} : {labelW: end, minPitch: between, maxPitch: 420, maxW: graph.nodes.length < 10 ? 120 : 400}),
        }, order.current);
        order.current = g.order;
        return g;
    }, [graph, size.w, size.h, stacked, local, between, end]);

    // A picked item that is out of sight comes into view.
    useEffect(() => {
        const n = G?.nodes.find((x) => x.name === pick), box = scroll.current;
        if (!n || !box) return;
        const out = (at, len, from, room) => at < from || at + len > from + room;
        if (out(n.x, 120, box.scrollLeft, box.clientWidth)) box.scrollLeft = n.x - box.clientWidth / 2;
        if (out(n.y - 18, n.h + 18, box.scrollTop, box.clientHeight)) box.scrollTop = n.y - 18 - Math.max(0, box.clientHeight - n.h) / 2;
    }, [pick, !G]);

    const onLink = useCallback((e, l) => {
        if (!l) return setTip(null);
        const b = ref.current.getBoundingClientRect();
        return setTip({l, x: e.clientX - b.left, y: e.clientY - b.top});
    }, []);
    const from = tip && graph.nodes.find((n) => n.name === tip.l.from);
    return (
        <div className="flowbox" ref={ref}>
            <div className="flowscroll" ref={scroll}>
                {G ? <Drawing G={G} info={info} pick={pick} onPick={onPick} onLink={onLink} local={local} stacked={stacked}/> : null}
            </div>
            {tip ? (
                <div className="ctip" style={{left: Math.max(0, Math.min(tip.x + 14, size.w - 230)), top: tip.y > size.h - 80 ? tip.y - 68 : tip.y + 14, maxWidth: 230}}>
                    <div className="ctipt">{tip.l.from} to {tip.l.to}</div>
                    <div className="ctiprow"><b>{n1(tip.l.v)} {RATE}</b>{from?.vOut && from.vOut > tip.l.v * 1.005 ? <span>{Math.max(1, Math.round((tip.l.v / from.vOut) * 100))}% of the {tip.l.from}</span> : null}</div>
                </div>
            ) : null}
        </div>
    );
}

const Drawing = memo(function Drawing({G, info, pick, onPick, onLink, local, stacked}) {
    const T = useMemo(() => traceOf(G, pick), [G, pick]);
    const big = useMemo(() => [...G.links].sort((a, b) => !a.loop - !b.loop || b.w - a.w), [G]);
    const h = G.bottom - G.top + 4;
    return (
        <svg className="flow" width={G.w} height={stacked ? h : G.h} viewBox={stacked ? `0 ${G.top} ${G.w} ${h}` : undefined} role="group" aria-label="Items per minute, from raw to finished"
             onPointerLeave={() => onLink(null)}>
            <defs>
                <pattern id="flow-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="1.6" height="5" fill={C.text4}/>
                </pattern>
            </defs>
            {big.map((l) => (
                <path key={keyOf(l)} className={l.loop ? 'rib loop' : `rib${l.w < 6 ? ' thin' : ''}`} d={l.d()} style={l.loop ? {strokeWidth: l.w} : undefined}
                      onPointerMove={(e) => onLink(e, l)} onPointerLeave={(e) => onLink(e, null)}/>
            ))}
            {big.map((l) => {
                const k = keyOf(l), s = T.up.get(k), near = T.down.get(k);
                if (s == null && near == null) return null;
                const lit = s != null || near;
                if (l.loop) return <path key={k} className={`loop ${lit ? 'rib-up' : 'rib-down'}`} d={l.d()} style={{strokeWidth: s == null ? l.w : Math.max(2, l.w * s)}}/>;
                return <path key={k} className={lit ? 'rib-up' : 'rib-down'} d={s == null ? l.d() : l.d(0, Math.max(2, l.w * s))}/>;
            })}
            {G.nodes.map((n) => {
                const {value, short} = info(n.name);
                const on = n.name === pick;
                const x1 = n.x + NW;
                const outH = Math.max(n.outH, 1.5), inH = Math.max(n.inH, 1.5);
                const nameW = textWidth(n.name) * (on ? 1.06 : 1);
                const rateW = textWidth(value) + (short ? 5 + textWidth(short) : 0);
                const labelW = stacked ? Math.max(nameW, rateW) : nameW + 6 + rateW;
                const wide = textWidth(stacked ? n.name : `${n.name}  ${value} ${short ?? ''}`) + 10; // the name is clickable, the ribbons beside the node stay free
                const side = {stroke: C.line, strokeWidth: 1, width: SIDE};
                return (
                    <g key={n.name} className={`fnode${on ? ' on' : ''}`} tabIndex="0" role="button" aria-pressed={on}
                       aria-label={`${n.name}, ${value}${short ? `, short${local ? '' : ` ${short}`}` : ''}`}
                       onClick={() => onPick(n.name)}
                       onKeyDown={(e) => {
                           if (e.key === 'Enter' || e.key === ' ') {
                               e.preventDefault();
                               onPick(n.name);
                           }
                       }}>
                        <rect className="flabelbg" x={n.x - 2} y={n.y - (stacked ? 33 : 18)} width={Math.ceil(labelW) + 4} height={stacked ? 30 : 15}/>
                        <path className="hit" d={`M${n.x - 4} ${n.y - n.top} h${wide} v${n.top - 2} H${x1 + 4} V${n.y + n.h + 4} H${n.x - 4} Z`}/>
                        <polygon className={on ? 'body-on' : T.share.has(n.name) ? 'body-lit' : 'body'}
                                 points={!n.vIn ? face(n.x, x1, n.outY, outH, n.outY, outH) : !n.vOut ? face(n.x, x1, n.inY, inH, n.inY, inH) : face(n.x, x1, n.inY, inH, n.outY, outH)}/>
                        {n.restH >= 4 ? <rect x={x1 + 1} y={n.restY} height={n.restH} fill="url(#flow-hatch)" {...side}/> : null}
                        {local && n.gapH >= 1 ? <rect x={n.x - SIDE - 1} y={n.outY + n.outH - n.gapH + 0.5} height={Math.max(4, n.gapH - 1)} fill="none" {...side} stroke={C.text4}/> : null}
                        {!local && short ? <rect x={x1 - 5} y={n.outY + n.outH - Math.max(n.gapH, 3)} width="5" height={Math.max(n.gapH, 3)} fill={C.orange}/> : null}
                        <text x={n.x} y={n.y - (stacked ? 21 : 6)}>
                            <tspan className="fname">{n.name}</tspan>
                            <tspan className="frate" {...(stacked ? {x: n.x, dy: 15} : {dx: 6})}>{value}</tspan>
                            {short ? <tspan className="frate short" dx="5">{short}</tspan> : null}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
});
