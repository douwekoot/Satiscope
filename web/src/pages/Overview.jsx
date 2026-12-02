// Overview: what the whole world makes and uses per minute, and factories. Every production area counts as a
// factory; the user can group areas into factories of their own (localStorage sc-factories).
import {useMemo, useState} from 'react';
import {
    Alert,
    App as AntApp,
    Button,
    Card,
    Empty,
    Flex,
    Form,
    Grid,
    Input,
    Modal,
    Popconfirm,
    Segmented,
    Select,
    Space,
    Statistic,
    Table,
    Tag
} from 'antd';
import {
    ApartmentOutlined,
    DeleteOutlined,
    EnvironmentOutlined,
    EyeOutlined,
    PlusOutlined,
    SearchOutlined,
    UnorderedListOutlined
} from '@ant-design/icons';
import {C} from '../theme.js';
import {useCompanion} from '../companion.jsx';
import {RULES, buildModel, needsAttn} from '../model.jsx';
import {Mark, Split, fmt} from '../common.jsx';
import {useStore} from '../store.js';
import {withContext} from '../contextmenu.jsx';
import {DiagnosisList} from '../doctor.jsx';
import {FloorsBlock} from '../map/floors.jsx';
import {Tabler} from '../tabler.jsx';
import {Legend, TimeChart} from '../chart.jsx';
import {HistoryGate, RangePick, S, gapOf, lastOf, useHistory, useRange} from '../history.jsx';

const RAW = /Ore$|^Coal$|^Limestone$|^Water$|^Crude Oil$|^Sulfur$|^Raw Quartz$|^Bauxite$|^Uranium$|^SAM$|^Nitrogen Gas$/;
const ST_TEXT = {red: 'No power', orange: 'Needs attention', idle: 'Idle', producing: 'Producing'};
const ST_RANK = {red: 0, orange: 1, idle: 2, producing: 3};

function itemRows(items) {
    return items.map((it) => {
        const net = Math.round((it.made - it.used) * 10) / 10;
        // Short as the Dashboard counts it (made < used); orange only where it needs attention (needsAttn), as there.
        return {
            key: it.name, ...it,
            net,
            raw: RAW.test(it.name),
            attn: needsAttn(it),
            st: it.made < it.used ? 'short' : net > Math.max(1, it.made * 0.15) ? 'surplus' : 'even'
        };
    });
}

/* Per minute, summed over a factory's areas (area.flows from src/areas.js): net outputs, net inputs, and the raw part of the inputs. */
function flowSums(as, key, onlyRaw) {
    const t = {};
    for (const a of as) for (const x of a.flows?.[key] || []) if (!onlyRaw || x.raw) t[x.name] = (t[x.name] || 0) + (x.perMin || 0);
    return Object.entries(t).map(([name, perMin]) => ({
        name,
        perMin: Math.round(perMin * 10) / 10
    })).sort((a, b) => b.perMin - a.perMin);
}

function factoryStats(f, M, onlyIds = null) {
    const ms = M.machines.filter((x) => f.areas.includes(x.area) && (!onlyIds || onlyIds.has(x.id)));
    const as = f.areas.map((id) => M.areaById[id]).filter(Boolean);
    const by = (s) => ms.filter((x) => x.state === s).length;
    const recipes = Object.values(ms.reduce((acc, x) => {
        const r = acc[x.recipe] || (acc[x.recipe] = {
            key: x.recipe || x.name,
            recipe: x.recipe || 'No recipe',
            machine: x.name,
            n: 0,
            producing: 0,
            blocked: 0,
            idle: 0,
            unpowered: 0
        });
        r.n++;
        r[x.state] = (r[x.state] || 0) + 1;
        return acc;
    }, {})).sort((a, b) => b.n - a.n);
    // Backed up is normal (overproduction), so only no power (red) and a doctor diagnosis or starved-area problem (orange) mark a factory.
    const diags = M.doctor.filter((d) => f.areas.includes(d.area));
    const attn = diags.find((d) => d.sev !== 'blocked');
    const starved = !!attn || f.areas.some((id) => M.issues.some((i) => i.key === 'starved-' + id));
    const st = by('unpowered') ? 'red' : starved ? 'orange' : ms.length && !by('producing') ? 'idle' : 'producing';
    const pct = ms.length ? Math.round(ms.reduce((s, x) => s + (x.prod || 0), 0) / ms.length) : 0;
    return {
        rule: st === 'red' ? RULES.noPower(by('unpowered')) : st === 'orange' ? (attn?.rule || f.areas.map((id) => M.issues.find((i) => i.key === 'starved-' + id)).find(Boolean)?.rule || null) : null,
        diags,
        ms,
        as,
        recipes,
        out: flowSums(as, 'out'),
        inp: flowSums(as, 'in'),
        raw: flowSums(as, 'in', true),
        n: ms.length,
        producing: by('producing'),
        unpowered: by('unpowered'),
        st,
        pct,
        mw: as.reduce((s, a) => s + (a.mw || 0), 0),
        peak: as.reduce((s, a) => s + (a.peakMw || 0), 0),
    };
}

