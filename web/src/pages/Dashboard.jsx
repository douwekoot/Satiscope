// Dashboard: the status band, your figures, then one flat list of problems, worst first, with the picked one beside it from
// 1100 px. The detail's map takes the height that is left.
import {useEffect, useMemo, useState} from 'react';
import {
    App as AntApp,
    Button,
    Card,
    Checkbox,
    Empty,
    Flex,
    Grid,
    List,
    Divider,
    Dropdown,
    Popover,
    Progress,
    Skeleton,
    Space,
    Table,
    Tooltip,
    Typography,
} from 'antd';
import {
    AimOutlined,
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
import dayjs from 'dayjs';
import {withContext} from '../contextmenu.jsx';
import {minLabel, SNOOZE_DEFAULT, SNOOZE_OPTIONS, snoozeUntil} from '../doctorstate.jsx';
import {C} from '../theme.js';
import {gameState, useCompanion} from '../companion.jsx';
import {doctorGone} from '../doctorseen.js';
import {buildModel, doctorKeyFor, goneFrom, keyOf, plural, selection, whereOf} from '../model.jsx';
import {DetailLead, Mark, RefMark, Split, cropBox, fmt, seenAt} from '../common.jsx';
import {famOfIssue, foldRows} from '../problemfold.js';
import {Tabler} from '../tabler.jsx';
import MapCrop from '../map/MiniMap.jsx';
import {Figs, StatusBand, useWide} from '../parts.jsx';
import {useStore} from '../store.js';
import {undoHidden} from '../hidden.js';
import {forecastFig, useForecast} from '../forecast.jsx';
import {useWorkList} from '../workdata.js';
import {eta} from '../shared.js';

const {Text} = Typography;
const HOW = {fixed: 'Marked fixed', snoozed: 'Snoozed', hidden: 'Hidden for good'};

/* Right-click items for a problem: the same actions as the buttons (src/contextmenu.jsx). */
const problemItems = () => [
    {key: 'fixed', label: 'Mark fixed'},
    {
        key: 'snooze', icon: <ClockCircleOutlined/>, label: 'Snooze',
        children: SNOOZE_OPTIONS.map(([m, l]) => ({key: `sn:${m}`, label: `For ${l}`})),
    },
    {key: 'hidden', icon: <EyeInvisibleOutlined/>, label: 'Dismiss'},
];
/* Runs a problem item; returns false when the key is not one of them. */
const problemPick = (key, onAct) => {
    if (key === 'fixed' || key === 'hidden') onAct(key);
    else if (key.startsWith('sn:')) onAct('snoozed', snoozeUntil(+key.slice(3)));
    else return false;
    return true;
};

/* ---------- Favourites ---------- */
// Grouped as the picker lists them. Each has an icon for when the bar has no room for the names.
const FIG_GROUPS = [
    ['Power', [
        ['power', 'Consumption', 'bolt'], ['peak', 'Max consumption', 'arrow-bar-to-right'], ['free', 'Free capacity', 'gauge'],
        ['batteries', 'Batteries', 'battery-2'], ['forecast', 'Power forecast', 'chart-line'], ['generators', 'Generators running', 'engine'],
    ]],
    ['Factory', [
        ['machines', 'Machines producing', 'building-factory-2'], ['unpowered', 'Machines without power', 'plug-off'],
        ['idle', 'Machines idle', 'player-pause'], ['backed', 'Machines backed up', 'arrow-bar-down'], ['extractors', 'Extractors running', 'pick'],
    ]],
    ['Problems and items', [
        ['problems', 'Problems', 'alert-triangle'], ['areas', 'Areas with problems', 'map-2'], ['supply', 'Items short', 'package-off'],
        ['storage', 'Storage full', 'packages'],
    ]],
    ['Transport', [
        ['trains', 'Trains moving', 'train'], ['stopped', 'Trains stopped', 'player-stop'], ['derailed', 'Trains derailed', 'x'],
        ['vehicles', 'Vehicles moving', 'truck'],
    ]],
    ['Other', [
        ['sinkrate', 'Sink points per minute', 'coins'], ['coupons', 'Sink coupons', 'ticket'], ['coupon', 'Next coupon in', 'hourglass'],
        ['tasks', 'Open tasks', 'list-check'], ['players', 'Players online', 'users'],
    ]],
];
const FIGS = FIG_GROUPS.flatMap(([, f]) => f);
const FAV_DEFAULT = ['power', 'machines', 'supply', 'trains', 'storage'];
const FAV_MAX = 12;
const loadFavs = () => {
    try {
        const v = JSON.parse(localStorage.getItem('sc-favs'));
        if (Array.isArray(v) && v.length) return v;
    } catch { /* default */
    }
    return FAV_DEFAULT;
};

function Figures({M, sel, onSel, problems}) {
    const [favs, setFavsRaw] = useState(loadFavs);
    const setFavs = (v) => {
        setFavsRaw(v);
        try {
            localStorage.setItem('sc-favs', JSON.stringify(v));
        } catch { /* ignore */
        }
    };
    const fc = useForecast();
    const sink = useCompanion().live?.sink;
    const work = useWorkList(M);
    const s = M.summary;
    const p = M.power;
    const trip = M.issues.find((i) => i.key.startsWith('fuse-'));
    const nShort = M.short.length - M.attnShort.length;
    const noPower = {value: '—', sub: M.estimate ? 'Live data only' : null};
    const count = (list, state) => list.filter((x) => x.state === state).length;
    const share = (n, total) => ({value: n, of: ` / ${total}`});
    const battery = fc?.battery && fc.battery.state !== 'none' ? fc.battery : null;
    const BODY = {
        power: p
            ? {value: fmt(p.used), of: ` / ${fmt(p.cap)} MW`, sub: trip ? <span style={{color: C.red}}>Fuse tripped †</span> : null}
            : noPower,
        peak: p ? {value: fmt(p.peak), of: ' MW', sub: p.peak > p.cap ? <span style={{color: C.orange}}>above capacity</span> : null} : noPower,
        free: p ? {value: fmt(Math.max(0, p.cap - p.used)), of: ' MW'} : noPower,
        batteries: battery ? {value: fmt(battery.pct), of: '%', sub: battery.state} : {value: '—'},
        forecast: forecastFig(fc),
        generators: share(count(M.generators, 'producing'), M.generators.length),
        machines: share(s.producing, s.machines),
        unpowered: share(s.unpowered, s.machines),
        idle: share(s.idle, s.machines),
        backed: share(s.backed, s.machines),
        extractors: share(count(M.extractors, 'producing'), M.extractors.length),
        problems: {value: problems},
        areas: share(new Set(M.issues.filter((i) => i.area).map((i) => i.area)).size, M.areas.length),
        supply: {value: M.attnShort.length, sub: [nShort ? `${nShort} small` : '', M.estimate ? 'estimate' : ''].filter(Boolean).join(', ')},
        storage: share(s.storageFull, s.storage),
        trains: share(s.moving, s.trains),
        stopped: share(s.stuck, s.trains),
        derailed: share(M.trains.filter((t) => t.derailed).length, s.trains),
        vehicles: share(count(M.vehicles, 'moving'), M.vehicles.length),
        sinkrate: {value: sink?.perMin == null ? '—' : fmt(sink.perMin)},
        coupons: {value: sink ? fmt(sink.coupons) : '—'},
        coupon: {value: eta(sink?.etaMin)},
        // Your own tasks, not the suggested ones (those follow the rules and are never all done).
        tasks: {value: work.all.filter((t) => !t.rule && !work.done[t.key]).length},
        players: share(M.players.filter((x) => x.online).length, M.players.length),
    };
    const target = {
        power: trip ? trip.key : 'power',
        peak: 'power',
        free: 'power',
        batteries: 'page:power',
        forecast: 'page:power',
        generators: 'power',
        unpowered: 'machines',
        idle: 'machines',
        backed: 'machines',
        extractors: 'machines',
        problems: M.ORDER[0]?.key ?? 'machines',
        areas: M.ORDER[0]?.key ?? 'machines',
        stopped: 'trains',
        derailed: 'trains',
        vehicles: 'page:trains',
        sinkrate: 'page:sink',
        coupons: 'page:sink',
        coupon: 'page:sink',
        tasks: 'page:work',
        players: 'map:players'
    };
    const shown = favs.filter((id) => BODY[id]);
    // Several figures can open the same thing; only the first of them is underlined.
    const lit = shown.find((id) => (target[id] || id) === sel);
    const picker = (
        <Flex vertical gap={8} className="favpick">
            <Checkbox.Group value={favs} onChange={(v) => setFavs(FIGS.map(([k]) => k).filter((k) => v.includes(k)))}>
                <div className="favcols">{FIG_GROUPS.map(([title, figs]) => <Flex vertical gap={6} key={title}>
                    <Text type="secondary" style={{fontSize: 12}}>{title}</Text>
                    {figs.map(([k, l]) => <Checkbox key={k} value={k} disabled={!favs.includes(k) && shown.length >= FAV_MAX}>{l}</Checkbox>)}
                </Flex>)}</div>
            </Checkbox.Group>
            <Divider style={{margin: '4px 0'}}/>
            <Flex justify="space-between"><Button size="small" type="text"
                                                  onClick={() => setFavs(FAV_DEFAULT)}>Reset</Button><Text
                type="secondary" style={{fontSize: 12}}>{shown.length} of {FAV_MAX}</Text></Flex>
        </Flex>
    );
    return (
        <Figs fit items={shown.map((id) => {
            const to = target[id] || id;
            const [, label, icon] = FIGS.find(([k]) => k === id);
            return {
                k: id, label, icon: <Tabler name={icon} size={16}/>, ...BODY[id], on: lit === id, onClick: () => onSel(to),
                menu: [[
                    {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
                    {key: 'remove', icon: <EyeInvisibleOutlined/>, label: 'Remove from favourites'},
                ], (k) => {
                    if (k === 'open') onSel(to); else setFavs(favs.filter((f) => f !== id));
                }],
            };
        })} extra={(
            <Popover trigger="click" placement="bottomRight" title="Figures in this bar" content={picker}>
                <Button size="small" type="text" icon={<EditOutlined/>} aria-label="Edit figures"/>
            </Popover>
        )}/>
    );
}

/* What the band says: no power, derailed and stopped trains first; the colour follows (orange, teal, grey). */
function Band({M, list}) {
    const S = M.summary;
    const lit = Math.round((S.producing / Math.max(1, S.machines)) * 4);
    const c = useCompanion();
    const gs = gameState(c);
    const world = c.status?.world;
    const seen = M.lastTime ? `Last seen ${seenAt(M.lastTime)}` : '';
    if (gs === 'away' && world.from === 'live') return <StatusBand kind="teal" lit={lit} title={world.friend ? 'Live from a friend' : 'Live from the server'} sub={`${S.producing} of ${S.machines} machines producing`}/>;
    if (gs === 'away' && (world.playing || c.status.game?.running)) return <StatusBand kind="grey" lit={0} title="Saved data" sub={seen}/>;
    // Playing without the mod: the newest autosave is already on screen.
    if (M.stale && gs === 'menu' && world?.source === 'save') return <StatusBand kind="grey" lit={0} title="Saved data" sub={seen}/>;
    if (M.stale && gs === 'menu') return <StatusBand kind="teal" lit={0} title="Waiting for a save" sub={seen}/>;
    if (M.stale) return <StatusBand kind="grey" lit={0} title="Game closed" sub={seen}/>;
    const stopped = list.filter((i) => STOPPED.includes(i.sev));
    const n = list.length;
    if (!stopped.length) {
        return <StatusBand kind={gs === 'paused' ? 'grey' : 'teal'} lit={lit} title={gs === 'paused' ? 'Paused' : 'Running'}
                           sub={n ? `${plural(n, 'problem', 'problems')}, nothing stopped` : `${S.producing} of ${S.machines} machines producing`}/>;
    }
    const off = [...M.machines, ...M.extractors].filter((m) => m.state === 'unpowered').length;
    const derailed = M.trains.filter((t) => t.derailed).length;
    const halted = S.stuck;
    const has = (sev) => stopped.some((i) => i.sev === sev);
    const parts = [
        ...stopped.filter((i) => i.key.startsWith('fuse-')).slice(0, 1).map(() => 'Fuse tripped'),
        off && has('red') ? `${plural(off, 'machine', 'machines')} without power` : null,
        derailed && has('derailed') ? `${plural(derailed, 'train', 'trains')} derailed` : null,
        halted && has('hatch') ? `${plural(halted, 'train', 'trains')} stopped` : null,
    ].filter(Boolean);
    const rest = n - stopped.length;
    return <StatusBand kind="orange" lit={lit} title={parts[0] ?? stopped[0].title}
                       sub={[...parts.slice(1), rest ? `${rest} more ${rest === 1 ? 'problem' : 'problems'}` : null].filter(Boolean).join(', ')}/>;
}

/* ---------- Problem pager, actions, list ---------- */
function HiddenProblems({hidden, onRestore}) {
    if (!hidden.length) return null;
    const hiddenBy = Object.keys(HOW).map((how) => ({
        how,
        rows: hidden.filter((x) => x.how === how)
    })).filter((x) => x.rows.length);
    return (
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
                                                      style={{fontSize: 12}}>{x.how === 'snoozed' ? `until ${x.until}` : whereOf(x)}</Text></span>
                            </List.Item>
                        )}/>
                    </div>
                ))}
            </Flex>
        )}>
            <Button size="small" type="text" icon={<EyeInvisibleOutlined/>}>{hidden.length} hidden</Button>
        </Popover>
    );
}

