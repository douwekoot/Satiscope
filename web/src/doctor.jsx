// Factory doctor parts shared by the Doctor page, the Overview factory window and the Dashboard: the diagnosis title,
// its full detail (What to do, needed vs arrives, fixes, chain, machines) and a compact list for a factory window.
// The diagnoses come from the companion (live.doctor, src/doctor.js); this file only shows them.
import {useEffect, useMemo, useState} from 'react';
import {Button, Checkbox, Collapse, Dropdown, Flex, Grid, Progress, Space, Table, Tag, Timeline, Tooltip} from 'antd';
import {
    AimOutlined,
    CheckCircleFilled,
    CheckOutlined,
    ClockCircleOutlined,
    CloseOutlined,
    DownOutlined,
    EyeInvisibleOutlined,
    PlusOutlined,
    UndoOutlined,
} from '@ant-design/icons';
import {C} from './theme.js';
import {Mark, RefMark, cropBox, fmt, isRed} from './common.jsx';
import {useStore} from './store.js';
import {canWriteBoard} from './boardstore.js';
import {useCompanion, useStaticLayers} from './companion.jsx';
import {RULES, buildModel} from './model.jsx';
import MiniMap from './map/MiniMap.jsx';
import {prepStatic} from './map/MapCanvas.jsx';
import {
    HOW_LABEL,
    SNOOZE_OPTIONS,
    fixKey,
    hidKey,
    hiddenNow,
    isEitherFix,
    minLabel,
    useDoctorActions,
} from './doctorstate.jsx';

export const TYPES = ['Power', 'Transport', 'Supply'];
const STATE = {producing: 'Producing', idle: 'Idle', blocked: 'Backed up', unpowered: 'No power'};

/* How long a diagnosis has lasted, from its first-seen time. */
export function sinceText(since, now = Date.now()) {
    if (!since) return null;
    const min = Math.max(0, Math.round((now - since) / 60000));
    if (min < 1) return 'Under a minute';
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    return `${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

export const Likely = () => (
    <Tooltip title="Likely a belt or pipe limit: the line gets exactly the rate one belt or pipe tier carries. FRM does not report belt load, so this is read from the rate.">
        <Tag style={{marginInlineEnd: 0, color: C.text2}} tabIndex={0}>Likely</Tag>
    </Tooltip>
);

export function DiagTitle({d, strong}) {
    return (
        <Flex align="center" gap={8} style={{minWidth: 0}}>
            <Mark sev={d.sev}/>
            <span style={{color: C.text, fontWeight: strong ? 500 : 400}}>{d.title}</span>
            <RefMark m={d.mark} sev={d.sev}/>
            {d.likely ? <Likely/> : null}
        </Flex>
    );
}

/* Needed vs arrives as a meter with end labels and shortfall: orange below 100%, grey for backed up (taken vs made). */
export function Coverage({d}) {
    if (d.need == null || d.got == null || !d.need) return null;
    const p = Math.min(100, Math.round((d.got / d.need) * 100));
    const gap = Math.max(0, d.need - d.got);
    const [a, b] = d.coverLabel || ['Arrives now', 'Needed for full output'];
    const title = `${d.item} ${d.coverLabel ? 'taken' : 'arriving'}`;
    return (
        <div className="dcoverbox">
            <Flex justify="space-between" align="baseline" gap={8}>
                <span className="dsect-h">{title}</span>
                <span className="num" style={{color: p < 100 && d.sev !== 'blocked' ? C.orange : C.text2, fontWeight: 500}}>
                    {p}%
                </span>
            </Flex>
            <div
                className="dcover"
                role="meter"
                aria-valuenow={p}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${a} ${fmt(d.got, 1)} of ${fmt(d.need, 1)} ${d.unit}`}
            >
                <Progress
                    aria-hidden="true"
                    percent={p}
                    showInfo={false}
                    size="small"
                    strokeColor={p < 100 && d.sev !== 'blocked' ? C.orange : C.text3}
                    railColor={C.border}
                />
                <Flex justify="space-between" gap={12} wrap className="sub">
                    <span>{a} <b className="num" style={{color: C.text, fontWeight: 500}}>{fmt(d.got, 1)}</b> {d.unit}</span>
                    {gap >= 0.1 ? (
                        <span className="num">
                            {d.coverLabel ? `${fmt(gap, 1)} ${d.unit} unused` : `−${fmt(gap, 1)} ${d.unit} short`}
                        </span>
                    ) : null}
                    <span>{b} <b className="num" style={{color: C.text, fontWeight: 500}}>{fmt(d.need, 1)}</b> {d.unit}</span>
                </Flex>
            </div>
        </div>
    );
}

