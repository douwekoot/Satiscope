// Power: live power grid figures (Consumption, Max consumption, Production, Capacity), forecast, in-game style
// power-over-time graph with battery gauge, generator & area consumption breakdown, and power switches.
import {useMemo, useState} from 'react';
import {Button, Card, Empty, Flex, Grid, Modal, Progress, Select, Space, Statistic, Table, Tag, Tooltip} from 'antd';
import {AimOutlined, BuildOutlined, EnvironmentOutlined, EyeOutlined, ProfileOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {C} from '../theme.js';
import {fromSave, useCompanion} from '../companion.jsx';
import {RULES, buildModel, plural} from '../model.jsx';
import {DetailLead, Mark, PowerMeter, RefMark, Split, cropBox, fmt, isRed} from '../common.jsx';
import {TimeChart} from '../chart.jsx';
import ForecastCard from '../forecast.jsx';
import {liveEnd} from '../chartgaps.js';
import {HistoryGate, RangePick, S, gapOf, lastOf, useHistory, useRange} from '../history.jsx';
import MiniMap from '../map/MiniMap.jsx';

export {PowerMeter};

/* Power over time in the look of the game's power graph: plain lines on a dark panel, a legend with the live values
   underneath, a segmented battery gauge beside it. Line colours follow the game, not the app palette (the one exception). */
const GAME = {used: '#e8923a', max: '#5bb5c8', cap: '#c8c8c8'};

/* `now`: the values the page shows at the top ({ used, max, cap }), used by the legend while the chart ends at the
   present, so the legend and the figures above it always agree. A window in the past shows its last sample instead. */
function PowerGraph({data, info, hover, setHover, now}) {
    const {t} = data;
    const v = data.series;
    const gapMs = gapOf(data, info);
    const fuse = useMemo(
        () => t.filter((_, i) => v.fuseTripped?.[i] && !v.fuseTripped[i - 1]).map((x) => ({t: x})),
        [t, v],
    );
    const series = useMemo(() => [
        S('used', 'Consumption', v.powerUsedMW, GAME.used, 'solid', 'none', {unit: ' MW'}),
        S('max', 'Max consumption', v.powerMaxMW, GAME.max, 'solid', 'none', {unit: ' MW'}),
        S('cap', 'Capacity', v.powerCapacityMW, GAME.cap, 'solid', 'none', {step: true, unit: ' MW'}),
    ].filter((s) => (s.values || []).some((x) => x != null)), [v]); // max consumption is blank in samples saved before it was recorded

    const li = lastOf(v.powerUsedMW || v.powerCapacityMW);
    const live = now && data.to >= Date.now() - 120000 ? now : null;
    const sampleAt = li >= 0
        ? new Date(t[li]).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})
        : null;
    // A chart that starts well after the left edge (just loaded, or the game was closed) says from when it has data.
    const fi = (v.powerUsedMW || []).findIndex((x) => x != null);
    const since = fi >= 0 && t[fi] - data.from > (data.to - data.from) / 10
        ? new Date(t[fi]).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})
        : null;
    const bi = lastOf(v.batteryPct);
    const pct = bi >= 0 ? v.batteryPct[bi] : null;
    const lit = pct == null ? 0 : Math.ceil(pct / 20);

    return (
        <div className="pgraph">
            <div className="pmain">
                <div className="graphpanel">
                    <TimeChart
                        id="power"
                        label="Power consumption and capacity in MW over time"
                        series={series}
                        t={t}
                        from={data.from}
                        to={live ? liveEnd(t, data.to, gapMs) : data.to}
                        gapMs={gapMs}
                        unit=" MW"
                        digits={0}
                        height={240}
                        events={fuse}
                        labels={false}
                        hover={hover}
                        onHover={setHover}
                    />
                </div>
                <div className="plegend">
                    {series.map((s) => {
                        const i = lastOf(s.values);
                        const val = live && live[s.key] != null ? live[s.key] : i >= 0 ? s.values[i] : null;
                        return (
                            <span key={s.key}>
                                <i style={{background: s.color}}/>
                                {s.label}{' '}
                                <b className="num" style={{color: s.color}}>
                                    {val != null ? fmt(val) : '–'} MW
                                </b>
                            </span>
                        );
                    })}
                    {since ? <span className="sub">History since {since}</span> : null}
                    {sampleAt ? <span className="sub">{live ? 'Chart until' : 'Last sample'} {sampleAt}</span> : null}
                    {fuse.length ? <span className="sub" style={{color: C.red}}>▲ fuse tripped †</span> : null}
                </div>
            </div>
            {pct != null ? (
                <div className="gauge" role="img" aria-label={`Battery charge ${fmt(pct)}%`}>
                    <div className="cells">{[4, 3, 2, 1, 0].map((i) => <i key={i} className={i < lit ? 'on' : ''}/>)}</div>
                    <div className="gpct num">{fmt(pct)}%</div>
                    <span className="sub">Batteries</span>
                </div>
            ) : null}
        </div>
    );
}