/* The same actions as a Doctor diagnosis: Mark fixed, Snooze (the time set in Settings, other times in the arrow) and
   Dismiss. Mark fixed hides a problem until its rule fires again, Snooze until a time, Dismiss until you show it again. */
function ProblemActions({onAct, count}) {
    const [done, setDone] = useState(false);
    const [snoozeMin] = useStore('sc-doc-snooze', SNOOZE_DEFAULT);
    const fixed = () => {
        setDone(true);
        setTimeout(() => {
            setDone(false);
            onAct('fixed');
        }, 200);
    };
    const snooze = (mins) => onAct('snoozed', snoozeUntil(mins));
    const n = count ? ` ${count}` : '';
    return (
        <Space size={4} wrap>
            <Tooltip title="Hides it for now. It comes back if the game reports it again.">
                <Button size="small" onClick={fixed} className={done ? 'checking' : ''}
                        icon={done ? <CheckCircleFilled className="checkpop"/> :
                            <CheckOutlined/>}>{count ? `Mark ${count} fixed` : 'Mark fixed'}</Button>
            </Tooltip>
            <Space.Compact>
                <Button size="small" icon={<ClockCircleOutlined/>} onClick={() => snooze(snoozeMin)}>
                    Snooze{n || ` ${minLabel(snoozeMin)}`}
                </Button>
                <Dropdown trigger={['click']} autoFocus menu={{
                    items: SNOOZE_OPTIONS.map(([m, l]) => ({key: m, label: `For ${l}`})),
                    onClick: ({key}) => snooze(+key),
                }}>
                    <Button size="small" icon={<DownOutlined style={{fontSize: 10}}/>} aria-label="Snooze for another time"/>
                </Dropdown>
            </Space.Compact>
            <Tooltip title="Hides it until you show it again.">
                <Button size="small" icon={<EyeInvisibleOutlined/>} onClick={() => onAct('hidden')}>Dismiss{n}</Button>
            </Tooltip>
        </Space>
    );
}

