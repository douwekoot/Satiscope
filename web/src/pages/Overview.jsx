// Overview: the whole save at a glance. A strip with power, trains and storage as pictures, then every machine as
// one cell, grouped by factory (production areas, power plants, mining outposts, and the user's own factories in
// localStorage sc-factories). Clicking a factory opens its window. Item flows live on the Dashboard and Doctor,
// power switches on the Power page.
import {useMemo, useState} from 'react';
import {
    Alert,
    App as AntApp,
    Button,
    Card,
    Empty,
    Flex,
    Form,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Statistic,
    Table,
    Tag,
    Tooltip
} from 'antd';
import {DeleteOutlined, EnvironmentOutlined, EyeOutlined, PlusOutlined} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {RULES, buildModel} from '../model.jsx';
import {Mark, fmt} from '../common.jsx';
import {useStore} from '../store.js';
import {withContext} from '../contextmenu.jsx';
import {DiagnosisList} from '../doctor.jsx';
import {FloorsPanel} from '../map/floors.jsx';

const ST_TEXT = {red: 'No power', orange: 'Needs attention', idle: 'Idle', producing: 'Producing'};
const ST_RANK = {red: 0, orange: 1, idle: 2, producing: 3};
const CELL_TEXT = {producing: 'Producing', blocked: 'Backed up', idle: 'Idle', unpowered: 'No power', attn: 'Needs attention'};
const GROUPS = [['production', 'Factories'], ['power', 'Power plants'], ['mining', 'Mining outposts']];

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

