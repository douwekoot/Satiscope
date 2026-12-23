// Flow: what the factory moves per minute, from raw items to finished ones. Opened from Overview. A ribbon is as wide as
// what it carries; an item's left side is what goes in, its right side what comes out. Picking an item colours the part
// of every ribbon that ends up in it.
import {useEffect, useMemo, useRef, useState} from 'react';
import {AutoComplete, Button, Card, Empty, Flex, Grid, Input, Select, Switch} from 'antd';
import {ArrowLeftOutlined, EnvironmentOutlined, SearchOutlined} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {Mark, fmt} from '../common.jsx';
import {buildModel, needsAttn, RULES} from '../model.jsx';
import {ItemIcon} from '../itemicon.jsx';
import {layoutFlow, linksOf, traceOf} from '../flowlayout.js';
import {DEMO_LINES} from '../flowmock.js';
import {C} from '../theme.js';
import {useStore} from '../store.js';

const GEN = 'Generators';
const n1 = (v) => fmt(v, v < 100 ? 1 : 0).replace(/\.0$/, '');
const RATE = '/min';
const MIN_W = 1130; // narrower than this the names of two columns would meet, so the card scrolls sideways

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

const face = (x0, x1, a, ah, b, bh) => `${x0},${a} ${x1},${b} ${x1},${b + bh} ${x0},${a + ah}`;

/* Fills the card; on a phone it shows one item with what goes in and what takes it, 300 px high. */
function FlowBox({fixed, ...rest}) {
    const [ref, size] = useSize();
    return <div className="flowbox" ref={ref}>{size.w ? <Diagram {...rest} size={fixed ? {w: size.w, h: fixed} : {w: Math.max(size.w, MIN_W), h: size.h}}/> : null}</div>;
}