const STOPPED = ['red', 'derailed', 'hatch'];
/* Trains plus the factory doctor's belt, pipe and backed up problems: Transport. */
const TYPE = {Power: 'Power', Trains: 'Transport', Supply: 'Supply', Plugins: 'Plugin'};
const lossOf = (r) => String(r.item ? `−${fmt(r.item.used - r.item.made, 1)} /min` : r.value ?? '').replace(' /min', '\u00a0/min');

function ProblemList({list, curKey, onPick, onAct, hidden, onRestore, since}) {
    const wide = useWide();
    const [picked, setPicked] = useState([]);
    const [selecting, setSelecting] = useState(false);
    // Families of repeats (belt limits, items short) show their biggest few; the rest fold into one row that opens in place.
    const [open, setOpen] = useState(() => new Set());
    const toggle = (fam) => setOpen((o) => {
        const n = new Set(o);
        if (n.has(fam)) n.delete(fam); else n.add(fam);
        return n;
    });
    const shown = foldRows(list, famOfIssue, open, curKey);
    const rows = shown.filter((r) => !r.fold);
    const keys = picked.filter((k) => rows.some((r) => r.key === k));
    const stop = () => {
        setSelecting(false);
        setPicked([]);
    };
    const idx = rows.findIndex((r) => r.key === curKey);
    /* Up and down step through this list only, while it has focus. */
    const onKey = (e) => {
        if (e.target.closest('input, textarea, button, [role="combobox"]') || !rows.length) return;
        const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        onPick(rows[Math.max(0, Math.min(rows.length - 1, idx + d))].key);
    };
    const cols = wide ? 4 : 2;
    return (
        <Card size="small" className="pglist"
              title={selecting ? <span className="num">{keys.length} of {rows.length} selected</span>
                  : <>Problems <span className="sub num">{list.length}{since ? ` as of ${since}` : ''}</span></>}
              extra={selecting
                  ? <Space size={4} wrap>{keys.length ? <ProblemActions count={keys.length} onAct={(how, until) => {
                      onAct(how, until, keys);
                      stop();
                  }}/> : null}<Button size="small" onClick={stop}>Cancel</Button></Space>
                  : <Space size={4} wrap><HiddenProblems hidden={hidden} onRestore={onRestore}/>
                      {rows.length > 1 ? <Button size="small" type="text" icon={<CheckSquareOutlined/>}
                                                 onClick={() => setSelecting(true)}>Select</Button> : null}</Space>}>
            <div className="plist" tabIndex={0} onKeyDown={onKey} aria-label="Problems. Up and down arrows move between them.">
                <Table size="small" pagination={false} rowKey="key" dataSource={shown} tableLayout="fixed"
                       locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No problems"/>}}
                       rowSelection={selecting ? {
                           getCheckboxProps: (r) => ({disabled: !!r.fold, style: r.fold ? {visibility: 'hidden'} : undefined}),
                           selectedRowKeys: keys,
                           onChange: (ks) => setPicked(ks)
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
                               title: 'Problem', key: 't', width: wide ? '27%' : undefined,
                               onCell: (r) => ({colSpan: r.fold ? cols : 1}),
                               render: (_, r) => (r.fold ? (
                                   <Button type="link" size="small" className="foldbtn" aria-expanded={!!r.isOpen}
                                           icon={r.isOpen ? <UpOutlined style={{fontSize: 10}}/> : <DownOutlined style={{fontSize: 10}}/>}
                                           onClick={(e) => {
                                               e.stopPropagation();
                                               toggle(r.fam);
                                           }}>
                                       {r.isOpen ? 'Show fewer' : `${r.n} more ${r.n === 1 && !r.fam.startsWith('plugin-') ? r.label.replace(/^items /, 'item ').replace(/s$/, '') : r.label}`}</Button>
                               ) : <span className="pname"><Mark sev={r.sev}/><span title={r.title}>{r.title}</span><RefMark m={r.mark} sev={r.sev}/>
                                   {r.plugin ? <span className="pfrom" title={`From the plugin ${r.plugin.name}`}><Tabler name="puzzle" size={13}/>{r.plugin.name}</span> : null}</span>)
                           },
                           ...(wide ? [{
                               title: 'Where', key: 'w', ellipsis: true, onCell: (r) => ({colSpan: r.fold ? 0 : 1}),
                               render: (_, r) => (r.fold ? null : <span className="sub" title={r.where}>{r.item ? 'Whole world' : r.where}</span>)
                           }, {
                               title: 'Type', key: 'g', width: 82, onCell: (r) => ({colSpan: r.fold ? 0 : 1}),
                               render: (_, r) => (r.fold ? null : <span className="sub">{TYPE[r.group]}</span>)
                           }] : []),
                           {
                               title: 'Loss', key: 'v', width: wide ? 156 : 170, align: 'right', ellipsis: true, onCell: (r) => ({colSpan: r.fold ? 0 : 1}),
                               render: (_, r) => (r.fold ? null : <span className="num" title={lossOf(r)}>{lossOf(r)}</span>)
                           },
                       ]}/>
            </div>
        </Card>
    );
}

