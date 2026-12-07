// Overview: the whole save at a glance. A unified world strip (machines, power, transport, storage) sits above the
// factory list (production areas, power plants, mining outposts, and user groups in localStorage sc-factories),
// sorted by state so attention factories sit first while healthy rows stay quiet. Clicking a row opens its window.
import {useMemo, useState} from 'react';
import {
    App as AntApp,
    Button,
    Card,
    Empty,
    Flex,
    Form,
    Input,
    Modal,
    Popconfirm,
    Segmented,
    Select,
    Space,
    Statistic,
    Switch,
    Table,
    Tag,
    Tooltip,
} from 'antd';
import {
    DeleteOutlined,
    EnvironmentOutlined,
    EyeOutlined,
    MedicineBoxOutlined,
    PlusOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import {C} from '../theme.js';
import {useCompanion} from '../companion.jsx';
import {RULES, buildModel} from '../model.jsx';
import {DetailLead, Mark, RefMark, cropBox, fmt, isRed} from '../common.jsx';
import {useStore} from '../store.js';
import {withContext} from '../contextmenu.jsx';
import {DiagnosisList} from '../doctor.jsx';
import {FloorsPanel} from '../map/floors.jsx';
import MiniMap from '../map/MiniMap.jsx';
import {areaKey, useCategories} from '../map/cats.jsx';

const ST_TEXT = {red: 'No power', orange: 'Needs attention', blocked: 'Backed up', idle: 'Idle', producing: 'Producing'};
const ST_RANK = {red: 0, orange: 1, blocked: 2, idle: 3, producing: 4};
const PROBLEM_STATES = ['red', 'orange', 'blocked'];
const ROLE_LABEL = {production: 'Factories', power: 'Power plants', extraction: 'Outposts', custom: 'Groups'};
const MAX_BOXES = 6;
const STORE_SQUARES_MAX = 96;

/* Per minute, summed over a factory's areas (area.flows from src/areas.js): net outputs, net inputs, and the raw part of the inputs. */
function flowSums(as, key, onlyRaw) {
    const t = {};
    for (const a of as) for (const x of a.flows?.[key] || []) if (!onlyRaw || x.raw) t[x.name] = (t[x.name] || 0) + (x.perMin || 0);
    return Object.entries(t).map(([name, perMin]) => ({
        name,
        perMin: Math.round(perMin * 10) / 10,
    })).sort((a, b) => b.perMin - a.perMin);
}

/* Smallest area box holding a point, used for generators (which carry no area id in the model). */
function areaBoxLookup(areas) {
    const inBox = (a, [x, y]) => a.box[0] - 2 <= x && x <= a.box[2] + 2 && a.box[1] - 2 <= y && y <= a.box[3] + 2;
    const size = (a) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
    return (xy) => areas.filter((a) => inBox(a, xy)).sort((a, b) => size(a) - size(b))[0]?.id ?? null;
}

function factoryStats(f, M, onlyIds = null, genAreaOf = null) {
    const areaSet = new Set(f.areas);
    const keep = (x) => !onlyIds || onlyIds.has(x.id);
    const ms = M.machines.filter((x) => areaSet.has(x.area) && keep(x));
    const exs = M.extractors.filter((x) => areaSet.has(x.area) && keep(x));
    const findGenArea = genAreaOf || areaBoxLookup(M.areas);
    const gens = M.generators.filter((g) => areaSet.has(findGenArea(g.xy)) && keep(g));
    const allUnits = [
        ...ms.map((x) => ({...x, kind: 'm', prodVal: x.prod ?? 0})),
        ...exs.map((x) => ({...x, kind: 'e', prodVal: x.prod ?? 0})),
        ...gens.map((g) => ({...g, kind: 'g', recipe: 'Power generation', prodVal: g.load ?? 0})),
    ];
    const as = f.areas.map((id) => M.areaById[id]).filter(Boolean);
    const by = (s) => allUnits.filter((x) => x.state === s).length;
    const recipes = Object.values(allUnits.reduce((acc, x) => {
        const key = `${x.name}|${x.recipe || ''}`;
        const r = acc[key] || (acc[key] = {
            key,
            recipe: x.recipe || 'No recipe',
            machine: x.name,
            n: 0,
            prodSum: 0,
            producing: 0,
            blocked: 0,
            idle: 0,
            unpowered: 0,
        });
        r.n++;
        r.prodSum += x.prodVal || 0;
        r[x.state] = (r[x.state] || 0) + 1;
        return acc;
    }, {})).map((r) => ({...r, pct: r.n ? Math.round(r.prodSum / r.n) : 0})).sort((a, b) => b.unpowered - a.unpowered || b.n - a.n);

    // Backed up is normal (overproduction), so only no power (red) and a doctor diagnosis or starved-area problem (orange) mark a factory.
    const diags = M.doctor.filter((d) => areaSet.has(d.area));
    const attn = diags.find((d) => d.sev !== 'blocked');
    const starved = !!attn || f.areas.some((id) => M.issues.some((i) => i.key === 'starved-' + id));
    const unpowered = by('unpowered');
    const st = unpowered ? 'red' : starved ? 'orange' : allUnits.length && !by('producing') ? 'idle' : 'producing';
    const prodUnits = [...ms, ...exs];
    const pct = prodUnits.length
        ? Math.round(prodUnits.reduce((s, x) => s + (x.prod || 0), 0) / prodUnits.length)
        : gens.length
            ? Math.round(gens.reduce((s, g) => s + (g.load || 0), 0) / gens.length)
            : 0;
    const genMw = Math.round(gens.reduce((s, g) => s + ((g.load || 0) / 100) * (g.cap || 0), 0));
    const genCap = Math.round(gens.reduce((s, g) => s + (g.cap || 0), 0));
    return {
        rule: st === 'red'
            ? RULES.noPower(unpowered)
            : st === 'orange'
                ? (attn?.rule || f.areas.map((id) => M.issues.find((i) => i.key === 'starved-' + id)).find(Boolean)?.rule || null)
                : null,
        diags,
        ms,
        exs,
        gens,
        pts: [...ms.map((x) => x.xy), ...exs.map((x) => x.xy), ...gens.map((g) => g.xy)],
        as,
        recipes,
        out: flowSums(as, 'out'),
        inp: flowSums(as, 'in'),
        raw: flowSums(as, 'in', true),
        n: allUnits.length,
        producing: by('producing'),
        blocked: by('blocked'),
        idle: by('idle'),
        unpowered,
        st,
        pct,
        mw: as.reduce((s, a) => s + (a.mw || 0), 0),
        peak: as.reduce((s, a) => s + (a.peakMw || 0), 0),
        genMw,
        genCap,
    };
}

/* Proportional state bar shared by the world strip and factory rows: producing, backed up, idle, no power. */
function StateBar({producing = 0, blocked = 0, idle = 0, unpowered = 0, total = 0, height = 6, label}) {
    const n = total || (producing + blocked + idle + unpowered);
    if (!n) return null;
    const seg = (v, color) => (v > 0 ? <i key={color} style={{width: `${(v / n) * 100}%`, background: color}}/> : null);
    return (
        <div className="ovmbar" style={{height}} role={label ? 'img' : undefined} aria-label={label}>
            {seg(unpowered, C.red)}
            {seg(producing, C.text2)}
            {seg(blocked, C.line)}
            {seg(idle, C.border)}
        </div>
    );
}

function FlowList({label, items}) {
    if (!items.length) return null;
    return (
        <div className="ovflows">
            <span className="ktitle">{label}</span>
            <Flex gap={6} wrap>
                {items.slice(0, 8).map((x) => (
                    <Tag key={x.name} bordered={false} style={{marginInlineEnd: 0}}>
                        {x.name} <span className="num sub">{fmt(x.perMin, x.perMin < 10 ? 1 : 0)} /min</span>
                    </Tag>
                ))}
                {items.length > 8 ? <span className="sub">+{items.length - 8} more</span> : null}
            </Flex>
        </div>
    );
}

function FactoryModal({f, M, onClose, onDelete, go, saved = false}) {
    // Floors picked in the Floors list narrow the Lines and map focus to the machines standing on them.
    const {message: msg} = AntApp.useApp();
    const [pick, setPick] = useState({});
    const withFloors = f.areas.map((id) => M.areaById[id]).filter((a) => a?.levels?.length > 1);
    const onlyIds = useMemo(() => {
        const picked = withFloors.flatMap((a) => (a.levels || []).filter((l) => (pick[a.id] || []).includes(l.id)).flatMap((l) => l.ids));
        return picked.length ? new Set(picked) : null;
    }, [pick, withFloors]);
    const s = useMemo(() => factoryStats(f, M, onlyIds), [f, M, onlyIds]);
    const allPts = useMemo(() => factoryStats(f, M, null).pts, [f, M]);
    const box = allPts.length ? cropBox(allPts, 24) : null;
    const floorsPanel = (
        <FloorsPanel
            areas={withFloors}
            ids={(a) => pick[a.id] || []}
            onError={msg.error}
            setIds={(a, ids) => setPick({...pick, [a.id]: ids})}
        />
    );
    const leadRule = s.unpowered
        ? RULES.noPower(s.unpowered)
        : s.rule || (s.st === 'idle' && s.n ? RULES.idle : null);
    const leadSev = s.unpowered ? 'red' : s.st === 'orange' ? 'orange' : 'blocked';
    const topDiag = s.diags.find((d) => d.sev !== 'blocked') || s.diags[0];

    return (
        <Modal
            open
            centered
            onCancel={onClose}
            width={720}
            title={(
                <Flex align="center" gap={8}>
                    <Mark sev={s.st} title={ST_TEXT[s.st]}/>
                    <span>{f.name}</span>
                    <RefMark m={s.st === 'red' ? '†' : null} sev="red"/>
                </Flex>
            )}
            modalRender={(node) => <div className="withpanel">{node}{floorsPanel}</div>}
            footer={(
                <Flex justify="space-between" align="center" wrap gap={8}>
                    <div>
                        {f.auto ? null : (
                            <Popconfirm
                                title="Remove this factory?"
                                description="Removes the grouping only"
                                okText="Remove"
                                onConfirm={() => onDelete(f.id)}
                            >
                                <Button icon={<DeleteOutlined/>} aria-label="Remove factory">Remove group</Button>
                            </Popconfirm>
                        )}
                    </div>
                    <Space>
                        {topDiag ? (
                            <Button icon={<MedicineBoxOutlined/>} onClick={() => {
                                onClose();
                                go('doctor', topDiag.key);
                            }}>Open in Doctor</Button>
                        ) : null}
                        <Button type="primary" icon={<EnvironmentOutlined/>} onClick={() => go('map', 'area:' + f.areas[0])}>
                            Show on map
                        </Button>
                    </Space>
                </Flex>
            )}
        >
            <div className="stack">
                <div className="dbody">
                    <Flex vertical gap={14} style={{flex: '1 1 280px', minWidth: 0}}>
                        {leadRule ? (
                            <DetailLead s={{
                                where: s.as.map((a) => a.name).join(' · '),
                                rule: leadRule,
                                sev: leadSev,
                            }}/>
                        ) : null}
                        <Flex wrap gap={20}>
                            <Statistic title="Producing" value={s.producing} suffix={`/ ${s.n}`}/>
                            <Statistic title={s.gens.length && !s.ms.length && !s.exs.length ? 'Load' : 'Productivity'} value={s.pct} suffix="%"/>
                            {!saved && (s.mw || s.peak) ? <Statistic title="Consumption" value={s.mw} suffix="MW"/> : null}
                            {!saved && s.peak ? <Statistic title="Max consumption" value={s.peak} suffix="MW"/> : null}
                            {!saved && s.genCap ? <Statistic title="Production" value={s.genMw} suffix={`/ ${fmt(s.genCap)} MW`}/> : null}
                        </Flex>
                        {!onlyIds && (s.out.length || s.inp.length) ? (
                            <Flex vertical gap={6}>
                                <FlowList label="Makes" items={s.out}/>
                                <FlowList label="Takes in" items={s.inp}/>
                            </Flex>
                        ) : null}
                    </Flex>
                    {box ? (
                        <div className="crop" style={{flex: '1 1 260px', maxWidth: 300}}>
                            <MiniMap M={M} focus={[...s.ms, ...s.exs]} box={box} label={`Map of ${f.name}`}/>
                        </div>
                    ) : null}
                </div>
                <div>
                    <div className="ktitle" style={{marginBottom: 6}}>Diagnosis</div>
                    <DiagnosisList list={s.diags} onOpen={(key) => {
                        onClose();
                        go('doctor', key);
                    }}/>
                </div>
                <div>
                    <div className="ktitle" style={{marginBottom: 6}}>Lines{onlyIds ? ' on the picked floors' : ''}</div>
                    <Table
                        size="small"
                        pagination={false}
                        rowKey="key"
                        dataSource={s.recipes}
                        scroll={{y: 260}}
                        columns={[
                            {
                                title: 'Recipe',
                                dataIndex: 'recipe',
                                render: (v, r) => (
                                    <div>
                                        {v}
                                        <div className="sub">{r.machine}</div>
                                    </div>
                                ),
                            },
                            {
                                title: 'Count',
                                dataIndex: 'n',
                                width: 72,
                                align: 'right',
                                render: (v) => <span className="num">{v}</span>,
                            },
                            {
                                title: 'Rate',
                                dataIndex: 'pct',
                                width: 76,
                                align: 'right',
                                render: (v) => <span className="num">{v}%</span>,
                            },
                            {
                                title: 'State',
                                key: 'st',
                                render: (_, r) => (
                                    <Flex gap={10} wrap>
                                        {[['producing', r.producing], ['blocked', r.blocked], ['idle', r.idle], ['red', r.unpowered]]
                                            .filter(([, v]) => v)
                                            .map(([k, v]) => (
                                                <Flex key={k} align="center" gap={4}>
                                                    <Mark sev={k} size={10}/>
                                                    <span className="num">{v}</span>
                                                </Flex>
                                            ))}
                                    </Flex>
                                ),
                            },
                        ]}
                    />
                </div>
                {s.as.length > 1 || !f.auto ? (
                    <div>
                        <div className="ktitle" style={{marginBottom: 6}}>Areas</div>
                        <Flex gap={6} wrap>{s.as.map((a) => <Tag key={a.id}>{a.name}</Tag>)}</Flex>
                    </div>
                ) : null}
            </div>
        </Modal>
    );
}

function NewFactory({open, M, onClose, onAdd}) {
    const [form] = Form.useForm();
    return (
        <Modal
            open={open}
            centered
            title="New factory"
            okText="Add factory"
            onCancel={onClose}
            destroyOnHidden
            onOk={() => form.validateFields().then((v) => {
                onAdd({id: 'f-' + Date.now(), name: v.name.trim(), areas: v.areas});
                form.resetFields();
            })}
        >
            <Form form={form} layout="vertical" requiredMark={false}>
                <Form.Item name="name" label="Name" rules={[{required: true, whitespace: true, message: 'Give it a name.'}]}>
                    <Input placeholder="For example: Steel mill"/>
                </Form.Item>
                <Form.Item name="areas" label="Areas" help="A factory groups one or more map areas."
                           rules={[{required: true, message: 'Pick at least one area.'}]}>
                    <Select
                        mode="multiple"
                        placeholder="Pick areas"
                        options={M.areas.map((a) => ({value: a.id, label: a.name}))}
                        optionFilterProp="label"
                    />
                </Form.Item>
            </Form>
        </Modal>
    );
}

/* Every machine, extractor and generator of each area. Generators carry no area in the model, so they take the
   smallest area box that holds them (the same rule the model uses for machines without floors). */
function unitsByArea(M, genAreaOf) {
    // Machines in a doctor diagnosis that is not just backed up need attention; backed up lines stay grey.
    const attn = new Set(M.doctor.filter((d) => d.sev !== 'blocked').flatMap((d) => (d.machines || []).map((x) => x.id)));
    const by = {};
    const put = (id, u) => {
        if (id) (by[id] || (by[id] = [])).push(u);
    };
    for (const x of M.machines) put(x.area, {k: 'm', type: x.name, makes: null, s: x.state, a: attn.has(x.id)});
    for (const g of M.generators) put(genAreaOf(g.xy), {k: 'g', type: g.name, makes: null, s: g.state, a: false});
    for (const x of M.extractors) put(x.area, {k: 'e', type: x.name, makes: x.recipe, s: x.state, a: attn.has(x.id)});
    return by;
}

const unitState = (u) => (u.s === 'unpowered' ? 'unpowered' : u.a ? 'attn' : u.s);
const BOX_PARTS = [
    ['unpowered', 'no power', 'red'],
    ['attn', 'need attention', 'orange'],
    ['blocked', 'backed up', 'blocked'],
    ['idle', 'idle', 'idle'],
];

/* One box per machine type, with how many there are and how many of them are not simply producing. Types with a
   problem come first, worst first, so they line up at the start of every row. */
const BOX_RANK = {red: 0, orange: 1, blocked: 2, idle: 3};
function boxesOf(units) {
    const by = {};
    for (const u of units) {
        const b = by[u.type] || (by[u.type] = {type: u.type, n: 0, unpowered: 0, attn: 0, blocked: 0, idle: 0});
        b.n++;
        const st = unitState(u);
        if (st in b) b[st]++;
    }
    return Object.values(by).map((b) => {
        const parts = BOX_PARTS.filter(([k]) => b[k]);
        return {
            ...b,
            sev: parts[0]?.[2] || null,
            text: parts.map(([k, l]) => `${b[k]} ${k === 'attn' && b[k] === 1 ? 'needs attention' : l}`).join(', '),
        };
    }).sort((a, b) => (BOX_RANK[a.sev] ?? 4) - (BOX_RANK[b.sev] ?? 4) || b.n - a.n);
}

const names = (list) => list.slice(0, 3).join(', ') + (list.length > 3 ? ` +${list.length - 3}` : '');

function roleOfFactory(f, M, us) {
    if (!f.auto) return 'custom';
    const a = M.areaById[f.areas[0]];
    if (a?.role === 'power' || (!us.some((u) => u.k === 'm') && us.some((u) => u.k === 'g'))) return 'power';
    if (a?.role === 'extraction' || (!us.some((u) => u.k === 'm' || u.k === 'g') && us.some((u) => u.k === 'e'))) return 'extraction';
    return 'production';
}

function rowsOf(M, custom) {
    const genAreaOf = areaBoxLookup(M.areas);
    const units = unitsByArea(M, genAreaOf);
    const known = new Set(M.areas.map((a) => a.id));
    const auto = M.areas.filter((a) => units[a.id]?.length).map((a) => ({
        id: 'f-' + a.id,
        name: a.name,
        areas: [a.id],
        auto: true,
    }));
    const own = custom.map((f) => ({...f, areas: f.areas.filter((id) => known.has(id))})).filter((f) => f.areas.length);
    return [...own, ...auto].map((f) => {
        const us = f.areas.flatMap((id) => units[id] || []);
        const s = factoryStats(f, M, null, genAreaOf);
        const count = (k) => us.filter((u) => unitState(u) === k).length;
        const unp = count('unpowered');
        const backed = count('blocked');
        const idle = us.filter((u) => u.s === 'idle').length;
        const run = us.filter((u) => u.s === 'producing').length;
        const st = unp ? 'red' : s.st === 'orange' ? 'orange' : backed ? 'blocked' : run ? 'producing' : 'idle';
        const gens = us.some((u) => u.k === 'g');
        const outNames = s.out.length ? s.out.map((x) => x.name) : [...new Set(us.map((u) => u.makes).filter(Boolean))];
        const makes = outNames.length ? names(outNames) : gens ? 'Power' : null;
        const role = roleOfFactory(f, M, us);
        return {
            f,
            role,
            st,
            makes,
            outNames,
            tot: us.length,
            run,
            backed,
            idle,
            unp,
            pct: s.pct,
            mw: s.mw,
            genMw: s.genMw,
            genCap: s.genCap,
            hasMachines: s.ms.length + s.exs.length > 0,
            boxes: boxesOf(us),
            rule: st === 'red'
                ? RULES.noPower(unp)
                : st === 'orange'
                    ? s.rule
                    : st === 'blocked'
                        ? RULES.backedUp(backed)
                        : st === 'idle' && us.length
                            ? RULES.idle
                            : null,
        };
    }).sort((a, b) => ST_RANK[a.st] - ST_RANK[b.st] || b.tot - a.tot);
}

/* One factory row: state + identity, rule sentence (only when actionable) + machine chips, right-aligned metrics, Open details. */
function FactoryRow({r, catName, saved, onOpen, ctx}) {
    const probBoxes = r.boxes.filter((b) => b.sev);
    const calmBoxes = r.boxes.filter((b) => !b.sev);
    const keepCalm = Math.max(0, MAX_BOXES - probBoxes.length);
    const shownBoxes = [...probBoxes, ...calmBoxes.slice(0, keepCalm)];
    const hiddenTypes = calmBoxes.length - Math.min(calmBoxes.length, keepCalm);
    const ruleBorder = isRed(r.st) ? C.red : r.st === 'orange' ? C.orange : C.line;

    return (
        <li className={`ovrow${r.st === 'red' || r.st === 'orange' ? ` ovrow-${r.st}` : ''}`} onClick={onOpen} onContextMenu={ctx}>
            <Mark sev={r.st} title={ST_TEXT[r.st]}/>
            <div className="ovrow-name">
                <Flex align="center" gap={6} wrap>
                    <b>{r.f.name}</b>
                    <RefMark m={r.st === 'red' ? '†' : null} sev="red"/>
                    {!r.f.auto ? <Tag style={{marginInlineEnd: 0, fontSize: 11, lineHeight: '18px'}}>Group</Tag> : null}
                    {catName ? <span className="sub">· {catName}</span> : null}
                </Flex>
                {r.makes ? <div className="sub">{r.makes === 'Power' ? 'Power generation' : `Makes ${r.makes}`}</div> : null}
            </div>
            <div className="ovrow-main">
                {r.rule ? (
                    <div className="ovrule" style={{borderLeftColor: ruleBorder}}>{r.rule}</div>
                ) : null}
                <div className="ovboxes">
                    {shownBoxes.map((b) => (
                        <span key={b.type} className={`ovbox${b.sev ? ` ovbox-${b.sev}` : ''}`}>
                            {b.sev ? <Mark sev={b.sev} size={10}/> : null}
                            <span className="num">{b.n}×</span> {b.type}
                            {b.text ? <span className="ovbox-what num">· {b.text}</span> : null}
                        </span>
                    ))}
                    {hiddenTypes > 0 ? <span className="ovbox ovbox-more num">+{hiddenTypes} more</span> : null}
                </div>
            </div>
            <div className="ovrow-stats">
                <div className="ovrow-statline num">
                    <b>{r.run}</b> <span className="sub">/ {r.tot} active</span>
                </div>
                <StateBar producing={r.run} blocked={r.backed} idle={r.idle} unpowered={r.unp} total={r.tot} height={4}/>
                <div className="sub num">
                    {r.hasMachines ? `${r.pct}% prod.` : r.genCap ? `${r.pct}% load` : null}
                    {!saved && r.mw > 0 ? ` · ${fmt(r.mw)} MW` : !saved && r.genCap > 0 ? ` · ${fmt(r.genMw)} MW` : ''}
                </div>
            </div>
            <Button
                type="text"
                size="small"
                className="ovrow-open"
                icon={<EyeOutlined/>}
                aria-label={`Open details of ${r.f.name}`}
                onClick={(e) => {
                    e.stopPropagation();
                    onOpen();
                }}
            >
                Open details
            </Button>
        </li>
    );
}

const Legend = () => (
    <div className="ovlegend" aria-label="Key">
        <Flex gap="6px 16px" wrap align="center">
            {[
                ['red', 'No power †'],
                ['orange', 'Needs attention'],
                ['blocked', 'Backed up'],
                ['idle', 'Idle'],
                ['producing', 'Producing'],
            ].map(([s, l]) => <span key={s} className="ovlegend-item"><Mark sev={s} size={10}/>{l}</span>)}
        </Flex>
        <span className="ovlegend-col sub">Activity & power</span>
    </div>
);

/* Unified world strip: machines, power, transport and storage in one flat, equal-height instrument bar. */
function WorldStrip({M, rows, onlyProblems, setOnlyProblems, saved, go}) {
    const p = M.power;
    const s = M.summary;
    const open = (fn) => ({
        role: 'button',
        tabIndex: 0,
        onClick: fn,
        onKeyDown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fn();
            }
        },
    });
    const pct = (v) => `${Math.min(100, (v / (p?.cap || 1)) * 100)}%`;
    const trainState = (t) => (t.derailed ? 'dr' : t.saved ? 'pk' : t.speed > 0 ? 'mv' : t.docked ? 'pk' : 'st');
    const TR_TEXT = {mv: 'moving', pk: 'docked', st: 'stopped §', dr: 'derailed ‡'};
    const full = M.storage.filter((x) => x.full).length;
    const attnRows = rows.filter((r) => r.st === 'red' || r.st === 'orange');
    const hasRed = attnRows.some((r) => r.st === 'red');
    const derailedN = M.trains.filter((t) => t.derailed).length;
    const stoppedN = M.trains.filter((t) => !t.derailed && !t.saved && !t.speed && !t.docked).length;
    const shownStores = M.storage.slice(0, STORE_SQUARES_MAX);

    return (
        <Card size="small" className="ovstrip" styles={{body: {padding: 0}}}>
            <div className="ovstrip-grid">
                <div
                    className={`ovcell${onlyProblems ? ' ovcell-on' : ''}`}
                    {...open(() => setOnlyProblems(!onlyProblems))}
                    aria-label="Machines, filter factories to problems"
                    aria-pressed={onlyProblems}
                >
                    <Flex justify="space-between" align="center" gap={8} className="ktitle">
                        <span>Machines</span>
                        {attnRows.length ? (
                            <Flex align="center" gap={4} style={{color: hasRed ? C.red : C.orange}}>
                                <Mark sev={hasRed ? 'red' : 'orange'} size={10}/>
                                <span className="num">{attnRows.length} need attention</span>
                            </Flex>
                        ) : <span className="num">{rows.length} factories</span>}
                    </Flex>
                    <div className="ovfig num">
                        <b>{fmt(s.producing)}</b> <span className="sub">/ {fmt(s.machines)} producing</span>
                    </div>
                    <StateBar
                        producing={s.producing}
                        blocked={s.backed}
                        idle={s.idle}
                        unpowered={s.unpowered}
                        total={s.machines}
                        height={8}
                        label={`${s.producing} producing, ${s.backed} backed up, ${s.idle} idle, ${s.unpowered} without power`}
                    />
                    <Flex gap={10} wrap className="sub num">
                        {s.unpowered ? <span style={{color: C.red}}>{s.unpowered} no power †</span> : null}
                        {s.backed ? <span>{s.backed} backed up</span> : null}
                        {s.idle ? <span>{s.idle} idle</span> : null}
                        {!s.unpowered && !s.backed && !s.idle ? <span>All running</span> : null}
                    </Flex>
                </div>

                <div className="ovcell ovcell-power">
                    {saved && !p ? (
                        <>
                            <div className="ktitle">Power</div>
                            <Tooltip title="Needs the Ficsit Remote Monitoring mod">
                                <span className="sub" tabIndex={0}>— Live data only</span>
                            </Tooltip>
                        </>
                    ) : p ? (
                        <div className="ovhit" {...open(() => go('power'))} aria-label="Power, open the Power page">
                            <Flex justify="space-between" align="center" gap={8} className="ktitle">
                                <span>Power</span>
                                {p.fuse ? (
                                    <Flex align="center" gap={4} style={{color: C.red}}>
                                        <Mark sev="red" size={10}/>Fuse tripped †
                                    </Flex>
                                ) : (
                                    <span className="num">{fmt(Math.max(0, p.cap - p.used))} MW free</span>
                                )}
                            </Flex>
                            <div className="ovfig num">
                                <b>{fmt(p.used)}</b> <span className="sub">/ {fmt(p.cap)} MW</span>
                            </div>
                            <div
                                className="ovpw"
                                role="meter"
                                aria-label="Consumption"
                                aria-valuemin={0}
                                aria-valuemax={p.cap}
                                aria-valuenow={p.used}
                                aria-valuetext={`${fmt(p.used)} of ${fmt(p.cap)} MW`}
                            >
                                <i className="ovpw-use" style={{width: pct(p.used)}}/>
                                {p.peak ? <i className="ovpw-peak" style={{left: pct(p.peak)}}/> : null}
                            </div>
                            <Flex justify="space-between" gap={8} className="sub num">
                                <span>{p.cap > 0 ? `${Math.round((p.used / p.cap) * 100)}% used` : '0%'}</span>
                                {p.peak ? (
                                    <span style={{color: p.peak > p.cap ? C.orange : undefined}}>
                                        Max consumption {fmt(p.peak)} MW
                                    </span>
                                ) : null}
                            </Flex>
                        </div>
                    ) : (
                        <>
                            <div className="ktitle">Power</div>
                            <span className="sub">No power data yet.</span>
                        </>
                    )}
                </div>

                <div className="ovcell">
                    <div className="ovhit" {...open(() => go('trains'))} aria-label="Trains, open the Transport page">
                        <Flex justify="space-between" align="center" gap={8} className="ktitle">
                            <span>Transport</span>
                            {derailedN ? (
                                <span className="num" style={{color: C.red}}>{derailedN} derailed ‡</span>
                            ) : stoppedN ? (
                                <span className="num" style={{color: C.orange}}>{stoppedN} stopped §</span>
                            ) : (
                                <span className="num">{saved ? `${M.trains.length} trains` : 'On schedule'}</span>
                            )}
                        </Flex>
                        <div className="ovfig num">
                            <b>{saved ? M.trains.length : s.moving}</b>{' '}
                            <span className="sub">{saved ? 'saved trains' : `/ ${M.trains.length} moving`}</span>
                        </div>
                        {M.trains.length ? (
                            <div className="ovtrains">
                                {M.trains.map((t) => {
                                    const st = trainState(t);
                                    return (
                                        <Tooltip key={t.id} title={`${t.name}, ${TR_TEXT[st]}${t.to ? ` · ${t.to}` : ''}`}>
                                            <i className={`ovtr ovtr-${st}`}/>
                                        </Tooltip>
                                    );
                                })}
                            </div>
                        ) : <span className="sub">No trains yet.</span>}
                    </div>
                </div>

                <div className="ovcell">
                    <div className="ovhit" {...open(() => go('storage'))} aria-label="Storage, open the Storage page">
                        <Flex justify="space-between" align="center" gap={8} className="ktitle">
                            <span>Storage</span>
                            <span className="num">{M.storage.length} containers</span>
                        </Flex>
                        <div className="ovfig num">
                            <b>{full}</b> <span className="sub">/ {M.storage.length} full</span>
                        </div>
                        {M.storage.length ? (
                            <div className="ovstore">
                                {shownStores.map((st) => (
                                    <Tooltip key={st.id} title={`${st.contents?.[0] || 'Empty'} (${st.used}/${st.slots} slots)`}>
                                        <i className={st.full ? 'full' : st.used === 0 ? 'empty' : ''}/>
                                    </Tooltip>
                                ))}
                                {M.storage.length > STORE_SQUARES_MAX ? (
                                    <span className="sub num" style={{gridColumn: '1 / -1'}}>
                                        +{M.storage.length - STORE_SQUARES_MAX} more
                                    </span>
                                ) : null}
                            </div>
                        ) : <span className="sub">No storage yet.</span>}
                    </div>
                </div>
            </div>
        </Card>
    );
}

