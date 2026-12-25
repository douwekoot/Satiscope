// TimeChart: a small hand-drawn SVG line chart over time for the History page (no chart library).
// Series never differ by colour alone: each has its own dash pattern and end marker, a legend entry and a direct label
// at the right. Lines break at null values and at time gaps (the history API leaves out empty buckets). Charts on one
// page share a crosshair: the parent holds { t, id } and every chart draws the line; the hovered one shows the tooltip.
import {useEffect, useMemo, useRef, useState} from 'react';
import {C} from './theme.js';
import {gapsOf, timeTicks} from './chartgaps.js';

export const SERIES_STYLE = {
    solid: {dash: undefined, width: 2},
    dashed: {dash: '6 4', width: 1.5},
    dotted: {dash: '2 3', width: 1.5},
};

const nf = (v, d = 1) => (v == null || Number.isNaN(v) ? '–' : Number(v).toLocaleString('en-US', {maximumFractionDigits: d}));
const niceMax = (v) => {
    if (!(v > 0)) return 1;
    const p = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
};
const H = 3600e3;
const timeLabel = (t, span) => {
    const d = new Date(t);
    if (span > 240 * H) return d.toLocaleDateString([], {day: 'numeric', month: 'short'});
    return span > 36 * H ? d.toLocaleDateString([], {
        weekday: 'short',
        day: 'numeric'
    }) : d.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
};
const longTime = (t) => new Date(t).toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
});

/* End and legend markers: circle, ring, square, triangle (triangle is kept for "No power", as on the map). */
export function Marker({kind, x, y, color, r = 4}) {
    if (kind === 'none') return null;
    const bg = C.surface;
    if (kind === 'ring') return <circle cx={x} cy={y} r={r} fill={bg} stroke={color} strokeWidth={2}/>;
    if (kind === 'square') return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} fill={color} stroke={bg}
                                        strokeWidth={1.5}/>;
    if (kind === 'triangle') return <polygon points={`${x},${y - r - 1} ${x + r + 1},${y + r} ${x - r - 1},${y + r}`}
                                             fill={color} stroke={bg} strokeWidth={1.5}/>;
    return <circle cx={x} cy={y} r={r} fill={color} stroke={bg} strokeWidth={2}/>;
}

export function Swatch({s}) {
    const st = SERIES_STYLE[s.line || 'solid'];
    return (
        <svg width={28} height={10} aria-hidden="true" style={{flex: 'none'}}>
            <line x1={0} y1={5} x2={18} y2={5} stroke={s.color} strokeWidth={st.width} strokeDasharray={st.dash}/>
            <Marker kind={s.marker} x={22} y={5} color={s.color} r={3.5}/>
        </svg>
    );
}

export function Legend({series}) {
    return (
        <div className="legend">
            {series.map((s) => <span key={s.key}><Swatch s={s}/>{s.label}</span>)}
        </div>
    );
}

function useWidth() {
    const ref = useRef(null);
    const [w, setW] = useState(0);
    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
        ro.observe(el);
        setW(el.clientWidth);
        return () => ro.disconnect();
    }, []);
    return [ref, w];
}

/**
 * t: bucket times (ms); series: [{ key, label, values, color, line: solid|dashed|dotted, marker, step, unit, name(i) }];
 * from/to: x range; gapMs: a jump larger than this breaks the line; yMax/yMin fixed or derived; symmetric: centre on 0;
 * emptyText: shown when no series has a value (the frame is still drawn); events: [{ t, label }] drawn as red triangles on the baseline (no label: a fuse trip); hover: { t, id } shared; onHover(next).
 */
