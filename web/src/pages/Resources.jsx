// Resources: every item the factory makes, uses and stores (GET /api/resources, src/resources.js), one item's split by
// area, and a build check that compares planned amounts and rates with stock. Net and state use full speed, so a stalled
// line still counts as a need. Shortfalls are one terse line (resourcetext.js), not sentences. Short is orange as the
// attention colour; spare is grey.
import {useEffect, useMemo, useState} from 'react';
import {Button, Card, Empty, Flex, Grid, Input, InputNumber, Segmented, Select, Table, Tooltip, Typography} from 'antd';
import PageTabs from '../pagetabs.jsx';
import {AimOutlined, SearchOutlined} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {Mark, Split, fmt} from '../common.jsx';
import {needLine, shortLine, taskText} from '../resourcetext.js';
import {useStore} from '../store.js';
import {useWhere} from '../usewhere.js';
import {canWriteBoard} from '../boardstore.js';
import {addTasks, isOpenTask} from '../addtasks.js';
import {ItemIcon} from '../itemicon.jsx';
import {C} from '../theme.js';
import {Figs} from '../parts.jsx';
import Containers from './Containers.jsx';
import Inventory from './Inventory.jsx';
import Plans from './Plans.jsx';
import ItemHistory from '../itemhistory.jsx';

const POLL_MS = 10000;
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n), 1).replace(/\.0$/, '');
// Short at full speed, the name the figure strip uses. An item nothing makes or uses right now is not counted.
const isShort = (r) => r.netMax < 0 && (r.made > 0 || r.used > 0);
const stateOf = (r) => (isShort(r) ? 'short' : r.netMax < 0 ? 'unused' : r.netMax === 0 ? 'balanced' : 'spare');
const STATE = {short: ['orange', 'Short'], unused: ['idle', 'Not in use'], balanced: ['idle', 'Balanced'], spare: ['producing', 'Spare']};

/* The book (null while loading, false without live data); reloads every 10 s and when the shown world changes. */
function useBook() {
    const {live} = useCompanion();
    const [book, setBook] = useState(null);
    const has = !!live?.factories;
    useEffect(() => {
        let on = true;
        const load = () => fetch('/api/resources').then((r) => (r.ok ? r.json() : false)).catch(() => false)
            .then((x) => on && setBook(x && x.items ? x : false));
        load();
        const id = setInterval(load, POLL_MS);
        return () => {
            on = false;
            clearInterval(id);
        };
    }, [has]);
    return book;
}

