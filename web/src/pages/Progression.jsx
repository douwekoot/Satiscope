// Progression page (approved version 8 design): Space Elevator, HUB milestones, MAM research, collectibles, and alternate recipes.
// Reads GET /api/progression (src/progression.js). Figures a save cannot give stay absent and are explained in plain words.
import {useEffect, useMemo, useRef, useState} from 'react';
import {Alert, Button, Card, Empty, Flex, Input, Segmented, Switch, Tooltip} from 'antd';
import PageTabs from '../pagetabs.jsx';
import {AimOutlined, CheckOutlined, LockFilled, PlusOutlined, SearchOutlined} from '@ant-design/icons';
import {fmt} from '../common.jsx';
import {C} from '../theme.js';
import {Tabler} from '../tabler.jsx';
import {useCompanion} from '../companion.jsx';
import ItemModal, {itemMenu} from '../itemmodal.jsx';
import {addTasks, isOpenTask} from '../addtasks.js';
import {useStore} from '../store.js';
import {useOnChange} from '../moves.js';
import {canWriteBoard} from '../boardstore.js';
import {PHASE_COSTS, PHASE_INFO} from '../../../src/progression.js';
import './progression.css';

// Collectible key from /api/progression -> the kind the map draws.
const MAP_KIND = {mercer: 'mercer', somersloop: 'somersloop', blue: 'slugBlue', yellow: 'slugYellow', purple: 'slugPurple', drive: 'dropPod'};

const PHASE_OF = {3: 1, 4: 1, 5: 2, 6: 2, 7: 3, 8: 3, 9: 4};

const eta = (min) => {
    const m = Math.max(1, Math.round(min));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};

const secText = (sec) => {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m ? `${m} min${r ? ` ${r} s` : ''}` : `${r} s`;
};

const initials = (name) => {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    return (parts.length >= 2 ? parts[0][0] + parts[1][0] : (parts[0] || '?').slice(0, 2)).toUpperCase();
};

/** Item tile matching the game's light square. Falls back to initials when no icon is cached locally. */
function Pic({name, state, size = 36, fallback = null}) {
    const guest = !!useCompanion()?.guest;
    const [failed, setFailed] = useState(false);
    const tries = useRef(0);
    useEffect(() => { tries.current = 0; setFailed(false); }, [name]);
    // The first request for an icon only queues its download: ask again a few seconds later.
    useEffect(() => {
        if (!failed || tries.current >= 2) return undefined;
        const id = setTimeout(() => { tries.current += 1; setFailed(false); }, 4000);
        return () => clearTimeout(id);
    }, [failed]);
    const showImg = !guest && name && !failed;
    if (fallback && !showImg) return fallback;
    return (
        <div className={`pg-pic${state === 'locked' ? ' dim' : ''}`}>
            {showImg ? (
                <img src={`/api/icon/${encodeURIComponent(name)}`} alt="" width={size} height={size}
                     loading="lazy" onError={() => setFailed(true)}/>
            ) : (
                <span className="pg-pic-fb" aria-hidden="true">{initials(name)}</span>
            )}
            {state === 'done' ? <span className="pg-bdg"><CheckOutlined aria-label="Done"/></span> : null}
            {state === 'locked' ? <span className="pg-bdg"><LockFilled aria-label="Locked"/></span> : null}
        </div>
    );
}

function Bar({got, need, slow}) {
    if (got === null || got === undefined || !need) return <div className="pg-bar" role="progressbar" aria-label="Unknown"/>;
    const pct = Math.min(100, Math.max(0, (got / need) * 100));
    return (
        <div className={`pg-bar${pct >= 100 ? ' full' : slow ? ' slow' : ''}`}
             role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{width: `${pct}%`}}/>
        </div>
    );
}

/* A whole tile that can be clicked: an Ant text button laid out by the tile's own class. */
function Hit({className = '', children, ...p}) {
    return <Button type="text" className={`pg-hit ${className}`} {...p}>{children}</Button>;
}

/* Puts what is still missing on the Work page. `add` = [{key, text}]; hidden when nothing is missing or for a viewer. */
function WorkButton({add, work}) {
    if (!add.length || !canWriteBoard()) return null;
    const all = add.every((t) => isOpenTask(work.tasks, work.done, t.key));
    return (
        <Button size="small" icon={all ? <CheckOutlined/> : <PlusOutlined/>} disabled={all} onClick={() => work.add(add)}>
            {all ? 'Added to Work' : 'Add to Work'}
        </Button>
    );
}

