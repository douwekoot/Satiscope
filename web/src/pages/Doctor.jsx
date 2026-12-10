// Doctor: the factory doctor's diagnoses (live.doctor, src/doctor.js). One row per diagnosis with what it costs; the
// picked one shows What to do, needed vs arrives, exact fixes, the chain back to the first cause and the machines.
// "By factory" lists every factory's productivity and opens its window on Overview. #/doctor?show=<key> picks one.
import {useMemo, useState} from 'react';
import {
    Button,
    Card,
    Checkbox,
    Dropdown,
    Empty,
    Flex,
    Input,
    Modal,
    Progress,
    Segmented,
    Skeleton,
    Statistic,
    Table,
    Tag,
    Tooltip,
    Typography,
} from 'antd';
import {
    AimOutlined,
    BuildOutlined,
    CheckOutlined,
    ClockCircleOutlined,
    DownOutlined,
    ExpandOutlined,
    EyeInvisibleOutlined,
    EyeOutlined,
    FilterOutlined,
    QuestionCircleOutlined,
    SearchOutlined,
    UndoOutlined,
    UpOutlined,
} from '@ant-design/icons';
import {C} from '../theme.js';
import {fromSave, gameState, useCompanion} from '../companion.jsx';
import {Mark, Split} from '../common.jsx';
import {plural} from '../model.jsx';
import {useStore} from '../store.js';
import {withContext} from '../contextmenu.jsx';
import {DiagDetail, DiagTitle, TYPES} from '../doctor.jsx';
import {
    HOW_LABEL,
    SNOOZE_OPTIONS,
    fixKey,
    hidKey,
    hiddenNow,
    useDoctorActions,
} from '../doctorstate.jsx';
import {famOfDiagnosis, foldRows} from '../problemfold.js';