/* The shortfall check for the needs listed, asked of the server; again when `tick` changes (the live data). */
function useCheck(needs, area, floor, tick) {
    const [res, setRes] = useState(null);
    const qs = useMemo(() => {
        const p = new URLSearchParams();
        for (const n of needs) if (n.name && n.value > 0) p.append(n.kind === 'rate' ? 'rate' : 'need', `${n.name}:${n.value}`);
        if (area) p.set('area', area);
        if (area && floor != null) p.set('floor', floor);
        return p.toString();
    }, [needs, area, floor]);
    useEffect(() => {
        if (!/need=|rate=/.test(qs)) {
            setRes(null);
            return undefined;
        }
        let on = true;
        const t = setTimeout(() => fetch(`/api/resources?${qs}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
            .then((x) => on && setRes(x)), 250);
        return () => {
            on = false;
            clearTimeout(t);
        };
    }, [qs, tick]);
    return res;
}

function whereRowsOf(w) {
    if (!w) return [];
    const count = (n) => String(Math.round(n * 10) / 10).replace(/\.0$/, '');
    return [
        ...w.containers.map((c) => ({key: `c${c.id}`, kind: 'Holds', area: c.areaName, what: 'Container', amount: `${c.amount.toLocaleString('en-US')}`, ids: [c.id]})),
        ...w.makers.map((g, i) => ({key: `m${i}`, kind: 'Makes', area: g.areaName, what: `${g.count} × ${g.building}${g.recipe ? `, ${g.recipe}` : ''}`, amount: `${count(g.perMin)}/min`, ids: g.ids})),
        ...w.users.map((g, i) => ({key: `u${i}`, kind: 'Uses', area: g.areaName, what: `${g.count} × ${g.building}${g.recipe ? `, ${g.recipe}` : ''}`, amount: `${count(g.perMin)}/min`, ids: g.ids})),
        ...w.extractors.map((x) => ({key: `e${x.id}`, kind: 'Mines', area: x.areaName, what: 'Extractor', amount: `${count(x.perMin)}/min`, ids: [x.id]})),
    ];
}

function WhereBlock({rows, go}) {
    const show = (ids) => go('map', `ids:${ids.join(',')}`);
    const num = (v) => <span className="num">{v}</span>;
    if (!rows.length) return null;
    return (
        <Flex vertical gap={8} style={{borderTop: '1px solid var(--border)', paddingTop: 12}}>
            <Flex align="center" justify="space-between" gap={8}>
                <Typography.Text strong>Where it is</Typography.Text>
                <Button size="small" icon={<AimOutlined/>}
                        onClick={() => show(rows.flatMap((r) => r.ids))}>Show all on map</Button>
            </Flex>
            <Table size="small" pagination={rows.length > 8 ? {pageSize: 8, size: 'small', showSizeChanger: false} : false}
                   rowKey="key" dataSource={rows} scroll={{x: 420}}
                   columns={[
                       {title: <span className="vh">Kind</span>, dataIndex: 'kind', width: 64},
                       {title: 'Area', dataIndex: 'area'},
                       {title: 'Where', dataIndex: 'what'},
                       {title: 'Amount', dataIndex: 'amount', align: 'right', render: (v) => num(v)},
                       {title: <span className="vh">Map</span>, key: 'go', width: 40, render: (_, r) => <Button type="text" size="small" aria-label="Show on map"
                                                                                     icon={<AimOutlined/>} onClick={() => show(r.ids)}/>},
                   ]}/>
        </Flex>
    );
}

/* How long a stock lasts at the rate it runs out. */
const lasts = (min) => (min < 60 ? `${Math.round(min)} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`);


function StateCell({r}) {
    const st = stateOf(r);
    return <Flex gap={6} align="center" className={st === 'short' ? 'nowrap' : 'sub nowrap'}><Mark sev={STATE[st][0]} size={10}/>{STATE[st][1]}</Flex>;
}

export default function Resources({go}) {
    const narrow = !Grid.useBreakpoint().lg;
    const canEdit = canWriteBoard();
    const {live, status, guest} = useCompanion();
    const fullIds = new Set(status?.health?.storageFullIds || []);
    const book = useBook();
    const show = new URLSearchParams(window.location.hash.split('?')[1] || '').get('show');
    const plansOpen = show === 'plans' && !guest; // #/resources?show=plans; in the address, since a new address opens the page anew
    const invOpen = show === 'inventory' && !guest;
    const [scope, setScope] = useStore('sc-res-area', undefined);
    const [filter, setFilter] = useStore('sc-res-filter', 'all');
    const [q, setQ] = useState('');
    const [pick, setPick] = useState(() => show?.match(/^item:(.+)/)?.[1] ?? null);
    // #/storage (the former Storage page) opens the containers; #/resources the items.
    const view = /^#\/storage/.test(window.location.hash) ? 'containers' : 'items';
    const [needs, setNeeds] = useStore('sc-res-check', []);
    const [where, setWhere] = useStore('sc-res-where', {area: undefined, floor: undefined});
    const [tasks, setTasks] = useStore('sc-work-user', []);
    const [done, setDone] = useStore('sc-work-done', {});

    const area = book ? book.areas.find((a) => a.id === scope) : null;
    const items = area ? area.items : book?.items ?? [];
    const rows = useMemo(() => {
        const ql = q.trim().toLowerCase();
        return items.filter((r) => (filter === 'all' || (filter === 'short' ? isShort(r) : r.raw))
            && (!ql || r.name.toLowerCase().includes(ql))).sort((a, b) => Math.min(0, a.netMax) - Math.min(0, b.netMax)); // short items first, worst at the top
    }, [items, filter, q]);
    const world = book?.items ?? [];
    const selected = items.find((r) => r.name === pick) ?? rows.find((r) => r.netMax < 0 && book?.areas.some((a) => a.items.some((x) => x.name === r.name))) ?? rows[0] ?? items[0];
    const where_ = useWhere(selected?.name, book);

    const checkArea = book?.areas.find((a) => a.id === where.area);
    const check = useCheck(needs, where.area, where.floor, book);
    const whereText = checkArea ? [checkArea.name, checkArea.floors.find((f) => f.id === where.floor)?.name
        || (where.floor != null ? `Floor ${checkArea.floors.find((f) => f.id === where.floor)?.number}` : '')].filter(Boolean).join(', ') : 'Whole world';

    if (book === null) return <Card size="small" loading/>;
    if (!book) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No factory data yet."/></Card>;

    const nShort = world.filter(isShort).length;
    const mined = world.filter((r) => r.raw).reduce((s, r) => s + r.made, 0);
    const stock = world.reduce((s, r) => s + r.stock, 0);

    const itemOpts = world.map((r) => ({value: r.name, label: r.name}));
    const setNeed = (i, patch) => setNeeds(needs.map((n, j) => (j === i ? {...n, ...patch} : n)));
    const shortNeeds = check?.needs?.filter((n) => !n.ok) ?? [];
    const taskKey = (n) => `res:${where.area ?? 'world'}:${where.floor ?? ''}:${n.kind}:${n.name}`;
    const allAdded = shortNeeds.length > 0 && shortNeeds.every((n) => isOpenTask(tasks, done, taskKey(n)));
    const addToWork = () => {
        const next = addTasks(tasks, done, shortNeeds.map((n) => ({
            key: taskKey(n), text: taskText(needLine(n), where.area ? whereText : ''), phase: 'fix', project: 'none', area: where.area ?? null,
        })));
        setTasks(next.tasks);
        setDone(next.done);
    };

    const num = (v) => <span className="num">{v}</span>;
    const tipCol = (label, tip) => (
        <Tooltip title={tip}>
            <span className="tipcol" tabIndex={0} style={{whiteSpace: 'nowrap'}}>{label}</span>
        </Tooltip>
    );
    const list = (
        <Card size="small" title="Items" extra={<span className="sub num">{rows.length === items.length ? items.length : `${rows.length} of ${items.length}`}</span>}>
            <Flex gap={8} wrap style={{marginBottom: 12}}>
                <Select aria-label="Scope" value={scope ?? ''} onChange={(v) => setScope(v || undefined)}
                        style={{width: narrow ? '100%' : 180}}
                        options={[{value: '', label: 'Whole world'}, ...book.areas.map((a) => ({value: a.id, label: a.name}))]}/>
                <Input allowClear aria-label="Find an item" prefix={<SearchOutlined style={{color: C.text3}}/>}
                       placeholder="Find an item" value={q} onChange={(e) => setQ(e.target.value)}
                       style={{flex: 1, minWidth: 140}}/>
                <Segmented aria-label="Show" value={filter} onChange={setFilter}
                           options={[{value: 'all', label: 'All'}, {value: 'short', label: 'Short at full speed'}, {value: 'raw', label: 'Raw'}]}/>
            </Flex>
            <Table size="small" className="restable" pagination={false} scroll={narrow ? {x: 680} : undefined} rowKey="name" dataSource={rows}
                   locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No items match."/>}}
                   rowClassName={(r) => (r.name === selected?.name ? 'picked' : '')}
                   onRow={(r) => ({
                       tabIndex: 0, style: {cursor: 'pointer'}, onClick: () => setPick(r.name),
                       onKeyDown: (e) => {
                           if (e.key === 'Enter' || e.key === ' ') {
                               e.preventDefault();
                               setPick(r.name);
                           }
                       },
                   })}
                   columns={[
                       {title: 'Item', dataIndex: 'name', width: 180, render: (v) => <><ItemIcon name={v}/>{v}</>},
                       {title: tipCol('Made', 'Made per minute right now.'), dataIndex: 'made', align: 'right', render: (v) => num(fmt(v, 1).replace(/\.0$/, ''))},
                       {title: tipCol('Used', 'Used per minute right now.'), dataIndex: 'used', align: 'right', render: (v) => num(fmt(v, 1).replace(/\.0$/, ''))},
                       {title: tipCol('Net', 'Made minus used per minute right now.'), dataIndex: 'net', align: 'right', render: (v) => num(signed(v)), sorter: (a, b) => a.net - b.net},
                       {title: tipCol('Full speed', 'Net per minute if every machine and extractor ran flat out.'), dataIndex: 'netMax', align: 'right', render: (v) => num(signed(v)), sorter: (a, b) => a.netMax - b.netMax},
                       {title: <span style={{whiteSpace: 'nowrap'}}>In containers</span>, dataIndex: 'stock', align: 'right', width: 120, render: (v) => num(fmt(v))},
                       {title: tipCol('Lasts', 'How long the containers last at the rate it runs out now.'), key: 'l', width: 80, align: 'right', render: (_, r) => (r.net < -0.05 && r.stock ? num(lasts(r.stock / -r.net)) : <span className="sub">–</span>)},
                       {title: 'At full speed', key: 's', width: 112, render: (_, r) => <StateCell r={r}/>},
                   ]}/>
        </Card>
    );

    const byArea = selected ? book.areas.map((a) => ({a, r: a.items.find((x) => x.name === selected.name)})).filter((x) => x.r) : [];
    const whereRows = whereRowsOf(where_);
    const detail = (
        <Card size="small" title={<><ItemIcon name={selected?.name}/>{selected?.name ?? 'Item'}</>}>
            {selected ? (
                <Flex vertical gap={16}>
                    <div className="dact" data-testid="res-lead" style={{borderLeftColor: selected.netMax < 0 ? C.orange : C.line}}>
                        <div className="dacttext">{selected.netMax < 0
                            ? shortLine(selected, [...book.areas].map((a) => ({name: a.name, perMin: a.items.find((x) => x.name === selected.name)?.netMax ?? 0}))
                                .filter((x) => x.perMin > 0).sort((a, b) => b.perMin - a.perMin)[0] ?? null)
                            : `${signed(selected.netMax)}/min ${selected.name}`}</div>
                    </div>
                    <ItemHistory name={selected.name}/>
                    {!byArea.length && where_ && !whereRows.length ? (
                        <div className="sub">Not in any area and in no container.</div>
                    ) : (
                        <>
                            {byArea.length ? (
                                <Table size="small" pagination={false} rowKey={(x) => x.a.id} scroll={{x: 420}} dataSource={byArea}
                                       columns={[
                                           {title: 'Area', key: 'n', render: (_, x) => x.a.name},
                                           {title: 'Made', key: 'm', align: 'right', render: (_, x) => num(fmt(x.r.made, 1).replace(/\.0$/, ''))},
                                           {title: 'Used', key: 'u', align: 'right', render: (_, x) => num(fmt(x.r.used, 1).replace(/\.0$/, ''))},
                                           {title: 'Net', key: 'x', align: 'right', render: (_, x) => num(signed(x.r.net))},
                                           {title: 'Full speed', key: 'f', align: 'right', render: (_, x) => num(signed(x.r.netMax))},
                                           {title: <span style={{whiteSpace: 'nowrap'}}>In containers</span>, key: 's', align: 'right', width: 120, render: (_, x) => num(fmt(x.r.stock))},
                                       ]}/>
                            ) : <div className="sub">Not in any area.</div>}
                            {where_ ? <WhereBlock rows={whereRows} go={go}/> : null}
                        </>
                    )}
                    <Flex vertical gap={8} style={{borderTop: '1px solid var(--border)', paddingTop: 12}}>
                        <Flex justify="space-between" align="center" gap={8}>
                            <Typography.Text strong>Check a build</Typography.Text>
                            <Typography.Link href="https://www.satisfactorytools.com/" target="_blank" rel="noopener noreferrer">Plan in Satisfactory Tools</Typography.Link>
                        </Flex>
                        <Flex gap={8} wrap align="center">
                            <Select aria-label="Check where" allowClear placeholder="Whole world" value={where.area}
                                    style={{width: 180}} onChange={(v) => setWhere({area: v, floor: undefined})}
                                    options={book.areas.map((a) => ({value: a.id, label: a.name}))}/>
                            {checkArea?.floors?.length ? (
                                <Select aria-label="Check floor" allowClear placeholder="All floors" value={where.floor}
                                        style={{width: 140}} onChange={(v) => setWhere({...where, floor: v})}
                                        options={checkArea.floors.map((f) => ({value: f.id, label: f.name || `Floor ${f.number}`}))}/>
                            ) : null}
                        </Flex>
                        {needs.length ? needs.map((n, i) => {
                            const c = check?.needs?.find((x) => x.name === n.name && x.kind === n.kind);
                            return (
                                <Flex key={i} gap={8} align="center" wrap>
                                    <Select aria-label="Need item" showSearch value={n.name} options={itemOpts} style={{flex: '1 1 150px', minWidth: 130}}
                                            onChange={(v) => setNeed(i, {name: v})}/>
                                    <InputNumber aria-label="Need amount" min={0} value={n.value} style={{width: 96}}
                                                 onChange={(v) => setNeed(i, {value: v ?? 0})}/>
                                    <Select aria-label="Need unit" value={n.kind} style={{width: 100}} onChange={(v) => setNeed(i, {kind: v})}
                                            options={[{value: 'amount', label: 'items'}, {value: 'rate', label: 'per min'}]}/>
                                    <span className="num sub" style={{width: 88, textAlign: 'right'}}>{c ? `has ${fmt(c.have, 1).replace(/\.0$/, '')}` : ''}</span>
                                    {c ? <Mark sev={c.ok ? 'grey' : 'orange'} size={10} title={c.ok ? 'Enough' : 'Short'}/> : <span style={{width: 12}}/>}
                                    <Button size="small" type="text" aria-label="Remove item" onClick={() => setNeeds(needs.filter((_, j) => j !== i))}>Remove</Button>
                                </Flex>
                            );
                        }) : <span className="sub">No items yet.</span>}
                        {shortNeeds.length ? (
                            <Flex vertical gap={4} data-testid="res-short" style={{border: '1px solid var(--border)', padding: '8px 12px'}}>
                                {shortNeeds.map((n) => <span key={n.name + n.kind}>{needLine(n)}</span>)}
                            </Flex>
                        ) : null}
                        <Flex gap={8}>
                            <Button onClick={() => setNeeds([...needs, {name: selected.name, kind: 'amount', value: 100}])}>Add item</Button>
                            {canEdit ? <Button type="primary" disabled={!shortNeeds.length || allAdded} onClick={addToWork}>{allAdded ? 'Added to Work' : 'Add to Work'}</Button> : null}
                        </Flex>
                    </Flex>
                </Flex>
            ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No items."/>}
        </Card>
    );

    return (
        <>
        <div className="pgtools">
            <PageTabs label="View" value={plansOpen ? 'plans' : invOpen ? 'inventory' : view}
                      onChange={(v) => go(v === 'containers' ? 'storage' : 'resources', v === 'plans' ? 'plans' : v === 'inventory' ? 'inventory' : undefined)}
                      items={[{value: 'items', label: 'Items'}, {value: 'containers', label: 'Containers'}, ...(guest ? [] : [{value: 'inventory', label: 'Inventory'}, {value: 'plans', label: 'Plans'}])]}/>
        </div>
        <div className="stack edge">
            <Figs items={[
                {k: 's', label: 'Short at full speed', value: nShort},
                {k: 'm', label: 'Raw mined', value: `${fmt(Math.round(mined))} /min`},
                {k: 'i', label: 'In containers', value: fmt(stock)},
                {k: 'c', label: 'Containers full', value: (live?.storage || []).filter((x) => fullIds.has(x.id)).length, of: ` / ${(live?.storage || []).length}`},
            ]}/>
            {plansOpen ? <Plans/> : invOpen ? <Inventory/> : view === 'containers' ? <Containers go={go}/> : (
                <div className="pgsplit">
                    <Split id="resources" cls="pgtwo" bp={1100} init={58} min={30}>
                        {list}
                        {detail}
                    </Split>
                </div>
            )}
        </div>
        </>
    );
}