function FactoryDrawer({f, M, onClose, onDelete, go, saved = false}) {
    // Floors picked in the Floors list narrow the Lines below to the machines standing on them.
    const {message: msg} = AntApp.useApp();
    const [pick, setPick] = useState({});
    const withFloors = f.areas.map((id) => M.areaById[id]).filter((a) => a?.levels?.length > 1);
    const onlyIds = useMemo(() => {
        const picked = withFloors.flatMap((a) => (a.levels || []).filter((l) => (pick[a.id] || []).includes(l.id)).flatMap((l) => l.ids));
        return picked.length ? new Set(picked) : null;
    }, [pick, M]);
    const s = factoryStats(f, M, onlyIds);
    // The floors list sits beside the window, not inside it, so any number of floors fits.
    const floorsPanel = <FloorsPanel areas={withFloors} ids={(a) => pick[a.id] || []} onError={msg.error}
                                     setIds={(a, ids) => setPick({...pick, [a.id]: ids})}/>;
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
                    {saved ? null : <Statistic title="Power now" value={s.mw} suffix="MW"/>}
                    {saved ? null : <Statistic title="Peak" value={s.peak} suffix="MW"/>}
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


/* Every machine, extractor and generator as a cell of its area. Generators carry no area in the model, so they take
   the smallest area box that holds them (the same rule the model uses for machines without floors). */
function cellsByArea(M) {
    const inBox = (a, [x, y]) => a.box[0] - 2 <= x && x <= a.box[2] + 2 && a.box[1] - 2 <= y && y <= a.box[3] + 2;
    const size = (a) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
    const boxArea = (xy) => M.areas.filter((a) => inBox(a, xy)).sort((a, b) => size(a) - size(b))[0]?.id ?? null;
    // Machines in a doctor diagnosis that is not just backed up need attention; backed up lines stay grey.
    const attn = new Set(M.doctor.filter((d) => d.sev !== 'blocked').flatMap((d) => (d.machines || []).map((x) => x.id)));
    const by = {};
    const put = (id, c) => {
        if (id) (by[id] || (by[id] = [])).push(c);
    };
    for (const x of M.machines) put(x.area, {k: 'm', s: x.state, a: attn.has(x.id), n: x.recipe || x.name});
    for (const g of M.generators) put(boxArea(g.xy), {k: 'g', s: g.state, a: false, n: g.name});
    for (const x of M.extractors) put(x.area, {k: 'e', s: x.state, a: attn.has(x.id), n: x.recipe || x.name});
    return by;
}

const CELL_ORDER = {unpowered: 0, attn: 1, producing: 2, blocked: 3, idle: 4};
const cellState = (c) => (c.s === 'unpowered' ? 'unpowered' : c.a ? 'attn' : c.s);

/* "No power: 1 Iron Ore" / "Attention: 4 Rotor, 2 Screw, 3 more": the lines behind a factory's red and orange cells. */
function named(cells, state, label) {
    const n = {};
    for (const c of cells) if (cellState(c) === state && c.n) n[c.n] = (n[c.n] || 0) + 1;
    const list = Object.entries(n).sort((a, b) => b[1] - a[1]);
    if (!list.length) return null;
    const rest = list.slice(2).reduce((s, [, v]) => s + v, 0);
    return `${label}: ${list.slice(0, 2).map(([k, v]) => `${v} ${k}`).join(', ')}${rest ? `, ${rest} more` : ''}`;
}

function blocksOf(M, custom) {
    const cells = cellsByArea(M);
    const known = new Set(M.areas.map((a) => a.id));
    const auto = M.areas.filter((a) => cells[a.id]?.length).map((a) => ({
        id: 'f-' + a.id, name: a.name, areas: [a.id], auto: true, role: a.role,
    }));
    const own = custom.map((f) => ({...f, areas: f.areas.filter((id) => known.has(id)), role: 'production'}))
        .filter((f) => f.areas.length);
    return [...own, ...auto].map((f) => {
        const cs = f.areas.flatMap((id) => cells[id] || [])
            .sort((a, b) => 'mge'.indexOf(a.k) - 'mge'.indexOf(b.k) || CELL_ORDER[cellState(a)] - CELL_ORDER[cellState(b)]);
        const s = factoryStats(f, M);
        const unp = cs.filter((c) => c.s === 'unpowered').length;
        const run = cs.filter((c) => c.s === 'producing').length;
        const st = unp ? 'red' : s.st === 'orange' ? 'orange' : run ? 'producing' : 'idle';
        return {
            f, cells: cs, st, run, tot: cs.length,
            rule: st === 'red' ? RULES.noPower(unp) : st === 'orange' ? s.rule : null,
            role: GROUPS.some(([g]) => g === f.role) ? f.role : 'production',
        };
    });
}

/* One factory: its name, running count and a cell per machine. A cell's shape is its kind (square machine, diamond
   extractor, circle generator), its fill the state (filled producing, striped backed up, hollow idle, orange needs
   attention, red no power). Hover gives the numbers, click opens the factory window. */
function Block({b, onOpen, ctx, quiet}) {
    const cols = Math.min(40, Math.max(4, Math.ceil(Math.sqrt(b.tot * 1.8))));
    const by = (s) => b.cells.filter((c) => cellState(c) === s).length;
    // A factory with a problem gets larger cells and says how many need attention, so it reads from across the room.
    const big = b.st === 'red' || b.st === 'orange';
    const nProb = by('attn') + by('unpowered');
    const parts = ['producing', 'blocked', 'idle', 'attn', 'unpowered'].filter((s) => by(s)).map((s) => `${by(s)} ${CELL_TEXT[s].toLowerCase()}`);
    const tip = (
        <div className="ovtip">
            <div><b>{b.f.name}</b></div>
            <div className="num">{parts.join(' · ')}</div>
            {b.rule ? <div className="ovtip-rule">{b.rule}</div> : null}
        </div>
    );
    return (
        <Tooltip title={tip} mouseEnterDelay={0.3} open={quiet ? false : undefined}>
            <div className={`ovblk ovblk-${b.st}`} role="button" tabIndex={0}
                 aria-label={`${b.f.name}, ${ST_TEXT[b.st]}, ${b.run} of ${b.tot} running`}
                 onClick={onOpen} onContextMenu={ctx}
                 onKeyDown={(e) => {
                     if (e.key === 'Enter' || e.key === ' ') {
                         e.preventDefault();
                         onOpen();
                     }
                 }}>
                <div className="ovblk-nm"><Mark sev={b.st} size={10}/><span className="ovblk-t">{b.f.name}</span><span
                    className="num">{b.run}/{b.tot}</span>{big && nProb ?
                    <span className="num ovblk-prob">{nProb} need attention</span> : null}</div>
                <div className={`ovcells${big ? ' ovcells-big' : ''}`}
                     style={{gridTemplateColumns: `repeat(${cols}, ${big ? 14 : 10}px)`}} aria-hidden="true">
                    {b.cells.map((c, i) => <i key={i} className={`ovc ovc-${c.k} ovc-${cellState(c)}`}/>)}
                </div>
                {[named(b.cells, 'unpowered', 'No power'), named(b.cells, 'attn', 'Attention')].filter(Boolean)
                    .map((line) => <div key={line} className="ovblk-what">{line}</div>)}
            </div>
        </Tooltip>
    );
}

const Legend = () => (
    <div className="ovlegend" aria-label="Key">
        {['producing', 'blocked', 'idle', 'attn', 'unpowered'].map((s) => <span key={s}><i
            className={`ovc ovc-m ovc-${s}`}/>{CELL_TEXT[s]}</span>)}
        <span className="ovlegend-gap"><i className="ovc ovc-m ovc-producing"/>Machine</span>
        <span><i className="ovc ovc-e ovc-producing"/>Extractor</span>
        <span><i className="ovc ovc-g ovc-producing"/>Generator</span>
    </div>
);

/* The strip above the machines: power as one bar, trains as pills, storage as one square per container. Each opens its page. */
function WorldStrip({M, saved, go}) {
    const p = M.power;
    const open = (page) => ({
        role: 'button', tabIndex: 0, onClick: () => go(page),
        onKeyDown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                go(page);
            }
        },
    });
    const pct = (v) => `${Math.min(100, (v / (p.cap || 1)) * 100)}%`;
    const trainState = (t) => (t.derailed ? 'dr' : t.saved ? 'pk' : t.speed > 0 ? 'mv' : t.docked ? 'pk' : 'st');
    const TR_TEXT = {mv: 'moving', pk: 'parked', st: 'stopped', dr: 'derailed'};
    const full = M.storage.filter((s) => s.full).length;
    return (
        <div className="ovworld">
            {p && !saved ? (
                <Card size="small" className="ovw ovw-power">
                    <div {...open('power')} aria-label="Power, open the Power page">
                        <Flex align="center" gap={8} className="ktitle">Power{p.fuse ? <><Mark sev="red" size={10}/>Fuse
                            tripped</> : null}</Flex>
                        <div className="ovpw" role="meter" aria-label="Consumption" aria-valuemin={0}
                             aria-valuemax={p.cap} aria-valuenow={p.used}
                             aria-valuetext={`${fmt(p.used)} of ${fmt(p.cap)} MW`}>
                            <i className="ovpw-use" style={{width: pct(p.used)}}/>
                            {p.peak ? <i className="ovpw-peak" style={{left: pct(p.peak)}}/> : null}
                        </div>
                        <Flex justify="space-between" gap={12} className="ovpw-l">
                            <span><b className="num">{fmt(p.used)}</b> MW consumption</span>
                            {p.peak ? <span className="num">Max consumption {fmt(p.peak)} MW</span> : null}
                            <span><b className="num">{fmt(p.cap)}</b> MW capacity</span>
                        </Flex>
                    </div>
                </Card>
            ) : null}
            <Card size="small" className="ovw">
                <div {...open('trains')} aria-label="Trains, open the Transport page">
                    <div className="ktitle">Trains <span className="num">{saved ? M.trains.length : `${M.summary.moving} of ${M.trains.length} moving`}</span></div>
                    {M.trains.length ? (
                        <div className="ovtrains">{M.trains.map((t) => <i key={t.id}
                                                                          className={`ovtr ovtr-${trainState(t)}`}
                                                                          title={`${t.name}, ${TR_TEXT[trainState(t)]}`}/>)}</div>
                    ) : <span className="sub">No trains yet.</span>}
                </div>
            </Card>
            <Card size="small" className="ovw">
                <div {...open('storage')} aria-label="Storage, open the Storage page">
                    <div className="ktitle">Storage <span className="num">{full} of {M.storage.length} full</span>
                    </div>
                    {M.storage.length ? (
                        <div className="ovstore">{M.storage.map((s) => <i key={s.id}
                                                                         className={s.full ? 'full' : ''}/>)}</div>
                    ) : <span className="sub">No storage yet.</span>}
                </div>
            </Card>
        </div>
    );
}

