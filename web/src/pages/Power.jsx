// Power: live power grid figures (Consumption, Max consumption, Production, Capacity), forecast, in-game style
// power-over-time graph with battery gauge, generator & area consumption breakdown, and power switches.
import {useMemo, useState} from 'react';
import {Alert, Button, Card, Empty, Flex, Modal, Space, Table, Tag, Tooltip} from 'antd';
import {AimOutlined, BuildOutlined, EyeOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {C} from '../theme.js';
import {fromSave, useCompanion} from '../companion.jsx';
import {RULES, buildModel} from '../model.jsx';
import {DetailLead, Mark, PowerMeter, RefMark, cropBox, fmt} from '../common.jsx';
import {TimeChart} from '../chart.jsx';
import ForecastCard, {limitText, useForecast} from '../forecast.jsx';
import {Figs, useFill, useWide} from '../parts.jsx';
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
    const [box, room] = useFill(); // the chart takes the height the page has left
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
                <div className="graphpanel" ref={box}>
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
                        height={Math.max(160, room - 8)}
                        events={fuse}
                        labels={false}
                        hover={hover}
                        onHover={setHover}
                    />
                </div>
                <div className="plegend">
                    {series.map((s) => (
                        <span key={s.key}>
                            <i style={{background: s.color}}/>
                            {s.label}
                        </span>
                    ))}
                    <span className="sub" style={{marginLeft: 'auto', gap: 16}}>
                        {since ? <span>History since {since}</span> : null}
                        {sampleAt ? <span>{live ? 'Chart until' : 'Last sample'} {sampleAt}</span> : null}
                        {fuse.length ? <span style={{color: C.red}}>▲ fuse tripped †</span> : null}
                    </span>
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
                <Button type="primary" icon={<AimOutlined/>} onClick={() => {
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
                    <Button type="primary" icon={<AimOutlined/>} onClick={() => {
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
    const wide = useWide();
    const fc = useForecast();
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const p = M.power;
    // A save is one moment: what was drawn then, with no fuse state and no history.
    const saved = fromSave(status) || Boolean(status?.world?.away && status.world.from !== 'live');

    if (!p) {
        return (
            <Card size="small">
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={saved ? 'No power circuits in this save.' : 'No power data yet.'}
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
    const toggleNet = (id) => setNetPick(netIds.has(id) ? netPick.filter((x) => x !== id) : [...netPick, id]);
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

    const running = (l) => l.filter((g) => g.state === 'producing').length;
    const gensOn = running(genList);
    // The figures at the top are the whole grid's, whatever network is picked.
    // The grid's own figure: the Alien Power Augmenter and mod power buildings are no generators.
    const totalProdMW = p.prod ?? M.generators.reduce((s, g) => s + ((g.load || 0) / 100) * (g.cap || 0), 0);
    // Add the grid's non-generator power (Alien Power Augmenter, its boost, mod buildings) as one last row when unfiltered.
    const genProdMW = gens.reduce((s, g) => s + g.mw, 0);
    const otherProdMW = totalProdMW - genProdMW;
    const otherRow = !filtered && otherProdMW >= 5 && otherProdMW >= totalProdMW * 0.01 ? {
        key: '__other__',
        type: 'Other sources',
        other: true,
        mw: otherProdMW,
        cap: Math.max(0, (p.cap || 0) - gens.reduce((s, g) => s + g.cap, 0)),
    } : null;
    const genRows = otherRow ? [...gens, otherRow] : gens;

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

    const pinOther = (cmp) => (a, b, order) => (!!a.other !== !!b.other ? (a.other ? 1 : -1) * (order === 'descend' ? -1 : 1) : cmp(a, b));
    const mwCol = (title, key) => ({
        title,
        dataIndex: key,
        align: 'right',
        sorter: pinOther((a, b) => a[key] - b[key]),
        render: (v) => <span className="num" style={{whiteSpace: 'nowrap'}}>{fmt(v)} MW</span>,
    });
    const circuitText = (c) => (c == null ? 'unknown' : `Circuit ${c}`);

    const usePct = p.cap > 0 ? Math.round((p.used / p.cap) * 100) : 0;
    const freeMW = Math.max(0, p.cap - p.used);
    const switchesOn = M.switches.filter((s) => s.on).length;
    const pickedGen = gens.find((g) => g.key === genPick) || null;
    const pickedArea = areas.find((a) => a.key === areaPick) || null;

    return (
        <div className="stack">
            <Figs items={[
                {k: 'u', label: 'Consumption', value: `${fmt(p.used)} MW`, sub: `${usePct}% of capacity`},
                {k: 'm', label: 'Max consumption', value: `${fmt(p.peak)} MW`, sub: p.peak > p.cap ? <span style={{color: C.orange}}>{fmt(p.peak - p.cap)} MW above capacity</span> : null},
                {k: 'p', label: 'Production', value: `${fmt(Math.round(totalProdMW))} MW`, sub: `${running(M.generators)} of ${M.generators.length} generators`},
                {k: 'c', label: 'Capacity', value: `${fmt(p.cap)} MW`, sub: `${fmt(freeMW)} MW free`},
                ...(!saved && fc?.power ? [{k: 'f', label: 'Limit in', value: limitText(fc.power)}] : []),
                ...(!saved && fc?.battery && fc.battery.state !== 'none' ? [{k: 'b', label: 'Batteries', value: `${fmt(fc.battery.pct)}%`}] : []),
            ]}/>
            {!saved && fc?.power && fc.power.level !== 'ok' ? <ForecastCard/> : null}

            {saved ? <Alert type="info" showIcon={false} message="Power figures are from the save. Fuses and history need the Ficsit Remote Monitoring mod."/> : (
                <Card
                    size="small"
                    className="pwgridcard"
                    title={(
                        <Flex align="center" gap={8}>
                            <span>Power over time</span>
                            {p.fuse ? (
                                <Flex align="center" gap={4} style={{color: C.red, fontWeight: 400}}>
                                    <Mark sev="red" size={10}/>Fuse tripped †
                                </Flex>
                            ) : null}
                        </Flex>
                    )}
                    extra={<RangePick range={range} setRange={setRange}/>}
                >
                    <HistoryGate res={res} range={range} go={go}>
                        <PowerGraph
                            data={res.data}
                            info={res.info}
                            hover={hover}
                            setHover={setHover}
                            now={{used: p.used, max: p.peak, cap: p.cap}}
                        />
                    </HistoryGate>
                </Card>
            )}

            <div className="pgthree">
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
                        dataSource={genRows}
                        locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No generators yet."/>}}
                        onRow={(g) => {
                            if (g.other) return {};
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
                                    ...(firstArea ? [{key: 'map', icon: <AimOutlined/>, label: 'Show on map'}] : []),
                                ], (k) => (k === 'map' ? go('map', 'area:' + firstArea) : setGenPick(g.key))),
                            };
                        }}
                        columns={[
                            {title: 'Type', dataIndex: 'type'},
                            {
                                title: 'Running',
                                key: 'on',
                                render: (_, g) => (g.other ? <span className="sub">–</span> : (
                                    <Flex align="center" gap={6}>
                                        <Mark sev={g.on ? 'producing' : 'idle'} size={10}/>
                                        <span className="num" style={{whiteSpace: 'nowrap'}}>{g.on} / {g.n}</span>
                                    </Flex>
                                )),
                            },
                            {
                                title: 'Load',
                                dataIndex: 'loadPct',
                                align: 'right',
                                responsive: ['sm'],
                                sorter: pinOther((a, b) => a.loadPct - b.loadPct),
                                render: (v, g) => (g.other ? <span className="sub">–</span> : <span className="num">{v}%</span>),
                            },
                            mwCol('Production', 'mw'),
                            ...(wide ? [mwCol('Capacity', 'cap')] : []),
                        ]}
                    />
                </Card>

                {nets.length > 1 ? (
                    <Card size="small" title="Networks" styles={{body: {padding: 0}}}
                          extra={filtered ? <Button size="small" type="text" onClick={() => setNetPick([])}>Show all</Button>
                              : <span className="sub num">{nets.length}</span>}>
                        <Table size="small" pagination={false} rowKey="id" dataSource={nets}
                               rowClassName={(n) => (netIds.has(n.id) ? 'picked' : '')}
                               onRow={(n) => ({
                                   tabIndex: 0, style: {cursor: 'pointer'}, 'aria-selected': netIds.has(n.id), onClick: () => toggleNet(n.id),
                                   onKeyDown: (e) => {
                                       if (e.key === 'Enter' || e.key === ' ') {
                                           e.preventDefault();
                                           toggleNet(n.id);
                                       }
                                   },
                               })}
                               columns={[
                                   {title: 'Network', key: 'n', render: (_, n) => `Circuit ${n.id}`},
                                   {title: 'Machines', dataIndex: 'machines', align: 'right', render: (v) => <span className="num">{v}</span>},
                                   {title: 'Generators', dataIndex: 'gens', align: 'right', render: (v) => <span className="num">{v}</span>},
                                   mwCol('Consumption', 'mw'),
                               ]}/>
                    </Card>
                ) : null}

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
                                {key: 'map', icon: <AimOutlined/>, label: 'Show on map'},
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
                            mwCol(wide ? 'Max consumption' : 'Max', 'peak'),
                        ]}
                    />
                </Card>
            </div>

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
                                                icon={<AimOutlined/>}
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
