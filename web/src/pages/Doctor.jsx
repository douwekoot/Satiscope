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
    Segmented,
    Select,
    Skeleton,
    Table,
    Tabs,
    Tag,
    Tooltip,
    Typography,
} from 'antd';
import PageTabs from '../pagetabs.jsx';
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
import {DetailLead, Mark, RefMark, Split, isRed, seenAt} from '../common.jsx';
import {RULES, buildModel} from '../model.jsx';
import {useWide} from '../parts.jsx';
import {useStore} from '../store.js';
import {withContext} from '../contextmenu.jsx';
import {Chain, Coverage, DiagActions, DiagDetail, DiagMap, DiagTitle, Fixes, Machines, TYPES, sinceText} from '../doctor.jsx';
import {
    HOW_LABEL,
    SNOOZE_OPTIONS,
    fixKey,
    hidKey,
    hiddenNow,
    useDoctorActions,
} from '../doctorstate.jsx';
import {famOfDiagnosis, foldRows} from '../problemfold.js';
import Improvements from '../improve.jsx';

function DiagTable({list, picked, onPick, onOpen, go, hid, done, userTasks, actions}) {
    const wide = useWide();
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
                        ellipsis: true,
                        width: wide ? '32%' : undefined,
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
                            const note = [d.root ? '' : 'downstream', fixDone ? `${fixDone}/${fixTotal} fixed` : inWork ? 'in Work' : '', h ? HOW_LABEL[h.how] : ''].filter(Boolean).join(' · ');
                            return <span className="pname"><Mark sev={d.sev}/><span title={`${d.title}, ${d.areaName}, ${d.where}`}>{d.title}</span><RefMark m={d.mark} sev={d.sev}/>{note ? <span className="sub nowrap">{note}</span> : null}</span>;
                        },
                    },
                    ...(wide ? [{title: 'Factory', dataIndex: 'areaName', ellipsis: true, render: (v) => <span className="sub" title={v}>{v}</span>}] : []),
                    {
                        title: (
                            <Tooltip title="What the factory loses because of this problem.">
                                <span tabIndex={0}>Loss <QuestionCircleOutlined/></span>
                            </Tooltip>
                        ),
                        dataIndex: 'loss',
                        align: 'right',
                        ellipsis: true,
                        width: wide ? 190 : '34%', // a narrow window gives the problem's name the room
                        render: (v) => <span className={wide ? 'num nowrap' : 'num'} title={v}>{v}</span>,
                    },
                    {
                        title: 'Arrives',
                        key: 'c',
                        align: 'right',
                        width: 68,
                        render: (_, d) => (d.fold ? null : <span className="num sub">{d.need > 0 && d.got != null ? `${Math.min(100, Math.round((d.got / d.need) * 100))}%` : '–'}</span>),
                    },
                ]}
            />
        </div>
    );
}

const sevOf = (a) => (a.off || a.ds.some((d) => isRed(d.sev)) ? 'red' : a.ds.some((d) => d.sev !== 'blocked') ? 'orange' : a.ds.length ? 'blocked' : a.productivityPct == null ? 'idle' : 'producing');

/* The By factory list: the same columns for every factory, the ones that need attention first. */
function FactoryTable({rows, picked, onPick, go}) {
    const num = (v) => <span className="num">{v}</span>;
    return (
        <Table size="small" pagination={false} rowKey="id" dataSource={rows} rowClassName={(r) => (r.id === picked ? 'picked' : '')}
               locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No factories match."/>}}
               onRow={(r) => ({
                   tabIndex: 0, style: {cursor: 'pointer'}, onClick: () => onPick(r.id), onDoubleClick: () => go('overview', 'area:' + r.id),
                   onKeyDown: (e) => {
                       if (e.key === 'Enter' || e.key === ' ') {
                           e.preventDefault();
                           onPick(r.id);
                       }
                   },
                   onContextMenu: withContext([
                       {key: 'factory', icon: <BuildOutlined/>, label: 'Open factory'},
                       {key: 'map', icon: <AimOutlined/>, label: 'Show on map'},
                   ], (k) => go(k === 'map' ? 'map' : 'overview', 'area:' + r.id)),
               })}
               columns={[
                   {title: 'Factory', key: 'n', ellipsis: true, render: (_, r) => <span className="pname"><Mark sev={sevOf(r)}/><span title={r.name}>{r.name}</span><RefMark m={r.off ? '†' : null} sev="red"/></span>},
                   {title: 'Machines', key: 'm', width: 92, align: 'right', render: (_, r) => num(r.machines + (r.generators || 0))},
                   {title: 'Productivity', key: 'p', width: 110, align: 'right', render: (_, r) => num(r.off ? 'No power' : r.productivityPct == null ? 'None' : `${r.productivityPct}%`)},
                   {title: 'Problems', key: 'd', width: 92, align: 'right', render: (_, r) => num(r.ds.length + (r.off ? 1 : 0) || '–')},
               ]}/>
    );
}