export default function Overview({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const {message, modal} = AntApp.useApp();
    const [custom, setCustom] = useStore('sc-factories', []);
    const [open, setOpen] = useState(null);
    // #/overview?show=area:<id> (the Doctor's By factory list) opens that area's factory window.
    const [pending, setPending] = useState(() => {
        const v = new URLSearchParams(window.location.hash.split('?')[1] || '').get('show');
        return v?.startsWith('area:') ? v.slice(5) : null;
    });
    const [adding, setAdding] = useState(false);
    const blocks = useMemo(() => blocksOf(M, custom), [M, custom]);
    const saved = !!status?.save && !status.online; // shown from a save: no power figures
    if (!live || !live.factories) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                                   description="No world loaded."/></Card>;

    const shown = open || (pending ? blocks.find((b) => b.f.auto && b.f.areas.includes(pending))?.f || null : null);
    const removeFactory = (f) => {
        setCustom(custom.filter((x) => x.id !== f.id));
        setOpen(null);
        message.info('Factory removed.');
    };
    const ctxItems = (f) => [
        {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
        {key: 'map', icon: <EnvironmentOutlined/>, label: 'Show on map'},
        ...(f.auto ? [] : [{type: 'divider'}, {key: 'delete', icon: <DeleteOutlined/>, label: 'Remove factory', danger: true}]),
    ];
    const ctxPick = (f, key) => {
        if (key === 'open') setOpen(f);
        else if (key === 'map') go('map', 'area:' + f.areas[0]);
        else if (key === 'delete') modal.confirm({
            title: 'Remove this factory?', content: 'Removes the grouping only', okText: 'Remove',
            onOk: () => removeFactory(f),
        });
    };

    return (
        <div className="stack">
            <WorldStrip M={M} saved={saved} go={go}/>
            <Card size="small" title="Every machine" className="ovmachines"
                  extra={<Button size="small" icon={<PlusOutlined/>} onClick={() => setAdding(true)}>New factory</Button>}>
                <Legend/>
                {blocks.length ? GROUPS.map(([g, title]) => {
                    const list = blocks.filter((b) => b.role === g)
                        .sort((a, b) => ST_RANK[a.st] - ST_RANK[b.st] || b.tot - a.tot);
                    if (!list.length) return null;
                    const bad = list.filter((b) => b.st === 'red' || b.st === 'orange').length;
                    return (
                        <section key={g} className="ovgroup" aria-label={title}>
                            <div className="ovgroup-h">{title} <span className="num">{list.length}</span>{bad ?
                                <span> · {bad} need attention</span> : null}</div>
                            <div className="ovblocks">
                                {list.map((b) => <Block key={b.f.id} b={b} quiet={!!shown || adding} onOpen={() => setOpen(b.f)}
                                                        ctx={withContext(ctxItems(b.f), (key) => ctxPick(b.f, key))}/>)}
                            </div>
                        </section>
                    );
                }) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No machines yet."/>}
            </Card>
            {shown ? <FactoryDrawer f={shown} M={M} go={go} saved={saved} onClose={() => {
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