/* Each fix: its check-off, what to do and what it gives, the value now and after, and Add to Work. */
export function Fixes({d}) {
    const [done, setDone] = useStore('sc-work-done', {});
    const canEdit = canWriteBoard();
    // Beside the list in a small window there is no room for a fourth column: the button goes under the fix.
    const narrow = !Grid.useBreakpoint().xl;
    const tick = (i) => {
        const k = fixKey(d.key, i);
        const n = {...done};
        if (n[k]) delete n[k]; else n[k] = Date.now();
        setDone(n);
    };
    const rows = d.fixes.map(([what, eff, now, target], i) => ({
        i,
        what,
        eff,
        now,
        target,
        alt: i > 0 && /^Or\b/i.test(what || ''),
        done: !!done[fixKey(d.key, i)],
    }));
    const either = isEitherFix(d);
    const doneN = rows.filter((r) => r.done).length;
    const val = (v) => <span className="num">{v ?? '–'}</span>;

    return (
        <div className="dsect">
            <Flex justify="space-between" align="baseline" gap={8}>
                <div className="dsect-h">Fixes</div>
                <span className="sub num">
                    {either ? (doneN ? '1 of 1 done' : 'Pick one option') : `${doneN} of ${rows.length} done`}
                </span>
            </Flex>
            <Table
                size="small"
                pagination={false}
                rowKey="i"
                dataSource={rows}
                scroll={narrow ? undefined : {x: 480}}
                rowClassName={(r) => `dfix${r.done ? ' taskdone' : ''}`}
                columns={[
                    {
                        title: 'Fix',
                        key: 'f',
                        render: (_, r) => (
                            <Flex gap={10} align="flex-start">
                                {canEdit ? <Checkbox checked={r.done} onChange={() => tick(r.i)} aria-label={`Done: ${r.what}`}/>
                                    : r.done ? <CheckOutlined style={{color: C.text3, fontSize: 12, marginTop: 4}} aria-hidden="true"/> : null}
                                <div style={{minWidth: 0}}>
                                    <div className="tasktext" style={{color: r.done ? C.text3 : C.text}}>
                                        {r.what}
                                    </div>
                                    <div className="sub">{r.eff}</div>
                                    {canEdit && narrow ? <div style={{marginTop: 4}}><WorkToggle d={d} i={r.i} what={r.what}/></div> : null}
                                </div>
                            </Flex>
                        ),
                    },
                    {title: 'Now', key: 'n', align: 'right', width: narrow ? 72 : 88, render: (_, r) => val(r.now)},
                    {title: 'Target', key: 't', align: 'right', width: narrow ? 72 : 92, render: (_, r) => val(r.target)},
                    ...(canEdit && !narrow ? [{
                        title: <span className="vh">Work</span>,
                        key: 'w',
                        align: 'right',
                        width: 168,
                        render: (_, r) => <WorkToggle d={d} i={r.i} what={r.what}/>,
                    }] : []),
                ]}
            />
        </div>
    );
}

