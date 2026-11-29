// Trains: counts per state, the train list with a detail panel (built like the Dashboard detail), and the stations.
import { useMemo, useState } from 'react';
import { Button, Card, Empty, Flex, Statistic, Table, Tooltip } from 'antd';
import { AimOutlined, EnvironmentOutlined } from '@ant-design/icons';
import { useCompanion } from '../companion.jsx';
import { RULES, buildModel } from '../model.jsx';
import { DetailLead, MapCrop, Mark, RefMark, Split, cropBox } from '../common.jsx';

const trainState = (t) => (t.derailed ? 'derailed' : t.speed > 0 ? 'moving' : t.docked ? 'docked' : 'stopped');
/* [mark, label, reference mark] per state: shapes as on the map (filled arrow, grey square, hatched §, red ‡). */
const TSTATE = { derailed: ['derailed', 'Derailed', '‡'], stopped: ['hatch', 'Stopped', '§'], docked: ['docked', 'Docked'], moving: ['producing', 'Moving'] };
const ORDER = ['derailed', 'stopped', 'docked', 'moving'];

export default function Trains({ go }) {
  const { live, status } = useCompanion();
  const M = useMemo(() => buildModel(live, status), [live, status]);
  const TRAINS = useMemo(() => M.trains.map((t) => ({ ...t, key: t.id, st: trainState(t) })).sort((a, b) => ORDER.indexOf(a.st) - ORDER.indexOf(b.st)), [M]);
  const [sel, setSel] = useState(null);
  if (!TRAINS.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No trains yet. Trains show here once the game reports them." /></Card>;
  const t = TRAINS.find((x) => x.key === sel) || TRAINS[0];
  const n = (st) => TRAINS.filter((x) => x.st === st).length;
  const stations = M.stations.map((s) => ({ key: s.name, name: s.name, xy: s.xy, heading: TRAINS.filter((x) => x.to === s.name).length, docked: TRAINS.filter((x) => x.to === s.name && x.st === 'docked').length }))
    .sort((a, b) => b.heading - a.heading || a.name.localeCompare(b.name));
  const [mk, label, ref] = TSTATE[t.st];
  // The crop takes in the station the train is heading to, so it shows the track between them.
  const dest = M.stations.find((s) => s.name === t.to);
  const detail = {
    sev: mk, where: `${t.name}, on the way to ${t.to}`,
    rule: t.st === 'stopped' ? RULES.stopped : t.st === 'derailed' ? RULES.derailed : null,
    items: [{ key: 's', label: 'State', children: label }, { key: 'v', label: 'Speed', children: `${Math.round(t.speed)} km/h` }, { key: 'h', label: 'Heading to', children: t.to }],
  };
  return (
    <div className="stack">
      <Card size="small" className="topgrid" styles={{ body: { padding: 0, display: 'flex', flexWrap: 'wrap' } }}>
        {ORDER.slice().reverse().map((k) => (
          <Card.Grid key={k} hoverable={false} style={{ flex: '1 1 150px', width: 'auto', padding: '12px 16px' }}>
            <Statistic title={<Flex align="center" gap={6}><Mark sev={TSTATE[k][0]} size={10} />{TSTATE[k][1]}{TSTATE[k][2] ? ` ${TSTATE[k][2]}` : ''}</Flex>} value={n(k)} suffix={`/ ${TRAINS.length}`} />
          </Card.Grid>
        ))}
      </Card>
      <Split id="trains" cls="split" bp={1100} init={50} min={25}>
        <Card size="small" title="Trains">
          <Table size="small" pagination={false} rowKey="key" dataSource={TRAINS}
            onRow={(r) => ({ onClick: () => setSel(r.key), className: r.key === t.key ? 'picked' : '', style: { cursor: 'pointer' } })}
            columns={[
              { title: 'Train', dataIndex: 'name', render: (v, r) => <span style={{ fontWeight: r.key === t.key ? 600 : 400 }}>{v}</span> },
              { title: 'State', dataIndex: 'st', render: (st) => <Flex align="center" gap={6}><Mark sev={TSTATE[st][0]} size={10} />{TSTATE[st][1]}<RefMark m={TSTATE[st][2]} sev={TSTATE[st][0]} /></Flex> },
              { title: 'Heading to', dataIndex: 'to', responsive: ['md'] },
              { title: 'Speed', dataIndex: 'speed', align: 'right', render: (v) => <span className="num">{Math.round(v)} km/h</span> },
            ]} />
        </Card>
        <Card size="small" className="detail" title={<Flex align="center" gap={8}><Mark sev={mk} />{t.name}<RefMark m={ref} sev={mk} /></Flex>}
          extra={<Button size="small" type="primary" icon={<AimOutlined />} onClick={() => go('map', `train-${t.id}`)}>Show on map</Button>}>
          <div className="dbody">
            <DetailLead s={detail} />
            <div className="crop dcrop"><MapCrop M={M} trains={[t]} box={cropBox(dest ? [t.xy, dest.xy] : [t.xy], 60)} label={`Map around ${t.name}`} /></div>
          </div>
        </Card>
      </Split>
      <Card size="small" title="Stations">
        <Table size="small" pagination={false} rowKey="key" dataSource={stations} columns={[
          { title: 'Station', dataIndex: 'name' },
          { title: 'Trains heading there', dataIndex: 'heading', align: 'right', render: (v) => <span className="num">{v || '–'}</span> },
          { title: 'Docked now', dataIndex: 'docked', align: 'right', render: (v) => <span className="num">{v || '–'}</span> },
          { title: '', key: 'go', width: 44, render: (_, r) => <Tooltip title="Show on map"><Button type="text" size="small" icon={<EnvironmentOutlined />} aria-label={`Show ${r.name} on the map`} onClick={() => go('map', `station:${r.name}`)} /></Tooltip> },
        ]} />
        <div className="sub foot">Round-trip times and cargo per train are not tracked yet.</div>
      </Card>
    </div>
  );
}
