// Dashboard: problems first (one list grouped Power / Trains / Supply, detail beside it from 1100 px), then a slim favourites row.
import {useEffect, useMemo, useState} from 'react';
import {Tag,
    App as AntApp,
    Button,
    Card,
    Checkbox,
    Divider,
    Empty,
    Flex,
    Grid,
    List,
    Popover,
    Progress,
    Skeleton,
    Space,
    Statistic,
    Table,
    TimePicker,
    Tooltip,
    Typography,
} from 'antd';
import {
    AimOutlined,
    ArrowRightOutlined,
    CheckCircleFilled,
    CheckOutlined,
    CheckSquareOutlined,
    ClockCircleOutlined,
    DownOutlined,
    UpOutlined,
    EditOutlined,
    EyeInvisibleOutlined,
    EyeOutlined,
    MedicineBoxOutlined,
} from '@ant-design/icons';
// Slim favourites: one line of small figures.
const FAV_STAT = {content: {fontSize: 16}, title: {fontSize: 12, marginBottom: 0}};
import dayjs from 'dayjs';
import {withContext} from '../contextmenu.jsx';
import {C} from '../theme.js';
import {gameState, useCompanion} from '../companion.jsx';
import {buildModel, doctorKeyFor, keyOf, selection, stateLabel} from '../model.jsx';
import {DetailLead, Mark, RefMark, Split, cropBox, fmt, seenAt} from '../common.jsx';
import {famOfIssue, foldRows} from '../problemfold.js';
import MapCrop from '../map/MiniMap.jsx';
import {useStore} from '../store.js';
import {ForecastFigure} from '../forecast.jsx';

const {Text} = Typography;
const HOW = {fixed: 'Marked fixed', snoozed: 'Snoozed', hidden: 'Hidden for good'};

/* Right-click items for a problem: the same actions as Mark fixed and Snooze (src/contextmenu.jsx). */
const SNOOZES = [['15 minutes', 15], ['1 hour', 60], ['4 hours', 240]];
const problemItems = () => [
    {key: 'fixed', label: 'Mark fixed'},
    {
        key: 'snooze', icon: <ClockCircleOutlined/>, label: 'Snooze', children: [
            ...SNOOZES.map(([l, mins]) => ({key: `sn:${mins}`, label: `For ${l}`})),
            {type: 'divider'},
            {key: 'hidden', icon: <EyeInvisibleOutlined/>, label: 'Hide for good'},
        ]
    },
];
/* Runs a problem item; returns false when the key is not one of them. */
const problemPick = (key, onAct) => {
    if (key === 'fixed' || key === 'hidden') onAct(key);
    else if (key.startsWith('sn:')) {
        const d = dayjs().add(+key.slice(3), 'minute');
        onAct('snoozed', {label: d.format('HH:mm'), at: d.valueOf()});
    } else return false;
    return true;
};

/* ---------- Favourites ---------- */
const FIGS = [
    ['power', 'Consumption'], ['machines', 'Machines producing'], ['supply', 'Items short'], ['trains', 'Trains moving'], ['storage', 'Storage full'],
    ['forecast', 'Power forecast'], ['generators', 'Generators running'], ['areas', 'Areas with problems'], ['players', 'Players online'],
];
const FAV_DEFAULT = ['power', 'machines', 'supply', 'trains', 'storage'];
const FAV_MAX = 6;
const loadFavs = () => {
    try {
        const v = JSON.parse(localStorage.getItem('sc-favs'));
        if (Array.isArray(v) && v.length) return v;
    } catch { /* default */
    }
    return FAV_DEFAULT;
};

