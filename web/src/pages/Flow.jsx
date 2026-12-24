// Flow: what the factory moves per minute, now or with every machine at full speed, from raw items to finished ones
// (GET /api/resources: items and recipe lines, for the world or one area). Opened from Overview. A ribbon is as wide as what it carries; an item's left side is
// what goes in, its right side what comes out. Picking an item colours the part of every ribbon that ends up in it.
import {useCallback, useEffect, useMemo, useState} from 'react';
import {AutoComplete, Button, Card, Empty, Flex, Grid, Input, Select, Segmented, Switch} from 'antd';
import {ArrowLeftOutlined, EnvironmentOutlined, SearchOutlined} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {Mark, fmt} from '../common.jsx';
import {buildModel, needsAttn, RULES} from '../model.jsx';
import {ItemIcon} from '../itemicon.jsx';
import {FlowChart, RATE, n1} from '../flowchart.jsx';
import {graphOf, traceOf} from '../flowlayout.js';
import {useStore} from '../store.js';
import {useWhere} from '../usewhere.js';
import {C} from '../theme.js';

const GEN = 'Generators'; // the node src/resources.js gives everything that is burned for power
const WATER = 'Water';
const byRate = (a, b) => b.v - a.v;
const without = (lines, item) => lines.map((l) => ({...l, in: l.in.filter(([n]) => n !== item), out: l.out.filter(([n]) => n !== item)}));

/* The resource book, again with every new state of the factory. null while loading, false without data. */
function useBook(live) {
    const [book, setBook] = useState(null);
    useEffect(() => {
        let on = true;
        fetch('/api/resources').then((r) => (r.ok ? r.json() : false)).catch(() => false).then((x) => on && setBook(x && x.items ? x : false));
        return () => {
            on = false;
        };
    }, [live]);
    return book;
}

function Rows({title, rows, onPick, empty}) {
    return (
        <section className="flowcol">
            <h3>{title}</h3>
            {rows.length ? rows.map((r) => (
                <button type="button" className="linerow" key={r.k ?? r.a} onClick={() => onPick(r.a)} disabled={r.plain}>
                    {r.mark}<span className="linerow-a">{r.a}</span><span className="num linerow-v">{r.v}</span>
                </button>
            )) : <p className="sub">{empty}</p>}
        </section>
    );
}

/* One item with what goes in and what takes it, for a narrow window. */
function besides(graph, name) {
    const here = graph.nodes.find((n) => n.name === name);
    const ins = graph.links.filter((l) => l.to === name), outs = graph.links.filter((l) => l.from === name);
    const lines = [
        ...(ins.length ? [{name, in: ins.map((l) => [l.from, l.v]), out: here.vOut ? [[name, here.vOut]] : [[name, here.vIn]]}] : []),
        ...outs.map((l) => ({name: l.to, in: [[name, l.v]], out: [[l.to, l.v]]})),
    ];
    const amount = new Map([...ins.map((l) => [l.from, l.v]), ...outs.map((l) => [l.to, l.v])]);
    return {graph: graphOf([{name, made: here.made, end: !here.vOut}, ...[...amount].map(([n, v]) => ({name: n, made: v, end: true}))], lines), amount};
}