export function Chain({d, onPick}) {
    const items = d.chain.map((s, i) => ({
        key: i,
        icon: <Mark sev={s.sev || 'orange'}/>,
        content: (
            <div className="chainstep">
                <Flex align="center" gap={6} wrap>
                    {s.key && s.key !== d.key && onPick ? (
                        <Button type="link" size="small" style={{padding: 0, height: 'auto'}} onClick={() => onPick(s.key)}>
                            {s.title}
                        </Button>
                    ) : (
                        <span style={{color: C.text, fontWeight: s.key === d.key ? 500 : 400}}>{s.title}</span>
                    )}
                    <RefMark m={s.mark} sev={s.sev}/>
                    {s.root ? (
                        <Tooltip title="The first problem in a chain. Fix it and the lines that depend on it recover by themselves.">
                            <Tag style={{marginInlineEnd: 0, color: C.text2}} tabIndex={0}>Root cause</Tag>
                        </Tooltip>
                    ) : null}
                    {s.key === d.key && d.chain.length > 1 ? (
                        <span className="sub">· viewing</span>
                    ) : null}
                </Flex>
                <div className="sub">{s.where}</div>
            </div>
        ),
    }));
    return <Timeline items={items}/>;
}

export function Machines({d}) {
    const sorted = useMemo(
        () => [...(d.machines || [])].sort((a, b) => (a.productivity ?? 0) - (b.productivity ?? 0)),
        [d.machines],
    );
    const cols = [
        {title: 'Machine', dataIndex: 'name', key: 'n'},
        {
            title: 'State',
            key: 's',
            render: (_, m) => (
                <Flex gap={6} align="center">
                    <Mark sev={m.state === 'unpowered' ? 'red' : m.state} size={10}/>
                    <span>{STATE[m.state] || m.state}</span>
                </Flex>
            ),
        },
        {title: 'Clock', key: 'c', align: 'right', render: (_, m) => <span className="num">{m.clock}%</span>},
        {
            title: d.type === 'Power' ? 'Load' : 'Productivity',
            key: 'p',
            align: 'right',
            sorter: (a, b) => (a.productivity ?? 0) - (b.productivity ?? 0),
            render: (_, m) => <span className="num">{m.productivity}%</span>,
        },
        {
            title: `${d.slotSide === 'out' ? 'Output' : 'Input'} slot, ${d.slotItem}`,
            key: 'i',
            width: 200,
            render: (_, m) => (m.slotMax ? (
                <Flex align="center" gap={8}>
                    <Progress
                        aria-label="Slots used"
                        percent={Math.round((m.slot / m.slotMax) * 100)}
                        showInfo={false}
                        size="small"
                        role="meter"
                        aria-valuetext={`${m.slot} of ${m.slotMax}`}
                        strokeColor={C.text3}
                        railColor={C.border}
                        style={{flex: 1, margin: 0}}
                    />
                    <span className="num sub">{m.slot}/{m.slotMax}</span>
                </Flex>
            ) : <span className="sub">Empty</span>),
        },
    ];
    return (
        <Table
            size="small"
            pagination={false}
            rowKey="id"
            columns={cols}
            dataSource={sorted}
            scroll={{y: 248, x: 620}}
        />
    );
}

/* "Add to Work" as a toggle: add (the plus becomes a check with "Task added", then the button goes grey), and on
   hover or focus the grey button offers "Remove from tasks" with a cross. No confirmation; removing is one click. */
function WorkToggle({d, i, what}) {
    const [userTasks, setUserTasks] = useStore('sc-work-user', []);
    const [done, setDone] = useStore('sc-work-done', {});
    const key = fixKey(d.key, i);
    const added = userTasks.some((t) => t.key === key);
    const [fresh, setFresh] = useState(false);
    const [hover, setHover] = useState(false);
    useEffect(() => {
        if (!fresh) return undefined;
        const id = setTimeout(() => setFresh(false), 1200);
        return () => clearTimeout(id);
    }, [fresh]);
    const add = () => {
        const text = `${what.replace(/^Or /, '').replace(/\.$/, '')} (${d.areaName})`;
        setUserTasks([...userTasks, {key, text, phase: 'fix', project: 'none', area: d.area || null, doctor: d.key}]);
        setFresh(true);
    };
    const remove = () => {
        setUserTasks(userTasks.filter((t) => t.key !== key));
        if (done[key]) {
            const n = {...done};
            delete n[key];
            setDone(n);
        }
        setFresh(false);
    };
    const handlers = {
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        onFocus: () => setHover(true),
        onBlur: () => setHover(false),
    };
    if (!added) return <Button size="small" icon={<PlusOutlined/>} onClick={add}>Add to Work</Button>;
    if (fresh) {
        return (
            <Button size="small" className="checking" icon={<CheckCircleFilled className="checkpop"/>}
                    onClick={remove} aria-label="Task added. Remove from tasks">Task added</Button>
        );
    }
    return (
        <Button size="small" className="docadded" {...handlers} onClick={remove}
                icon={hover ? <CloseOutlined/> : <CheckOutlined/>}
                aria-label="Task added. Remove from tasks">{hover ? 'Remove from tasks' : 'Task added'}</Button>
    );
}