/* One diagnosis beside the list: what to do, the figures, the fixes, then the cause and the machines next to the map. */
function Detail({d, pool, onPick, onOpen, go}) {
    const since = sinceText(d.since);
    const rootStep = d.chain?.find((x) => x.root && x.key && x.key !== d.key);
    const facts = [...(d.facts || []), ...(since ? [['Since', since]] : [])];
    return (
        <Card size="small" className="detail pgdetail docdetail" title={<DiagTitle d={d} strong/>}
              extra={(
                  <Flex gap={4} align="center">
                      <DiagActions d={d}/>
                      {d.area ? <Tooltip title="Open factory"><Button type="text" size="small" aria-label="Open factory" icon={<BuildOutlined/>} onClick={() => go('overview', 'area:' + d.area)}/></Tooltip> : null}
                      <Tooltip title="Open in window"><Button type="text" size="small" aria-label="Open details" icon={<ExpandOutlined/>} onClick={() => onOpen(d.key)}/></Tooltip>
                      <Button size="small" type="primary" icon={<AimOutlined/>} onClick={() => go('map', 'doc-' + d.key)}>Show on map</Button>
                  </Flex>
              )}>
            {pool.length > 1 ? <Select size="small" aria-label="Problem in this factory" value={d.key} onChange={onPick} style={{width: '100%'}}
                                       options={pool.map((x) => ({value: x.key, label: `${x.title}, ${x.where}`}))}/> : null}
            <Flex align="center" justify="space-between" gap={8} wrap className="dwhere">
                <span>{d.type}, {d.areaName}, {d.where}</span>
                {rootStep ? <Button type="link" size="small" style={{padding: 0, height: 'auto'}} onClick={() => onPick(rootStep.key)}>Jump to root cause: {rootStep.title}</Button> : null}
            </Flex>
            <DetailLead s={{sev: d.sev, rule: d.rule}}/>
            {facts.length ? <dl className="inlinefacts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl> : null}
            <Coverage d={d}/>
            <Fixes d={d}/>
            <div className="docbottom">
                <Tabs size="small" items={[
                    {key: 'chain', label: (d.chain?.length || 0) > 1 ? `Cause chain (${d.chain.length} steps)` : 'Cause', children: <Chain d={d} onPick={onPick}/>},
                    {key: 'machines', label: `Machines (${d.machines?.length || 0})`, children: <Machines d={d}/>},
                ]}/>
                <div className="pgmap"><DiagMap d={d}/></div>
            </div>
        </Card>
    );
}

export default function Doctor({go}) {
    const c = useCompanion();
    const state = gameState(c);
    const doc = c.live?.doctor;
    const M = useMemo(() => buildModel(c.live, c.status), [c.live, c.status]);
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
    const [fac, setFac] = useState(null);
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

    // Improvements come from the save, so they work without the game. Not on a friend's link.
    const views = (
        <PageTabs
            label="Doctor view"
            value={c.limited && view === 'improve' ? 'diagnoses' : view}
            onChange={setView}
            items={[
                {value: 'diagnoses', label: 'Problems'},
                {value: 'factories', label: 'By factory'},
                ...(c.limited ? [] : [{value: 'improve', label: 'Improvements'}]),
            ]}
        />
    );
    if (state === 'loading') return <Card size="small"><Skeleton active/></Card>;
    if (view === 'improve' && !c.limited) {
        return (
            <div className="pgfill">
                <div className="pgtools">{views}</div>
                <Improvements go={go}/>
            </div>
        );
    }
    const none = (text) => (
        <div className="pgfill">
            <div className="pgtools">{views}</div>
            <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text}/></Card>
        </div>
    );
    if (fromSave(c.status) && !doc) return none('Doctor works with live data from the Ficsit Remote Monitoring mod. Problems from your save are on the Dashboard.');
    if (state === 'menu') return none('No world loaded');
    if ((state === 'closed' && !c.status?.last) || !doc) return none('Game not running');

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

    const byFac = view === 'factories';
    const tools = (
        <div className="pgtools">
                <Flex gap={24} wrap align="center">
                    {views}
                    {view === 'diagnoses' ? (
                        <Segmented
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
                                <Button icon={<FilterOutlined/>} aria-expanded={showOpen}>Show</Button>
                            </Dropdown>
                            {extras ? <Tag variant="outlined" style={{marginInlineEnd: 0}}>{extras} extra on</Tag> : null}
                            {doc.pending ? <span className="sub num">Watching {doc.pending}</span> : null}
                            {doc.asOf ? <span className="sub num">As of {seenAt(doc.asOf)}</span> : null}
                        </>
                    ) : null}
                </Flex>
        </div>
    );

    let facs = [];
    if (byFac) {
        facs = (c.live?.areas || []).filter((a) => a.role === 'production' || every.some((d) => d.area === a.id)).map((a) => ({
            ...a, ds: shown.filter((d) => d.area === a.id && (showHid || !hiddenNow(hid[hidKey(d.key)]))), off: [...M.machines, ...M.extractors].filter((x) => x.area === a.id && x.state === 'unpowered').length,
        })).filter((a) => !ql || a.name.toLowerCase().includes(ql) || a.ds.some((d) => d.title.toLowerCase().includes(ql)))
            .sort((a, b) => !!b.off - !!a.off || b.ds.length - a.ds.length || (a.productivityPct ?? 100) - (b.productivityPct ?? 100));
    }
    const f = byFac ? facs.find((x) => x.id === fac) || facs[0] : null;
    const detail = byFac ? f?.ds.find((d) => d.key === picked) || f?.ds[0] || null : cur;
    // A cause in another factory leaves the By factory view, since that list has no row for it.
    const pickAny = (k) => {
        if (byFac && !f?.ds.some((d) => d.key === k)) setView('diagnoses');
        pick(k);
    };

    if (!byFac && !all.length) {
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
        <div className="pgfill">
            {tools}
            <div className="pgsplit">
                <Split id="doctor" cls="pgtwo" bp={1100} init={50} min={28}>
                    <Card size="small" className="pglist doclist">
                        {byFac ? <FactoryTable rows={facs} picked={f?.id} go={go} onPick={(id) => {
                            setFac(id);
                            setPicked(null);
                        }}/> : (
                            <DiagTable list={list} picked={cur?.key} onPick={pick} onOpen={setOpen} go={go} hid={hid} done={done} userTasks={userTasks} actions={actions}/>
                        )}
                        {byFac ? null : fillRows}
                    </Card>
                    {detail ? <Detail key={detail.key} d={detail} pool={byFac ? f.ds : []} onPick={pickAny} onOpen={setOpen} go={go}/> : (
                        <Card size="small" className="detail pgdetail" title={f?.name}
                              extra={f ? <Button size="small" type="primary" onClick={() => go('overview', 'area:' + f.id)}>Open factory</Button> : null}>
                            {f?.off ? <DetailLead s={{sev: 'red', rule: RULES.noPower(f.off)}}/>
                                : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={f ? 'No problems in this factory' : 'No problems match.'}/>}
                        </Card>
                    )}
                </Split>
            </div>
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
