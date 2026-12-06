import {useMemo, useState} from 'react';
import {Alert, Button, Card, Descriptions, Empty, Flex, Grid, Modal, Progress, Statistic, Table, Tag} from 'antd';
import {EyeOutlined, ProfileOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {C} from '../theme.js';
import {fromSave, useCompanion} from '../companion.jsx';
import {RULES, buildModel, plural} from '../model.jsx';
import {Mark, Split, fmt, isRed} from '../common.jsx';
import {TimeChart} from '../chart.jsx';
import ForecastCard, {forecastClause, useForecast} from '../forecast.jsx';
import {HistoryGate, RangePick, S, gapOf, lastOf, useHistory, useRange} from '../history.jsx';

export function PowerMeter({power, compact}) {
    const p = power;
    const pct = p.cap > 0 ? Math.min(100, (p.used / p.cap) * 100) : 0;
    const peak = p.cap > 0 ? Math.min(100, (p.peak / p.cap) * 100) : 0; // beyond capacity the marker stops at the end of the track
    return (
        <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={p.cap} aria-valuenow={p.used}
             aria-valuetext={`Consumption ${fmt(p.used)} MW of ${fmt(p.cap)} MW capacity, max consumption ${fmt(p.peak)} MW`}>
            <div className="track">
                <div className="fill" style={{width: `${pct}%`}}/>
                <div className="peak" style={{left: `calc(${peak}% - ${peak >= 100 ? 2 : 0}px)`}}/>
            </div>
            {compact ? null : (
                <>
                    <div className="scale">
                        <span>0</span>
                        <span>Capacity {fmt(p.cap)} MW</span>
                    </div>
                    {/* Own row under the scale so the label never meets Capacity; it sits left of its marker when the marker is far right. */}
                    <div className="scale" style={{marginTop: 0, height: 18}}>
            <span
                className="peaklabel"
                style={peak > 50
                    ? {right: `${Math.max(0, 100 - Math.min(peak, 100))}%`, transform: 'none'}
                    : {left: `${peak}%`, transform: 'none'}}
            >
              Max consumption {fmt(p.peak)} MW
            </span>
                    </div>
                </>
            )}
        </div>
    );
}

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
        ].filter((s) => (s.values || []).some((x) => x != null)),
        [v],
    ); // max consumption is blank in samples saved before it was recorded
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
                        to={data.to}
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
                    {fuse.length ? <span className="sub">▲ fuse tripped</span> : null}
                </div>
            </div>
            {pct != null ? (
                <div className="gauge" role="img" aria-label={`Battery charge ${fmt(pct)}%`}>
                    <div className="cells">{[4, 3, 2, 1, 0].map((i) => <i key={i}
                                                                          className={i < lit ? 'on' : ''}/>)}</div>
                    <div className="gpct num">{fmt(pct)}%</div>
                    <span className="sub">Batteries</span>
                </div>
            ) : null}
        </div>
    );
}

