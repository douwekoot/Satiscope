import { useMemo } from 'react';
import { Alert, Button, Card, Empty, Flex, Grid, Progress, Statistic, Table } from 'antd';
import { C } from '../theme.js';
import { useCompanion } from '../companion.jsx';
import { RULES, buildModel, plural } from '../model.jsx';
import { Mark, Split, fmt, isRed } from '../common.jsx';

export function PowerMeter({ power, compact }) {
  const p = power; const pct = (p.used / p.cap) * 100; const peak = (p.peak / p.cap) * 100;
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={p.cap} aria-valuenow={p.used}
      aria-valuetext={`${fmt(p.used)} of ${fmt(p.cap)} MW used, peak ${fmt(p.peak)} MW`}>
      <div className="track"><div className="fill" style={{ width: `${pct}%` }} /><div className="peak" style={{ left: `${peak}%` }} /></div>
      {compact ? null : <div className="scale"><span>0</span><span className="peaklabel" style={{ left: `${peak}%` }}>Peak {fmt(p.peak)}</span><span>{fmt(p.cap)} MW</span></div>}
    </div>
  );
}

export default function Power({ go }) {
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
      <Card size="small" title="Grid" extra={<span className="sub">{p.fuse ? 'A fuse has tripped' : unpowered.length ? `${plural(unpowered.length, 'machine', 'machines')} on no circuit` : 'Every machine is on a circuit'}</span>}>
        <Flex wrap gap={24} style={{ marginBottom: 12 }}>
          <Statistic title="Used now" value={p.used} suffix="MW" />
          <Statistic title="Peak" value={p.peak} suffix="MW" />
          <Statistic title="Capacity" value={p.cap} suffix="MW" />
          <Statistic title="Headroom at peak" value={p.cap - p.peak} suffix="MW" />
        </Flex>
        <PowerMeter power={p} compact={narrow} />
        <Flex className="foot" align="center" justify="space-between" wrap gap={8}>
          <span className="sub">Fuse risk starts when the peak reaches capacity.</span>
          <Button size="small" type="link" onClick={() => go('history')}>Power over time and forecast</Button>
        </Flex>
      </Card>
      <Split id="power" cls="wide2" bp={1600} init={42} min={25}>
        <Card size="small" title="Generators">
          <Table size="small" pagination={false} dataSource={gens} columns={[
            { title: 'Type', dataIndex: 'type' },
            { title: 'Running', key: 'on', render: (_, g) => <Flex align="center" gap={8}><Mark sev={g.on ? 'producing' : 'idle'} size={10} /><span className="num" style={{ whiteSpace: 'nowrap' }}>{g.on} of {g.n}</span></Flex> },
            mwCol('Output', 'mw'), { ...mwCol('Capacity', 'cap'), responsive: ['md'] },
          ]} />
          <div className="sub foot">Idle burners count toward capacity but give nothing until fuelled.</div>
        </Card>
        <Card size="small" title="Use by area">
          <Table size="small" pagination={false} dataSource={areas} columns={[
            { title: 'Area', dataIndex: 'name' }, mwCol('Now', 'mw'),
            { title: 'Peak', key: 'peak', align: 'right', sorter: (a, b) => a.peak - b.peak, render: (_, a) => (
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