/* ---------- Problem detail: the action first, the facts as a strip, the map beside them, machines as plain rows ---------- */
const MACHINES_MAX = 40;

function DetailPanel({M, s, go, curKey, onAct, narrow}) {
    const [mPick, setMPick] = useState(null);
    const pts = s.machines?.length ? s.machines.map((m) => m.xy) : s.train ? [s.train.xy] : null;
    const box = pts && !s.byType && !s.mapKey?.startsWith('fuse-') && !s.mapKey?.startsWith('battery-') ? cropBox(pts, s.train ? 60 : 24) : null;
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
    return (
        <Card size="small" className="detail pgdetail"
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
            <DetailLead s={{...s, items: null, where: s.items?.some((i) => i.label === 'Area') ? null : s.where}}/>
            {s.items?.length ? <dl className="inlinefacts">{s.items.map((i) => (
                <div key={i.key}><dt>{i.label}</dt><dd>{i.children}</dd></div>
            ))}</dl> : null}
            {s.machines?.length ? (
                <div className="pgmach">
                    <Table size="small" pagination={false} rowKey="id" dataSource={s.machines.slice(0, MACHINES_MAX)}
                           rowClassName={(m) => (m.id === mPick?.id ? 'picked' : '')}
                           footer={s.machines.length > MACHINES_MAX ? () => <span className="sub num">and {s.machines.length - MACHINES_MAX} more</span> : undefined}
                           onRow={(m) => ({
                               tabIndex: 0, style: {cursor: 'pointer'}, onClick: () => setMPick(mPick?.id === m.id ? null : m),
                               onKeyDown: (e) => {
                                   if (e.key === 'Enter' || e.key === ' ') {
                                       e.preventDefault();
                                       setMPick(mPick?.id === m.id ? null : m);
                                   }
                               },
                           })}
                           columns={[
                               {title: 'Machine', dataIndex: 'name'}, {title: 'Recipe', dataIndex: 'recipe', ellipsis: true},
                               {title: 'Factory', key: 'a', ellipsis: true, responsive: ['md'], render: (_, m) => (m.area ? M.areaName(m.area) : '')},
                               {title: <Tooltip title="The machine's overclock setting. 100% is the normal rate."><span tabIndex={0}>Clock</span></Tooltip>, dataIndex: 'speed', align: 'right', width: 72, render: (v) => <span className="num">{v}%</span>},
                           ]}/>
                </div>
            ) : null}
            {box ? <div className="pgmap"><MapCrop M={M} focus={s.machines || []} trains={s.train ? [s.train] : []} box={box} picked={mPick}/></div> : null}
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
                                   role="meter" aria-label="Producing" aria-valuetext={`${t.producing} of ${t.n}`}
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
       Dismiss stays until you show it again. */
    const [hid, setHid] = useStore('sc-hidden', {});
    const issueKeys = [...M.issues.map((i) => i.key), ...M.pluginsHeard].join('|');
    useEffect(() => {
        if (!live?.factories) return undefined;
        const prune = () => {
            const now = Date.now();
            let changed = false;
            const n = {...hid};
            for (const [k, v] of Object.entries(hid)) {
                if ((v.how === 'snoozed' && v.at && v.at <= now) || (v.how === 'fixed' && (k.startsWith('doc-') ? doctorGone(live.doctor, k.slice(4)) : goneFrom(k, M)))) {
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
        const at = list.findIndex((i) => i.key === k);
        const rest = list.filter((i) => !ks.includes(i.key));
        const n = {...hid};
        ks.forEach((x) => {
            n[x] = {how, until: until?.label, at: until?.at};
        });
        const undo = undoHidden(hid, n, setHid);
        setHid(n);
        until = until?.label;
        if (ks.includes(k) && rest.length) pick(rest[Math.min(Math.max(at, 0), rest.length - 1)].key);
        const what = ks.length > 1 ? `${ks.length} problems` : 'Problem';
        const text = how === 'fixed' ? `${what === 'Problem' ? 'It' : what} ${ks.length > 1 ? 'come' : 'comes'} back if ${ks.every((x) => x.startsWith('plugin:')) ? 'the plugin' : 'the game'} still reports ${ks.length > 1 ? 'them' : 'it'}.`
            : how === 'snoozed' ? `${what} snoozed until ${until}.` : `${what} dismissed.`;
        const mk = 'act-' + Date.now();
        /* In-app feedback is a message (max 3 stacked). Message has no action slot, so Undo is a link-style button in the content. */
        msg[how === 'fixed' ? 'success' : 'info']({
            key: mk, duration: 6,
            content: <span><b>{HOW[how]}.</b> {text} <Button size="small" type="link" onClick={() => {
                undo();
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
        <div className="pgfill edge">
            <Band M={M} list={list}/>
            <Figures M={M} problems={list.length} sel={cur.startsWith('short-') ? 'supply' : cur}
                     onSel={(id) => (id.startsWith('page:') ? go(id.slice(5)) : id === 'map:players' ? go('map') : pick(id))}/>
            {M.offline ?
                <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Game not running"/></Card> :
                <section id="detail-d" className="pgsplit" aria-label="Problems">
                    <Split id="probs" cls="pgtwo" bp={1100} init={53} min={25}>
                        <ProblemList list={list} curKey={keyOf(cur)} onPick={pick} onAct={act} hidden={hidden} onRestore={restore}
                                     since={M.stale ? seenAt(M.lastTime) : null}/>
                        <DetailPanel key={cur} M={M} s={s} go={go} curKey={keyOf(cur)} onAct={act} narrow={narrow}/>
                    </Split>
                </section>}
        </div>
    );
}