export default function Power({go}) {
    const [range, setRange] = useRange();
    const res = useHistory(range);
    const [hover, setHover] = useState(null);
    const [detail, setDetail] = useState(null); // { title, rows: [[label, value]] } in the centred Modal
    const narrow = !Grid.useBreakpoint().md;
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const p = M.power;
    const fc = useForecast();
    if (!p) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                             description={fromSave(status) ? 'Live data only. Power needs the Ficsit Remote Monitoring mod.' : 'No power data yet.'}/></Card>;
    const unpowered = M.machines.filter((m) => m.state === 'unpowered');
    const gens = Object.values(M.generators.reduce((acc, g) => {
        const t = acc[g.name] || (acc[g.name] = {
            key: g.name,
            type: g.name,
            n: 0,
            on: 0,
            mw: 0,
            cap: 0,
        });
        t.n++;
        if (g.state === 'producing') t.on++;
        t.mw += (g.load / 100) * g.cap;
        t.cap += g.cap;
        return acc;
    }, {}));
    const areas = M.areas
        .filter((a) => a.mw || a.peakMw)
        .map((a) => ({key: a.id, name: a.name, mw: a.mw, peak: a.peakMw}))
        .sort((a, b) => b.peak - a.peak);
    const maxPeak = Math.max(1, ...areas.map((a) => a.peak));
    const mwCol = (title, key) => ({
        title,
        dataIndex: key,
        align: 'right',
        sorter: (a, b) => a[key] - b[key],
        render: (v) => <span className="num" style={{whiteSpace: 'nowrap'}}>{fmt(v)} MW</span>,
    });
    const circuitText = (c) => (c == null ? 'unknown' : `circuit ${c}`);
    const openOnly = (title, rows) => withContext(
        [{key: 'open', icon: <EyeOutlined/>, label: 'Open details'}],
        () => setDetail({title, rows}),
    );
    return (
        <div className="stack">
            <Modal open={!!detail} title={detail?.title} centered footer={null} onCancel={() => setDetail(null)}>
                <Descriptions
                    size="small"
                    column={1}
                    items={(detail?.rows || []).map(([label, value], i) => ({
                        key: i,
                        label,
                        children: <span className="num">{value}</span>,
                    }))}
                />
            </Modal>
            {/* One sentence leads the page: the power problems (Dashboard words) and the forecast together, so they cannot contradict. */}
            {(() => {
                const problems = [
                    ...M.issues.filter((i) => /^(fuse|battery)-/.test(i.key)),
                    ...(unpowered.length ? [{
                        key: M.issues.find((i) => i.key.startsWith('np-'))?.key,
                        sev: 'red',
                        mark: '†',
                        title: 'No power',
                        where: plural(new Set(unpowered.map((x) => x.area)).size, 'area', 'areas'),
                        rule: RULES.noPower(unpowered.length),
                    }] : []),
                ];
                const lvl = fc ? fc.power.level : null;
                const clause = fc ? forecastClause(fc) : null;
                if (problems.length) {
                    const worst = problems.find((i) => isRed(i.sev)) || problems[0];
                    return (
                        <Alert
                            type={problems.some((i) => isRed(i.sev)) ? 'error' : 'warning'}
                            showIcon={false}
                            title={(
                                <Flex align="center" justify="space-between" wrap gap={8}
                                      onContextMenu={withContext([{
                                          key: 'open',
                                          icon: <ProfileOutlined/>,
                                          label: 'Open in problems'
                                      }], () => go('dashboard', worst.key))}>
                                    <Flex align="center" gap={8}><Mark sev={worst.sev}/><span>
                  {problems.map((i) => <span
                      key={i.key}><b>{i.title}{i.mark ? ` ${i.mark}` : ''}, {i.where}. </b>{i.rule} </span>)}
                </span></Flex>
                                    <Button size="small" onClick={() => go('dashboard', worst.key)}>Open in
                                        problems</Button>
                                </Flex>
                            )}
                        />
                    );
                }
                if (fc && lvl === 'ok') return <Flex align="center" gap={8}><Mark sev="producing" size={10}/><span><b>Power is on track:</b> {clause}.</span></Flex>;
                return null;
            })()}
            <ForecastCard lead/>
            <Card size="small" title={<Flex align="center" gap={12} wrap><span>Grid</span>{fc ? <span className="sub">Forecast: {forecastClause(fc)}.</span> : null}</Flex>}
                  extra={<RangePick range={range} setRange={setRange}/>}>
                <Flex wrap gap={24} style={{marginBottom: 12}}>
                    <Statistic title="Consumption" value={p.used} suffix="MW"/>
                    <Statistic title="Max consumption" value={p.peak} suffix="MW"/>
                    <Statistic title="Capacity" value={p.cap} suffix="MW"/>
                </Flex>
                <PowerMeter power={p} compact/>
                <div style={{marginTop: 16, paddingTop: 16, borderTop: `1px solid ${C.border}`}}>
                    <HistoryGate res={res} range={range} go={go}>
                        <PowerGraph data={res.data} info={res.info} hover={hover} setHover={setHover}
                                    now={{used: p.used, max: p.peak, cap: p.cap}}/>
                    </HistoryGate>
                </div>
            </Card>
            <Split id="power" cls="wide2" bp={1600} init={42} min={25}>
                <Card size="small" title="Generators">
                    <Table size="small" pagination={false} dataSource={gens}
                           onRow={(g) => {
                               const rows = [
                                   ['Running', `${g.on} of ${g.n}`],
                                   ['Production', `${fmt(g.mw)} MW`],
                                   ['Capacity', `${fmt(g.cap)} MW`],
                               ];
                               return {
                                   tabIndex: 0,
                                   style: {cursor: 'pointer'},
                                   onClick: () => setDetails({title: g.type, rows}),
                                   onKeyDown: (e) => {
                                       if (e.key === 'Enter' || e.key === ' ') {
                                           e.preventDefault();
                                           setDetails({title: g.type, rows});
                                       }
                                   },
                                   onContextMenu: openOnly(g.type, rows),
                               };
                           }}
                           columns={[
                               {title: 'Type', dataIndex: 'type'},
                               {
                                   title: 'Running',
                                   key: 'on',
                                   render: (_, g) => (
                                       <Flex align="center" gap={8}>
                                           <Mark sev={g.on ? 'producing' : 'idle'} size={10}/>
                                           <span className="num" style={{whiteSpace: 'nowrap'}}>{g.on} of {g.n}</span>
                                       </Flex>
                                   ),
                               },
                               mwCol('Production', 'mw'),
                               {...mwCol('Capacity', 'cap'), responsive: ['md']},
                           ]}/>
                </Card>
                <Card size="small" title="Consumption by area">
                    <Table size="small" pagination={false} dataSource={areas}
                           onRow={(a) => {
                               const rows = [
                                   ['Consumption', `${fmt(a.mw)} MW`],
                                   ['Max consumption', `${fmt(a.peak)} MW`],
                               ];
                               return {
                                   tabIndex: 0,
                                   style: {cursor: 'pointer'},
                                   onClick: () => setDetails({title: a.name, rows}),
                                   onKeyDown: (e) => {
                                       if (e.key === 'Enter' || e.key === ' ') {
                                           e.preventDefault();
                                           setDetails({title: a.name, rows});
                                       }
                                   },
                                   onContextMenu: openOnly(a.name, rows),
                               };
                           }}
                           columns={[
                               {title: 'Area', dataIndex: 'name'},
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
                                                   style={{width: 160, margin: 0}}
                                               />
                                           )}
                                           <span className="num"
                                                 style={{whiteSpace: 'nowrap', minWidth: 64, textAlign: 'right'}}>
                    {fmt(a.peak)} MW
                  </span>
                                       </Flex>
                                   ),
                               },
                           ]}/>
                </Card>
            </Split>
            {M.switches.length ? (
                <Card size="small" title="Power switches" className="switches">
                    <Table size="small" pagination={false} rowKey="id" dataSource={M.switches}
                           columns={[
                               {title: 'Name', dataIndex: 'name', render: (v) => v || 'Unnamed switch'},
                               {
                                   title: 'State', dataIndex: 'on', width: 96,
                                   render: (on) => <Flex align="center" gap={6}><Mark sev={on ? 'producing' : 'idle'} size={10}/>{on ? 'On' : 'Off'}</Flex>
                               },
                               {title: 'Primary side', dataIndex: 'sideA', render: circuitText},
                               {title: 'Secondary side', dataIndex: 'sideB', render: circuitText},
                               {
                                   title: 'Priority', dataIndex: 'priorityNo', width: 110,
                                   render: (n, r) => (r.priority ? <Tag>{n != null ? `Priority ${n}` : 'Priority'}</Tag> : null)
                               },
                           ]}/>
                </Card>
            ) : null}
        </div>
    );
}