export function TimeChart({
                              id,
                              t,
                              series,
                              from,
                              to,
                              gapMs,
                              height = 200,
                              yMin = 0,
                              yMax,
                              yTicks,
                              refLine,
                              svgClass,
                              symmetric,
                              unit = '',
                              digits = 1,
                              events = [],
                              hover,
                              onHover,
                              label: given,
                              emptyText,
                              labels = true
                          }) {
    const [ref, W] = useWidth();
    const label = given ?? `${series.map((s) => s.label).join(', ')} over time`;
    const noData = !t.length || !series.some((s) => s.values.some((v) => v != null));
    const padL = unit.trim().length > 1 ? 68 : 48;
    const padR = labels && W > 480 ? 112 : 12;
    const padT = 10;
    const padB = 22;
    const pw = Math.max(10, W - padL - padR);
    const ph = height - padT - padB;
    const span = Math.max(1, to - from);

    const {lo, hi} = useMemo(() => {
        const all = [];
        for (const s of series) for (const v of s.values) if (v != null) all.push(v);
        if (symmetric) {
            const m = niceMax(Math.max(1, ...all.map(Math.abs)) * 1.05);
            return {lo: -m, hi: m};
        }
        return {lo: yMin, hi: yMax ?? niceMax(Math.max(1, ...all) * 1.1)};
    }, [series, symmetric, yMin, yMax]);
    const X = (x) => padL + ((x - from) / span) * pw;
    const XP = (x) => Math.max(padL, X(x)); // the first bucket can begin before the range: its marks stand on the edge
    const Y = (v) => padT + (1 - (v - lo) / (hi - lo)) * ph;

    const paths = useMemo(() => series.map((s) => {
        let d = '';
        let prev = null;
        let last = null;
        for (let i = 0; i < t.length; i++) {
            const v = s.values[i];
            if (v == null) {
                prev = null;
                continue;
            }
            const x = X(t[i]).toFixed(1);
            const y = Y(v).toFixed(1);
            if (!prev || t[i] - prev > gapMs) d += `M${x} ${y}`;
            else d += s.step ? `H${x}V${y}` : `L${x} ${y}`;
            prev = t[i];
            last = {i, x: +x, y: +y, v};
        }
        return {s, d, last};
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [series, t, W, lo, hi, from, to, gapMs, height]);

    // time gaps (game off or paused): a hatched band with a dashed edge, so a break reads as "no data", not as a flat line
    const gaps = gapsOf(t, from, to, gapMs);

    if (!W) return <div ref={ref} className="tchart" style={{height}}/>;

    // y grid: 4 steps (or explicit yTicks); x ticks every 15 min, 4 h or a day
    const ys = yTicks || [0, 1, 2, 3, 4].map((k) => lo + ((hi - lo) * k) / 4);
    const days = Math.max(1, Math.ceil(span / (24 * H) / Math.max(1, Math.floor(pw / 64)))); // whole days per label, so long periods do not overlap
    const tick = span <= 2 * H ? 15 * 60e3 : span <= 36 * H ? 4 * H : days * 24 * H;
    const xs = timeTicks(from, to, tick);

    // direct labels at the right end, nudged apart
    const ends = paths.filter((p) => p.last).map((p) => ({
        key: p.s.key,
        y: p.last.y,
        text: `${p.s.label} ${nf(p.last.v, p.s.digits ?? digits)}${p.s.unit ?? ''}`
    })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;

    // crosshair: nearest bucket to the shared hover time, if it is close enough
    let hi_ = -1;
    if (hover?.t != null && t.length) {
        let a = 0;
        let b = t.length - 1;
        while (b - a > 1) {
            const m = (a + b) >> 1;
            if (t[m] < hover.t) a = m; else b = m;
        }
        const n = Math.abs(t[a] - hover.t) <= Math.abs(t[b] - hover.t) ? a : b;
        if (Math.abs(t[n] - hover.t) <= gapMs) hi_ = n;
    }
    const own = hover?.id === id && hi_ >= 0;
    const hx = hi_ >= 0 ? XP(t[hi_]) : 0;

    const move = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const px = ((e.clientX - r.left) / r.width) * W;
        onHover?.({t: from + ((px - padL) / pw) * span, id});
    };
    const key = (e) => {
        if (!t.length) return;
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (e.key === 'Escape') {
            onHover?.(null);
            return;
        }
        if (!d) return;
        e.preventDefault();
        const n = hi_ < 0 ? t.length - 1 : Math.max(0, Math.min(t.length - 1, hi_ + d));
        onHover?.({t: t[n], id});
    };

    const tipW = 200;
    return (
        <div ref={ref} className="tchart" style={{height}} role="group" tabIndex={0} onKeyDown={key}
             onBlur={() => hover?.id === id && onHover?.(null)}
             aria-label={`${label}. Left and right arrows step through the values.`}>
            <svg className={svgClass} width={W} height={height} role="img" aria-label={label} onPointerMove={move}
                 onPointerLeave={() => onHover?.(null)}>
                {ys.map((v) => (
                    <g key={v}>
                        {refLine?.value === v ? null : (
                            <line x1={padL} x2={padL + pw} y1={Y(v)} y2={Y(v)}
                                  stroke={symmetric && v === 0 ? C.line : C.border}/>
                        )}
                        <text x={padL - 6} y={Y(v) + 4} textAnchor="end">{nf(v, 0)}{v === hi ? unit : ''}</text>
                    </g>
                ))}
                {refLine ? (
                    <g>
                        <line x1={padL} x2={padL + pw} y1={Y(refLine.value)} y2={Y(refLine.value)} stroke={C.line} strokeDasharray="4 4"/>
                        {refLine.label ? <text x={padL + pw} y={Y(refLine.value) - 4} textAnchor="end">{refLine.label}</text> : null}
                    </g>
                ) : null}
                {xs.map((x) => (
                    <g key={x}>
                        <line x1={X(x)} x2={X(x)} y1={padT + ph} y2={padT + ph + 4} stroke={C.line}/>
                        <text x={X(x)} y={height - 4} textAnchor="middle">{timeLabel(x, span)}</text>
                    </g>
                ))}
                {gaps.length ? (
                    <defs>
                        <pattern id={`gap-${id}`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                            <line x1={0} y1={0} x2={0} y2={6} stroke={C.line} strokeWidth={1}/>
                        </pattern>
                    </defs>
                ) : null}
                {gaps.map((g) => {
                    const x1 = Math.max(padL, X(g.a));
                    const x2 = Math.min(padL + pw, X(g.b));
                    if (x2 - x1 < 2) return null;
                    return (
                        <g key={g.a} pointerEvents="none">
                            <rect x={x1} y={padT} width={x2 - x1} height={ph} fill={`url(#gap-${id})`} opacity={0.6}/>
                            <line x1={x1} x2={x1} y1={padT} y2={padT + ph} stroke={C.line} strokeDasharray="3 3"/>
                            <line x1={x2} x2={x2} y1={padT} y2={padT + ph} stroke={C.line} strokeDasharray="3 3"/>
                            {x2 - x1 > 70 ? <text x={(x1 + x2) / 2} y={padT + 14} textAnchor="middle">No data</text> : null}
                        </g>
                    );
                })}
                <defs><clipPath id={`plot-${id}`}><rect x={padL} y={0} width={pw} height={height}/></clipPath></defs>
                {events.map((ev, i) => <Marker key={`${ev.t}-${i}`} kind="triangle" x={XP(ev.t)} y={padT + ph - 6} color={C.red}
                                            r={4}/>)}
                {paths.map(({s, d, last}) => {
                    const st = SERIES_STYLE[s.line || 'solid'];
                    return (
                        <g key={s.key}>
                            <path d={d} clipPath={`url(#plot-${id})`} fill="none" stroke={s.color} strokeWidth={st.width} strokeDasharray={st.dash}
                                  strokeLinejoin="round"/>
                            {last && s.marker !== 'none' ?
                                <Marker kind={s.marker} x={Math.max(padL, last.x)} y={last.y} color={s.color}/> : null}
                        </g>
                    );
                })}
                {padR > 12 ? ends.map((e) => <text key={e.key} className="lab" x={padL + pw + 10}
                                                   y={e.y + 4}>{e.text}</text>) : null}
                {hi_ >= 0 ? (
                    <g pointerEvents="none">
                        <line x1={hx} x2={hx} y1={padT} y2={padT + ph} stroke={C.text3}/>
                        {series.map((s) => (s.values[hi_] == null ? null :
                            <circle key={s.key} cx={hx} cy={Y(s.values[hi_])} r={4} fill={C.surface} stroke={s.color}
                                    strokeWidth={2}/>))}
                    </g>
                ) : null}
                {noData ? (
                    <text x={padL + pw / 2} y={padT + ph / 2} textAnchor="middle" pointerEvents="none">
                        {emptyText || 'No data in this period'}
                    </text>
                ) : null}
                <rect x={padL} y={padT} width={pw} height={ph} fill="transparent" style={{cursor: 'crosshair'}}/>
            </svg>
            {own ? (
                <div className="ctip"
                     style={{left: hx + 12 + tipW > W ? Math.max(0, hx - tipW - 12) : hx + 12, top: padT, width: tipW}}>
                    <div className="ctipt">{longTime(t[hi_])}</div>
                    {series.map((s) => (
                        <div key={s.key} className="ctiprow">
                            <span><Swatch s={s}/>{s.name ? s.name(hi_) : s.label}</span>
                            <b>{s.values[hi_] == null ? '–' : `${s.signed && s.values[hi_] > 0 ? '+' : ''}${nf(s.values[hi_], s.digits ?? digits)}${s.unit ?? ''}`}</b>
                        </div>
                    ))}
                    {[...new Set(events.filter((ev) => Math.abs(ev.t - t[hi_]) <= gapMs).map((ev) => ev.label ?? 'Fuse tripped †'))].map((l) => (
                        <div key={l} className="ctiprow" style={{color: C.red}}><span>{l}</span></div>
                    ))}
                </div>
            ) : null}
        </div>
    );
}