function DiagTable({list, picked, onPick, onOpen, go, hid, done, userTasks, actions}) {
    // Repeats of one kind (all the belt limits) show their biggest few; the rest fold into one row that opens in place.
    const [open, setOpen] = useState(() => new Set());
    const toggle = (fam) => setOpen((o) => {
        const n = new Set(o);
        if (n.has(fam)) n.delete(fam); else n.add(fam);
        return n;
    });
    const rows = foldRows(list, famOfDiagnosis, open, picked);
    const realRows = rows.filter((r) => !r.fold);
    const curIdx = realRows.findIndex((r) => r.key === picked);

    const onKey = (e) => {
        if (e.target.closest('input, textarea, button, a') || !realRows.length) return;
        const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        const next = realRows[Math.max(0, Math.min(realRows.length - 1, (curIdx < 0 ? 0 : curIdx) + d))];
        if (next) onPick(next.key);
    };

    const ctx = (d) => {
        const isHid = hiddenNow(hid[hidKey(d.key)]);
        return withContext([
            {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
            ...(d.area ? [{key: 'factory', icon: <BuildOutlined/>, label: 'Open factory'}] : []),
            {key: 'map', icon: <AimOutlined/>, label: 'Show on map'},
            {type: 'divider'},
            ...(isHid
                ? [{key: 'restore', icon: <UndoOutlined/>, label: 'Restore'}]
                : [
                    {key: 'fixed', icon: <CheckOutlined/>, label: 'Mark fixed'},
                    {
                        key: 'snooze',
                        icon: <ClockCircleOutlined/>,
                        label: 'Snooze',
                        children: SNOOZE_OPTIONS.map(([m, l]) => ({key: `sn:${m}`, label: `For ${l}`})),
                    },
                    {key: 'dismiss', icon: <EyeInvisibleOutlined/>, label: 'Dismiss'},
                ]),
        ], (k) => {
            if (k === 'open') onOpen(d.key);
            else if (k === 'factory') go('overview', 'area:' + d.area);
            else if (k === 'map') go('map', 'doc-' + d.key);
            else if (k === 'restore') actions.restore(d);
            else if (k === 'fixed') actions.resolve(d);
            else if (k === 'dismiss') actions.dismiss(d);
            else if (k.startsWith('sn:')) actions.snooze(d, +k.slice(3));
        });
    };

    return (
        <div className="doclist-wrap" tabIndex={0} onKeyDown={onKey} aria-label="Diagnoses. Up and down arrows move between them.">
            <Table
                size="small"
                pagination={false}
                rowKey="key"
                dataSource={rows}
                className="wrap2"
                rowClassName={(d) => (d.fold ? 'foldrow' : d.key === picked ? 'picked' : '')}
                onRow={(d) => (d.fold ? {onClick: () => toggle(d.fam), style: {cursor: 'pointer'}} : {
                    onClick: () => onPick(d.key),
                    onDoubleClick: () => onOpen(d.key),
                    onContextMenu: (e) => {
                        onPick(d.key);
                        ctx(d)(e);
                    },
                    tabIndex: 0,
                    onKeyDown: (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onPick(d.key);
                        }
                    },
                    style: {cursor: 'pointer'},
                })}
                locale={{
                    emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No problems match."/>,
                }}
                columns={[
                    {
                        title: 'Problem',
                        key: 'd',
                        render: (_, d) => {
                            if (d.fold) {
                                return (
                                    <Button
                                        type="link"
                                        size="small"
                                        className="foldbtn"
                                        aria-expanded={!!d.isOpen}
                                        icon={d.isOpen ? <UpOutlined style={{fontSize: 10}}/> : <DownOutlined style={{fontSize: 10}}/>}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            toggle(d.fam);
                                        }}
                                    >
                                        {d.isOpen ? 'Show fewer' : `${d.n} more ${d.label}`}
                                    </Button>
                                );
                            }
                            const fixTotal = d.fixes?.length || 0;
                            const fixDone = fixTotal ? d.fixes.filter((__, i) => done[fixKey(d.key, i)]).length : 0;
                            const inWork = fixTotal ? d.fixes.some((__, i) => userTasks.some((t) => t.key === fixKey(d.key, i))) : false;
                            const h = hid[hidKey(d.key)];
                            const chainExtra = (d.chain?.length || 0) > 1;

                            return (
                                <div style={{minWidth: 0}}>
                                    <DiagTitle d={d} strong={d.key === picked}/>
                                    <div className="sub" style={{paddingLeft: 22, marginTop: 2}}>
                                        {d.type} · {d.areaName} · {d.where}
                                        {chainExtra ? ` · ${d.root ? `chain of ${d.chain.length}` : 'downstream'}` : ''}
                                        {fixDone ? ` · ${fixDone}/${fixTotal} fixed` : inWork ? ' · in Work' : ''}
                                        {h ? ` · ${HOW_LABEL[h.how]}` : ''}
                                    </div>
                                </div>
                            );
                        },
                    },
                    {
                        title: (
                            <Tooltip title="What the factory loses because of this problem.">
                                <span tabIndex={0}>Loss <QuestionCircleOutlined/></span>
                            </Tooltip>
                        ),
                        key: 'l',
                        align: 'right',
                        width: 128,
                        render: (_, d) => {
                            if (d.fold) return null;
                            const cov = d.need > 0 && d.got != null ? Math.min(100, Math.round((d.got / d.need) * 100)) : null;
                            return (
                                <div style={{whiteSpace: 'nowrap'}}>
                                    <div className="num">{d.loss}</div>
                                    {cov != null ? (
                                        <div className="sub num">{cov}% {d.coverLabel ? 'taken' : 'in'}</div>
                                    ) : null}
                                </div>
                            );
                        },
                    },
                ]}
            />
        </div>
    );
}