export default function Flow({go}) {
    const {live, status, guest} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const narrow = !Grid.useBreakpoint().md;
    const [water, setWater] = useStore('sc-flow-water', false);
    const [scope, setScope] = useStore('sc-flow-area', undefined);
    const [full, setFull] = useStore('sc-flow-full', false);
    const [picked, setPick] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('show')?.replace(/^item:/, '') ?? null);
    const [q, setQ] = useState('');
    const book = useBook(live);

    const area = book ? book.areas.find((a) => a.id === scope) ?? null : null;
    const src = area ?? book;
    // At full speed an item's made and used are what every machine with a recipe would make and take.
    const atPace = useCallback((items = []) => (full ? items.map((i) => ({...i, made: i.makeMax, used: i.useMax})) : items), [full]);
    const srcItems = useMemo(() => atPace(src?.items), [src, atPace]);
    const worldItems = useMemo(() => atPace(book ? book.items : []), [book, atPace]);
    const srcLines = (full ? src?.fullLines : src?.lines) ?? [];
    const rows = useMemo(() => new Map(srcItems.map((i) => [i.name, i])), [srcItems]);
    const shorts = useMemo(() => new Map(worldItems.filter(needsAttn).map((i) => [i.name, i.used - i.made])), [worldItems]);
    const graph = useMemo(() => {
        if (!src) return null;
        const items = srcItems.filter((i) => i.made > 0 || i.used > 0);
        return water ? graphOf(items, srcLines) : graphOf(items.filter((i) => i.name !== WATER), without(srcLines, WATER));
    }, [src, srcItems, water]);
    const gens = useMemo(() => {
        const ids = area && new Set((live?.areas ?? []).find((a) => a.id === area.id)?.levels?.flatMap((l) => l.ids) ?? []);
        const list = (live?.generators ?? []).filter((g) => !ids || ids.has(g.id));
        return {ids: list.map((g) => g.id), running: list.filter((g) => g.state === 'producing').length, mw: list.reduce((s, g) => s + (full ? g.capMw : (g.capMw * g.load) / 100), 0)};
    }, [live, area, full]);
    const info = useCallback((name) => {
        if (name === GEN) return {value: `${fmt(gens.mw)} MW`, short: null};
        const n = graph?.nodes.find((x) => x.name === name);
        const gap = shorts.get(name);
        return {value: n1(n?.made || n?.vOut || n?.vIn || 0), short: !gap ? null : area ? 'short' : `−${n1(gap)}`};
    }, [graph, shorts, gens, area]);

    // The picked item, else the shortest one here, else the most made of the finished items.
    const pick = useMemo(() => {
        if (!graph?.nodes.length) return null;
        if (graph.nodes.some((n) => n.name === picked)) return picked;
        const lack = (n) => shorts.get(n.name) / (worldItems.find((i) => i.name === n.name)?.used || 1);
        return ([...graph.nodes].filter((n) => shorts.has(n.name)).sort((a, b) => lack(b) - lack(a))[0]
            ?? [...graph.nodes].sort((a, b) => b.col - a.col || b.vOut - a.vOut)[0]).name;
    }, [graph, picked, shorts, worldItems]);
    const near = useMemo(() => (narrow && pick ? besides(graph, pick) : null), [narrow, graph, pick]);
    const nearInfo = useCallback((name) => (near?.amount.has(name) && name !== GEN ? {...info(name), value: n1(near.amount.get(name))} : info(name)), [near, info]);
    const trace = useMemo(() => (pick ? traceOf(graph, pick, {local: !!area}) : null), [graph, pick, area]);
    const where = useWhere(pick === GEN || guest ? null : pick, live);

    const choose = (name) => {
        setPick(name);
        setQ('');
    };
    const waterRow = rows.get(WATER);
    const tools = (
        <div className="pgtools">
            <Flex gap={8} wrap align="center">
                <Button icon={<ArrowLeftOutlined/>} onClick={() => go('overview')}>Overview</Button>
                <Segmented aria-label="Rates" value={full} onChange={setFull} options={[{value: false, label: 'Now'}, {value: true, label: 'Full speed'}]}/>
                <Select aria-label="Scope" value={area?.id ?? ''} onChange={(v) => setScope(v || undefined)} style={{width: 200}} disabled={!book}
                        options={[{value: '', label: 'Whole world'}, ...(book ? book.areas : []).map((a) => ({value: a.id, label: a.name}))]}/>
                <AutoComplete value={q} onChange={setQ} onSelect={choose} disabled={!pick}
                              options={(graph?.nodes ?? []).map((n) => n.name).filter((n) => n.toLowerCase().includes(q.trim().toLowerCase())).sort().map((n) => ({value: n}))}>
                    <Input allowClear aria-label="Find an item" prefix={<SearchOutlined style={{color: C.text3}}/>} placeholder="Find an item" style={{width: 200}}/>
                </AutoComplete>
            </Flex>
            {waterRow?.made || waterRow?.used ? <label className="flowswitch"><Switch size="small" checked={water} onChange={setWater}/> Water <span className="num sub">{n1(waterRow.made || waterRow.used)} {RATE}</span></label> : null}
        </div>
    );
    const blank = (text) => <div className="pgfill flowpage">{tools}<Card size="small" className="flowcard" loading={!text}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text}/></Card></div>;
    if (book === null) return blank(null);
    if (!book) return blank('No factory data yet.');
    if (!pick) {
        const where = area ? ` in ${area.name}` : '';
        return blank(full ? `No machine${where} has a recipe.` : `Nothing moves${where} right now.`);
    }

    const row = rows.get(pick);
    const node = graph.nodes.find((n) => n.name === pick);
    const gap = shorts.get(pick);
    const diag = full ? undefined : M.doctor.filter((d) => d.sev !== 'blocked' && (!area || d.area === area.id))
        .find((d) => (pick === GEN ? ['fuel', 'water', 'waste'].includes(d.kind) : (d.where || '').startsWith(`${pick} line`)));
    const mark = (name) => (shorts.has(name) ? <Mark sev="orange" size={10} title="Short"/> : null);
    const line = (key) => (l) => ({a: l[key], v: `${n1(l.v)} ${RATE}`, mark: mark(l[key])});
    const from = graph.links.filter((l) => l.to === pick).sort(byRate).map(line('from'));
    const to = graph.links.filter((l) => l.from === pick).sort(byRate).map(line('to'));
    const plain = (k, a, v) => ({k, a, v: `${n1(v)} ${RATE}`, plain: true});
    if (area && node.gap) from.push(plain('gap', 'From elsewhere', node.gap));
    if (node.mined && from.length) from.push(plain('mined', 'Mined', node.mined));
    if (node.rest) to.push(plain('rest', area ? 'Not used here' : 'Not used by a machine', node.rest));
    const facts = pick === GEN ? [['Running', `${gens.running} of ${gens.ids.length}`], ['Production', `${fmt(gens.mw)} MW`]]
        : !row ? [['Used', `${n1(node.vUse)} ${RATE}`]] // a save that does not say how fast an extractor runs
            : [['Made', `${n1(row.made)} ${RATE}`], ['Used', `${n1(row.used)} ${RATE}`], ...(full ? [] : [['Full speed', `${n1(row.makeMax)} ${RATE}`]]), ...(row.stock ? [['In containers', fmt(row.stock)]] : [])];
    const ids = pick === GEN ? gens.ids : [...(where?.makers ?? []), ...(where?.users ?? []), ...(where?.extractors ?? []).map((e) => ({...e, ids: [e.id]}))]
        .filter((g) => !area || g.area === area.id).flatMap((g) => g.ids);
    const some = (key) => graph.nodes.some((n) => n[key]);

    return (
        <div className="pgfill flowpage">
            {tools}
            <Card size="small" className="flowcard" title={full ? 'Items per minute at full speed' : M.estimate ? 'Items per minute (estimate)' : 'Items per minute'} extra={(
                <span className="flowkey">
                    <span><i className="k-up"/>{pick}</span>
                    {graph.nodes.some((n) => shorts.has(n.name)) ? <span><i className="k-short"/>Short</span> : null}
                    {!narrow && some('rest') ? <span><i className="k-rest"/>{area ? 'Not used here' : 'Not used by a machine'}</span> : null}
                    {!narrow && area && some('gap') ? <span><i className="k-from"/>From elsewhere</span> : null}
                </span>
            )}>
                {near ? <FlowChart key={`${full}|${pick}`} graph={near.graph} info={nearInfo} pick={pick} onPick={setPick} stacked={250}/>
                    : <FlowChart key={`${area?.id}|${water}|${full}`} graph={graph} info={info} pick={pick} onPick={setPick} local={!!area}/>}
            </Card>
            <Card size="small" className="flowdetail" title={<><ItemIcon name={pick}/>{pick}</>} extra={(
                <Flex gap={8} wrap>
                    {diag ? <Button size="small" onClick={() => go('doctor', diag.key)}>Open in Doctor</Button> : null}
                    {row ? <Button size="small" onClick={() => go('resources', `item:${pick}`)}>Open in Resources</Button> : null}
                    {guest && pick !== GEN ? null : <Button size="small" type="primary" icon={<EnvironmentOutlined/>} disabled={!ids.length} onClick={() => go('map', `ids:${ids.join(',')}`)}>Show on map</Button>}
                </Flex>
            )}>
                <div className="flowcols">
                    <section className="flowcol flowlead">
                        {diag ? <div className="dwhere">{diag.areaName}</div> : null}
                        {gap || diag ? <div className="dact" style={{borderLeftColor: C.orange}}><div className="dacttext">{diag?.rule ?? RULES.short(pick, gap)}</div></div> : null}
                        <dl className="inlinefacts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>
                    </section>
                    <Rows title={pick === GEN ? 'Burned' : 'Made from'} rows={from} onPick={setPick} empty={area && !row?.made ? 'Comes from elsewhere' : 'Mined'}/>
                    {pick === GEN && !to.length ? null : <Rows title={pick === GEN ? 'Left behind' : 'Goes to'} rows={to} onPick={setPick} empty="Nothing"/>}
                    <Rows title={area ? 'Starts from' : 'Raw items it needs'} rows={trace.start.map((r) => ({a: r.name, v: `${n1(r.perMin)} ${RATE}`, mark: mark(r.name)}))}
                          onPick={setPick} empty={row?.raw ? 'It is a raw item' : 'Nothing'}/>
                </div>
            </Card>
        </div>
    );
}