const workEntry = (name, work, task) => (canWriteBoard() && task && !isOpenTask(work.tasks, work.done, task.key)
    ? [{key: 'work', icon: <PlusOutlined/>, label: 'Add to Work', run: () => work.add([task])}] : []);

function slowestOf(list, gotKey) {
    const open = (list ?? []).filter((p) => p.needed !== null && p[gotKey] !== null && p[gotKey] < p.needed);
    if (!open.length) return null;
    const t = (p) => (p.rate > 0 ? (p.needed - p[gotKey]) / p.rate : p.rate === 0 ? Infinity : -1);
    const ranked = [...open].sort((a, b) => t(b) - t(a));
    return t(ranked[0]) < 0 ? null : ranked[0];
}

function Elevator({se, est, open, go, work}) {
    const [picked, setPicked] = useState(null);
    if (!se) {
        return (
            <Card size="small" title="Space Elevator">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No Space Elevator data yet."/>
            </Card>
        );
    }
    const current = se.targetPhase ?? se.currentPhase;
    const num = current?.number ?? 1;
    const shown = picked ?? num;
    const isCurrent = shown === num;
    const passed = se.completed || shown < num;
    // Another phase than the one being built: the standard cost, delivered in full or not started.
    const parts = isCurrent ? se.parts ?? [] : (PHASE_COSTS[shown] ?? []).map(([name, needed]) => ({name, needed, delivered: passed ? needed : 0, rate: null}));
    const slow = isCurrent ? slowestOf(se.parts, 'delivered') : null;
    const time = !slow ? null : slow.rate > 0 ? `${est ? '~' : ''}${eta((slow.needed - slow.delivered) / slow.rate)} left` : 'Not being made';
    const name = isCurrent ? current?.name : PHASE_INFO[shown]?.name;
    const taskOf = (p) => {
        const left = p.needed !== null && p.delivered !== null ? p.needed - p.delivered : 0;
        return left > 0 ? {key: `prog:se:${shown}:${p.name}`, text: `Deliver ${fmt(left)} ${p.name} to the Space Elevator, phase ${shown}`} : null;
    };
    return (
        <Card size="small" className="pg-flush" title="Space Elevator"
              extra={isCurrent && !se.completed ? <WorkButton work={work} add={parts.map(taskOf).filter(Boolean)}/> : null}>
            <div className="pg-elev">
                <div className="pg-monitor">
                    <div className="pg-monitor-icon" aria-hidden="true">
                        <Pic name="Space Elevator" size={120} fallback={<Tabler name="arrow-bar-up" size={56} stroke={1.4}/>}/>
                    </div>
                    <div className="pg-phases" role="group" aria-label={`Phase ${num} of 5`}>
                        {[1, 2, 3, 4, 5].map((n) => (
                            <Hit key={n} className={`pg-phase${n < num || se.completed ? ' ok' : n === num ? ' on' : ''}${n === shown ? ' sel' : ''}`}
                                 aria-pressed={n === shown} aria-label={`Phase ${n}: ${PHASE_INFO[n].name}`} onClick={() => setPicked(n)}>
                                {n < num || se.completed ? <CheckOutlined/> : n}
                            </Hit>
                        ))}
                    </div>
                </div>
                <div className="pg-elev-r">
                    <div className="pg-elev-h">
                        <h2 className="pg-big">{name ? `Phase ${shown}: ${name}` : 'Space Elevator'}</h2>
                        {isCurrent ? (se.completed || !time ? null : <div className="pg-big num" style={{color: C.orange}}>{time}</div>)
                            : <span className="sub">{passed ? 'Delivered' : 'Not started'}</span>}
                    </div>
                    {parts.length ? (
                        <div className="pg-parts">
                            {parts.map((p) => {
                                const done = p.needed !== null && p.delivered !== null && p.delivered >= p.needed;
                                const isSlow = slow && p.name === slow.name && p.className === slow.className;
                                const left = p.needed !== null && p.delivered !== null ? p.needed - p.delivered : null;
                                return (
                                    <Hit key={p.name} className={`pg-part${isSlow ? ' slow' : ''}`} onClick={() => open({name: p.name})}
                                         onContextMenu={itemMenu(p.name, {open, go}, workEntry(p.name, work, taskOf(p)))}>
                                        <Pic name={p.name} state={done ? 'done' : null}/>
                                        <span className="pg-nm">{p.name}</span>
                                        <Bar got={p.delivered} need={p.needed} slow={isSlow}/>
                                        <span className="pg-row num">
                                            <span>
                                                {p.delivered !== null ? fmt(p.delivered) : '—'}
                                                {p.needed !== null ? <span className="sub"> / {fmt(p.needed)}</span> : null}
                                            </span>
                                            <span style={{color: isSlow ? C.orange : C.text2}}>
                                                {done || left === null ? null
                                                    : p.rate > 0 ? `${fmt(p.rate, 1).replace(/\.0$/, '')} /min, ${eta(left / p.rate)}`
                                                        : p.rate === 0 ? 'Stopped' : null}
                                            </span>
                                        </span>
                                    </Hit>
                                );
                            })}
                        </div>
                    ) : (
                        <span className="sub">{se.completed ? 'All phases completed.' : 'This save does not list the parts needed for this phase.'}</span>
                    )}
                </div>
            </div>
        </Card>
    );
}