function FactoryTable({areas, unpoweredAreas, diagnoses, q, onInspect, go}) {
    const ql = q.trim().toLowerCase();
    const allRows = areas.filter((a) => a.role === 'production' || diagnoses.some((d) => d.area === a.id)).map((a) => {
        const ds = diagnoses.filter((d) => d.area === a.id);
        const active = ds.filter((d) => d.sev !== 'blocked');
        const top = active[0] || ds[0] || null;
        const hasUnp = unpoweredAreas.has(a.id);
        const st = hasUnp || active.some((d) => d.sev === 'red')
            ? 'red'
            : active.length
                ? 'orange'
                : ds.length
                    ? 'blocked'
                    : a.productivityPct == null
                        ? 'idle'
                        : 'producing';
        return {
            key: a.id,
            name: a.name,
            pct: a.productivityPct,
            n: a.machines + (a.generators || 0),
            ds: ds.length,
            roots: ds.filter((d) => d.root && d.sev !== 'blocked').length,
            top,
            st,
        };
    }).sort((a, b) => b.roots - a.roots || b.ds - a.ds || (a.pct ?? 100) - (b.pct ?? 100));

    const rows = ql
        ? allRows.filter((r) => r.name.toLowerCase().includes(ql) || r.top?.title.toLowerCase().includes(ql))
        : allRows;
    const withProbs = allRows.filter((r) => r.roots > 0 || (r.ds > 0 && r.st !== 'blocked')).length;
    const totalRoots = diagnoses.filter((d) => d.root && d.sev !== 'blocked').length;
    const pctRows = allRows.filter((r) => r.pct != null);
    const avgPct = pctRows.length ? Math.round(pctRows.reduce((s, r) => s + r.pct, 0) / pctRows.length) : 0;

    return (
        <div className="stack">
            <Card size="small" className="topgrid" styles={{body: {padding: 0, display: 'flex', flexWrap: 'wrap'}}}>
                <Card.Grid hoverable={false} style={{flex: '1 1 160px', width: 'auto', padding: '10px 16px'}}>
                    <Statistic title="Factories checked" value={allRows.length}/>
                </Card.Grid>
                <Card.Grid hoverable={false} style={{flex: '1 1 160px', width: 'auto', padding: '10px 16px'}}>
                    <Statistic
                        title={<Flex align="center" gap={6}><Mark sev={withProbs ? 'orange' : 'producing'} size={10}/>Need attention</Flex>}
                        value={withProbs}
                    />
                </Card.Grid>
                <Card.Grid hoverable={false} style={{flex: '1 1 160px', width: 'auto', padding: '10px 16px'}}>
                    <Statistic title="Root causes" value={totalRoots}/>
                </Card.Grid>
                <Card.Grid hoverable={false} style={{flex: '1 1 160px', width: 'auto', padding: '10px 16px'}}>
                    <Statistic title="Average productivity" value={avgPct} suffix="%"/>
                </Card.Grid>
            </Card>
            <Card size="small" title="Factories" extra={<span className="sub num">{rows.length} factories</span>} styles={{body: {padding: 0}}}>
                <Table
                    size="small"
                    pagination={false}
                    rowKey="key"
                    dataSource={rows}
                    onRow={(r) => ({
                        tabIndex: 0,
                        onClick: () => go('overview', 'area:' + r.key),
                        onKeyDown: (e) => {
                            if (e.target.closest('button')) return;
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                go('overview', 'area:' + r.key);
                            }
                        },
                        onContextMenu: withContext([
                            {key: 'factory', icon: <BuildOutlined/>, label: 'Open factory'},
                            ...(r.top ? [{key: 'doc', icon: <EyeOutlined/>, label: 'Inspect top cause'}] : []),
                            {key: 'map', icon: <AimOutlined/>, label: 'Show on map'},
                        ], (k) => {
                            if (k === 'doc' && r.top) onInspect(r.top.key);
                            else if (k === 'map') go('map', 'area:' + r.key);
                            else go('overview', 'area:' + r.key);
                        }),
                        style: {cursor: 'pointer'},
                    })}
                    columns={[
                        {
                            title: 'Factory',
                            dataIndex: 'name',
                            render: (v, r) => (
                                <Flex align="center" gap={8}>
                                    <Mark sev={r.st} size={10}/>
                                    <div>
                                        <div>{v}{r.st === 'red' ? <span className="ref" style={{color: C.red}}>†</span> : null}</div>
                                        <div className="sub num">{plural(r.n, 'machine', 'machines')}</div>
                                    </div>
                                </Flex>
                            ),
                        },
                        {
                            title: 'Productivity',
                            key: 'p',
                            render: (_, r) => (r.pct == null ? <span className="sub">{r.st === 'red' ? 'No power †' : 'None'}</span> : (
                                <Flex gap={8} align="center" style={{minWidth: 140}}>
                                    <Progress
                                        percent={r.pct}
                                        showInfo={false}
                                        size="small"
                                        role="meter"
                                        aria-valuetext={`${r.pct}%`}
                                        strokeColor={r.pct < 100 && (r.st === 'orange' || r.st === 'red') ? C.orange : C.text3}
                                        railColor={C.border}
                                        style={{flex: 1, margin: 0}}
                                    />
                                    <span className="num">{r.pct}%</span>
                                </Flex>
                            )),
                        },
                        {
                            title: 'Diagnoses',
                            dataIndex: 'ds',
                            align: 'right',
                            sorter: (a, b) => a.ds - b.ds,
                            render: (v) => <span className="num">{v || '–'}</span>,
                        },
                        {
                            title: 'Top cause',
                            key: 'c',
                            responsive: ['md'],
                            render: (_, r) => (r.top ? (
                                <Flex align="center" justify="space-between" gap={8}>
                                    <DiagTitle d={r.top}/>
                                    <Button
                                        type="text"
                                        size="small"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onInspect(r.top.key);
                                        }}
                                    >
                                        Inspect
                                    </Button>
                                </Flex>
                            ) : <span className="sub">None</span>),
                        },
                    ]}
                />
            </Card>
        </div>
    );
}