/* Power networks: one per circuit id, with machine, generator and consumption counts. Biggest first. */
export function networksOf(M) {
    const map = new Map();
    const get = (c) => map.get(c) || map.set(c, {id: c, machines: 0, gens: 0, mw: 0}).get(c);
    for (const m of [...M.machines, ...M.extractors]) {
        if (m.circuit == null || m.circuit < 0) continue;
        const n = get(m.circuit);
        n.machines++;
        n.mw += m.mw || 0;
    }
    for (const g of M.generators) {
        if (g.circuit == null || g.circuit < 0) continue;
        get(g.circuit).gens++;
    }
    return [...map.values()].sort((a, b) => b.machines + b.gens - (a.machines + a.gens) || a.id - b.id);
}

/* Smallest area box holding a point, so generators know which area they stand in. */
function areaFinder(areas) {
    const inBox = (a, [x, y]) => a.box[0] - 2 <= x && x <= a.box[2] + 2 && a.box[1] - 2 <= y && y <= a.box[3] + 2;
    const size = (a) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
    return (xy) => areas.filter((a) => inBox(a, xy)).sort((a, b) => size(a) - size(b))[0] || null;
}

function GeneratorModal({g, M, onClose, go}) {
    const pts = g.units.map((u) => u.xy);
    const box = pts.length ? cropBox(pts, 24) : null;
    const areaNames = [...new Set(g.units.map((u) => u.areaName).filter(Boolean))];
    const firstAreaId = g.units.find((u) => u.areaId)?.areaId;
    const offN = g.n - g.on;

    return (
        <Modal
            open
            centered
            width={680}
            onCancel={onClose}
            title={(
                <Flex align="center" gap={8}>
                    <Mark sev={g.on ? 'producing' : 'idle'}/>
                    <span>{g.type}</span>
                </Flex>
            )}
            footer={firstAreaId ? (
                <Button type="primary" icon={<EnvironmentOutlined/>} onClick={() => {
                    onClose();
                    go('map', 'area:' + firstAreaId);
                }}>Show on map</Button>
            ) : null}
        >
            <div className="stack">
                <div className="dbody">
                    <DetailLead s={{
                        where: areaNames.length ? areaNames.join(' · ') : 'Outside named areas',
                        rule: offN > 0 && !g.on ? 'All generators of this type are idle. Check fuel, water and power connections.' : null,
                        sev: 'orange',
                        items: [
                            {key: 'r', label: 'Running', children: <span className="num">{g.on} of {g.n}</span>},
                            {key: 'l', label: 'Average load', children: <span className="num">{g.loadPct}%</span>},
                            {key: 'p', label: 'Production', children: <span className="num">{fmt(g.mw)} MW</span>},
                            {key: 'c', label: 'Capacity', children: <span className="num">{fmt(g.cap)} MW</span>},
                        ],
                    }}/>
                    {box ? (
                        <div className="crop" style={{flex: '1 1 240px', maxWidth: 280}}>
                            <MiniMap M={M} box={box} label={`Map of ${g.type}`}/>
                        </div>
                    ) : null}
                </div>
                <Table
                    size="small"
                    pagination={false}
                    rowKey="id"
                    dataSource={g.units}
                    scroll={{y: 260}}
                    columns={[
                        {title: 'Area', dataIndex: 'areaName', render: (v) => v || <span className="sub">Outside any area</span>},
                        {
                            title: 'State',
                            dataIndex: 'state',
                            render: (st) => (
                                <Flex align="center" gap={6}>
                                    <Mark sev={st === 'producing' ? 'producing' : st === 'unpowered' ? 'red' : 'idle'} size={10}/>
                                    <span>{st === 'producing' ? 'Running' : st === 'unpowered' ? 'No power' : 'Idle'}</span>
                                </Flex>
                            ),
                        },
                        {
                            title: 'Circuit',
                            dataIndex: 'circuit',
                            align: 'right',
                            render: (c) => <span className="num">{c == null || c < 0 ? '–' : c}</span>,
                        },
                        {
                            title: 'Load',
                            dataIndex: 'load',
                            align: 'right',
                            render: (l) => <span className="num">{Math.round(l || 0)}%</span>,
                        },
                        {
                            title: 'Production',
                            key: 'out',
                            align: 'right',
                            render: (_, u) => <span className="num">{fmt(((u.load || 0) / 100) * (u.cap || 0))} / {fmt(u.cap || 0)} MW</span>,
                        },
                    ]}
                />
            </div>
        </Modal>
    );
}

