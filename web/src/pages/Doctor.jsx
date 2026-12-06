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
    Modal,
    Progress,
    Segmented,
    Skeleton,
    Table,
    Tag,
    Tooltip,
    Typography
} from 'antd';
import {AimOutlined, DownOutlined, ExpandOutlined, EyeOutlined, FilterOutlined, QuestionCircleOutlined, UpOutlined} from '@ant-design/icons';
import {C} from '../theme.js';
import {fromSave, gameState, useCompanion} from '../companion.jsx';
import {Mark, Split} from '../common.jsx';
import {useStore} from '../store.js';
import {withContext} from '../contextmenu.jsx';
import {DiagDetail, DiagTitle, TYPES} from '../doctor.jsx';
import {HOW_LABEL, hidKey, hiddenNow} from '../doctorstate.jsx';
import {famOfDiagnosis, foldRows} from '../problemfold.js';

function DiagTable({list, picked, onPick, onOpen, go, hid}) {
    // Repeats of one kind (all the belt limits) show their biggest few; the rest fold into one row that opens in place.
    const [open, setOpen] = useState(() => new Set());
    const toggle = (fam) => setOpen((o) => {
        const n = new Set(o);
        if (n.has(fam)) n.delete(fam); else n.add(fam);
        return n;
    });
    const rows = foldRows(list, famOfDiagnosis, open, picked);
    const ctx = (d) => withContext([
        {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
        {key: 'map', icon: <AimOutlined/>, label: 'Show on map'},
    ], (k) => (k === 'open' ? onOpen(d.key) : go('map', 'doc-' + d.key)));
    return (
        <Table size="small" pagination={false} rowKey="key" dataSource={rows} className="wrap2"
               rowClassName={(d) => (d.fold ? 'foldrow' : d.key === picked ? 'picked' : '')}
               onRow={(d) => (d.fold ? {onClick: () => toggle(d.fam), style: {cursor: 'pointer'}} : {
                   onClick: () => onPick(d.key), onDoubleClick: () => onOpen(d.key), onContextMenu: (e) => {
                       onPick(d.key);
                       ctx(d)(e);
                   },
                   tabIndex: 0, onKeyDown: (e) => {
                       if (e.key === 'Enter' || e.key === ' ') {
                           e.preventDefault();
                           onPick(d.key);
                       }
                   }, style: {cursor: 'pointer'},
               })}
               locale={{
                   emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No problems of this type."/>
               }}
               columns={[
                   {
                       title: 'Problem', key: 'd', render: (_, d) => (d.fold ? (
                           <Button type="link" size="small" className="foldbtn" aria-expanded={!!d.isOpen}
                                   icon={d.isOpen ? <UpOutlined style={{fontSize: 10}}/> : <DownOutlined style={{fontSize: 10}}/>}
                                   onClick={(e) => {
                                       e.stopPropagation();
                                       toggle(d.fam);
                                   }}>{d.isOpen ? 'Show fewer' : `${d.n} more ${d.label}`}</Button>
                       ) : (
                           <div style={{minWidth: 0}}>
                               <DiagTitle d={d} strong={d.key === picked}/>
                               <div className="sub" style={{
                                   paddingLeft: 22,
                                   marginTop: 2
                               }}>{d.type} · {d.areaName} · {d.where}{hid[hidKey(d.key)] ? ` · ${HOW_LABEL[hid[hidKey(d.key)].how]}` : ''}</div>
                           </div>
                       ))
                   },
                   {
                       title: (
                           <Tooltip title="What the factory loses because of this problem.">
                               <span tabIndex={0}>Loss <QuestionCircleOutlined/></span>
                           </Tooltip>
                       ),
                       key: 'l',
                       align: 'right',
                       render: (_, d) => (d.fold ? null : <span className="num" style={{whiteSpace: 'nowrap'}}>{d.loss}</span>)
                   },
               ]}/>
    );
}

function FactoryTable({areas, diagnoses, go}) {
    const rows = areas.filter((a) => a.role === 'production' || diagnoses.some((d) => d.area === a.id)).map((a) => {
        const ds = diagnoses.filter((d) => d.area === a.id);
        return {
            key: a.id,
            name: a.name,
            pct: a.productivityPct,
            n: a.machines + (a.generators || 0),
            ds: ds.length,
            top: ds[0]
        };
    }).sort((a, b) => b.ds - a.ds || (a.pct ?? 100) - (b.pct ?? 100));
    return (
        <Table size="small" pagination={false} rowKey="key" dataSource={rows}
               onRow={(r) => ({
                   tabIndex: 0,
                   onClick: () => go('overview', 'area:' + r.key),
                   onKeyDown: (e) => {
                       if (e.key === 'Enter' || e.key === ' ') {
                           e.preventDefault();
                           go('overview', 'area:' + r.key);
                       }
                   },
                   style: {cursor: 'pointer'},
               })}
               columns={[
                   {title: 'Factory', dataIndex: 'name'},
                   {
                       title: 'Productivity',
                       key: 'p',
                       render: (_, r) => (r.pct == null ? <span className="sub">None</span> : (
                           <Flex gap={8} align="center" style={{minWidth: 140}}>
                               <Progress percent={r.pct} showInfo={false} size="small"
                                         role="meter" aria-valuetext={`${r.pct}%`}
                                         strokeColor={r.pct < 100 ? C.orange : C.text3} railColor={C.border}
                                         style={{flex: 1, margin: 0}}/>
                               <span className="num">{r.pct}%</span>
                           </Flex>
                       ))
                   },
                   {
                       title: 'Diagnoses',
                       dataIndex: 'ds',
                       align: 'right',
                       render: (v) => <span className="num">{v || '–'}</span>
                   },
                   {
                       title: 'Top cause',
                       key: 'c',
                       responsive: ['md'],
                       render: (_, r) => (r.top ? <DiagTitle d={r.top}/> : <span className="sub">None</span>)
                   },
               ]}/>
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
    const [picked, setPicked] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('show'));
    const [showOpen, setShowOpen] = useState(false);
    const [open, setOpen] = useState(null);

    const every = doc?.diagnoses || [];
    const nHidden = every.filter((d) => hiddenNow(hid[hidKey(d.key)])).length;
    // Resolved, snoozed and dismissed diagnoses stay out of the list unless "Hidden" is ticked (or one is opened by link).
    const nBacked = every.filter((d) => d.sev === 'blocked').length;
    // Backed-up lines are often buffers and the Dashboard leaves them out, so they are off here too until ticked.
    const shown = showBacked ? every : every.filter((d) => d.sev !== 'blocked' || d.key === picked);
    const all = showHid ? shown : shown.filter((d) => !hiddenNow(hid[hidKey(d.key)]) || d.key === picked);
    const base = useMemo(() => (rootsOnly && !all.find((d) => d.key === picked && !d.root) ? all.filter((d) => d.root) : all), [all, rootsOnly, picked]);
    const count = (t) => base.filter((d) => t === 'All' || d.type === t).length;
    const list = base.filter((d) => type === 'All' || d.type === type);
    const cur = all.find((d) => d.key === picked) || list[0] || null;
    const pick = (k) => {
        const d = all.find((x) => x.key === k);
        if (d && type !== 'All' && d.type !== type) setType('All');
        setPicked(k);
    };
    const opened = every.find((d) => d.key === open);

    if (state === 'loading') return <Card size="small"><Skeleton active/></Card>;
    if (fromSave(c.status) && !doc) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                                   description="Live data only. Doctor needs the Ficsit Remote Monitoring mod."/></Card>;
    if (state === 'menu') return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                                   description="No world loaded"/></Card>;
    if ((state === 'closed' && !c.status?.last) || !doc) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="Game not running"/></Card>;

    const banner = null; // paused already shows in the header
    // One Show menu holds every extra list, with how many rows each one is about.
    const opt = (key, on, set, label, n) => ({
        key, label: <Checkbox checked={on} style={{pointerEvents: 'none'}} tabIndex={-1}>{label} <span
            className="sub num">({n})</span></Checkbox>, onClick: () => set(!on),
    });
    const showItems = [
        opt('roots', rootsOnly, setRootsOnly, 'Root causes only', `${all.filter((d) => !d.root).length} ${rootsOnly ? 'hidden' : 'caused'}`),
        opt('backed', showBacked, setShowBacked, 'Backed up lines', nBacked),
        opt('filling', showFill, setShowFill, 'Filling up', doc.filling?.length || 0),
        opt('hidden', showHid, setShowHid, 'Hidden', nHidden),
    ];
    const extras = [showBacked && nBacked, showFill && doc.filling?.length, showHid && nHidden].filter(Boolean).length;
    const tools = (
        <Flex gap={12} wrap align="center">
            <Segmented size="small" aria-label="Doctor view" value={view} onChange={setView}
                       options={[{value: 'diagnoses', label: 'Diagnoses'}, {value: 'factories', label: 'By factory'}]}/>
            {view === 'diagnoses' ? (
                <>
                    <Segmented size="small" aria-label="Problem type" value={type} onChange={setType}
                               options={['All', ...TYPES].map((t) => ({
                                   value: t,
                                   label: t === 'Supply' ? <Tooltip title="Lines short because too little is made. Items running short are on the Dashboard."><span>{t} {count(t)}</span></Tooltip> : `${t} ${count(t)}`,
                               }))}/>
                    <Dropdown trigger={['click']} open={showOpen} menu={{items: showItems}}
                              onOpenChange={(o, info) => {
                                  if (info?.source !== 'menu') setShowOpen(o);
                              }}>
                        <Button icon={<FilterOutlined/>} aria-expanded={showOpen}>Show</Button>
                    </Dropdown>
                    {extras ? <Tag variant="outlined" style={{marginInlineEnd: 0}}>{extras} extra on</Tag> : null}
                </>
            ) : null}
        </Flex>
    );

    if (view === 'factories') {
        return (
            <div className="stack">{banner}{tools}
                <Card size="small" title="Factories" styles={{body: {padding: 0}}}><FactoryTable
                    areas={c.live?.areas || []} diagnoses={every} go={go}/></Card>
            </div>
        );
    }

    if (!all.length) {
        return (
            <div className="stack">{banner}{tools}
                <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                          description={doc.pending ? `Still watching ${doc.pending} possible ${doc.pending === 1 ? 'problem' : 'problems'}` : 'No problems'}/></Card>
                {doc.filling?.length ? <Typography.Text
                    type="secondary">{doc.filling.length} {doc.filling.length === 1 ? 'line is' : 'lines are'} still
                    filling up.</Typography.Text> : null}
            </div>
        );
    }

    const fillRows = showFill ? (doc.filling || []).map((f) => (
        <div key={f.key} style={{padding: '8px 12px', borderTop: `1px solid ${C.border}`}}>
            <Flex align="center" gap={8}><Mark sev="stale" title="Filling up"/><span>{f.title}</span></Flex>
            <div className="sub" style={{paddingLeft: 22, marginTop: 2}}>{f.areaName} · {f.text}</div>
        </div>
    )) : null;

    return (
        <div className="stack docfit">
            {banner}
            {tools}
            <Split id="doctor" cls="wide2" bp={1100} init={44} min={28}>
                <Card size="small" className="doclist" title={`Diagnoses ${list.length}`} styles={{body: {padding: 0}}}>
                    <DiagTable list={list} picked={cur?.key} onPick={pick} onOpen={setOpen} go={go} hid={hid}/>
                    {fillRows}
                </Card>
                {cur ? (
                    <Card size="small" className="docdetail" title={<DiagTitle d={cur} strong/>}
                          extra={<Button type="text" size="small" aria-label="Open details" icon={<ExpandOutlined/>}
                                         onClick={() => setOpen(cur.key)}/>}>
                        <DiagDetail key={cur.key} d={cur} onPick={pick} go={go}/>
                    </Card>
                ) : <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                              description="Pick a diagnosis."/></Card>}
            </Split>
            <Modal open={!!opened} centered width={760} footer={null} onCancel={() => setOpen(null)} destroyOnHidden
                   title={opened ? <DiagTitle d={opened} strong/> : null}>
                {opened ? <DiagDetail d={opened} onPick={setOpen} go={go}/> : null}
            </Modal>
        </div>
    );
}
