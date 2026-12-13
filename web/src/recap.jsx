// Session recap modal on Overview: play sessions from GET /api/history/sessions with KPIs, rule-based What changed
// bullets, a power curve over the session, and start/end/peak figures. Host only (not on the share port).
import {useEffect, useMemo, useState} from 'react';
import {Button, Card, Empty, Flex, Modal, Segmented, Skeleton, Statistic, Table} from 'antd';
import {C} from './theme.js';
import {fmt} from './common.jsx';
import {Legend, TimeChart} from './chart.jsx';
import {S, getHistory} from './history.jsx';

/* Line colours of the in-game power graph, matching Power.jsx. */
const GAME = {used: '#e8923a', max: '#5bb5c8', cap: '#c8c8c8'};

const hm = (t) => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
const dayShort = (t) => new Date(t).toLocaleDateString([], {day: 'numeric', month: 'short'});

function durShort(ms) {
    const min = Math.max(1, Math.round(ms / 60000));
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h ? `${h} h ${m} min` : `${m} min`;
}

const signed = (n) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(Math.abs(n))}` : '0');

function factsOf(s) {
    const out = [];
    const m = s.metrics || {};
    const mt = m.machinesTotal;
    if (mt && mt.end !== mt.start) {
        const d = mt.end - mt.start;
        out.push({kind: 'ok', text: `${fmt(Math.abs(d))} machine${Math.abs(d) === 1 ? '' : 's'} ${d > 0 ? 'added' : 'removed'} during the session (${fmt(mt.start)} → ${fmt(mt.end)}).`});
    }
    const pc = m.powerCapacityMW;
    const pu = m.powerUsedMW;
    if (pc && Math.round(pc.end) !== Math.round(pc.start)) {
        const d = Math.round(pc.end - pc.start);
        const avg = pu ? `, while average consumption stayed at ${fmt(Math.round(pu.avg))} MW` : '';
        out.push({kind: 'ok', text: `Power capacity ${d > 0 ? 'rose' : 'dropped'} by ${fmt(Math.abs(d))} MW (${fmt(Math.round(pc.start))} → ${fmt(Math.round(pc.end))} MW)${avg}.`});
    }
    for (const ev of s.events || []) {
        const span = Math.max(1, Math.round((ev.to - ev.from) / 60000));
        if (ev.kind === 'fuseTripped') {
            out.push({kind: 'red', text: `A fuse tripped at ${hm(ev.from)}${ev.to > ev.from ? ` and was restored after ${span} min` : ''}.`});
        } else if (ev.kind === 'trainsDerailed') {
            out.push({kind: 'red', text: `${ev.max} train${ev.max > 1 ? 's' : ''} derailed around ${hm(ev.from)}.`});
        } else if (ev.kind === 'trainsStuck') {
            out.push({kind: 'warn', text: `${ev.max} train${ev.max > 1 ? 's' : ''} stopped${ev.to > ev.from ? ` for ${span} min` : ''} around ${hm(ev.from)}.`});
        }
    }
    if (!out.length) {
        out.push({kind: 'ok', text: `Factory output has been steady since ${hm(s.startT)} with no power trips.`});
    }
    if (s.topItem && s.topItem.netPerMin > 0) {
        out.push({kind: 'ok', text: `Largest net output: ${s.topItem.name} (+${fmt(Math.round(s.topItem.netPerMin))}/min).`});
    }
    return out;
}

function tableRowsOf(s) {
    const m = s.metrics || {};
    const rows = [];
    if (m.powerUsedMW) {
        rows.push({
            key: 'used', metric: 'Consumption',
            start: `${fmt(Math.round(m.powerUsedMW.start))} MW`,
            end: `${fmt(Math.round(m.powerUsedMW.end))} MW`,
            peak: `${fmt(Math.round(m.powerUsedMW.max))} MW peak`,
        });
    }
    if (m.powerCapacityMW) {
        rows.push({
            key: 'cap', metric: 'Capacity',
            start: `${fmt(Math.round(m.powerCapacityMW.start))} MW`,
            end: `${fmt(Math.round(m.powerCapacityMW.end))} MW`,
            peak: `${fmt(Math.round(m.powerCapacityMW.avg))} MW avg`,
        });
    }
    if (m.batteryPct) {
        rows.push({
            key: 'bat', metric: 'Batteries',
            start: `${fmt(Math.round(m.batteryPct.start))}%`,
            end: `${fmt(Math.round(m.batteryPct.end))}%`,
            peak: `${fmt(Math.round(m.batteryPct.min))}% min`,
        });
    }
    if (m.machinesProducing) {
        rows.push({
            key: 'prod', metric: 'Producing machines',
            start: fmt(Math.round(m.machinesProducing.start)),
            end: fmt(Math.round(m.machinesProducing.end)),
            peak: `${fmt(Math.round(m.machinesProducing.avg))} avg`,
        });
    }
    if (m.storageFull) {
        const st = m.storageTotal;
        rows.push({
            key: 'store', metric: 'Full storage containers',
            start: `${fmt(Math.round(m.storageFull.start))}${st ? ` / ${fmt(Math.round(st.start))}` : ''}`,
            end: `${fmt(Math.round(m.storageFull.end))}${st ? ` / ${fmt(Math.round(st.end))}` : ''}`,
            peak: `${fmt(Math.round(m.storageFull.max))} peak`,
        });
    }
    if (m.trainsMoving) {
        const tt = m.trainsTotal;
        const derailed = m.trainsDerailed?.max ?? 0;
        const stuck = m.trainsStuck?.max ?? 0;
        rows.push({
            key: 'trains', metric: 'Trains moving',
            start: `${fmt(Math.round(m.trainsMoving.start))}${tt ? ` / ${fmt(Math.round(tt.start))}` : ''}`,
            end: `${fmt(Math.round(m.trainsMoving.end))}${tt ? ` / ${fmt(Math.round(tt.end))}` : ''}`,
            peak: derailed ? `${derailed} derailed` : stuck ? `${stuck} stopped max` : '0 derailed',
        });
    }
    return rows;
}

export default function SessionRecap({open, onClose}) {
    const [state, setState] = useState('loading');
    const [sessions, setSessions] = useState([]);
    const [selId, setSelId] = useState(null);
    const [chart, setChart] = useState(null);
    const [hover, setHover] = useState(null);

    useEffect(() => {
        if (!open) return;
        let dead = false;
        setState('loading');
        fetch('/api/history/sessions?limit=5')
            .then(async (r) => {
                if (dead) return;
                if (r.status === 503) {
                    setState('off');
                    return;
                }
                if (!r.ok) {
                    setState('error');
                    return;
                }
                const d = await r.json();
                const list = d?.sessions || [];
                setSessions(list);
                setSelId(list[0]?.id ?? null);
                setState('ok');
            })
            .catch(() => !dead && setState('error'));
        return () => {
            dead = true;
        };
    }, [open]);

    const s = useMemo(() => sessions.find((x) => x.id === selId) ?? sessions[0] ?? null, [sessions, selId]);

    useEffect(() => {
        if (!open || !s) return;
        let dead = false;
        setChart(null);
        const spanSec = Math.max(60, Math.ceil((s.endT - s.startT) / 1000));
        const step = Math.max(60, Math.ceil(spanSec / 120));
        getHistory(s.startT, s.endT + 1000, step, ['powerUsedMW', 'powerCapacityMW', 'powerMaxMW', 'fuseTripped'])
            .then((r) => {
                if (!dead && r.body) setChart({...r.body, from: s.startT, to: Math.max(s.endT + 1000, s.startT + 60000)});
            })
            .catch(() => {
            });
        return () => {
            dead = true;
        };
    }, [open, s]);

    const series = useMemo(() => {
        if (!chart?.series) return [];
        const v = chart.series;
        return [
            S('used', 'Consumption', v.powerUsedMW, GAME.used, 'solid', 'none', {unit: ' MW'}),
            S('cap', 'Capacity', v.powerCapacityMW, GAME.cap, 'solid', 'none', {step: true, unit: ' MW'}),
            S('max', 'Max consumption', v.powerMaxMW, GAME.max, 'dashed', 'none', {unit: ' MW'}),
        ].filter((x) => (x.values || []).some((n) => n != null));
    }, [chart]);

    const fuse = useMemo(() => {
        if (!chart?.t || !chart?.series?.fuseTripped) return [];
        const f = chart.series.fuseTripped;
        return chart.t.filter((_, i) => f[i] && !f[i - 1]).map((t) => ({t}));
    }, [chart]);

    const opts = useMemo(() => {
        let sawLast = false;
        return sessions.map((x) => {
            if (x.ongoing) return {value: x.id, label: 'Current · Live'};
            const label = !sawLast ? `Last session · ${dayShort(x.startT)}` : dayShort(x.startT);
            sawLast = true;
            return {value: x.id, label};
        });
    }, [sessions]);

    const m = s?.metrics || {};
    const mDelta = m.machinesTotal ? m.machinesTotal.end - m.machinesTotal.start : null;
    const pDelta = m.powerCapacityMW ? Math.round(m.powerCapacityMW.end - m.powerCapacityMW.start) : null;
    const nFuse = (s?.events || []).filter((e) => e.kind === 'fuseTripped').length;
    const nDerail = (s?.events || []).filter((e) => e.kind === 'trainsDerailed').length;
    const nStuck = (s?.events || []).filter((e) => e.kind === 'trainsStuck').length;
    const incSub = !s?.events?.length
        ? 'No trips or derails'
        : [nFuse ? `${nFuse} fuse trip${nFuse > 1 ? 's' : ''}` : null, nDerail ? `${nDerail} derail${nDerail > 1 ? 's' : ''}` : null, nStuck ? `${nStuck} stopped` : null].filter(Boolean).join(' · ');

    return (
        <Modal
            open={open}
            onCancel={onClose}
            centered
            width={820}
            title={
                <div>
                    <div>Session recap</div>
                    {s ? <div className="sub" style={{fontWeight: 400}}>
                        {dayShort(s.startT)}, {hm(s.startT)} – {hm(s.endT)} · {durShort(s.activeMs)} active · {fmt(s.sampleCount)} samples
                    </div> : null}
                </div>
            }
            footer={
                <Flex justify="space-between" align="center">
                    <span className="sub">Rule-based summary from local history.</span>
                    <Button type="primary" onClick={onClose}>Close</Button>
                </Flex>
            }
        >
            {state === 'loading' ? <Skeleton active paragraph={{rows: 6}}/>
                : state === 'off' ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="History is off in Settings."/>
                : state === 'error' ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Could not load session history."/>
                : !s ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No play sessions recorded yet."/>
                : (
                    <Flex vertical gap={16}>
                        <Flex justify="space-between" align="center" wrap gap={8}>
                            <Segmented size="small" value={s.id} onChange={setSelId} options={opts}/>
                            <span className="sub">From saved history samples</span>
                        </Flex>

                        <Card size="small" className="topgrid" styles={{body: {padding: 0, display: 'flex', flexWrap: 'wrap'}}}>
                            <Card.Grid hoverable={false} style={{flex: '1 1 150px', width: 'auto', padding: '12px 16px'}}>
                                <Statistic title="Active play" value={durShort(s.activeMs)}/>
                                <div className="sub num">{s.ongoing ? `Started ${hm(s.startT)}` : `${hm(s.startT)} – ${hm(s.endT)}`}</div>
                            </Card.Grid>
                            <Card.Grid hoverable={false} style={{flex: '1 1 150px', width: 'auto', padding: '12px 16px'}}>
                                <Statistic title="Machines" value={mDelta == null ? '—' : signed(mDelta)}/>
                                <div className="sub num">{m.machinesTotal ? (mDelta ? `${fmt(m.machinesTotal.start)} → ${fmt(m.machinesTotal.end)} total` : `${fmt(m.machinesTotal.end)} total`) : '—'}</div>
                            </Card.Grid>
                            <Card.Grid hoverable={false} style={{flex: '1 1 150px', width: 'auto', padding: '12px 16px'}}>
                                <Statistic title="Power capacity" value={pDelta == null ? '—' : `${signed(pDelta)} MW`}/>
                                <div className="sub num">{m.powerCapacityMW ? (pDelta ? `${fmt(Math.round(m.powerCapacityMW.start))} → ${fmt(Math.round(m.powerCapacityMW.end))} MW` : `${fmt(Math.round(m.powerCapacityMW.end))} MW steady`) : '—'}</div>
                            </Card.Grid>
                            <Card.Grid hoverable={false} style={{flex: '1 1 150px', width: 'auto', padding: '12px 16px'}}>
                                <Statistic title="Incidents" value={s.events.length}/>
                                <div className="sub num">{incSub}</div>
                            </Card.Grid>
                        </Card>

                        <div>
                            <div className="ktitle" style={{marginBottom: 6}}>What changed</div>
                            <Flex vertical gap={6}>
                                {factsOf(s).map((f, i) => (
                                    <Flex key={i} align="center" gap={8}>
                                        <span style={{width: 6, height: 6, borderRadius: '50%', flex: 'none', background: f.kind === 'red' ? C.red : f.kind === 'warn' ? C.orange : C.line}}/>
                                        <span>{f.text}</span>
                                    </Flex>
                                ))}
                            </Flex>
                        </div>

                        <Card size="small" title="Power over the session" extra={<Legend series={series}/>}>
                            {chart ? (
                                <TimeChart
                                    id="recap-power"
                                    t={chart.t}
                                    series={series}
                                    from={chart.from}
                                    to={chart.to}
                                    gapMs={Math.max(chart.stepSeconds || 60, 60) * 2500}
                                    unit=" MW"
                                    digits={0}
                                    height={150}
                                    events={fuse}
                                    labels={false}
                                    hover={hover}
                                    onHover={setHover}
                                />
                            ) : <Skeleton active paragraph={{rows: 3}}/>}
                        </Card>

                        <div>
                            <div className="ktitle" style={{marginBottom: 6}}>Session figures</div>
                            <Table
                                size="small"
                                pagination={false}
                                rowKey="key"
                                dataSource={tableRowsOf(s)}
                                columns={[
                                    {title: 'Metric', dataIndex: 'metric'},
                                    {title: 'Start', dataIndex: 'start', align: 'right', render: (v) => <span className="num">{v}</span>},
                                    {title: 'End', dataIndex: 'end', align: 'right', render: (v) => <span className="num">{v}</span>},
                                    {title: 'Peak / Avg', dataIndex: 'peak', align: 'right', render: (v) => <span className="num">{v}</span>},
                                ]}
                            />
                        </div>
                    </Flex>
                )}
        </Modal>
    );
}