function AreaPowerModal({a, M, totalUsed, onClose, go}) {
    const units = useMemo(
        () => [...M.machines, ...M.extractors].filter((x) => x.area === a.key),
        [M, a.key],
    );
    const byBuilding = useMemo(() => Object.values(units.reduce((acc, u) => {
        const r = acc[u.name] || (acc[u.name] = {key: u.name, type: u.name, n: 0, mw: 0, peak: 0, unpowered: 0});
        r.n++;
        r.mw += u.mw || 0;
        r.peak += u.maxMw || u.mw || 0;
        if (u.state === 'unpowered') r.unpowered++;
        return acc;
    }, {})).sort((x, y) => y.peak - x.peak || y.n - x.n), [units]);
    const pts = units.map((u) => u.xy);
    const box = pts.length ? cropBox(pts, 24) : null;
    const sharePct = totalUsed > 0 ? Math.round((a.mw / totalUsed) * 100) : 0;

    return (
        <Modal
            open
            centered
            width={680}
            onCancel={onClose}
            title={(
                <Flex align="center" gap={8}>
                    <Mark sev={a.unpowered ? 'red' : 'producing'}/>
                    <span>{a.name}</span>
                    <RefMark m={a.unpowered ? '†' : null} sev="red"/>
                </Flex>
            )}
            footer={(
                <Space>
                    <Button icon={<BuildOutlined/>} onClick={() => {
                        onClose();
                        go('overview', 'area:' + a.key);
                    }}>Open factory</Button>
                    <Button type="primary" icon={<EnvironmentOutlined/>} onClick={() => {
                        onClose();
                        go('map', 'area:' + a.key);
                    }}>Show on map</Button>
                </Space>
            )}
        >
            <div className="stack">
                <div className="dbody">
                    <DetailLead s={{
                        where: `${units.length} machines in area`,
                        rule: a.unpowered ? RULES.noPower(a.unpowered) : null,
                        sev: 'red',
                        items: [
                            {key: 'u', label: 'Consumption', children: <span className="num">{fmt(a.mw)} MW</span>},
                            {key: 'p', label: 'Max consumption', children: <span className="num">{fmt(a.peak)} MW</span>},
                            {key: 's', label: 'Grid share', children: <span className="num">{sharePct}%</span>},
                            ...(a.unpowered ? [{key: 'n', label: 'No power', children: <span className="num" style={{color: C.red}}>{a.unpowered} †</span>}] : []),
                        ],
                    }}/>
                    {box ? (
                        <div className="crop" style={{flex: '1 1 240px', maxWidth: 280}}>
                            <MiniMap M={M} focus={units} box={box} label={`Map of ${a.name}`}/>
                        </div>
                    ) : null}
                </div>
                {byBuilding.length ? (
                    <Table
                        size="small"
                        pagination={false}
                        rowKey="key"
                        dataSource={byBuilding}
                        scroll={{y: 240}}
                        columns={[
                            {title: 'Building', dataIndex: 'type'},
                            {title: 'Count', dataIndex: 'n', align: 'right', render: (v) => <span className="num">{v}</span>},
                            {
                                title: 'Consumption',
                                dataIndex: 'mw',
                                align: 'right',
                                render: (v) => <span className="num">{fmt(v)} MW</span>,
                            },
                            {
                                title: 'Max consumption',
                                dataIndex: 'peak',
                                align: 'right',
                                render: (v) => <span className="num">{fmt(v)} MW</span>,
                            },
                        ]}
                    />
                ) : null}
            </div>
        </Modal>
    );
}