function FactoryDrawer({f, M, onClose, onDelete, go}) {
    // Floors picked in the Floors list narrow the Lines below to the machines standing on them.
    const {message: msg} = AntApp.useApp();
    const [pick, setPick] = useState({});
    const withFloors = f.areas.map((id) => M.areaById[id]).filter((a) => a?.levels?.length > 1);
    const onlyIds = useMemo(() => {
        const picked = withFloors.flatMap((a) => (a.levels || []).filter((l) => (pick[a.id] || []).includes(l.id)).flatMap((l) => l.ids));
        return picked.length ? new Set(picked) : null;
    }, [pick, M]);
    const s = factoryStats(f, M, onlyIds);
    // The floors list sits beside the window, not inside it, so any number of floors fits. Hide folds it into a thin tab.
    const [floorsOpen, setFloorsOpen] = useState(() => window.innerWidth >= 960);
    const floorCount = withFloors.reduce((n, a) => n + a.levels.length, 0);
    const floorsPanel = floorCount ? (floorsOpen ? (
        <aside className="floorspanel" aria-label="Floors">
            <Flex justify="flex-end" className="fphead">
                <Button size="small" type="text" icon={<Tabler name="chevron-left" size={14}/>} onClick={() => setFloorsOpen(false)}>Hide</Button>
            </Flex>
            <div className="fpbody">
                {withFloors.map((a) => (
                    <div key={a.id}>
                        {withFloors.length > 1 ? <div className="sub">{a.name}</div> : null}
                        <FloorsBlock area={a} ids={pick[a.id] || []} setIds={(ids) => setPick({...pick, [a.id]: ids})} onError={msg.error}
                                     scrollY="calc(100vh - 360px)"/>
                    </div>
                ))}
            </div>
        </aside>
    ) : (
        <button type="button" className="floorstab" onClick={() => setFloorsOpen(true)}>Floors · {floorCount} ›</button>
    )) : null;
    return (
        <Modal open onCancel={onClose} width={560} title={f.name}
               modalRender={(node) => <div className="withpanel">{node}{floorsPanel}</div>} footer={(
            <Space>
                <Button icon={<EnvironmentOutlined/>} onClick={() => go('map', 'area:' + f.areas[0])}>Show on
                    map</Button>
                {f.auto ? null : (
                    <Popconfirm title="Remove this factory?"
                                description="Removes the grouping only" okText="Remove"
                                onConfirm={() => onDelete(f.id)}>
                        <Button icon={<DeleteOutlined/>} aria-label="Remove factory"/>
                    </Popconfirm>
                )}
            </Space>
        )}>
            <div className="stack">
                <Flex wrap gap={24}>
                    <Statistic title="Producing" value={s.producing} suffix={`/ ${s.n}`}/>
                    <Statistic title="Productivity" value={s.pct} suffix="%"/>
                    <Statistic title="Power now" value={s.mw} suffix="MW"/>
                    <Statistic title="Peak" value={s.peak} suffix="MW"/>
                </Flex>
                {s.unpowered ? <Alert type="error" showIcon={false}
                                      title={`${s.unpowered} machine${s.unpowered > 1 ? 's have' : ' has'} no power. Connect or remove ${s.unpowered > 1 ? 'them' : 'it'}.`}/> : null}
                <div>
                    <div className="ktitle" style={{marginBottom: 6}}>Diagnosis</div>
                    <DiagnosisList list={s.diags} onOpen={(key) => {
                        onClose();
                        go('doctor', key);
                    }}/>
                </div>
                <div>
                    <div className="ktitle" style={{marginBottom: 6}}>Lines{onlyIds ? ' on the picked floors' : ''}</div>
                    <Table size="small" pagination={false} dataSource={s.recipes} columns={[
                        {
                            title: 'Recipe',
                            dataIndex: 'recipe',
                            render: (v, r) => <div>{v}
                                <div className="sub">{r.machine}</div>
                            </div>
                        },
                        {
                            title: 'Machines',
                            dataIndex: 'n',
                            align: 'right',
                            render: (v) => <span className="num">{v}</span>
                        },
                        {
                            title: 'State', key: 'st', render: (_, r) => (
                                <Flex gap={10} wrap>
                                    {[['producing', r.producing], ['blocked', r.blocked], ['idle', r.idle], ['red', r.unpowered]].filter(([, v]) => v).map(([k, v]) => (
                                        <Flex key={k} align="center" gap={4}><Mark sev={k} size={10}/><span
                                            className="num">{v}</span></Flex>
                                    ))}
                                </Flex>
                            )
                        },
                    ]}/>
                </div>
                <div>
                    <div className="ktitle" style={{marginBottom: 6}}>Areas</div>
                    <Flex gap={6} wrap>{s.as.map((a) => <Tag key={a.id}>{a.name}</Tag>)}</Flex>
                </div>
            </div>
        </Modal>
    );
}