export default function Overview({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const cats = useCategories(M.world);
    const {message, modal} = AntApp.useApp();
    const [custom, setCustom] = useStore('sc-factories', []);
    const [open, setOpen] = useState(null);
    // #/overview?show=area:<id> (the Doctor's By factory list) opens that area's factory window.
    const [pending, setPending] = useState(() => {
        const v = new URLSearchParams(window.location.hash.split('?')[1] || '').get('show');
        return v?.startsWith('area:') ? v.slice(5) : null;
    });
    const [adding, setAdding] = useState(false);
    const [onlyProblems, setOnlyProblems] = useStore('sc-ov-problems', false);
    const [role, setRole] = useStore('sc-ov-role', 'all');
    const [q, setQ] = useState('');
    const saved = !!status?.save && !status.online; // shown from a save: no power figures
    const rows = useMemo(() => rowsOf(M, custom), [M, custom]);

    if (!live || !live.factories) {
        return (
            <Card size="small">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No world loaded."/>
            </Card>
        );
    }

    const shown = open || (pending ? rows.find((r) => r.f.auto && r.f.areas.includes(pending))?.f || null : null);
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
            title: 'Remove this factory?',
            content: 'Removes the grouping only',
            okText: 'Remove',
            onOk: () => removeFactory(f),
        });
    };

    const roleCounts = useMemo(() => {
        const c = {production: 0, power: 0, extraction: 0, custom: 0};
        for (const r of rows) c[r.role] = (c[r.role] || 0) + 1;
        return c;
    }, [rows]);
    const activeRoles = Object.entries(ROLE_LABEL).filter(([k]) => roleCounts[k] > 0);
    const effRole = role === 'all' || roleCounts[role] > 0 ? role : 'all';

    const ql = q.trim().toLowerCase();
    const list = rows.filter((r) => {
        if (onlyProblems && !PROBLEM_STATES.includes(r.st)) return false;
        if (effRole !== 'all' && r.role !== effRole) return false;
        if (ql) {
            const cat = r.f.auto ? cats.catOf(areaKey(r.f.areas[0]))?.name || '' : '';
            const hit = r.f.name.toLowerCase().includes(ql)
                || cat.toLowerCase().includes(ql)
                || r.outNames.some((n) => n.toLowerCase().includes(ql))
                || r.boxes.some((b) => b.type.toLowerCase().includes(ql));
            if (!hit) return false;
        }
        return true;
    });

    return (
        <div className="stack">
            <WorldStrip
                M={M}
                rows={rows}
                onlyProblems={onlyProblems}
                setOnlyProblems={setOnlyProblems}
                saved={saved}
                go={go}
            />
            <Card
                size="small"
                className="ovfactories"
                styles={{body: {padding: 0}}}
                title={(
                    <Flex align="center" gap={8}>
                        <span>Factories</span>
                        <span className="sub num">{list.length}{list.length !== rows.length ? ` of ${rows.length}` : ''}</span>
                    </Flex>
                )}
                extra={(
                    <Flex gap={12} wrap align="center">
                        {activeRoles.length > 1 ? (
                            <Segmented
                                size="small"
                                aria-label="Factory kind"
                                value={effRole}
                                onChange={setRole}
                                options={[
                                    {value: 'all', label: `All ${rows.length}`},
                                    ...activeRoles.map(([k, l]) => ({value: k, label: `${l} ${roleCounts[k]}`})),
                                ]}
                            />
                        ) : null}
                        <Input
                            size="small"
                            allowClear
                            prefix={<SearchOutlined style={{color: C.text3}}/>}
                            placeholder="Find factory or item"
                            aria-label="Find factory or item"
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            style={{width: 184}}
                        />
                        <Flex gap={8} align="center">
                            <Switch size="small" id="ov-problems" checked={onlyProblems} onChange={setOnlyProblems}/>
                            <label htmlFor="ov-problems">Problems only</label>
                        </Flex>
                        <Button size="small" icon={<PlusOutlined/>} onClick={() => setAdding(true)}>New factory</Button>
                    </Flex>
                )}
            >
                <Legend/>
                {list.length ? (
                    <ul className="ovrows" aria-label="Factories">
                        {list.map((r) => (
                            <FactoryRow
                                key={r.f.id}
                                r={r}
                                catName={r.f.auto ? cats.catOf(areaKey(r.f.areas[0]))?.name : null}
                                saved={saved}
                                onOpen={() => setOpen(r.f)}
                                ctx={withContext(ctxItems(r.f), (key) => ctxPick(r.f, key))}
                            />
                        ))}
                    </ul>
                ) : (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={!rows.length ? 'No machines yet.' : ql || effRole !== 'all' ? 'No factories match.' : 'No factory has a problem.'}
                    />
                )}
            </Card>
            {shown ? (
                <FactoryModal
                    f={shown}
                    M={M}
                    go={go}
                    saved={saved}
                    onClose={() => {
                        setOpen(null);
                        setPending(null);
                    }}
                    onDelete={() => removeFactory(shown)}
                />
            ) : null}
            <NewFactory
                open={adding}
                M={M}
                onClose={() => setAdding(false)}
                onAdd={(f) => {
                    setCustom([f, ...custom]);
                    setAdding(false);
                    message.success(`${f.name} added.`);
                }}
            />
        </div>
    );
}