function Hub({hub, est, open, go, work}) {
    const [tierPick, setTierPick] = useState(null);
    const [milePick, setMilePick] = useState(null);
    if (!hub) {
        return (
            <Card size="small" title="HUB milestones">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No HUB milestone data yet."/>
            </Card>
        );
    }
    const openTier = hub.highestTier ?? 0;
    const active = hub.milestones.find((m) => m.isActive) ?? null;
    const activeTier = active?.tier ?? hub.highestTier;
    const tier = tierPick ?? activeTier;
    const tierMilestones = tier !== null ? hub.milestones.filter((m) => m.tier === tier) : hub.milestones;
    const keyOf = (m) => m.className || m.name;
    const shown = tierMilestones.find((m) => keyOf(m) === milePick)
        ?? tierMilestones.find((m) => m.isActive)
        ?? tierMilestones.find((m) => m.state !== 'Purchased')
        ?? tierMilestones[0] ?? null;
    const purchased = shown?.state === 'Purchased';
    const slow = shown?.isActive ? slowestOf(shown.cost, 'paidOff') : null;
    const headerEta = !slow ? null : slow.rate > 0 ? `${est ? '~' : ''}${eta((slow.needed - slow.paidOff) / slow.rate)} left` : 'Stopped';
    const taskOf = (c) => {
        const left = c.needed !== null && c.paidOff !== null ? c.needed - c.paidOff : c.needed;
        return !purchased && left > 0 ? {key: `prog:hub:${keyOf(shown)}:${c.name}`, text: `Deliver ${fmt(left)} ${c.name} to the HUB for ${shown.name}`} : null;
    };
    return (
        <Card size="small" className="pg-flush" title="HUB milestones" extra={shown ? (
            <Flex align="center" gap={12}>
                {headerEta ? <span className="sub num">{headerEta}</span> : null}
                <WorkButton work={work} add={(shown.cost ?? []).map(taskOf).filter(Boolean)}/>
            </Flex>
        ) : null}>
            <div className="pg-tiers">
                {Array.from({length: 10}, (_, n) => {
                    const lock = hub.highestTier !== null && n > openTier;
                    const on = activeTier !== null && n === activeTier;
                    const inTier = hub.milestones.filter((m) => m.tier === n);
                    // Below the tier being worked on, or fully bought when the list is known to be complete.
                    const below = hub.highestTier !== null && activeTier !== null && n < activeTier;
                    const done = !lock && inTier.every((m) => m.state === 'Purchased') && (below || (hub.listsAll && inTier.length > 0));
                    return (
                        <Hit key={n} className={`pg-tier${on ? ' on' : lock ? ' lock' : ''}${n === tier ? ' sel' : ''}`}
                             aria-pressed={n === tier} aria-label={`Tier ${n}${lock ? ', locked' : done ? ', done' : ''}`}
                             onClick={() => { setTierPick(n); setMilePick(null); }}>
                            <small>
                                {lock ? <LockFilled/> : done ? <CheckOutlined/> : 'Tier'}
                            </small>
                            <b>{n}</b>
                            {lock && PHASE_OF[n] ? <small>Phase {PHASE_OF[n]}</small> : null}
                        </Hit>
                    );
                })}
            </div>
            {tierMilestones.length ? (
                <>
                    <div className="pg-miles">
                        {tierMilestones.map((m) => {
                            const bought = m.state === 'Purchased';
                            return (
                                <Hit key={keyOf(m)} aria-current={m.isActive ? 'step' : undefined} aria-pressed={m === shown}
                                     className={`pg-mile${m.isActive ? ' on' : bought ? ' ok' : ''}${m === shown ? ' sel' : ''}`}
                                     onClick={() => setMilePick(keyOf(m))}>
                                    <span>{m.name}</span>
                                    {bought ? <span className="pg-bdg"><CheckOutlined aria-label="Unlocked"/></span> : null}
                                </Hit>
                            );
                        })}
                    </div>
                    <div className={`pg-hubb${shown.rewards?.length ? '' : ' solo'}`}>
                        <div className="pg-well">
                            <h4>Cost</h4>
                            {shown.cost?.length ? (
                                <div className="pg-costs">
                                    {shown.cost.map((c) => {
                                        const done = purchased || (c.needed !== null && c.paidOff !== null && c.paidOff >= c.needed);
                                        const paid = purchased ? c.needed : c.paidOff;
                                        const isSlow = slow && c.name === slow.name && c.className === slow.className;
                                        const left = c.needed !== null && paid !== null ? c.needed - paid : null;
                                        return (
                                            <Hit key={c.className || c.name} className={`pg-cost${isSlow ? ' slow' : ''}`} onClick={() => open({name: c.name})}
                                                 onContextMenu={itemMenu(c.name, {open, go}, workEntry(c.name, work, taskOf(c)))}>
                                                <Pic name={c.name} state={done ? 'done' : null}/>
                                                <span className="pg-cost-t">
                                                    <span style={{fontWeight: 500}}>{c.name}</span>
                                                    <Bar got={paid} need={c.needed} slow={isSlow}/>
                                                    <span className="pg-row num">
                                                        <span>
                                                            {paid !== null ? fmt(paid) : '—'}
                                                            {c.needed !== null ? <span className="sub"> / {fmt(c.needed)}</span> : null}
                                                        </span>
                                                        <span className={isSlow ? 'pg-hold' : 'sub'}>
                                                            {done || left === null ? null
                                                                : c.rate > 0 ? `${est ? '~' : ''}${eta(left / c.rate)} left`
                                                                    : c.rate === 0 ? 'Stopped' : null}
                                                        </span>
                                                    </span>
                                                </span>
                                            </Hit>
                                        );
                                    })}
                                </div>
                            ) : <div style={{padding: 12}}><span className="sub">No milestone cost recorded.</span></div>}
                        </div>
                        {shown.rewards?.length ? (
                            <div className="pg-well">
                                <h4>Rewards</h4>
                                <div className="pg-rews">
                                    {shown.rewards.map((r, i) => (
                                        <div key={`${r.name || r.className || i}`} className="pg-rew">
                                            <Pic name={r.name || r.type}/>
                                            <span>{(r.name || r.type).replace(' (FICSIT)', '')}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : null}
                    </div>
                </>
            ) : <div style={{padding: '10px 14px 12px'}}><span className="sub">No milestones listed for tier {tier}.</span></div>}
        </Card>
    );
}

const fitTree = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w <= 1100) return {PX: 76, PY: 74, N: 52};
    const W = Math.max(360, w - 690);
    const H = Math.max(260, h - (h < 820 ? 350 : 410));
    const N = Math.max(44, Math.floor(Math.min(68, W / 9.5, H / 6.5)));
    return {N, PX: Math.floor(Math.min(N * 1.65, W / 6)), PY: Math.floor(Math.min(N * 1.5, H / 5))};
};

function useTreeSize() {
    const [size, setSize] = useState(fitTree);
    useEffect(() => {
        const f = () => setSize(fitTree());
        window.addEventListener('resize', f);
        return () => window.removeEventListener('resize', f);
    }, []);
    return size;
}

const nodeStateKey = (n) => {
    const st = String(n?.state || '').toLowerCase();
    if (st === 'researched' || st === 'completed' || st === 'done') return 'done';
    if (st === 'locked') return 'locked';
    const hasAll = (n?.cost ?? []).every((c) => c.have === null || c.amount === null || c.have >= c.amount);
    const knowsAny = (n?.cost ?? []).some((c) => c.have !== null);
    if (st === 'available' || st === 'ready') return knowsAny && !hasAll ? 'short' : 'ready';
    return 'locked';
};

function Mam({mam, est, open, go, work}) {
    const trees = mam?.trees ?? [];
    const [treeIdx, setTreeIdx] = useState(0);
    const tree = trees[treeIdx] ?? trees[0] ?? null;
    const nodes = tree?.nodes ?? [];
    const [selKey, setSelKey] = useState(null);
    const {PX, PY, N} = useTreeSize();

    const layoutNodes = useMemo(() => {
        if (!nodes.length) return [];
        const hasCoords = nodes.every((n) => n.coordinates && Number.isFinite(n.coordinates.x) && Number.isFinite(n.coordinates.y));
        if (hasCoords) {
            const minX = Math.min(...nodes.map((n) => n.coordinates.x));
            const minY = Math.min(...nodes.map((n) => n.coordinates.y));
            const xs = [...new Set(nodes.map((n) => n.coordinates.x - minX))].sort((a, b) => a - b);
            const ys = [...new Set(nodes.map((n) => n.coordinates.y - minY))].sort((a, b) => a - b);
            const xMap = new Map(xs.map((v, i) => [v, i]));
            const yMap = new Map(ys.map((v, i) => [v, i]));
            return nodes.map((n) => ({
                ...n,
                gx: xMap.get(n.coordinates.x - minX) ?? 0,
                gy: yMap.get(n.coordinates.y - minY) ?? 0,
            }));
        }
        return nodes.map((n, i) => ({...n, gx: i % 5, gy: Math.floor(i / 5)}));
    }, [nodes]);

    if (!mam) {
        return (
            <Card size="small" title="MAM research">
                <span className="sub">No MAM data available. The rest of this page is shown.</span>
            </Card>
        );
    }
    if (!mam.activated && !trees.length) {
        return (
            <Card size="small" title="MAM research">
                <span className="sub">No MAM yet. The Field Research milestone in Tier 1 unlocks it.</span>
            </Card>
        );
    }

    // A save lists the unlocked trees and no steps: their names, not an empty tree view.
    const namesOnly = trees.length > 0 && trees.every((t) => !t.nodes?.length);

    const sel = layoutNodes.find((n) => (n.className || n.name) === selKey)
        ?? layoutNodes.find((n) => nodeStateKey(n) === 'ready')
        ?? layoutNodes[0]
        ?? null;
    const byId = new Map(layoutNodes.map((n) => [n.className || n.name, n]));
    const maxGX = layoutNodes.length ? Math.max(...layoutNodes.map((n) => n.gx)) : 0;
    const maxGY = layoutNodes.length ? Math.max(...layoutNodes.map((n) => n.gy)) : 0;
    const readyDrives = mam.hardDrives?.length ?? 0;
    const ongoing = mam.ongoing;
    const drivePct = ongoing?.durationSeconds && ongoing?.timeLeftSeconds !== null
        ? Math.min(100, Math.max(0, ((ongoing.durationSeconds - ongoing.timeLeftSeconds) / ongoing.durationSeconds) * 100))
        : null;

    const selState = sel ? nodeStateKey(sel) : null;
    const stateLabel = {
        done: 'Researched',
        ready: 'Ready to start',
        short: 'Not enough items',
        locked: 'Locked',
    };

    return (
        <Card size="small" className={`pg-flush${namesOnly ? '' : ' pg-research-card'}`} title="MAM research">
            {(ongoing || readyDrives > 0) ? (
                <div className="pg-ana">
                    <Pic name="Hard Drive"/>
                    <div>
                        <div className="pg-row">
                            <span style={{fontWeight: 500}}>
                                {readyDrives > 0 && !ongoing ? 'Hard drive analysed' : `Analysing ${ongoing?.name || 'research'}`}
                            </span>
                            <span className="num" style={readyDrives > 0 ? {color: C.orange} : undefined}>
                                {readyDrives > 0 && !ongoing
                                    ? `${readyDrives} ${readyDrives === 1 ? 'drive' : 'drives'} ready to pick`
                                    : ongoing?.timeLeftSeconds !== null
                                        ? `${est ? 'About ' : ''}${secText(ongoing.timeLeftSeconds)} left`
                                        : 'In progress'}
                            </span>
                        </div>
                        <Bar got={readyDrives > 0 && !ongoing ? 100 : drivePct} need={100}/>
                    </div>
                </div>
            ) : null}
            {namesOnly ? (
                <div className="pg-treenames">
                    {trees.map((t) => <span key={t.className || t.name}>{t.name}</span>)}
                    <span className="sub">Research steps show while the game runs.</span>
                </div>
            ) : (
            <div className="pg-mam">
                <div className="pg-trees" role="group" aria-label="Research trees">
                    {trees.map((t, idx) => {
                        const total = t.nodes?.length ?? 0;
                        const done = (t.nodes ?? []).filter((n) => nodeStateKey(n) === 'done').length;
                        return (
                            <button key={t.className || t.name} type="button"
                                    aria-pressed={idx === treeIdx}
                                    className={`${idx === treeIdx ? 'on' : ''}${t.unlocked ? '' : ' un'}`}
                                    onClick={() => { setTreeIdx(idx); setSelKey(null); }}>
                                <span>{t.name}</span>
                                {total ? <span className="num" style={{flex: 'none'}}>{done}/{total}</span> : null}
                            </button>
                        );
                    })}
                </div>
                <div className="pg-treebox">
                    {layoutNodes.length ? (
                        <>
                            <div className="pg-tree" style={{width: maxGX * PX + N, height: maxGY * PY + N, '--n': `${N}px`}}>
                                <svg width="100%" height="100%" aria-hidden="true">
                                    {layoutNodes.flatMap((n) => (n.parents ?? []).map((pid) => {
                                        const parent = byId.get(pid);
                                        if (!parent) return null;
                                        const x1 = parent.gx * PX + N;
                                        const y1 = parent.gy * PY + N / 2;
                                        const x2 = n.gx * PX;
                                        const y2 = n.gy * PY + N / 2;
                                        const mid = (x1 + x2) / 2;
                                        return (
                                            <path key={`${pid}-${n.className || n.name}`} fill="none" strokeWidth="4"
                                                  stroke={nodeStateKey(parent) === 'done' ? '#8f8f94' : '#3d3d42'}
                                                  d={`M${x1} ${y1}H${mid}V${y2}H${x2}`}/>
                                        );
                                    }))}
                                </svg>
                                {layoutNodes.map((n) => {
                                    const st = nodeStateKey(n);
                                    const key = n.className || n.name;
                                    const isSel = sel && (sel.className || sel.name) === key;
                                    return (
                                        <Tooltip key={key} title={`${n.name}, ${stateLabel[st].toLowerCase()}`}>
                                        <button type="button"
                                                className={`pg-node ${st}${isSel ? ' sel' : ''}`}
                                                aria-pressed={isSel}
                                                aria-label={`${n.name}, ${stateLabel[st].toLowerCase()}`}
                                                style={{left: n.gx * PX, top: n.gy * PY}}
                                                onClick={() => setSelKey(key)}>
                                            <Pic name={n.name} state={st === 'locked' ? 'locked' : null}/>
                                        </button>
                                        </Tooltip>
                                    );
                                })}
                            </div>
                            <div className="pg-legend">
                                <span><i/>Researched</span>
                                <span><i className="r"/>Ready to start</span>
                                <span><i className="s"/>Not enough items</span>
                                <span><i className="l"/><LockFilled/> Locked</span>
                            </div>
                        </>
                    ) : (
                        <span className="sub">Node details are shown while the game runs with SatiscopeLink.</span>
                    )}
                </div>
                <div className="pg-nodeinfo">
                    {sel ? (
                        <>
                            <Pic name={sel.name}/>
                            <div>
                                <div style={{fontSize: 15, fontWeight: 500}}>{sel.name}</div>
                                <span style={{color: selState === 'ready' ? C.orange : C.text3}}>
                                    {stateLabel[selState]}
                                </span>
                            </div>
                            {sel.cost?.length ? (
                                <div>
                                    <div className="sub" style={{marginBottom: 6}}>Cost</div>
                                    <div className="pg-minis">
                                        {sel.cost.map((c) => (
                                            <Hit key={c.name} className="pg-mini" onClick={() => open({name: c.name})}
                                                 onContextMenu={itemMenu(c.name, {open, go})}>
                                                <Pic name={c.name}/>
                                                <span className="num">
                                                    {selState === 'done' || c.have === null
                                                        ? fmt(c.amount)
                                                        : <>{fmt(c.have)} <span className="sub">/ {fmt(c.amount)}</span></>}
                                                </span>
                                                <span className="sub">{c.name}</span>
                                            </Hit>
                                        ))}
                                    </div>
                                </div>
                            ) : null}
                            {selState !== 'done' && sel.cost?.length ? (
                                <div>
                                    <WorkButton work={work} add={[{
                                        key: `prog:mam:${sel.className || sel.name}`,
                                        text: `Research ${sel.name} in the MAM: ${sel.cost.map((c) => `${fmt(c.amount)} ${c.name}`).join(', ')}`,
                                    }]}/>
                                </div>
                            ) : null}
                        </>
                    ) : <span className="sub">Select a tree to inspect it.</span>}
                </div>
            </div>
            )}
        </Card>
    );
}

const recipeWindow = (a) => ({
    name: a.output || a.name,
    title: a.name,
    note: `Alternate recipe for ${a.output || a.name}. ${a.unlocked ? 'Unlocked.' : a.tier !== null ? `Locked, tier ${a.tier}.` : 'Locked.'}`,
});

function Recipes({alts, open, go}) {
    const [later, setLater] = useState(false);
    const [filter, setFilter] = useState('all');
    const [q, setQ] = useState('');
    if (!alts) {
        return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No alternate recipe data yet."/></Card>;
    }
    const pool = alts.filter((a) => later || !a.later);
    const got = pool.filter((a) => a.unlocked).length;
    const ql = q.trim().toLowerCase();
    const rows = pool.filter((a) => (filter === 'all' || a.unlocked === (filter === 'unlocked'))
        && (!ql || `${a.name} ${a.output ?? ''}`.toLowerCase().includes(ql)));
    const hidden = alts.filter((a) => a.later).length;
    return (
        <Card size="small" className="pg-altcard" title={
            <Flex align="center" gap={12} wrap>
                <Input size="small" prefix={<SearchOutlined/>} placeholder="Search recipe or item"
                       aria-label="Search recipe or item" value={q} onChange={(e) => setQ(e.target.value)}
                       allowClear style={{width: 220}}/>
                <Segmented size="small" value={filter} onChange={setFilter} aria-label="Filter recipes"
                           options={[
                               {value: 'all', label: `All ${pool.length}`},
                               {value: 'unlocked', label: `Unlocked ${got}`},
                               {value: 'locked', label: `Locked ${pool.length - got}`},
                           ]}/>
                {hidden ? (
                    <Flex component="label" align="center" gap={8} style={{marginLeft: 'auto', fontSize: 12, color: C.text2}}>
                        <Switch size="small" checked={later} onChange={setLater} aria-label="Show later tiers"/>
                        Show later tiers ({hidden})
                    </Flex>
                ) : null}
            </Flex>
        }>
            {rows.length ? (
                <div className="pg-alts" tabIndex={0} role="region" aria-label="Alternate recipes">
                    {rows.map((a) => (
                        <Hit key={a.className || a.name} className={`pg-alt${a.unlocked ? '' : ' lock'}`}
                             onClick={() => open(recipeWindow(a))}
                             onContextMenu={itemMenu(a.output || a.name, {open: () => open(recipeWindow(a)), go})}>
                            <Pic name={a.output || a.name} state={a.unlocked ? 'done' : 'locked'}/>
                            <span style={{minWidth: 0}}>
                                <span className="pg-nm">{a.name}</span>
                                {!a.unlocked && a.tier !== null ? <span className="sub">Tier {a.tier}</span> : null}
                            </span>
                        </Hit>
                    ))}
                </div>
            ) : <div style={{padding: 20}}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No recipe matches."/></div>}
        </Card>
    );
}

export default function Progression({go}) {
    const [view, setView] = useStore('sc-prog-view', 'milestones');
    const [item, open] = useState(null);
    const [tasks, setTasks] = useStore('sc-work-user', []);
    const [done, setDone] = useStore('sc-work-done', {});
    const [data, setData] = useState(null);
    const [err, setErr] = useState(null);

    const {updatedAt, staticAt, status} = useCompanion();
    const source = status?.source;
    const reload = useRef(null);
    useEffect(() => {
        let on = true;
        const load = () => fetch('/api/progression')
            .then(async (r) => {
                if (!r.ok) {
                    const d = await r.json().catch(() => ({}));
                    throw new Error(d.error || `HTTP ${r.status}`);
                }
                return r.json();
            })
            .then((d) => { if (on) { setData(d); setErr(null); } })
            .catch((e) => { if (on) setErr(e.message); });
        load();
        reload.current = load;
        const id = setInterval(load, 10000);
        return () => { on = false; clearInterval(id); };
    }, []);
    const synced = useRef(false);
    useEffect(() => {
        if (!synced.current) {
            synced.current = true;
            return;
        }
        reload.current?.();
    }, [updatedAt, staticAt, source]);
    useOnChange(['getProgression'], () => reload.current?.());

    if (err && !data) {
        return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Could not load progression: ${err}.`}/></Card>;
    }
    if (!data) {
        return <Card size="small" loading/>;
    }

    const work = {
        tasks, done,
        add: (list) => {
            const next = addTasks(tasks, done, list.map((t) => ({...t, phase: 'own', project: 'none', area: null})));
            setTasks(next.tasks);
            setDone(next.done);
        },
    };
    const act = {open, go, work};
    const est = !!data.estimated;
    const counted = data.collectibles?.filter((c) => c.found !== null) ?? [];
    const untyped = data.collectiblesExtra?.pickupsDestroyedTotal;
    const partialNote = data.source !== 'save' && data.missing?.length
            ? `Some progression sections are missing (${data.missing.join(', ')}).`
            : null;

    return (
        <div className="pg-root">
            <div className="pgtools">
                <PageTabs label="Progression" value={view} onChange={setView}
                          items={[{value: 'milestones', label: 'Milestones'}, {value: 'research', label: 'Research'}, {value: 'recipes', label: 'Alternate recipes'}]}/>
            </div>
            {partialNote ? (
                <div style={{padding: '8px 16px 0'}}>
                    <Alert type="info" showIcon={false} title={partialNote}/>
                </div>
            ) : null}
            {view === 'milestones' ? (
                <div className="pg-pad">
                    <Elevator se={data.spaceElevator} est={est} {...act}/>
                    <Hub hub={data.hub} est={est} {...act}/>
                </div>
            ) : view === 'recipes' ? (
                <div className="pg-pad recipes">
                    <Recipes alts={data.alternateRecipes} {...act}/>
                </div>
            ) : (
                <div className="pg-pad research">
                    <Mam mam={data.mam} est={est} {...act}/>
                    <Card size="small" className="pg-flush" title="Collectibles found"
                          extra={<Button size="small" icon={<AimOutlined/>} onClick={() => go('map', 'collect:all')}>Show on map</Button>}>
                        {counted.length || untyped != null ? (
                            <>
                                <div className="pg-cols">
                                    {counted.map((c) => (
                                        <Hit key={c.key} className="pg-col" aria-label={`${c.label}: ${c.found} of ${c.total} found. Show on map`}
                                             onClick={() => go('map', `collect:${MAP_KIND[c.key]}`)}>
                                            <Pic name={c.item} state={c.found !== null && c.found === c.total ? 'done' : null}/>
                                            <span style={{fontWeight: 500}}>{c.label}</span>
                                            <Bar got={c.found} need={c.total}/>
                                            <span className="num">
                                                {fmt(c.found)} <span className="sub">/ {fmt(c.total)}</span>
                                            </span>
                                        </Hit>
                                    ))}
                                </div>
                                {untyped != null && counted.length < data.collectibles.length ? (
                                    <div className="sub" style={{padding: '0 16px 10px'}}>
                                        {fmt(untyped)} slugs, spheres and other pickups collected. The save doesn't say which.
                                    </div>
                                ) : null}
                            </>
                        ) : (
                            <div style={{padding: 12}}><span className="sub">No collectibles data available.</span></div>
                        )}
                    </Card>
                </div>
            )}
            <ItemModal item={item} go={go} onClose={() => open(null)}/>
        </div>
    );
}
