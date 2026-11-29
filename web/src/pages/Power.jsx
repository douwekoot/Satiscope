import { useMemo, useState } from 'react';
import { Alert, Button, Card, Empty, Flex, Grid, Progress, Statistic, Table } from 'antd';
import { C } from '../theme.js';
import { useCompanion } from '../companion.jsx';
import { RULES, buildModel, plural } from '../model.jsx';
import { Mark, Split, fmt, isRed } from '../common.jsx';
import { TimeChart } from '../chart.jsx';
import ForecastCard from '../forecast.jsx';
import { HistoryGate, RangePick, S, gapOf, lastOf, useHistory, useRange } from '../history.jsx';

export function PowerMeter({ power, compact }) {
  const p = power; const pct = (p.used / p.cap) * 100; const peak = (p.peak / p.cap) * 100;
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={p.cap} aria-valuenow={p.used}
      aria-valuetext={`Consumption ${fmt(p.used)} MW of ${fmt(p.cap)} MW capacity, max consumption ${fmt(p.peak)} MW`}>
      <div className="track"><div className="fill" style={{ width: `${pct}%` }} /><div className="peak" style={{ left: `${peak}%` }} /></div>
      {compact ? null : <div className="scale"><span>0</span><span className="peaklabel" style={{ left: `${peak}%` }}>Max consumption {fmt(p.peak)}</span><span>Capacity {fmt(p.cap)} MW</span></div>}
    </div>
  );
}

/* Power over time in the look of the game's power graph: plain lines on a dark panel, a legend with the live values
   underneath, a segmented battery gauge beside it. Line colours follow the game, not the app palette (the one exception). */
const GAME = { used: '#e8923a', cap: '#c8c8c8' };
function PowerGraph({ data, info, hover, setHover }) {
  const { t } = data; const v = data.series;
  const gapMs = gapOf(data, info);
  const fuse = useMemo(() => t.filter((_, i) => v.fuseTripped?.[i] && !v.fuseTripped[i - 1]).map((x) => ({ t: x })), [t, v]);
  const series = useMemo(() => [
    S('used', 'Consumption', v.powerUsedMW, GAME.used, 'solid', 'none', { unit: ' MW' }),
    S('cap', 'Capacity', v.powerCapacityMW, GAME.cap, 'solid', 'none', { step: true, unit: ' MW' }),
  ], [v]);
  const bi = lastOf(v.batteryPct); const pct = bi >= 0 ? v.batteryPct[bi] : null;
  const lit = pct == null ? 0 : Math.ceil(pct / 20);
  return (
    <div className="pgraph">
      <div className="pmain">
        <div className="graphpanel">
          <TimeChart id="power" label="Power consumption and capacity in MW over time" series={series} t={t} from={data.from} to={data.to} gapMs={gapMs}
            unit=" MW" digits={0} height={240} events={fuse} labels={false} hover={hover} onHover={setHover} />
        </div>
        <div className="plegend">
          {series.map((s) => { const i = lastOf(s.values); return <span key={s.key}><i style={{ background: s.color }} />{s.label} <b className="num" style={{ color: s.color }}>{i >= 0 ? fmt(s.values[i]) : '–'} MW</b></span>; })}
          {fuse.length ? <span className="sub">▲ fuse tripped</span> : null}
        </div>
      </div>
      {pct != null ? (
        <div className="gauge" role="img" aria-label={`Battery charge ${fmt(pct)}%`}>
          <div className="cells">{[4, 3, 2, 1, 0].map((i) => <i key={i} className={i < lit ? 'on' : ''} />)}</div>
          <div className="gpct num">{fmt(pct)}%</div>
          <span className="sub">Batteries</span>
        </div>
      ) : null}
    </div>
  );
}