function TopBar({M, sel, onSel}) {
    const [favs, setFavsRaw] = useState(loadFavs);
    const setFavs = (v) => {
        setFavsRaw(v);
        try {
            localStorage.setItem('sc-favs', JSON.stringify(v));
        } catch { /* ignore */
        }
    };
    const s = M.summary;
    const p = M.power;
    const gensOn = M.generators.filter((g) => g.state === 'producing').length;
    const probAreas = new Set(M.issues.filter((i) => i.area).map((i) => i.area)).size;
    const online = M.players.filter((x) => x.online).length;
    const nShort = M.short.length;
    const trip = M.issues.find((i) => i.key.startsWith('fuse-'));
    const BODY = {
        power: p ? (
            <Tooltip title={`Max consumption ${fmt(p.peak)} MW, now ${p.cap ? Math.round((p.used / p.cap) * 100) : 0}%`}>
                <span><Statistic styles={FAV_STAT} title={trip ?
                    <Flex align="center" gap={6}><Mark sev="red" size={10}/><span>Consumption<span
                    style={{color: C.red}}>, fuse tripped †</span></span></Flex> : 'Consumption'} value={p.used}
                                 suffix={`/ ${fmt(p.cap)} MW`}/></span>
            </Tooltip>
        ) : <Statistic styles={FAV_STAT} title="Consumption" value="—"
                       suffix={M.estimate ? <Tooltip title="Needs the Ficsit Remote Monitoring mod"><span className="sub" tabIndex={0}>Live data only</span></Tooltip> : undefined}/>,
        machines: <Statistic styles={FAV_STAT} title="Machines producing" value={s.producing}
                             suffix={`/ ${s.machines}`}/>,
        supply: <Statistic styles={FAV_STAT} title={M.estimate ? <Flex align="center" gap={6}>Items short<Tooltip
            title="Full rate at each machine's clock times its productivity"><Tag>Estimate</Tag></Tooltip></Flex> : 'Items short'} value={M.attnShort.length}
                           suffix={nShort > M.attnShort.length ? `+ ${nShort - M.attnShort.length} small` : undefined}/>,
        trains: <Statistic styles={FAV_STAT} title="Trains moving" value={s.moving} suffix={`/ ${s.trains}`}/>,
        storage: <Statistic styles={FAV_STAT} title="Storage full" value={s.storageFull} suffix={`/ ${s.storage}`}/>,
        forecast: <ForecastFigure/>,
        generators: <Statistic styles={FAV_STAT} title="Generators running" value={gensOn}
                               suffix={`/ ${M.generators.length}`}/>,
        areas: <Statistic styles={FAV_STAT} title="Areas with problems" value={probAreas}
                          suffix={`/ ${M.areas.length}`}/>,
        players: <Statistic styles={FAV_STAT} title={<span>Players online <ArrowRightOutlined aria-label="opens the map"
                                                                                              style={{
                                                                                                  fontSize: 10,
                                                                                                  marginLeft: 2
                                                                                              }}/></span>}
                            value={online} suffix={`/ ${M.players.length}`}/>,
    };
    const target = {
        power: trip ? trip.key : 'power',
        forecast: 'page:power',
        generators: 'power',
        areas: M.ORDER[0]?.key ?? 'machines',
        players: 'map:players'
    };
    const cell = (id) => {
        const to = target[id] || id;
        const on = sel === to;
        return (
            <Card.Grid key={id} hoverable className={on ? 'gridon' : ''} style={{
                flex: id === 'forecast' ? '1 1 200px' : '1 1 140px',
                width: 'auto',
                padding: '6px 12px',
                cursor: 'pointer'
            }}
                       onContextMenu={withContext([
                           {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
                           {key: 'remove', icon: <EyeInvisibleOutlined/>, label: 'Remove from favourites'},
                       ], (k) => {
                           if (k === 'open') onSel(to); else setFavs(favs.filter((f) => f !== id));
                       })}
                       onClick={() => onSel(to)} role="button" tabIndex={0} aria-pressed={on}
                       onKeyDown={(e) => {
                           if (e.key === 'Enter' || e.key === ' ') {
                               e.preventDefault();
                               onSel(to);
                           }
                       }}>
                {BODY[id]}
            </Card.Grid>
        );
    };
    const picker = (
        <Flex vertical gap={8} style={{width: 240}}>
            <Checkbox.Group value={favs} onChange={(v) => setFavs(FIGS.map(([k]) => k).filter((k) => v.includes(k)))}>
                <Flex vertical gap={6}>{FIGS.map(([k, l]) => <Checkbox key={k} value={k}
                                                                       disabled={!favs.includes(k) && favs.length >= FAV_MAX}>{l}</Checkbox>)}</Flex>
            </Checkbox.Group>
            <Divider style={{margin: '4px 0'}}/>
            <Flex justify="space-between"><Button size="small" type="text"
                                                  onClick={() => setFavs(FAV_DEFAULT)}>Reset</Button><Text
                type="secondary" style={{fontSize: 12}}>{favs.length} of {FAV_MAX}</Text></Flex>
        </Flex>
    );
    return (
        <Card size="small" className="topgrid" title={<span className="sub">Favourites</span>}
              extra={<Popover trigger="click" placement="bottomRight" title="Figures in this bar"
                              content={picker}><Button size="small" type="text"
                                                       icon={<EditOutlined/>}>Edit</Button></Popover>}
              styles={{body: {padding: 0, display: 'flex', flexWrap: 'wrap'}}}>
            {favs.length ? favs.map(cell) :
                <div style={{padding: 16}}><Text type="secondary">No favourites</Text></div>}
        </Card>
    );
}

/* ---------- Problem pager, actions, list ---------- */
function ProblemPager({sel, onSel, list, hidden, onRestore, since}) {
    const hiddenBy = Object.keys(HOW).map((how) => ({
        how,
        rows: hidden.filter((x) => x.how === how)
    })).filter((x) => x.rows.length);
    return (
        <Flex className="pager" align="center" gap={8} wrap>
            <Text type="secondary" style={{fontSize: 12}}>Problems <span className="num">{list.length}</span>{since ? ` as of ${since}` : ''}</Text>
            <span style={{flex: 1}}/>
            {hidden.length ? (
                <Popover trigger="click" placement="bottomRight" title="Hidden problems" content={(
                    <Flex vertical gap={12} style={{width: 340}}>
                        {hiddenBy.map(({how, rows}) => (
                            <div key={how}>
                                <Text type="secondary" style={{fontSize: 12}}>{HOW[how]} {rows.length}</Text>
                                <List size="small" dataSource={rows} renderItem={(x) => (
                                    <List.Item actions={[<Button key="r" size="small" onClick={() => onRestore(x.key)}>Show
                                        again</Button>]}
                                               onContextMenu={withContext([{
                                                   key: 'show',
                                                   icon: <EyeOutlined/>,
                                                   label: 'Show again'
                                               }], () => onRestore(x.key))}>
                                        <span>{x.title} <Text type="secondary"
                                                              style={{fontSize: 12}}>{x.how === 'snoozed' ? `until ${x.until}` : x.where}</Text></span>
                                    </List.Item>
                                )}/>
                            </div>
                        ))}
                    </Flex>
                )}>
                    <Button size="small" type="text" icon={<EyeInvisibleOutlined/>}>{hidden.length} hidden</Button>
                </Popover>
            ) : null}
        </Flex>
    );
}

/* Two actions per problem. Mark fixed hides it until its rule fires again; Snooze hides it until a time, or for good. */
function ProblemActions({onAct, count}) {
    const [done, setDone] = useState(false);
    const [at, setAt] = useState(null);
    const [open, setOpen] = useState(false);
    const fixed = () => {
        setDone(true);
        setTimeout(() => {
            setDone(false);
            onAct('fixed');
        }, 200);
    };
    // Snooze hides a problem until a moment: { label: 'HH:mm', at: epoch ms }. A time of day already past means tomorrow.
    const snooze = (until) => {
        setOpen(false);
        onAct('snoozed', until);
    };
    const untilTime = (t) => {
        let d = dayjs().hour(t.hour()).minute(t.minute()).second(0).millisecond(0);
        if (!d.isAfter(dayjs())) d = d.add(1, 'day');
        return {label: d.format('HH:mm'), at: d.valueOf()};
    };
    const menu = (
        <Flex vertical gap={8} style={{width: 240}}>
            {[['15 minutes', 15], ['1 hour', 60], ['4 hours', 240]].map(([l, mins]) => {
                const d = dayjs().add(mins, 'minute');
                return <Button key={l} block
                               onClick={() => snooze({label: d.format('HH:mm'), at: d.valueOf()})}>For {l}</Button>;
            })}
            <Space.Compact block>
                <TimePicker format="HH:mm" minuteStep={5} value={at} onChange={setAt} style={{flex: 1}}
                            placeholder="Until a time" needConfirm={false}/>
                <Button disabled={!at} onClick={() => snooze(untilTime(at))}>Set</Button>
            </Space.Compact>
            <Divider style={{margin: '4px 0'}}/>
            <Button block type="text" icon={<EyeInvisibleOutlined/>} onClick={() => {
                setOpen(false);
                onAct('hidden');
            }}>Hide for good</Button>
        </Flex>
    );
    return (
        <Space size={4} wrap>
            <Tooltip title="Hides it for now. It comes back if the game reports it again.">
                <Button size="small" onClick={fixed} className={done ? 'checking' : ''}
                        icon={done ? <CheckCircleFilled className="checkpop"/> :
                            <CheckOutlined/>}>{count ? `Mark ${count} fixed` : 'Mark fixed'}</Button>
            </Tooltip>
            <Popover trigger="click" open={open} onOpenChange={setOpen} title="Snooze" content={menu}
                     placement="bottomRight">
                <Button size="small" icon={<ClockCircleOutlined/>}>{count ? `Snooze ${count}` : 'Snooze'} <DownOutlined
                    style={{fontSize: 10}}/></Button>
            </Popover>
        </Space>
    );
}

const GROUPS = [['Power', 'red'], ['Trains', 'hatch'], ['Supply', 'orange']];
/* Trains plus the factory doctor's belt, pipe and backed up problems: the Transport group. */
const GROUP_LABEL = {Trains: 'Transport'};

function ProblemList({list, curKey, onPick, onAct}) {
    const [picked, setPicked] = useState([]);
    const [selecting, setSelecting] = useState(false);
    // Families of repeats (belt limits, items short) show their biggest few; the rest fold into one row that opens in place.
    const [open, setOpen] = useState(() => new Set());
    const toggle = (fam) => setOpen((o) => {
        const n = new Set(o);
        if (n.has(fam)) n.delete(fam); else n.add(fam);
        return n;
    });
    const shown = (g) => foldRows(list.filter((i) => i.group === g), famOfIssue, open, curKey);
    const rows = GROUPS.flatMap(([g]) => shown(g).filter((r) => !r.fold));
    const keys = picked.filter((k) => rows.some((r) => r.key === k));
    const stop = () => {
        setSelecting(false);
        setPicked([]);
    };
    const idx = rows.findIndex((r) => r.key === curKey);
    /* Up and down step through this list only, while it has focus. */
    const onKey = (e) => {
        if (e.target.closest('input, textarea, [role="combobox"]') || !rows.length) return;
        const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        onPick(rows[Math.max(0, Math.min(rows.length - 1, idx + d))].key);
    };
    return (
        <div className="plist" tabIndex={0} onKeyDown={onKey}
             aria-label="Problems. Up and down arrows move between them.">
            {selecting || rows.length > 1 ? (
                <Flex align="center" justify="space-between" gap={8} wrap className="plisthead">
                    <Text type="secondary"
                          style={{fontSize: 12}}>{selecting ? `${keys.length} of ${rows.length} selected` : '↑ ↓ to move'}</Text>
                    {selecting
                        ?
                        <Space size={4} wrap>{keys.length ? <ProblemActions count={keys.length} onAct={(how, until) => {
                            onAct(how, until, keys);
                            stop();
                        }}/> : null}<Button size="small" onClick={stop}>Cancel</Button></Space>
                        : <Button size="small" icon={<CheckSquareOutlined/>}
                                  onClick={() => setSelecting(true)}>Select</Button>}
                </Flex>
            ) : null}
            {GROUPS.map(([g, sev]) => {
                const all = list.filter((i) => i.group === g);
                const grows = shown(g);
                if (!all.length) return null;
                const gkeys = grows.filter((r) => !r.fold).map((r) => r.key);
                return (
                    <div key={g}>
                        <Flex align="center" gap={6} style={{padding: '8px 0 4px'}}>
                            <Mark sev={sev} size={10}/><Text type="secondary"
                                                             style={{fontSize: 12}}>{GROUP_LABEL[g] || g} <span
                            className="num">{all.length}</span></Text>
                        </Flex>
                        <Table size="small" pagination={false} rowKey="key" dataSource={grows} showHeader={false}
                               tableLayout="fixed" className="oneline wrap2"
                               rowSelection={selecting ? {
                                   getCheckboxProps: (r) => ({disabled: !!r.fold, style: r.fold ? {visibility: 'hidden'} : undefined}),
                                   selectedRowKeys: keys.filter((k) => gkeys.includes(k)),
                                   onChange: (ks) => setPicked([...picked.filter((k) => !gkeys.includes(k)), ...ks])
                               } : undefined}
                               onRow={(r) => ({
                                   onClick: (e) => {
                                       if (e.target.closest('.ant-table-selection-column')) return;
                                       if (r.fold) return toggle(r.fam);
                                       if (selecting) setPicked(keys.includes(r.key) ? keys.filter((k) => k !== r.key) : [...keys, r.key]); else onPick(r.key);
                                   },
                                   className: r.fold ? 'foldrow' : r.key === curKey ? 'picked' : '', style: {cursor: 'pointer'},
                                   // Right-click also selects the row, so the menu's Mark fixed and Snooze act on the row you see highlighted.
                                   onContextMenu: (e) => {
                                       if (r.fold) return;
                                       if (!selecting) onPick(r.key);
                                       withContext([{
                                               key: 'open',
                                               icon: <EyeOutlined/>,
                                               label: 'Open details'
                                           }, {type: 'divider'}, ...problemItems()],
                                           (k) => {
                                               if (k === 'open') onPick(r.key); else problemPick(k, (how, until) => onAct(how, until, [r.key]));
                                           })(e);
                                   },
                               })}
                               columns={[
                                   {
                                       title: 'Problem',
                                       dataIndex: 'title',
                                       width: '38%',
                                       onCell: (r) => ({colSpan: r.fold ? 3 : 1}),
                                       render: (t, r) => (r.fold ? (
                                           <Button type="link" size="small" className="foldbtn" aria-expanded={!!r.isOpen}
                                                   icon={r.isOpen ? <UpOutlined style={{fontSize: 10}}/> : <DownOutlined style={{fontSize: 10}}/>}
                                                   onClick={(e) => {
                                                       e.stopPropagation();
                                                       toggle(r.fam);
                                                   }}>
                                               {r.isOpen ? 'Show fewer' : `${r.n} more ${r.n === 1 ? r.label.replace(/^items /, 'item ').replace(/s$/, '') : r.label}`}</Button>
                                       ) : <Flex align="center" gap={6} style={{minWidth: 0}}><Mark
                                           sev={r.sev} size={10}/><span className="clamp2" title={t}
                                                                        style={{fontWeight: r.key === curKey ? 600 : 400}}>{t}</span></Flex>)
                                   },
                                   {
                                       title: 'Where',
                                       dataIndex: 'where',
                                       width: '32%',
                                       responsive: ['md'],
                                       onCell: (r) => ({colSpan: r.fold ? 0 : 1}),
                                       render: (w, r) => (r.item || r.fold ? null :
                                           <Text type="secondary" className="clamp2" title={w}>{w}</Text>)
                                   },
                                   {
                                       title: 'How bad', key: 'v', width: '30%', align: 'right',
                                       onCell: (r) => ({colSpan: r.fold ? 0 : 1}), render: (_, r) => {
                                           if (r.fold) return null;
                                           const v = r.item ? `−${fmt(r.item.used - r.item.made, 1)} /min` : r.value;
                                           // The number and its unit stay together; the item name wraps under them when the list is narrow.
                                           return <span className="num val2" title={v}>{String(v).replace(' /min', '\u00a0/min')}</span>;
                                       }
                                   },
                               ]}/>
                    </div>
                );
            })}
        </div>
    );
}

/* ---------- Problem detail: the action first, the facts as a strip, the map beside them, machines as plain rows ---------- */
// The crop box is 2.2 : 1; the detail has room for a taller picture (3 : 2).
const tallBox = ([x, y, w, h]) => {
    const nh = w / 1.5;
    return [x, y - (nh - h) / 2, w, nh];
};

function DetailPanel({M, s, go, curKey, onAct, narrow}) {
    const [mPick, setMPick] = useState(null);
    const pts = s.machines?.length ? s.machines.map((m) => m.xy) : s.train ? [s.train.xy] : null;
    const box = pts && !s.byType && !s.mapKey?.startsWith('fuse-') && !s.mapKey?.startsWith('battery-') ? tallBox(cropBox(pts, s.train ? 45 : 20)) : null;
    const isIssue = M.issues.some((i) => i.key === curKey);
    const fullStore = M.storage.filter((x) => x.full);
    const mapTo = s.train ? `train-${s.train.id}` : s.mapKey || (s.machines ? curKey : null);
    const actions = (
        <Space size={4} wrap>
            {onAct && isIssue ? <ProblemActions key={curKey} onAct={onAct}/> : null}
            {doctorKeyFor(curKey, M) ? <Button size="small" icon={<MedicineBoxOutlined/>}
                                               onClick={() => go('doctor', doctorKeyFor(curKey, M))}>Open in
                Doctor</Button> : null}
            {mapTo ? <Button size="small" type="primary" icon={<AimOutlined/>} onClick={() => go('map', mapTo)}
                             aria-label={`Show ${s.title.toLowerCase()} on the map`}>Show on map</Button> : null}
        </Space>
    );
    const mrow = (m) => (
        <List.Item key={m.id} className={`mrow${mPick && mPick.id === m.id ? ' picked' : ''}`}
                   role="button" tabIndex={0}
                   onClick={() => setMPick(mPick && mPick.id === m.id ? null : m)}
                   onKeyDown={(e) => {
                       if (e.key === 'Enter' || e.key === ' ') {
                           e.preventDefault();
                           setMPick(mPick && mPick.id === m.id ? null : m);
                       }
                   }}>
            <Flex align="center" gap={12} style={{width: '100%', minWidth: 0}}>
                <Mark sev={m.state === 'unpowered' ? 'red' : m.state} size={10}/>
                <b>{m.name}</b>
                <span className="sub" style={{
                    flex: 1,
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap'
                }}>{m.recipe}{narrow || !m.area ? '' : ` · ${M.areaName(m.area)}`}</span>
                <span>{stateLabel(m.state)}</span><Tooltip title="The machine's overclock setting. 100% is the normal rate."><span className="num sub" tabIndex={0}>Clock {m.speed}%</span></Tooltip>
            </Flex>
        </List.Item>
    );
    return (
        <Card size="small" className="detail"
              title={<Flex align="center" gap={8}>{s.sev ? <Mark sev={s.sev}/> : null}{s.title}<RefMark m={s.mark}
                                                                                                        sev={s.sev}/></Flex>}
              extra={narrow ? null : actions}
              onContextMenu={(onAct && isIssue) || mapTo ? withContext([
                  ...(mapTo ? [{key: 'map', icon: <AimOutlined/>, label: 'Show on map'}] : []),
                  ...(mapTo && onAct && isIssue ? [{type: 'divider'}] : []),
                  ...(onAct && isIssue ? problemItems() : []),
              ], (k) => {
                  if (k === 'map') go('map', mapTo); else problemPick(k, onAct);
              }) : undefined}>
            {/* On a phone the actions go under the title, so the title keeps its room. */}
            {narrow ? <div style={{marginBottom: 12}}>{actions}</div> : null}
            <div className="dbody">
                <DetailLead s={s}/>
                {box ? <div className="crop dcrop"><MapCrop M={M} focus={s.machines || []}
                                                            trains={s.train ? [s.train] : []} box={box} picked={mPick}/>
                </div> : null}
            </div>
            {s.byType ? (
                <Table style={{marginTop: 12}} size="small" pagination={false} rowKey="type" dataSource={M.byType}
                       columns={[
                           {title: 'Type', dataIndex: 'type'},
                           {
                               title: 'Count',
                               dataIndex: 'n',
                               align: 'right',
                               render: (v) => <span className="num">{v}</span>
                           },
                           {
                               title: 'Producing',
                               key: 'p',
                               width: narrow ? undefined : '34%',
                               render: (_, t) => <Flex align="center" gap={8}><Progress
                                   percent={(t.producing / t.n) * 100} strokeColor={C.text2} showInfo={false}
                                   role="meter" aria-valuetext={`${t.producing} of ${t.n}`}
                                   size="small" style={{flex: 1, margin: 0}}/><span className="num" style={{
                                   minWidth: 44,
                                   textAlign: 'right'
                               }}>{t.producing} / {t.n}</span></Flex>
                           },
                           {
                               title: 'Backed up',
                               dataIndex: 'blocked',
                               align: 'right',
                               responsive: ['md'],
                               render: (v) => (v ? <span className="num">{v}</span> : <Text type="secondary">–</Text>)
                           },
                           {
                               title: 'Idle',
                               dataIndex: 'idle',
                               align: 'right',
                               responsive: ['md'],
                               render: (v) => (v ? <span className="num">{v}</span> : <Text type="secondary">–</Text>)
                           },
                           {
                               title: 'No power',
                               dataIndex: 'unpowered',
                               align: 'right',
                               render: (v) => (v ?
                                   <Flex align="center" justify="flex-end" gap={4}><Mark sev="red" size={10}/><span
                                       className="num">{v}</span></Flex> : <Text type="secondary">–</Text>)
                           },
                       ]}/>
            ) : null}
            {s.machines ? <div className="dlist">
                <div className="ktitle">Machines <b className="num">{s.machines.length}</b></div>
                <List size="small" dataSource={s.machines.slice(0, 40)} renderItem={mrow}/>{s.machines.length > 40 ?
                <div className="sub">and {s.machines.length - 40} more</div> : null}</div> : null}
            {s.storage ? (
                <div className="dlist">
                    <div className="ktitle">Storage <b className="num">{fullStore.length}</b></div>
                    <List size="small" dataSource={fullStore.slice(0, 40)} renderItem={(st) => (
                        <List.Item key={st.id}><Flex align="center" gap={12} style={{width: '100%'}}><b
                            style={{flex: 1}}>{(st.contents || []).join(', ') || 'Empty'}</b><span
                            className="num sub">{st.slots} slots</span></Flex></List.Item>
                    )}/>
                </div>
            ) : null}
        </Card>
    );
}

/* ---------- Page ---------- */
export default function Dashboard({go}) {
    const {message: msg} = AntApp.useApp();
    const narrow = !Grid.useBreakpoint().md;
    const c = useCompanion();
    const {live, status} = c;
    const M = useMemo(() => buildModel(live, status), [live, status]);
    // Other pages can open a problem here: #/dashboard?show=<problem key> (Power's "Open in problems").
    const [sel, setSel] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('show'));
    /* Hidden problems are remembered: { [key]: { how: 'fixed' | 'snoozed' | 'hidden', until: 'HH:mm', at: epoch ms } }.
       A snooze ends at its time. Mark fixed ends when the game stops reporting the problem, so it shows again if it comes back.
       Hide for good stays until you show it again. */
    const [hid, setHid] = useStore('sc-hidden', {});
    const issueKeys = M.issues.map((i) => i.key).join('|');
    useEffect(() => {
        if (!live?.factories) return undefined;
        const prune = () => {
            const now = Date.now();
            const keys = new Set(M.issues.map((i) => i.key));
            let changed = false;
            const n = {...hid};
            for (const [k, v] of Object.entries(hid)) {
                if ((v.how === 'snoozed' && v.at && v.at <= now) || (v.how === 'fixed' && !keys.has(k) && !M.doctor.some((d) => 'doc-' + d.key === k))) {
                    delete n[k];
                    changed = true;
                }
            }
            if (changed) setHid(n);
        };
        prune();
        const id = setInterval(prune, 20000);
        return () => clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [issueKeys, JSON.stringify(hid), !!live?.factories]);


    if (gameState(c) === 'loading') return <Card size="small"><Skeleton active/></Card>;
    if (!live || !live.factories) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                                   description="No world loaded"/></Card>;

    const list = M.ORDER.filter((i) => !hid[i.key]);
    const hidden = M.ORDER.filter((i) => hid[i.key]).map((i) => ({...i, ...hid[i.key]}));
    // The selection falls back to the first problem, or to the power figure when nothing is wrong.
    const cur = sel && selection(sel, M) ? sel : (list[0]?.key ?? 'power');
    const pick = (k) => setSel(k);
    const act = (how, until, keys) => {
        const k = keyOf(cur);
        const ks = keys || [k];
        const before = hid;
        const at = list.findIndex((i) => i.key === k);
        const rest = list.filter((i) => !ks.includes(i.key));
        const n = {...hid};
        ks.forEach((x) => {
            n[x] = {how, until: until?.label, at: until?.at};
        });
        setHid(n);
        until = until?.label;
        if (ks.includes(k) && rest.length) pick(rest[Math.min(Math.max(at, 0), rest.length - 1)].key);
        const what = ks.length > 1 ? `${ks.length} problems` : 'Problem';
        const text = how === 'fixed' ? `${what === 'Problem' ? 'It' : what} ${ks.length > 1 ? 'come' : 'comes'} back if the game still reports ${ks.length > 1 ? 'them' : 'it'}.`
            : how === 'snoozed' ? `${what} snoozed until ${until}.` : `${what} hidden for good.`;
        const mk = 'act-' + Date.now();
        /* In-app feedback is a message (max 3 stacked). Message has no action slot, so Undo is a link-style button in the content. */
        msg[how === 'fixed' ? 'success' : 'info']({
            key: mk, duration: 6,
            content: <span><b>{HOW[how]}.</b> {text} <Button size="small" type="link" onClick={() => {
                setHid(before);
                pick(k);
                msg.destroy(mk);
            }}>Undo</Button></span>,
        });
    };
    const restore = (k) => {
        const n = {...hid};
        delete n[k];
        setHid(n);
        pick(k);
    };
    const s = selection(cur, M);

    return (
        <div className="stack">
            <TopBar M={M} sel={cur.startsWith('short-') ? 'supply' : cur}
                    onSel={(id) => (id === 'page:power' ? go('power') : id === 'map:players' ? go('map') : pick(id))}/>
            {M.offline ?
                <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Game not running"/></Card> :
                <section id="detail-d" className="attached" aria-label="Problems">
                    <ProblemPager sel={cur} onSel={pick} list={list} hidden={hidden} onRestore={restore}
                                  since={M.stale ? seenAt(M.lastTime) : null}/>
                    <Split id="probs" cls="probsplit" bp={1100} init={44} min={22}>
                        {list.length ? <ProblemList list={list} curKey={keyOf(cur)} onPick={pick} onAct={act}/> : null}
                        <DetailPanel key={cur} M={M} s={s} go={go} curKey={keyOf(cur)} onAct={act} narrow={narrow}/>
                    </Split>
                </section>}
        </div>
    );
}