/* Belts and pipes that end at the diagnosis' machines (within 8 m), to highlight on the small map. */
function linesNear(S, pts) {
    const ids = new Set();
    if (!S || !pts.length) return ids;
    for (const layer of ['belts', 'pipes']) {
        for (const l of S[layer] || []) {
            const p = l.p;
            if (p.length < 4) continue;
            const ends = [[p[0], p[1]], [p[p.length - 2], p[p.length - 1]]];
            if (pts.some((q) => ends.some((e) => Math.abs(e[0] - q[0]) < 8 && Math.abs(e[1] - q[1]) < 8))) ids.add(l.id);
        }
    }
    return ids;
}

/* The map preview of a diagnosis: the area zoomed to fit its machines, which are ringed, with the belts and pipes at them highlighted. */
export function DiagMap({d}) {
    const c = useCompanion();
    const st = useStaticLayers();
    const M = useMemo(() => buildModel(c.live, c.status), [c.live, c.status]);
    const S = useMemo(() => prepStatic(st), [st]);
    const pts = useMemo(() => M.docPoints(d), [M, d]);
    const machines = useMemo(() => (d.machines || []).map((x) => M.machines.find((m) => m.id === x.id)).filter(Boolean), [M, d]);
    const hi = useMemo(() => linesNear(S, pts), [S, pts]);
    if (!pts.length) return <div className="sub">No position for these machines.</div>;
    const box = cropBox(pts, 20);
    return (
        <div className="crop" style={{maxWidth: 560}}>
            <MiniMap M={M} focus={machines} box={box} hiLines={hi} label={`Map around ${d.title}`}/>
        </div>
    );
}

/* Mark fixed, Snooze (the time set in Settings, other times in the arrow) and Dismiss, or Restore while it is hidden. */
export function DiagActions({d, size = 'small'}) {
    const a = useDoctorActions();
    const h = a.hid[hidKey(d.key)];
    if (hiddenNow(h)) {
        return (
            <Flex gap={8} align="center" wrap>
                <span className="sub">{HOW_LABEL[h.how]}{h.how === 'snoozed' && h.until ? ` until ${h.until}` : ''}</span>
                <Button size={size} icon={<UndoOutlined/>} onClick={() => a.restore(d)}>Restore</Button>
            </Flex>
        );
    }
    return (
        <Space size={4} wrap>
            <Tooltip title="Hides it for now. It comes back if the doctor finds it again.">
                <Button size={size} icon={<CheckOutlined/>} onClick={() => a.resolve(d)}>Mark fixed</Button>
            </Tooltip>
            <Space.Compact>
                <Button size={size} icon={<ClockCircleOutlined/>} onClick={() => a.snooze(d)}>
                    Snooze {minLabel(a.snoozeMin)}
                </Button>
                <Dropdown
                    trigger={['click']}
                    autoFocus
                    menu={{
                        items: SNOOZE_OPTIONS.map(([m, l]) => ({key: m, label: `For ${l}`})),
                        onClick: ({key}) => a.snooze(d, +key),
                    }}
                >
                    <Button size={size} icon={<DownOutlined style={{fontSize: 10}}/>} aria-label="Snooze for another time"/>
                </Dropdown>
            </Space.Compact>
            <Tooltip title="Hides it until you restore it.">
                <Button size={size} icon={<EyeInvisibleOutlined/>} onClick={() => a.dismiss(d)}>Dismiss</Button>
            </Tooltip>
        </Space>
    );
}