export default function Power({ go }) {
  const [range, setRange] = useRange();
  const res = useHistory(range);
  const [hover, setHover] = useState(null);
  const narrow = !Grid.useBreakpoint().md;
  const { live, status } = useCompanion();
  const M = useMemo(() => buildModel(live, status), [live, status]);
  const p = M.power;
  if (!p) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No power data yet." /></Card>;
  const unpowered = M.machines.filter((m) => m.state === 'unpowered');
  const gens = Object.values(M.generators.reduce((acc, g) => {
    const t = acc[g.name] || (acc[g.name] = { key: g.name, type: g.name, n: 0, on: 0, mw: 0, cap: 0 });
    t.n++; if (g.state === 'producing') t.on++; t.mw += (g.load / 100) * g.cap; t.cap += g.cap; return acc;
  }, {}));
  const areas = M.areas.filter((a) => a.mw || a.peakMw).map((a) => ({ key: a.id, name: a.name, mw: a.mw, peak: a.peakMw })).sort((a, b) => b.peak - a.peak);
  const maxPeak = Math.max(1, ...areas.map((a) => a.peak));
  const mwCol = (title, key) => ({ title, dataIndex: key, align: 'right', sorter: (a, b) => a[key] - b[key], render: (v) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{fmt(v)} MW</span> });
  return (
    <div className="stack">
      {/* Power problems first, in the Dashboard's words; each opens its problem there. */}
      {[...M.issues.filter((i) => /^(fuse|battery)-/.test(i.key)),
        ...(unpowered.length ? [{ key: M.issues.find((i) => i.key.startsWith('np-'))?.key, sev: 'red', mark: '†', title: 'No power', where: plural(new Set(unpowered.map((x) => x.area)).size, 'area', 'areas'), rule: RULES.noPower(unpowered.length) }] : []),
      ].map((i) => (
        <Alert key={i.key} type={isRed(i.sev) ? 'error' : 'warning'} showIcon={false} title={(
          <Flex align="center" justify="space-between" wrap gap={8}>
            <Flex align="center" gap={8}><Mark sev={i.sev} /><span><b>{i.title}{i.mark ? ` ${i.mark}` : ''}, {i.where}. </b>{i.rule}</span></Flex>
            <Button size="small" onClick={() => go('dashboard', i.key)}>Open in problems</Button>
          </Flex>
        )} />
      ))}
      <Card size="small" title="Grid">
        <Flex wrap gap={24} style={{ marginBottom: 12 }}>
          <Statistic title="Consumption" value={p.used} suffix="MW" />
          <Statistic title="Max consumption" value={p.peak} suffix="MW" />
          <Statistic title="Capacity" value={p.cap} suffix="MW" />
        </Flex>
        <PowerMeter power={p} compact={narrow} />
      </Card>
      <ForecastCard />
      <Card size="small" title="Power over time" extra={<RangePick range={range} setRange={setRange} />}>
        <HistoryGate res={res} range={range} go={go}><PowerGraph data={res.data} info={res.info} hover={hover} setHover={setHover} /></HistoryGate>
      </Card>
      <Split id="power" cls="wide2" bp={1600} init={42} min={25}>
        <Card size="small" title="Generators">
          <Table size="small" pagination={false} dataSource={gens} columns={[
            { title: 'Type', dataIndex: 'type' },
            { title: 'Running', key: 'on', render: (_, g) => <Flex align="center" gap={8}><Mark sev={g.on ? 'producing' : 'idle'} size={10} /><span className="num" style={{ whiteSpace: 'nowrap' }}>{g.on} of {g.n}</span></Flex> },
            mwCol('Production', 'mw'), { ...mwCol('Capacity', 'cap'), responsive: ['md'] },
          ]} />
        </Card>
        <Card size="small" title="Consumption by area">
          <Table size="small" pagination={false} dataSource={areas} columns={[
            { title: 'Area', dataIndex: 'name' }, mwCol('Consumption', 'mw'),
            { title: 'Max consumption', key: 'peak', align: 'right', sorter: (a, b) => a.peak - b.peak, render: (_, a) => (
              <Flex align="center" gap={8} justify="flex-end">
                {narrow ? null : <Progress percent={(a.peak / maxPeak) * 100} showInfo={false} size="small" strokeColor={C.text3} style={{ width: 160, margin: 0 }} />}
                <span className="num" style={{ whiteSpace: 'nowrap', minWidth: 64, textAlign: 'right' }}>{fmt(a.peak)} MW</span>
              </Flex>
            ) },
          ]} />
        </Card>
      </Split>
    </div>
  );
}