export default function Doctor({go}) {
    const c = useCompanion();
    const state = gameState(c);
    const doc = c.live?.doctor;
    const [view, setView] = useStore('sc-doc-view', 'diagnoses');
    const [type, setType] = useStore('sc-doc-type', 'All');
    const [rootsOnly, setRootsOnly] = useStore('sc-doc-roots', true);
    const [showFill, setShowFill] = useStore('sc-doc-filling', false);
    const [showHid, setShowHid] = useStore('sc-doc-hidden', false);
    const [showBacked, setShowBacked] = useStore('sc-doc-backed', false);
    const [hid] = useStore('sc-hidden', {});
    const [done] = useStore('sc-work-done', {});
    const [userTasks] = useStore('sc-work-user', []);
    const actions = useDoctorActions();
    const [picked, setPicked] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('show'));
    const [showOpen, setShowOpen] = useState(false);
    const [open, setOpen] = useState(null);
    const [q, setQ] = useState('');

    const every = doc?.diagnoses || [];
    const nHidden = every.filter((d) => hiddenNow(hid[hidKey(d.key)])).length;
    const nBacked = every.filter((d) => d.sev === 'blocked').length;
    // Resolved, snoozed and dismissed diagnoses stay out of the list unless "Hidden" is ticked (or one is opened/picked).
    const shown = showBacked ? every : every.filter((d) => d.sev !== 'blocked' || d.key === picked);
    const all = showHid ? shown : shown.filter((d) => !hiddenNow(hid[hidKey(d.key)]) || d.key === picked);
    const base = useMemo(
        () => (rootsOnly && !all.find((d) => d.key === picked && !d.root) ? all.filter((d) => d.root) : all),
        [all, rootsOnly, picked],
    );
    const ql = q.trim().toLowerCase();
    const searched = useMemo(() => (ql
        ? base.filter((d) => d.title.toLowerCase().includes(ql)
            || (d.areaName || '').toLowerCase().includes(ql)
            || (d.where || '').toLowerCase().includes(ql)
            || (d.item || '').toLowerCase().includes(ql))
        : base), [base, ql]);

    const count = (t) => searched.filter((d) => t === 'All' || d.type === t).length;
    const list = searched.filter((d) => type === 'All' || d.type === type);
    const cur = all.find((d) => d.key === picked && (!ql || list.some((x) => x.key === d.key))) || list[0] || null;
    const pick = (k) => {
        const d = all.find((x) => x.key === k);
        if (d && type !== 'All' && d.type !== type) setType('All');
        if (q) setQ('');
        setPicked(k);
    };
    const opened = every.find((d) => d.key === open);

    if (state === 'loading') return <Card size="small"><Skeleton active/></Card>;
    if (fromSave(c.status) && !doc) {
        return (
            <Card size="small">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Live data only. Doctor needs the Ficsit Remote Monitoring mod."/>
            </Card>
        );
    }
    if (state === 'menu') return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No world loaded"/></Card>;
    if ((state === 'closed' && !c.status?.last) || !doc) {
        return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Game not running"/></Card>;
    }

    // One Show menu holds every extra list, with how many rows each one is about.
    const opt = (key, on, set, label, n) => ({
        key,
        label: (
            <Checkbox checked={on} style={{pointerEvents: 'none'}} tabIndex={-1}>
                {label} <span className="sub num">({n})</span>
            </Checkbox>
        ),
        onClick: () => set(!on),
    });
    const showItems = [
        opt('roots', rootsOnly, setRootsOnly, 'Root causes only', `${all.filter((d) => !d.root).length} ${rootsOnly ? 'hidden' : 'caused'}`),
        opt('backed', showBacked, setShowBacked, 'Backed up lines', nBacked),
        opt('filling', showFill, setShowFill, 'Filling up', doc.filling?.length || 0),
        opt('hidden', showHid, setShowHid, 'Hidden', nHidden),
    ];
    const extras = [showBacked && nBacked, showFill && doc.filling?.length, showHid && nHidden].filter(Boolean).length;

    const tools = (
        <Card size="small" className="docbar" styles={{body: {padding: '8px 12px'}}}>
            <Flex justify="space-between" align="center" gap={12} wrap>
                <Flex gap={10} wrap align="center">
                    <Segmented
                        size="small"
                        aria-label="Doctor view"
                        value={view}
                        onChange={setView}
                        options={[
                            {value: 'diagnoses', label: 'Diagnoses'},
                            {value: 'factories', label: 'By factory'},
                        ]}
                    />
                    {view === 'diagnoses' ? (
                        <Segmented
                            size="small"
                            aria-label="Problem type"
                            value={type}
                            onChange={setType}
                            options={['All', ...TYPES].map((t) => ({
                                value: t,
                                label: t === 'Supply' ? (
                                    <Tooltip title="Lines short because too little is made. Items running short are on the Dashboard.">
                                        <span>{t} {count(t)}</span>
                                    </Tooltip>
                                ) : `${t} ${count(t)}`,
                            }))}
                        />
                    ) : null}
                </Flex>
                <Flex gap={8} wrap align="center">
                    <Input
                        size="small"
                        allowClear
                        prefix={<SearchOutlined style={{color: C.text3}}/>}
                        placeholder={view === 'factories' ? 'Find factory' : 'Find item, area or line'}
                        aria-label={view === 'factories' ? 'Find factory' : 'Find diagnosis'}
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        style={{width: 196}}
                    />
                    {view === 'diagnoses' ? (
                        <>
                            <Dropdown
                                trigger={['click']}
                                open={showOpen}
                                menu={{items: showItems}}
                                onOpenChange={(o, info) => {
                                    if (info?.source !== 'menu') setShowOpen(o);
                                }}
                            >
                                <Button size="small" icon={<FilterOutlined/>} aria-expanded={showOpen}>Show</Button>
                            </Dropdown>
                            {extras ? <Tag variant="outlined" style={{marginInlineEnd: 0}}>{extras} extra on</Tag> : null}
                            {doc.pending ? <span className="sub num">Watching {doc.pending}</span> : null}
                        </>
                    ) : null}
                </Flex>
            </Flex>
        </Card>
    );

    if (view === 'factories') {
        const unpoweredIds = new Set(
            [...(c.live?.factories || []), ...(c.live?.extractors || [])]
                .filter((x) => x.state === 'unpowered')
                .map((x) => x.id),
        );
        const unpoweredAreas = new Set(
            (c.live?.areas || [])
                .filter((a) => [...(a.floors || []).flatMap((f) => f.ids || []), ...(a.extractorIds || [])].some((id) => unpoweredIds.has(id)))
                .map((a) => a.id),
        );
        return (
            <div className="stack">
                {tools}
                <FactoryTable
                    areas={c.live?.areas || []}
                    unpoweredAreas={unpoweredAreas}
                    diagnoses={every}
                    q={q}
                    onInspect={(key) => {
                        setView('diagnoses');
                        pick(key);
                    }}
                    go={go}
                />
            </div>
        );
    }

    if (!all.length) {
        return (
            <div className="stack">
                {tools}
                <Card size="small">
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={doc.pending
                            ? `Still watching ${doc.pending} possible ${doc.pending === 1 ? 'problem' : 'problems'}`
                            : 'No problems'}
                    />
                </Card>
                {doc.filling?.length ? (
                    <Typography.Text type="secondary">
                        {doc.filling.length} {doc.filling.length === 1 ? 'line is' : 'lines are'} still filling up.
                    </Typography.Text>
                ) : null}
            </div>
        );
    }

    const fillRows = showFill && doc.filling?.length ? (
        <div className="docfill">
            <div className="docfill-head sub num">Filling up · {doc.filling.length}</div>
            {doc.filling.map((f) => (
                <div key={f.key} className="docfill-row">
                    <Flex align="center" gap={8}>
                        <Mark sev="stale" title="Filling up"/>
                        <span>{f.title}</span>
                    </Flex>
                    <div className="sub" style={{paddingLeft: 22, marginTop: 2}}>{f.areaName} · {f.text}</div>
                </div>
            ))}
        </div>
    ) : null;

    return (
        <div className="stack docfit">
            {tools}
            <Split id="doctor" cls="wide2" bp={1100} init={43} min={28}>
                <Card
                    size="small"
                    className="doclist"
                    title={<Flex align="center" gap={8}><span>Diagnoses</span><span className="sub num">{list.length}</span></Flex>}
                    extra={list.length > 1 ? <span className="sub">↑ ↓ to move</span> : null}
                    styles={{body: {padding: 0}}}
                >
                    <DiagTable
                        list={list}
                        picked={cur?.key}
                        onPick={pick}
                        onOpen={setOpen}
                        go={go}
                        hid={hid}
                        done={done}
                        userTasks={userTasks}
                        actions={actions}
                    />
                    {fillRows}
                </Card>
                {cur ? (
                    <Card
                        size="small"
                        className="docdetail"
                        title={<DiagTitle d={cur} strong/>}
                        extra={(
                            <Tooltip title="Open in window">
                                <Button
                                    type="text"
                                    size="small"
                                    aria-label="Open details"
                                    icon={<ExpandOutlined/>}
                                    onClick={() => setOpen(cur.key)}
                                />
                            </Tooltip>
                        )}
                    >
                        <DiagDetail key={cur.key} d={cur} onPick={pick} go={go}/>
                    </Card>
                ) : (
                    <Card size="small">
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No diagnoses match."/>
                    </Card>
                )}
            </Split>
            <Modal
                open={!!opened}
                centered
                width={760}
                footer={null}
                onCancel={() => setOpen(null)}
                destroyOnHidden
                title={opened ? <DiagTitle d={opened} strong/> : null}
            >
                {opened ? <DiagDetail d={opened} onPick={setOpen} go={go}/> : null}
            </Modal>
        </div>
    );
}