/* The whole detail of one diagnosis. onPick opens another diagnosis (a chain step); go opens the map or Overview. */
export function DiagDetail({d, onPick, go, actions}) {
    // Cause, machines and the map preview start closed; what you open stays open for the next diagnosis.
    const [open, setOpen] = useStore('sc-doc-open', []);
    const since = sinceText(d.since);
    const facts = [...(d.facts || []), ...(since ? [['Since', since]] : [])];
    const steps = d.chain.length;
    const rootStep = d.chain.find((s) => s.root && s.key && s.key !== d.key);

    return (
        <div className="dlead" style={{gap: 16}}>
            <div className="docactbar">
                <DiagActions d={d}/>
                <Flex gap={8} wrap>
                    {actions}
                    {go ? (
                        <Button type="primary" size="small" icon={<AimOutlined/>} onClick={() => go('map', 'doc-' + d.key)}>
                            Show on map
                        </Button>
                    ) : null}
                </Flex>
            </div>

            <Flex align="center" justify="space-between" gap={8} wrap className="dwhere">
                <span>
                    {d.type} ·{' '}
                    {go && d.area ? (
                        <Button
                            type="link"
                            size="small"
                            className="docarealink"
                            onClick={() => go('overview', 'area:' + d.area)}
                        >
                            {d.areaName}
                        </Button>
                    ) : d.areaName}{' '}
                    · {d.where}
                </span>
                {rootStep && onPick ? (
                    <Button type="link" size="small" style={{padding: 0, height: 'auto'}} onClick={() => onPick(rootStep.key)}>
                        Jump to root cause: {rootStep.title}
                    </Button>
                ) : null}
            </Flex>

            <div className="dact" style={{borderLeftColor: isRed(d.sev) ? C.red : d.sev === 'blocked' ? C.line : C.orange}}>
                <div className="ktitle">What to do</div>
                <div className="dacttext">{d.rule}</div>
            </div>

            <Coverage d={d}/>

            {facts.length ? (
                <div className="docfacts">
                    {facts.map(([k, v]) => (
                        <div key={k} className="docfact">
                            <div className="ktitle">{k}</div>
                            <div className="docfact-v num">{v}</div>
                        </div>
                    ))}
                </div>
            ) : null}

            <Fixes d={d}/>

            <Collapse
                ghost
                size="small"
                className="dfold"
                activeKey={open}
                onChange={(k) => setOpen([].concat(k))}
                destroyOnHidden
                items={[
                    {
                        key: 'chain',
                        label: steps > 1 ? `Cause chain (${steps} steps)` : 'Cause',
                        children: <Chain d={d} onPick={onPick}/>,
                    },
                    {
                        key: 'machines',
                        label: `Machines (${d.machines?.length || 0})`,
                        children: <Machines d={d}/>,
                    },
                    {
                        key: 'map',
                        label: 'Map preview',
                        children: <DiagMap d={d}/>,
                    },
                ]}
            />
        </div>
    );
}

/* The Diagnosis part of a factory window: one row per diagnosis in the factory's areas. */
export function DiagnosisList({list, unpowered = [], onOpen}) {
    // The Doctor leaves machines without power to the power pages, so an empty list alone does not mean all is well.
    if (!list.length && unpowered.length) return <Flex align="center" gap={8}><Mark sev="red" size={10}/><span>{RULES.noPower(unpowered)}</span></Flex>;
    if (!list.length) return <div className="sub">No problems in this factory.</div>;
    return (
        <div className="fdiag-list">
            {list.map((d) => (
                <div key={d.key} className="fdiag">
                    <Flex justify="space-between" align="center" gap={8} wrap>
                        <DiagTitle d={d}/>
                        <span className="num sub">{d.loss}</span>
                    </Flex>
                    <div className="fdiag-rule">{d.rule}</div>
                    <div className="fdiag-rule">
                        <Button type="link" size="small" style={{padding: 0}} onClick={() => onOpen(d.key)}>
                            Open in Doctor
                        </Button>
                    </div>
                </div>
            ))}
        </div>
    );
}