export default function Power({go}) {
    const [range, setRange] = useRange();
    const res = useHistory(range);
    const [hover, setHover] = useState(null);
    const [genPick, setGenPick] = useState(null);
    const [areaPick, setAreaPick] = useState(null);
    const [netPick, setNetPick] = useState([]);
    const narrow = !Grid.useBreakpoint().md;
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const p = M.power;

    if (!p) {
        return (
            <Card size="small">
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={fromSave(status) ? 'Live data only. Power needs the Ficsit Remote Monitoring mod.' : 'No power data yet.'}
                />
            </Card>
        );
    }

    const unpowered = [...M.machines, ...M.extractors].filter((m) => m.state === 'unpowered');
    const areaAt = areaFinder(M.areas);

    // Networks: one per circuit, with what sits on it. The filter narrows Generators and Consumption by area.
    const nets = networksOf(M);
    const netIds = new Set(netPick.filter((id) => nets.some((n) => n.id === id)));
    const filtered = netIds.size > 0;
    const onNet = (x) => !filtered || netIds.has(x.circuit);
    const genList = M.generators.filter(onNet);
    const gens = Object.values(genList.reduce((acc, g, idx) => {
        const hit = areaAt(g.xy);
        const t = acc[g.name] || (acc[g.name] = {
            key: g.name,
            type: g.name,
            n: 0,
            on: 0,
            mw: 0,
            cap: 0,
            loadSum: 0,
            units: [],
        });
        t.n++;
        if (g.state === 'producing') t.on++;
        t.mw += ((g.load || 0) / 100) * (g.cap || 0);
        t.cap += g.cap || 0;
        t.loadSum += g.load || 0;
        t.units.push({
            ...g,
            id: g.id || `${g.name}-${idx}`,
            areaId: hit?.id || null,
            areaName: hit?.name || null,
        });
        return acc;
    }, {})).map((g) => ({
        ...g,
        loadPct: g.n ? Math.round(g.loadSum / g.n) : 0,
    })).sort((a, b) => b.cap - a.cap);

    const totalProdMW = gens.reduce((s, g) => s + g.mw, 0);
    const gensOn = genList.filter((g) => g.state === 'producing').length;

    const unpoweredByArea = unpowered.filter(onNet).reduce((acc, u) => {
        if (u.area) acc[u.area] = (acc[u.area] || 0) + 1;
        return acc;
    }, {});
    // With a network picked, area figures are summed from the machines on it, since the area totals cover every network.
    const netUse = filtered ? [...M.machines, ...M.extractors].filter(onNet).reduce((acc, u) => {
        if (!u.area) return acc;
        const r = acc[u.area] || (acc[u.area] = {mw: 0, peak: 0});
        r.mw += u.mw || 0;
        r.peak += u.maxMw || u.mw || 0;
        return acc;
    }, {}) : null;
    const areas = M.areas
        .map((a) => ({
            key: a.id,
            name: a.name,
            mw: netUse ? netUse[a.id]?.mw || 0 : a.mw || 0,
            peak: netUse ? netUse[a.id]?.peak || 0 : a.peakMw || 0,
            unpowered: unpoweredByArea[a.id] || 0,
        }))
        .filter((a) => a.mw || a.peak || a.unpowered)
        .sort((a, b) => b.unpowered - a.unpowered || b.peak - a.peak);
    const maxPeak = Math.max(1, ...areas.map((a) => a.peak));

    const mwCol = (title, key) => ({
        title,
        dataIndex: key,
        align: 'right',
        sorter: (a, b) => a[key] - b[key],
        render: (v) => <span className="num" style={{whiteSpace: 'nowrap'}}>{fmt(v)} MW</span>,
    });
    const circuitText = (c) => (c == null ? 'unknown' : `Circuit ${c}`);

    const problems = [
        ...M.issues.filter((i) => /^(fuse|battery)-/.test(i.key)),
        ...(unpowered.length ? [{
            key: M.issues.find((i) => i.key.startsWith('np-'))?.key,
            sev: 'red',
            mark: '†',
            title: 'No power',
            where: plural(new Set(unpowered.map((x) => x.area).filter(Boolean)).size || 1, 'area', 'areas'),
            rule: RULES.noPower(unpowered.length),
        }] : []),
    ];
    const worst = problems.find((i) => isRed(i.sev)) || problems[0] || null;
    const usePct = p.cap > 0 ? Math.round((p.used / p.cap) * 100) : 0;
    const freeMW = Math.max(0, p.cap - p.used);
    const switchesOn = M.switches.filter((s) => s.on).length;
    const pickedGen = gens.find((g) => g.key === genPick) || null;
    const pickedArea = areas.find((a) => a.key === areaPick) || null;

    return (
        <div className="stack">
            {worst ? (
                <Card
                    size="small"
                    className="pwprob"
                    onContextMenu={withContext([
                        {key: 'open', icon: <ProfileOutlined/>, label: 'Open in problems'},
                        ...(worst.key ? [{key: 'map', icon: <AimOutlined/>, label: 'Show on map'}] : []),
                    ], (k) => (k === 'map' ? go('map', worst.key) : go('dashboard', worst.key)))}
                >
                    <Flex align="center" justify="space-between" wrap gap={12}>
                        <div className="dact" style={{borderLeftColor: isRed(worst.sev) ? C.red : C.orange, flex: '1 1 320px'}}>
                            <Flex align="center" gap={6}>
                                <Mark sev={worst.sev} size={10}/>
                                <span className="ktitle" style={{color: C.text2}}>
                                    {problems.map((i) => `${i.title}${i.mark ? ` ${i.mark}` : ''} · ${i.where}`).join('  |  ')}
                                </span>
                            </Flex>
                            <div className="dacttext">{worst.rule}</div>
                        </div>
                        <Space size={8} wrap>
                            <Button size="small" onClick={() => go('dashboard', worst.key)}>Open in problems</Button>
                            {worst.key ? (
                                <Button size="small" type="primary" icon={<AimOutlined/>} onClick={() => go('map', worst.key)}>
                                    Show on map
                                </Button>
                            ) : null}
                        </Space>
                    </Flex>
                </Card>
            ) : null}

            <ForecastCard/>

            <Card
                size="small"
                className="pwgridcard"
                title={(
                    <Flex align="center" gap={8}>
                        <span>Power grid</span>
                        {p.fuse ? (
                            <Flex align="center" gap={4} style={{color: C.red, fontWeight: 400}}>
                                <Mark sev="red" size={10}/>Fuse tripped †
                            </Flex>
                        ) : null}
                    </Flex>
                )}
                extra={<RangePick range={range} setRange={setRange}/>}
            >
                <div className="pwstats">
                    <div className="pwstat">
                        <Statistic title="Consumption" value={p.used} suffix="MW"/>
                        <span className="sub num">{usePct}% of capacity</span>
                    </div>
                    <div className="pwstat">
                        <Statistic title="Max consumption" value={p.peak} suffix="MW"/>
                        {p.peak > p.cap ? (
                            <span className="sub num" style={{color: C.orange}}>
                                {fmt(p.peak - p.cap)} MW above capacity
                            </span>
                        ) : (
                            <span className="sub num">Within capacity</span>
                        )}
                    </div>
                    <div className="pwstat">
                        <Statistic title="Production" value={Math.round(totalProdMW)} suffix="MW"/>
                        <span className="sub num">{gensOn} of {M.generators.length} generators running</span>
                    </div>
                    <div className="pwstat">
                        <Statistic title="Capacity" value={p.cap} suffix="MW"/>
                        <span className="sub num">{fmt(freeMW)} MW free</span>
                    </div>
                </div>
                <PowerMeter power={p}/>
                <div style={{marginTop: 16, paddingTop: 16, borderTop: `1px solid ${C.border}`}}>
                    <HistoryGate res={res} range={range} go={go}>
                        <PowerGraph
                            data={res.data}
                            info={res.info}
                            hover={hover}
                            setHover={setHover}
                            now={{used: p.used, max: p.peak, cap: p.cap}}
                        />
                    </HistoryGate>
                </div>
            </Card>

            {nets.length > 1 ? (
                <Card size="small" title="Networks" extra={filtered ? <Button size="small" onClick={() => setNetPick([])}>Show all</Button> : null}>
                    <Select
                        mode="multiple"
                        allowClear
                        style={{width: '100%'}}
                        placeholder={`All ${nets.length} networks`}
                        value={[...netIds]}
                        onChange={setNetPick}
                        maxTagCount="responsive"
                        optionFilterProp="search"
                        options={nets.map((n) => ({
                            value: n.id,
                            search: `Circuit ${n.id}`,
                            label: (
                                <Flex align="center" justify="space-between" gap={12}>
                                    <span>Circuit {n.id}</span>
                                    <span className="sub num">
                                        {plural(n.machines, 'machine', 'machines')} · {plural(n.gens, 'generator', 'generators')} · {fmt(n.mw)} MW
                                    </span>
                                </Flex>
                            ),
                        }))}
                    />
                </Card>
            ) : null}

            <Split id="power" cls="wide2" bp={1100} init={46} min={28}>
                <Card
                    size="small"
                    title="Generators"
                    extra={<span className="sub num">{gensOn} of {genList.length} running</span>}
                    styles={{body: {padding: 0}}}
                >
                    <Table
                        size="small"
                        pagination={false}
                        rowKey="key"
                        dataSource={gens}
                        locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No generators yet."/>}}
                        onRow={(g) => {
                            const firstArea = g.units.find((u) => u.areaId)?.areaId;
                            return {
                                tabIndex: 0,
                                style: {cursor: 'pointer'},
                                onClick: () => setGenPick(g.key),
                                onKeyDown: (e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setGenPick(g.key);
                                    }
                                },
                                onContextMenu: withContext([
                                    {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
                                    ...(firstArea ? [{key: 'map', icon: <EnvironmentOutlined/>, label: 'Show on map'}] : []),
                                ], (k) => (k === 'map' ? go('map', 'area:' + firstArea) : setGenPick(g.key))),
                            };
                        }}
                        columns={[
                            {title: 'Type', dataIndex: 'type'},
                            {
                                title: 'Running',
                                key: 'on',
                                render: (_, g) => (
                                    <Flex align="center" gap={6}>
                                        <Mark sev={g.on ? 'producing' : 'idle'} size={10}/>
                                        <span className="num" style={{whiteSpace: 'nowrap'}}>{g.on} / {g.n}</span>
                                    </Flex>
                                ),
                            },
                            {
                                title: 'Load',
                                dataIndex: 'loadPct',
                                align: 'right',
                                responsive: ['sm'],
                                sorter: (a, b) => a.loadPct - b.loadPct,
                                render: (v) => <span className="num">{v}%</span>,
                            },
                            mwCol('Production', 'mw'),
                            {...mwCol('Capacity', 'cap'), responsive: ['md']},
                        ]}
                    />
                </Card>

                <Card
                    size="small"
                    title="Consumption by area"
                    extra={<span className="sub num">{areas.length} areas</span>}
                    styles={{body: {padding: 0}}}
                >
                    <Table
                        size="small"
                        pagination={false}
                        rowKey="key"
                        dataSource={areas}
                        scroll={{y: 420}}
                        locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No area consumption yet."/>}}
                        onRow={(a) => ({
                            tabIndex: 0,
                            style: {cursor: 'pointer'},
                            onClick: () => setAreaPick(a.key),
                            onKeyDown: (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setAreaPick(a.key);
                                }
                            },
                            onContextMenu: withContext([
                                {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
                                {key: 'factory', icon: <BuildOutlined/>, label: 'Open factory'},
                                {key: 'map', icon: <EnvironmentOutlined/>, label: 'Show on map'},
                            ], (k) => {
                                if (k === 'factory') go('overview', 'area:' + a.key);
                                else if (k === 'map') go('map', 'area:' + a.key);
                                else setAreaPick(a.key);
                            }),
                        })}
                        columns={[
                            {
                                title: 'Area',
                                dataIndex: 'name',
                                render: (v, a) => (
                                    <Flex align="center" gap={6}>
                                        {a.unpowered ? <Mark sev="red" size={10} title="No power"/> : null}
                                        <span>{v}</span>
                                        {a.unpowered ? (
                                            <span className="sub num" style={{color: C.red, whiteSpace: 'nowrap'}}>
                                                {a.unpowered} †
                                            </span>
                                        ) : null}
                                    </Flex>
                                ),
                            },
                            mwCol('Consumption', 'mw'),
                            {
                                title: 'Max consumption',
                                key: 'peak',
                                align: 'right',
                                sorter: (a, b) => a.peak - b.peak,
                                render: (_, a) => (
                                    <Flex align="center" gap={8} justify="flex-end">
                                        {narrow ? null : (
                                            <Progress
                                                percent={(a.peak / maxPeak) * 100}
                                                showInfo={false}
                                                size="small"
                                                role="meter"
                                                aria-valuetext={`${fmt(a.peak)} MW`}
                                                strokeColor={C.text3}
                                                railColor={C.border}
                                                style={{width: 112, margin: 0}}
                                            />
                                        )}
                                        <span className="num" style={{whiteSpace: 'nowrap', minWidth: 68, textAlign: 'right'}}>
                                            {fmt(a.peak)} MW
                                        </span>
                                    </Flex>
                                ),
                            },
                        ]}
                    />
                </Card>
            </Split>

            {M.switches.length ? (
                <Card
                    size="small"
                    title="Power switches"
                    className="switches"
                    extra={<span className="sub num">{switchesOn} of {M.switches.length} on</span>}
                    styles={{body: {padding: 0}}}
                >
                    <Table
                        size="small"
                        pagination={false}
                        rowKey="id"
                        dataSource={M.switches}
                        columns={[
                            {title: 'Name', dataIndex: 'name', render: (v) => v || 'Unnamed switch'},
                            {
                                title: 'State',
                                dataIndex: 'on',
                                width: 100,
                                render: (on) => (
                                    <Flex align="center" gap={6}>
                                        <Mark sev={on ? 'producing' : 'idle'} size={10}/>
                                        {on ? 'On' : 'Off'}
                                    </Flex>
                                ),
                            },
                            {title: 'Primary side', dataIndex: 'sideA', render: circuitText},
                            {title: 'Secondary side', dataIndex: 'sideB', render: circuitText},
                            {
                                title: 'Priority',
                                dataIndex: 'priorityNo',
                                width: 120,
                                render: (n, r) => (r.priority ? <Tag>{n != null ? `Priority ${n}` : 'Priority'}</Tag> : <span className="sub">–</span>),
                            },
                            {
                                title: '',
                                key: 'go',
                                width: 44,
                                align: 'right',
                                render: (_, sw) => {
                                    const hit = areaAt(sw.xy);
                                    return hit ? (
                                        <Tooltip title="Show area on map">
                                            <Button
                                                type="text"
                                                size="small"
                                                icon={<EnvironmentOutlined/>}
                                                aria-label={`Show ${sw.name || 'switch'} on map`}
                                                onClick={() => go('map', 'area:' + hit.id)}
                                            />
                                        </Tooltip>
                                    ) : null;
                                },
                            },
                        ]}
                    />
                </Card>
            ) : null}

            {pickedGen ? <GeneratorModal g={pickedGen} M={M} onClose={() => setGenPick(null)} go={go}/> : null}
            {pickedArea ? <AreaPowerModal a={pickedArea} M={M} totalUsed={p.used} onClose={() => setAreaPick(null)} go={go}/> : null}
        </div>
    );
}
