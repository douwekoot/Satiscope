// History: power, machines and storage over time from GET /api/history (docs/client-api.md), with the power forecast.
// Range 1 h / 24 h / 7 d (saved as sc-history-range), polled every 30 s. Charts are hand-drawn SVG (chart.jsx) and share
// one crosshair. Gaps (game closed or paused) break the lines.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Empty, Flex, Segmented, Skeleton, Typography } from 'antd';
import { SettingOutlined } from '@ant-design/icons';
import { C } from '../theme.js';
import { Split, fmt } from '../common.jsx';
import { useStore } from '../store.js';
import { Legend, TimeChart } from '../chart.jsx';
import ForecastCard from '../forecast.jsx';

const RANGES = { '1h': { ms: 3600e3, step: 60, label: '1 h' }, '24h': { ms: 86400e3, step: 300, label: '24 h' }, '7d': { ms: 7 * 86400e3, step: 1800, label: '7 d' } };
const METRICS = ['powerUsedMW', 'powerCapacityMW', 'batteryPct', 'fuseTripped', 'machinesTotal', 'machinesProducing', 'machinesBlocked',
  'machinesIdle', 'machinesUnpowered', 'storageFull', 'topItem', 'topItemNetPerMin'];
const POLL_MS = 30000;

/* { state: 'loading' | 'off' | 'none' | 'error' | 'ok', info, data } */
function useHistory(range) {
  const [res, setRes] = useState({ state: 'loading' });
  const load = useCallback(async () => {
    const r = RANGES[range]; const to = Date.now(); const from = to - r.ms;
    try {
      const [info, hist] = await Promise.all([
        fetch('/api/history/info').then((x) => (x.ok ? x.json() : null)),
        fetch(`/api/history?from=${from}&to=${to}&step=${r.step}&metrics=${METRICS.join(',')}`).then(async (x) => ({ status: x.status, body: x.ok ? await x.json() : null })),
      ]);
      if (hist.status === 503) { setRes({ state: 'none' }); return; }
      if (!hist.body) { setRes({ state: 'error' }); return; }
      setRes({ state: info && info.active === false && !hist.body.t.length ? 'off' : 'ok', info, data: { ...hist.body, from, to } });
    } catch { setRes((old) => (old.state === 'ok' ? old : { state: 'error' })); }
  }, [range]);
  useEffect(() => {
    setRes((old) => (old.state === 'ok' ? old : { state: 'loading' }));
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [load]);
  return res;
}

const S = (key, label, values, color, line, marker, extra = {}) => ({ key, label, values, color, line, marker, ...extra });

function Charts({ data, info, hover, setHover }) {
  const { t } = data; const v = data.series;
  // A jump of more than two buckets (or two samples) means the game was off or paused: break the line there.
  const gapMs = Math.max(data.stepSeconds || 60, info?.sampleSeconds || 60) * 2500;
  const fuse = useMemo(() => t.filter((_, i) => v.fuseTripped?.[i] && !v.fuseTripped[i - 1]).map((x) => ({ t: x })), [t, v]);
  const hasBat = (v.batteryPct || []).some((x) => x != null);
  const total = Math.max(0, ...(v.machinesTotal || []).filter((x) => x != null));
  const common = { t, from: data.from, to: data.to, gapMs, hover, onHover: setHover };
  const power = [S('used', 'Used', v.powerUsedMW, C.text2, 'solid', 'circle', { unit: ' MW' }), S('cap', 'Capacity', v.powerCapacityMW, C.text3, 'dashed', 'square', { step: true, unit: ' MW' })];
  const bat = [S('bat', 'Charge', v.batteryPct, C.text2, 'solid', 'circle', { unit: '%' })];
  const mach = [
    S('prod', 'Producing', v.machinesProducing, C.text2, 'solid', 'circle', { digits: 0 }),
    S('blk', 'Backed up', v.machinesBlocked, C.text3, 'dashed', 'ring'),
    S('idle', 'Idle', v.machinesIdle, '#7d7d83', 'dotted', 'square'),
    S('unp', 'No power †', v.machinesUnpowered, C.red, 'solid', 'triangle'),
  ];
  const top = [S('top', 'Net', v.topItemNetPerMin, C.text2, 'solid', 'circle', { unit: '/min', signed: true, name: (i) => v.topItem?.[i] || 'Net' })];
  const store = [S('full', 'Full', v.storageFull, C.text2, 'solid', 'square', { step: true })];
  const last = (arr) => { for (let i = (arr || []).length - 1; i >= 0; i--) if (arr[i] != null) return i; return -1; };
  const ti = last(v.topItemNetPerMin);

  return (
    <>
      <Card size="small" title="Power" extra={<Flex gap={16} wrap align="center"><Legend series={power} />{fuse.length ? <span className="sub">▲ fuse tripped</span> : null}</Flex>}>
        <TimeChart id="power" label="Power used and capacity in MW over time" series={power} unit=" MW" digits={0} height={220} events={fuse} {...common} />
        <div className="minor">
          <Flex justify="space-between" align="baseline" wrap gap={8}><span className="ktitle">Battery charge</span>{hasBat ? <Legend series={bat} /> : null}</Flex>
          {hasBat
            ? <TimeChart id="bat" label="Battery charge in percent over time" series={bat} yMax={100} unit="%" digits={0} height={110} {...common} />
            : <Typography.Text type="secondary">No batteries in this range.</Typography.Text>}
        </div>
      </Card>
      <Split id="history" cls="wide2" bp={1600} init={60} min={30}>
        <Card size="small" title="Machines" extra={<Legend series={mach} />}>
          <TimeChart id="mach" label="Machines producing, backed up, idle and without power over time" series={mach} yMax={total || undefined} digits={0} height={220} {...common} />
          <div className="minor">
            <Flex justify="space-between" align="baseline" wrap gap={8}>
              <span className="ktitle">Biggest net rate{ti >= 0 ? <span className="sub"> · now {v.topItem?.[ti]} {v.topItemNetPerMin[ti] > 0 ? '+' : ''}{fmt(v.topItemNetPerMin[ti], 1)}/min</span> : null}</span>
              <span className="sub">per minute, + surplus, − short</span>
            </Flex>
            <TimeChart id="top" label="Net rate of the item with the biggest surplus or shortfall, per minute" series={top} symmetric digits={1} height={110} {...common} />
          </div>
        </Card>
        <Card size="small" title="Storage full" extra={<span className="sub">containers at 95% or more</span>}>
          <TimeChart id="store" label="Storage containers full over time" series={store} digits={0} height={220} {...common} />
          <div className="sub foot">Rising steps mean a line is backing up into storage.</div>
        </Card>
      </Split>
    </>
  );
}

export default function History({ go }) {
  const [range, setRange] = useStore('sc-history-range', '24h');
  const r = RANGES[range] ? range : '24h';
  const res = useHistory(r);
  const [hover, setHover] = useState(null);
  const n = res.data?.t.length ?? 0;
  const every = res.info?.sampleSeconds ? (res.info.sampleSeconds === 60 ? 'once a minute' : `every ${fmt(res.info.sampleSeconds)} s`) : null;
  const toSettings = <Button icon={<SettingOutlined />} onClick={() => go('settings')}>Open Settings</Button>;

  let body;
  if (res.state === 'loading') body = <Card size="small"><Skeleton active paragraph={{ rows: 6 }} /></Card>;
  else if (res.state === 'none') body = <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Saved history is not available in this companion. It needs Node 22.13 or later." /></Card>;
  else if (res.state === 'off') body = <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="History is off. Turn it on in Settings to record power, machines and storage over time.">{toSettings}</Empty></Card>;
  else if (res.state === 'error') body = <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Could not read the history. It tries again in 30 seconds." /></Card>;
  else if (!n) body = <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Nothing recorded in the last ${RANGES[r].label}. History fills in while the game runs.`} /></Card>;
  else {
    body = (
      <>
        {n < 3 ? <Alert type="info" showIcon={false} title={`Only ${n} ${n === 1 ? 'sample' : 'samples'} so far. The charts fill in as the game runs${every ? `, ${every}` : ''}.`} /> : null}
        <Charts data={res.data} info={res.info} hover={hover} setHover={setHover} />
      </>
    );
  }

  return (
    <div className="stack history">
      <Flex align="center" gap={12} wrap>
        <Segmented value={r} onChange={setRange} options={Object.entries(RANGES).map(([value, x]) => ({ value, label: x.label }))} aria-label="Time range" />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {res.info ? `Sampled ${every || 'regularly'}, kept for ${fmt(res.info.retentionDays)} days. ` : ''}Gaps are times the game was closed or paused.
        </Typography.Text>
      </Flex>
      <ForecastCard />
      {body}
    </div>
  );
}