function Diagram({items, lines, pick, onPick, size, labelW, stacked}) {
    const NW = 14;
    const G = useMemo(() => layoutFlow(items, lines, {w: size.w - 2, h: size.h - 2, nodeW: NW, labelW, ...(stacked ? {labelH: 34, maxW: 72} : {})}), [items, lines, size.w, size.h, labelW, stacked]);
    const T = useMemo(() => traceOf(G, pick), [G, pick]);
    const byName = useMemo(() => new Map(items.map((i) => [i.name, i])), [items]);
    const big = [...G.links].sort((a, b) => b.w - a.w);
    return (
        <svg className="flow" width={G.w} height={stacked ? G.bottom - G.top + 4 : G.h} viewBox={stacked ? `0 ${G.top} ${G.w} ${G.bottom - G.top + 4}` : undefined} role="group" aria-label="Items per minute, from raw to finished">
            <defs>
                <pattern id="flow-rest" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="1.6" height="5" fill={C.text4}/>
                </pattern>
            </defs>
            {big.map((l) => <path key={`${l.from}|${l.to}`} className={`rib${l.w < 6 ? ' thin' : ''}`} d={l.d()}><title>{`${l.from} to ${l.to}, ${n1(l.v)} ${RATE}`}</title></path>)}
            {big.map((l) => {
                const s = T.up.get(l);
                if (s) return <path key={`${l.from}|${l.to}`} className="rib-up" d={l.d(0, Math.max(2, l.w * s))}/>;
                if (T.down.has(l)) return <path key={`${l.from}|${l.to}`} className={T.down.get(l) ? 'rib-up' : 'rib-down'} d={l.d()}/>;
                return null;
            })}
            {G.nodes.map((n) => {
                const it = byName.get(n.name);
                const short = it && needsAttn(it);
                const on = n.name === pick;
                const sink = n.name === GEN;
                const lit = T.share.has(n.name);
                const val = sink ? n.vIn : it?.made ?? 0;
                const x1 = n.x + NW;
                return (
                    <g key={n.name} className={`fnode${on ? ' on' : ''}`} tabIndex="0" role="button" aria-pressed={on}
                       aria-label={`${n.name}, ${sink ? `${n1(val)} burned per minute` : `${n1(it?.made ?? 0)} made and ${n1(it?.used ?? 0)} used per minute${short ? ', short' : ''}`}`}
                       onClick={() => onPick(n.name)}
                       onKeyDown={(e) => {
                           if (e.key === 'Enter' || e.key === ' ') {
                               e.preventDefault();
                               onPick(n.name);
                           }
                       }}>
                        <rect className="hit" x={n.x - 4} y={n.y - 18} width={Math.min(G.pitch || 150, 170) - 14} height={n.h + 22}/>
                        <polygon className={on ? 'body-on' : lit ? 'body-lit' : 'body'}
                                 points={n.vIn ? face(n.x, x1, n.inY, Math.max(n.inH, 1.5), sink ? n.inY : n.outY, sink ? n.inH : Math.max(n.outH, 1.5)) : face(n.x, x1, n.outY, n.outH, n.outY, n.outH)}/>
                        {n.restH >= 4 ? <rect x={x1 + 1} y={n.restY} width="16" height={n.restH} fill="url(#flow-rest)" stroke={C.line} strokeWidth="1"/> : null}
                        {short ? <rect x={x1 - 5} y={n.gapY} width="5" height={Math.max(n.gapH, 3)} fill={C.orange}/> : null}
                        <text x={n.x} y={n.y - (stacked ? 21 : 6)}>
                            <tspan className="fname">{n.name}</tspan>
                            <tspan className="frate" {...(stacked ? {x: n.x, dy: 15} : {dx: 6})}>{n1(val)}</tspan>
                            {short ? <tspan className="frate short" dx="5">−{n1(it.used - it.made)}</tspan> : null}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
}

function Rows({title, rows, onPick, empty}) {
    return (
        <section className="flowcol">
            <h3>{title}</h3>
            {rows.length ? rows.map((r) => (
                <button type="button" className="linerow" key={r.k ?? r.a} onClick={r.go ?? (() => onPick(r.a))} disabled={r.plain}>
                    {r.mark}<span className="linerow-a">{r.a}</span><span className="linerow-b">{r.b}</span><span className="num linerow-v">{r.v}</span>
                </button>
            )) : <p className="sub">{empty}</p>}
        </section>
    );
}

export default function Flow({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const narrow = !Grid.useBreakpoint().md;
    const [water, setWater] = useStore('sc-flow-water', false);
    const [picked, setPick] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('show')?.replace(/^item:/, '') ?? null);
    const [q, setQ] = useState('');
    const [book, setBook] = useState(null);
    useEffect(() => {
        fetch('/api/resources').then((r) => (r.ok ? r.json() : null)).then(setBook).catch(() => {});
    }, [live]);
    const all = (book?.items ?? []).filter((i) => i.made > 0 || i.used > 0);
    const lines = useMemo(() => (water ? DEMO_LINES : DEMO_LINES.map((l) => ({...l, in: l.in.filter(([n]) => n !== 'Water')}))), [water]);
    const items = useMemo(() => all.filter((i) => water || i.name !== 'Water'), [book, water]);
    const worst = [...all].filter(needsAttn).sort((a, b) => (b.used - b.made) / b.used - (a.used - a.made) / a.used)[0];
    const pick = picked ?? worst?.name ?? items[0]?.name;
    const it = all.find((i) => i.name === pick);
    const links = useMemo(() => linksOf(DEMO_LINES), []);
    const near = useMemo(() => {
        if (!narrow) return null;
        const ls = lines.filter((l) => l.in.some(([n]) => n === pick) || l.out.some(([n]) => n === pick) || l.name === pick);
        const keep = linksOf(ls).filter((l) => l.from === pick || l.to === pick);
        const ins = keep.filter((l) => l.to === pick).map((l) => [l.from, l.v]);
        const own = ins.length ? [{name: pick, in: ins, out: [[pick, it?.made ?? 0]]}] : [];
        const uses = keep.filter((l) => l.from === pick).map((l) => (l.to === GEN ? {name: GEN, sink: true, in: [[pick, l.v]], out: []} : {name: l.to, in: [[pick, l.v]], out: [[l.to, l.v]]}));
        const names = new Set([pick, ...ins.map(([n]) => n), ...uses.map((l) => l.name)]);
        return {lines: [...own, ...uses], items: items.filter((i) => names.has(i.name)).map((i) => (i.name === pick ? i : {...i, made: keep.find((l) => l.from === i.name || l.to === i.name)?.v ?? 0, used: 0, end: true}))};
    }, [narrow, lines, pick, items, it]);
    if (!live?.factories || !book) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={live ? 'Loading' : 'No world loaded'}/></Card>;

    const G0 = layoutFlow(all, DEMO_LINES, {w: 1000, h: 800});
    const raw = traceOf(G0, pick).raw;
    const short = it && needsAttn(it);
    const diag = M.doctor.filter((d) => d.sev !== 'blocked').find((d) => (d.where || '').startsWith(`${pick} line`));
    const from = links.filter((l) => l.to === pick).sort((a, b) => b.v - a.v);
    const to = links.filter((l) => l.from === pick).sort((a, b) => b.v - a.v);
    const rest = it ? it.made - to.reduce((s, l) => s + l.v, 0) : 0;
    const opts = [...items.map((i) => i.name), GEN].filter((n) => n.toLowerCase().includes(q.trim().toLowerCase())).sort().map((n) => ({value: n}));
    const attn = (name) => {
        const x = all.find((i) => i.name === name);
        return x && needsAttn(x) ? <Mark sev="orange" size={10} title="Short"/> : null;
    };
    const row = (key) => (l) => ({a: l[key], v: `${n1(l.v)} ${RATE}`, mark: attn(l[key])});
    const facts = it ? [['Made', `${n1(it.made)} ${RATE}`], ['Used', `${n1(it.used)} ${RATE}`], ['Full speed', `${n1(it.makeMax)} ${RATE}`], ...(it.stock ? [['In containers', fmt(it.stock)]] : [])] : [['Burned', `${n1(from.reduce((s, l) => s + l.v, 0))} ${RATE}`]];
    const waterRow = all.find((i) => i.name === 'Water');

    return (
        <div className="pgfill flowpage">
            <div className="pgtools">
                <Flex gap={8} wrap align="center">
                    <Button icon={<ArrowLeftOutlined/>} onClick={() => go('overview')}>Overview</Button>
                    <Select aria-label="Scope" value="" style={{width: 180}} options={[{value: '', label: 'Whole world'}, ...book.areas.map((a) => ({value: a.id, label: a.name}))]}/>
                    <AutoComplete value={q} options={opts} onChange={setQ} onSelect={(v) => {
                        setPick(v);
                        setQ('');
                    }}>
                        <Input allowClear aria-label="Find an item" prefix={<SearchOutlined style={{color: C.text3}}/>} placeholder="Find an item" style={{width: 200}}/>
                    </AutoComplete>
                </Flex>
                {waterRow ? <label className="flowswitch"><Switch size="small" checked={water} onChange={setWater}/> Water <span className="num sub">{n1(waterRow.made)} {RATE}</span></label> : null}
            </div>
            <Card size="small" className="flowcard" title="Items per minute" extra={(
                <span className="flowkey">
                    <span><i className="k-up"/>{pick}</span>
                    <span><i className="k-short"/>Short</span>
                    {narrow ? null : <span><i className="k-rest"/>Not used by a machine</span>}
                </span>
            )}>
                <FlowBox items={near?.items ?? items} lines={near?.lines ?? lines} pick={pick} onPick={setPick} fixed={narrow ? 250 : null} labelW={narrow ? 104 : 150} stacked={narrow}/>
            </Card>
            <Card size="small" className="flowdetail" title={<><ItemIcon name={pick}/>{pick}</>} extra={(
                <Flex gap={8} wrap>
                    {diag ? <Button size="small" onClick={() => go('doctor', diag.key)}>Open in Doctor</Button> : null}
                    {it ? <Button size="small" onClick={() => go('resources', `item:${pick}`)}>Open in Resources</Button> : null}
                    <Button size="small" type="primary" icon={<EnvironmentOutlined/>}>Show on map</Button>
                </Flex>
            )}>
                <div className="flowcols">
                    <section className="flowcol flowlead">
                        {diag ? <div className="dwhere">{diag.areaName}</div> : null}
                        {short || diag ? <div className="dact" style={{borderLeftColor: C.orange}}><div className="dacttext">{diag?.rule ?? RULES.short(pick, it.used - it.made)}</div></div> : null}
                        <dl className="inlinefacts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>
                    </section>
                    <Rows title="Made from" rows={from.map(row('from'))} onPick={setPick} empty="Mined"/>
                    <Rows title="Goes to" onPick={setPick} empty="Nothing takes it"
                          rows={[...to.map(row('to')), ...(rest > 0.05 ? [{k: 'rest', a: 'Not used by a machine', v: `${n1(rest)} ${RATE}`, plain: true}] : [])]}/>
                    <Rows title="Raw items it needs" rows={raw.map((r) => ({a: r.name, v: `${n1(r.perMin)} ${RATE}`, mark: attn(r.name)}))} onPick={setPick} empty="It is a raw item"/>
                </div>
            </Card>
        </div>
    );
}