const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v), 1)}`;

/* Factories that make (key 'out') or take in (key 'in') an item, from each factory's per-minute flows (area.flows). */
function sideRows(facRows, name, key) {
    return facRows.map((r) => ({
        id: r.key,
        f: r.f,
        st: r.st,
        perMin: (flowSums(r.as, key).find((x) => x.name === name) || {}).perMin || 0
    }))
        .filter((r) => r.perMin > 0).sort((a, b) => b.perMin - a.perMin);
}

function FacRows({title, rows, onPick, go}) {
    return (
        <div>
            <div className="ktitle" style={{marginBottom: 4}}>{title}</div>
            {rows.length ? rows.map((r) => (
                <Flex key={r.id} align="center" gap={8} style={{minHeight: 28}}>
                    <Mark sev={r.st} size={10} title={ST_TEXT[r.st]}/>
                    <span style={{flex: 1, minWidth: 0}}><Button type="link" size="small"
                                                                 style={{padding: 0, height: 'auto'}}
                                                                 onClick={() => onPick(r.f)}>{r.f.name}</Button></span>
                    <span className="num">{fmt(r.perMin, 1)} /min</span>
                    <Button size="small" type="text" icon={<EnvironmentOutlined/>}
                            aria-label={`Show ${r.f.name} on map`} onClick={() => go('map', 'area:' + r.f.areas[0])}/>
                </Flex>
            )) : <span className="sub">None of your factories.</span>}
        </div>
    );
}

/* Made against used: grey fill = made, white tick = used, an orange outline where it falls short. */
function Balance({it}) {
    const max = Math.max(it.made, it.used) || 1;
    const m = (it.made / max) * 100, u = (it.used / max) * 100;
    return (
        <div className="bal" role="img" aria-label={`Made ${fmt(it.made, 1)}, used ${fmt(it.used, 1)} per minute`}>
            <div className="made" style={{width: m + '%'}}/>
            {it.attn ? <div className="gap" style={{left: m + '%', width: (u - m) + '%'}}/> : null}
            {it.used ? <div className="used" style={{left: `calc(${u}% - 2px)`}}/> : null}
        </div>
    );
}

/* Flow: resources, factories, products. Line width is the rate per minute. */
function flowLayout(facRows, items) {
    const W = 780, colX = [130, 370, 600], NW = 10, GAP = 10, TOP = 30, K = 0.45, MINW = 1.5, MINH = 30;
    const w = (v) => Math.max(MINW, v * K);
    const byName = Object.fromEntries(items.map((i) => [i.name, i]));
    const raws = {}, prods = {}, links = [];
    for (const r of facRows) {
        for (const x of r.raw) {
            raws[x.name] = (raws[x.name] || 0) + x.perMin;
            links.push({from: 'r:' + x.name, to: 'f:' + r.key, v: x.perMin, w: w(x.perMin)});
        }
        for (const x of r.out) {
            prods[x.name] = (prods[x.name] || 0) + x.perMin;
            links.push({from: 'f:' + r.key, to: 'p:' + x.name, v: x.perMin, w: w(x.perMin)});
        }
    }
    const order = [...facRows].sort((a, b) => ST_RANK[a.st] - ST_RANK[b.st] || a.pct - b.pct);
    const nodes = [
        ...Object.keys(raws).sort((a, b) => raws[b] - raws[a]).map((n) => ({
            id: 'r:' + n,
            col: 0,
            label: n,
            item: byName[n]
        })),
        ...order.map((r) => ({id: 'f:' + r.key, col: 1, label: r.f.name, fac: r})),
        ...Object.keys(prods).sort((a, b) => prods[b] - prods[a]).map((n) => ({
            id: 'p:' + n,
            col: 2,
            label: n,
            item: byName[n]
        })),
    ];
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
    for (const n of nodes) {
        const inW = links.filter((l) => l.to === n.id).reduce((s, l) => s + l.w, 0);
        const outW = links.filter((l) => l.from === n.id).reduce((s, l) => s + l.w, 0);
        n.h = Math.max(MINH, inW, outW);
    }
    let H = 0;
    for (let c = 0; c < 3; c++) {
        let y = TOP;
        for (const n of nodes.filter((n) => n.col === c)) {
            n.x = colX[c];
            n.y = y;
            y += n.h + GAP;
        }
        H = Math.max(H, y);
    }
    for (const n of nodes) {
        n.oy = n.y;
        n.iy = n.y;
    }
    for (const l of links) {
        const a = byId[l.from], b = byId[l.to];
        l.y0 = a.oy + l.w / 2;
        a.oy += l.w;
        l.y1 = b.iy + l.w / 2;
        b.iy += l.w;
        const x0 = a.x + NW, x1 = b.x, m = (x0 + x1) / 2;
        l.d = `M${x0} ${l.y0.toFixed(1)} C${m} ${l.y0.toFixed(1)} ${m} ${l.y1.toFixed(1)} ${x1} ${l.y1.toFixed(1)}`;
    }
    return {W, H: H + 8, nodes, links, NW, colX};
}

/* The state shapes of Mark, drawn in SVG. */
function Glyph({sev, x, y}) {
    if (sev === 'red') return <polygon points={`${x + 5},${y} ${x + 10},${y + 9} ${x},${y + 9}`} fill={C.red}/>;
    if (sev === 'orange') return <g>
        <circle cx={x + 5} cy={y + 5} r="5" fill={C.orange}/>
        <rect x={x + 4.25} y={y + 1.8} width="1.5" height="4" fill={C.ink}/>
        <rect x={x + 4.25} y={y + 6.6} width="1.5" height="1.5" fill={C.ink}/>
    </g>;
    if (sev === 'idle') return <circle cx={x + 5} cy={y + 5} r="4.25" fill="none" stroke={C.text3} strokeWidth="1.5"/>;
    return <circle cx={x + 5} cy={y + 5} r="5" fill={C.text2}/>;
}

function FlowDiagram({facRows, items, sel, setSel}) {
    const G = useMemo(() => flowLayout(facRows, items), [facRows, items]);
    const linked = (l) => sel && (l.from === sel || l.to === sel);
    const near = new Set(sel ? [sel, ...G.links.filter(linked).flatMap((l) => [l.from, l.to])] : []);
    return (
        <div className="flowwrap">
            <svg className="flowsvg" viewBox={`0 0 ${G.W} ${G.H}`} role="group"
                 aria-label="Flow of resources through factories into products, per minute">
                <text className="col" x={G.colX[0] - 8} y="14" textAnchor="end">Resources</text>
                <text className="col" x={G.colX[1]} y="14">Factories</text>
                <text className="col" x={G.colX[2] + G.NW + 8} y="14">Products</text>
                {G.links.map((l, i) => <path key={i} className={'link' + (sel ? (linked(l) ? ' on' : ' off') : '')}
                                             d={l.d} strokeWidth={l.w}><title>{fmt(l.v, 1)} /min</title></path>)}
                {G.nodes.map((n) => {
                    const on = sel === n.id, dim = sel && !near.has(n.id);
                    const attn = !n.fac && n.item?.attn;
                    const lx = n.col === 0 ? n.x - 8 : n.x + G.NW + 8;
                    const anchor = n.col === 0 ? 'end' : 'start';
                    const glyph = n.fac ? n.fac.st : attn ? 'orange' : null;
                    const tx = glyph && n.col !== 0 ? lx + 16 : glyph ? lx - 16 : lx;
                    const val = n.fac ? `${n.fac.producing} of ${n.fac.n} · ${n.fac.pct}%` : n.item ? `${signed(n.item.net)} net` : '';
                    const toggle = () => setSel(on ? null : n.id);
                    return (
                        <g key={n.id} className="node" tabIndex="0" role="button" aria-pressed={on}
                           aria-label={n.label + (n.fac ? ', ' + ST_TEXT[n.fac.st] : attn ? ', short' : '')}
                           onClick={toggle} onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggle();
                            }
                        }}>
                            <rect className="hit" x={n.col === 0 ? n.x - 128 : n.x - 2} y={n.y - 3}
                                  width={n.col === 1 ? 220 : 170} height={Math.max(n.h, 30) + 6} fill="transparent"/>
                            <rect x={n.x} y={n.y} width={G.NW} height={n.h} rx="1"
                                  fill={n.fac?.st === 'red' ? C.red : dim ? C.border : C.text3}/>
                            {on ? <rect x={n.x - 3} y={n.y - 3} width={G.NW + 6} height={n.h + 6} rx="2" fill="none"
                                        stroke={C.orange} strokeWidth="2"/> : null}
                            {glyph ? <Glyph sev={glyph} x={n.col === 0 ? lx - 10 : lx} y={n.y + 2}/> : null}
                            <text className={'lab' + (dim ? ' dim' : '')} x={tx} y={n.y + 11} textAnchor={anchor}
                                  fontWeight={on ? 600 : 400}>{n.label}</text>
                            <text className="rate" x={tx} y={n.y + 25} textAnchor={anchor}
                                  fill={attn ? C.orange : C.text3}>{val}</text>
                        </g>
                    );
                })}
            </svg>
        </div>
    );
}

function NewFactory({open, M, onClose, onAdd}) {
    const [form] = Form.useForm();
    return (
        <Modal open={open} title="New factory" okText="Add factory" onCancel={onClose} destroyOnHidden
               onOk={() => form.validateFields().then((v) => {
                   onAdd({id: 'f-' + Date.now(), name: v.name, areas: v.areas});
                   form.resetFields();
               })}>
            <Form form={form} layout="vertical" requiredMark={false}>
                <Form.Item name="name" label="Name" rules={[{required: true, message: 'Give it a name.'}]}><Input
                    placeholder="For example: Steel mill"/></Form.Item>
                <Form.Item name="areas" label="Areas" help="A factory groups one or more map areas."
                           rules={[{required: true, message: 'Pick at least one area.'}]}>
                    <Select mode="multiple" placeholder="Pick areas"
                            options={M.areas.map((a) => ({value: a.id, label: a.name}))} optionFilterProp="label"/>
                </Form.Item>
            </Form>
        </Modal>
    );
}

/* Machines, biggest net rate and storage over time, from saved history. */
function OverTime({data, info, hover, setHover}) {
    const {t} = data;
    const v = data.series;
    const common = {t, from: data.from, to: data.to, gapMs: gapOf(data, info), hover, onHover: setHover};
    const total = Math.max(0, ...(v.machinesTotal || []).filter((x) => x != null));
    const mach = [
        S('prod', 'Producing', v.machinesProducing, C.text2, 'solid', 'circle', {digits: 0}),
        S('blk', 'Backed up', v.machinesBlocked, C.text3, 'dashed', 'ring'),
        S('idle', 'Idle', v.machinesIdle, '#7d7d83', 'dotted', 'square'),
        S('unp', 'No power †', v.machinesUnpowered, C.red, 'solid', 'triangle'),
    ];
    const top = [S('top', 'Net', v.topItemNetPerMin, C.text2, 'solid', 'circle', {
        unit: '/min',
        signed: true,
        name: (i) => v.topItem?.[i] || 'Net'
    })];
    const store = [S('full', 'Full', v.storageFull, C.text2, 'solid', 'square', {step: true})];
    const ti = lastOf(v.topItemNetPerMin);
    return (
        <Split id="overtime" cls="wide2" bp={1600} init={60} min={30}>
            <div>
                <Flex justify="space-between" align="baseline" wrap gap={8}><span
                    className="ktitle">Machines</span><Legend series={mach}/></Flex>
                <TimeChart id="mach" label="Machines producing, backed up, idle and without power over time"
                           series={mach} yMax={total || undefined} digits={0} height={150} {...common} />
                <div className="minor">
                    <span className="ktitle">Biggest net rate{ti >= 0 ? <span
                        className="sub"> · now {v.topItem?.[ti]} {v.topItemNetPerMin[ti] > 0 ? '+' : ''}{fmt(v.topItemNetPerMin[ti], 1)}/min</span> : null}</span>
                    <TimeChart id="top" label="Net rate of the item with the biggest surplus or shortfall, per minute"
                               series={top} symmetric digits={1} height={80} {...common} />
                </div>
            </div>
            <div>
                <span className="ktitle">Storage full</span>
                <TimeChart id="store" label="Storage containers full over time" series={store} digits={0}
                           height={150} {...common} />
            </div>
        </Split>
    );
}

export default function Overview({go}) {
    const [range, setRange] = useRange();
    const res = useHistory(range);
    const [hover, setHover] = useState(null);
    const narrow = !Grid.useBreakpoint().md;
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const {message, modal} = AntApp.useApp();
    const [filter, setFilter] = useStore('sc-ov-filter', 'all');
    const [view, setView] = useStore('sc-ov-view', 'list');
    const [q, setQ] = useState('');
    const [custom, setCustom] = useStore('sc-factories', []);
    const [sel, setSel] = useState(null); // 'f:<factory key>', or 'r:<item>' / 'p:<item>' picked in the chart
    const [open, setOpen] = useState(null);
    // #/overview?show=area:<id> (the Doctor's By factory list) opens that area's factory window.
    const [pending, setPending] = useState(() => {
        const v = new URLSearchParams(window.location.hash.split('?')[1] || '').get('show');
        return v?.startsWith('area:') ? v.slice(5) : null;
    });
    const [adding, setAdding] = useState(false);
    const items = useMemo(() => itemRows(M.items), [M]);
    if (!live || !live.factories) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                                   description="No world loaded"/></Card>;
    if (!M.machines.length && !items.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                                              description="No production data yet."/></Card>;

    const auto = M.areas.filter((a) => a.role !== 'power' && (a.machines || M.machinesOf(a.id).length)).map((a) => ({
        id: 'f-' + a.id,
        name: a.name,
        areas: [a.id],
        auto: true
    }));
    const known = new Set(M.areas.map((a) => a.id));
    const factories = [...custom.map((f) => ({
        ...f,
        areas: f.areas.filter((id) => known.has(id))
    })).filter((f) => f.areas.length), ...auto];
    const facRows = factories.map((f) => ({key: f.id, f, ...factoryStats(f, M)}));
    const shown = open || (pending ? auto.find((f) => f.areas.includes(pending)) || null : null);
    const facSorted = [...facRows].sort((a, b) => ST_RANK[a.st] - ST_RANK[b.st] || a.pct - b.pct);
    const short = items.filter((i) => i.attn);

    const fac = sel?.startsWith('f:') ? facRows.find((r) => r.key === sel.slice(2)) || null : null;
    const selItem = sel && !fac ? items.find((i) => i.name === sel.slice(2)) || null : null;
    const here = fac ? Object.fromEntries([...fac.inp.map((x) => [x.name, -x.perMin]), ...fac.out.map((x) => [x.name, x.perMin])]) : null;
    const find = (it) => it.name.toLowerCase().includes(q.toLowerCase());
    const rows = fac ? items.filter((it) => it.name in here && find(it))
        : items.filter((it) => (filter === 'all' || (filter === 'raw' ? it.raw : filter === 'short' ? it.attn : !it.raw && it.st === filter)) && find(it));
    const pickFac = (f) => setSel(sel === 'f:' + f.id ? null : 'f:' + f.id);

    /* Right-click menus (src/contextmenu.jsx): a factory has the details window's actions; item rows are built in and open in place. */
    const removeFactory = (f) => {
        setCustom(custom.filter((x) => x.id !== f.id));
        setOpen(null);
        setSel(null);
        message.info('Factory removed.');
    };
    const factoryCtx = (f) => [
        {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
        {key: 'map', icon: <EnvironmentOutlined/>, label: 'Show on map'},
        ...(f.auto ? [] : [{type: 'divider'}, {
            key: 'delete',
            icon: <DeleteOutlined/>,
            label: 'Remove factory',
            danger: true
        }]),
    ];
    const factoryPick = (f, key) => {
        if (key === 'open') setOpen(f);
        else if (key === 'map') go('map', 'area:' + f.areas[0]);
        else if (key === 'delete') modal.confirm({
            title: 'Remove this factory?',
            content: 'Removes the grouping only',
            okText: 'Remove',
            onOk: () => removeFactory(f)
        });
    };

    const cols = [
        {
            title: 'Item',
            dataIndex: 'name',
            render: (v, r) => <Flex align="center" gap={8}>{r.attn ?
                <Mark sev="orange" size={10} title="Needs attention"/> : <span style={{width: 12, flex: 'none'}}/>}<span
                style={{whiteSpace: 'nowrap'}}>{v}</span>{r.raw ? <Tag bordered={false}>Raw</Tag> : null}</Flex>
        },
        ...(fac ? [{
            title: 'Here',
            key: 'here',
            align: 'right',
            render: (_, r) => <span className="num"
                                    style={{whiteSpace: 'nowrap'}}>{here[r.name] > 0 ? 'Makes ' : 'Uses '}{fmt(Math.abs(here[r.name]), 1)}</span>
        }] : []),
        {title: 'Balance', key: 'bal', width: 160, responsive: ['md'], render: (_, r) => <Balance it={r}/>},
        {
            title: 'Made',
            dataIndex: 'made',
            align: 'right',
            sorter: (a, b) => a.made - b.made,
            render: (v) => <span className="num">{fmt(v, 1)}</span>
        },
        {
            title: 'Used',
            dataIndex: 'used',
            align: 'right',
            sorter: (a, b) => a.used - b.used,
            render: (v) => <span className="num">{fmt(v, 1)}</span>
        },
        {
            title: 'Net',
            dataIndex: 'net',
            align: 'right',
            defaultSortOrder: 'ascend',
            sorter: (a, b) => a.net - b.net,
            render: (v, r) => <span className="num" style={{
                color: r.attn ? C.orange : C.text2,
                fontWeight: r.attn ? 600 : 400
            }}>{signed(v)}</span>
        },
    ];
    const madeUsed = (it, flush) => (
        <div className="flowcols" style={flush ? {paddingLeft: 0} : undefined}>
            <FacRows title="Made by" rows={sideRows(facRows, it.name, 'out')} onPick={pickFac} go={go}/>
            <FacRows title="Used by" rows={sideRows(facRows, it.name, 'in')} onPick={pickFac} go={go}/>
        </div>
    );

    const itemsCard = (
        <Card size="small" title="Items per minute" extra={(
            <Segmented size="small" value={view} onChange={setView} aria-label="View"
                       options={[{value: 'list', label: 'List', icon: <UnorderedListOutlined/>}, {
                           value: 'chart',
                           label: 'Chart',
                           icon: <ApartmentOutlined/>
                       }]}/>
        )}>
            {view === 'list' ? (
                <>
                    <Flex gap={8} wrap align="center" style={{marginBottom: 12}}>
                        <Segmented size="small" value={filter} onChange={setFilter}
                                   options={[{value: 'all', label: `All ${items.length}`}, {
                                       value: 'short',
                                       label: `Short ${short.length}`
                                   }, {value: 'surplus', label: 'Surplus'}, {value: 'raw', label: 'Raw'}]}/>
                        <Input size="small" allowClear prefix={<SearchOutlined style={{color: C.text3}}/>}
                               placeholder="Find an item" aria-label="Find an item" value={q}
                               onChange={(e) => setQ(e.target.value)} style={{width: narrow ? '100%' : 180}}/>
                        {fac ? <Tag closable onClose={() => setSel(null)}
                                    style={{marginInlineEnd: 0}}>{fac.f.name}</Tag> : null}
                    </Flex>
                    <Table size="small" pagination={false} dataSource={rows} rowKey="name" scroll={{y: 560}}
                           expandable={{
                               expandRowByClick: true,
                               showExpandColumn: false,
                               expandedRowRender: (r) => madeUsed(r)
                           }}
                           locale={{
                               emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No items match."/>
                           }}
                           columns={cols}/>
                </>
            ) : (
                <div className="stack">
                    <FlowDiagram facRows={facRows} items={items} sel={sel} setSel={setSel}/>
                    {selItem ? (
                        <div className="stack" style={{gap: 12, borderTop: '1px solid ' + C.border, paddingTop: 12}}>
                            <Flex align="center" gap={8} wrap>
                                {selItem.attn ? <Mark sev="orange" size={10}
                                                      title="Needs attention"/> : null}<span>{selItem.name}</span>{selItem.raw ?
                                <Tag bordered={false}>Raw</Tag> : null}
                                <span className="sub num">Made {fmt(selItem.made, 1)} · used {fmt(selItem.used, 1)} · net {signed(selItem.net)} /min</span>
                            </Flex>
                            {madeUsed(selItem, true)}
                        </div>
                    ) : null}
                </div>
            )}
        </Card>
    );

    const facCard = (
        <Card size="small" title="Factories" className="facs"
              extra={<Button size="small" icon={<PlusOutlined/>} onClick={() => setAdding(true)}>New factory</Button>}>
            {facSorted.length ? (
                <ul className="flist" role="listbox" aria-label="Factories">
                    {facSorted.map((r) => {
                        const on = fac?.key === r.key;
                        return (
                            <li key={r.key} role="option" tabIndex={0} aria-selected={on} className={on ? 'on' : ''}
                                onClick={() => pickFac(r.f)} onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    pickFac(r.f);
                                }
                            }}
                                onContextMenu={withContext(factoryCtx(r.f), (key) => factoryPick(r.f, key))}>
                                <span className="mk"><Mark sev={r.st} size={11}/></span>
                                <span className="fn">{r.f.name}</span>
                                <span className="fr">{r.producing} of {r.n} · {fmt(r.mw)} MW</span>
                                {r.rule ? <span className="fw">{r.rule}</span> : <span
                                    className="fw sub">{ST_TEXT[r.st]}{r.out.length ? ' · ' + r.out.slice(0, 3).map((x) => x.name).join(', ') : ''}</span>}
                            </li>
                        );
                    })}
                </ul>
            ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No production areas yet."/>}
            {fac ? <Button size="small" icon={<EyeOutlined/>} style={{marginTop: 12}} onClick={() => setOpen(fac.f)}>Open
                details</Button> : null}
        </Card>
    );

    const circuitText = (c) => (c == null ? 'unknown' : `circuit ${c}`);
    const switchCard = M.switches.length ? (
        <Card size="small" title="Power switches" className="switches">
            <Table size="small" pagination={false} rowKey="id" dataSource={M.switches}
                   columns={[
                       {title: 'Name', dataIndex: 'name', render: (v) => v || 'Unnamed switch'},
                       {title: 'State', dataIndex: 'on', width: 90, render: (on) => (on ? 'On' : 'Off')},
                       {title: 'Primary side', dataIndex: 'sideA', render: circuitText},
                       {title: 'Secondary side', dataIndex: 'sideB', render: circuitText},
                       {
                           title: 'Priority', dataIndex: 'priorityNo', width: 110,
                           render: (n, r) => (r.priority ? <Tag>{n != null ? `Priority ${n}` : 'Priority'}</Tag> : null)
                       },
                   ]}/>
        </Card>
    ) : null;

    return (
        <div className="stack">
            <div className="ledger">{itemsCard}{facCard}</div>
            {switchCard}
            <Card size="small" title="Over time" className="history"
                  extra={<RangePick range={range} setRange={setRange}/>}>
                <HistoryGate res={res} range={range} go={go}><OverTime data={res.data} info={res.info} hover={hover}
                                                                       setHover={setHover}/></HistoryGate>
            </Card>
            {shown ? <FactoryDrawer f={shown} M={M} go={go} onClose={() => {
                setOpen(null);
                setPending(null);
            }} onDelete={() => removeFactory(shown)}/> : null}
            <NewFactory open={adding} M={M} onClose={() => setAdding(false)} onAdd={(f) => {
                setCustom([f, ...custom]);
                setAdding(false);
                message.success(`${f.name} added.`);
            }}/>
        </div>
    );
}
