import { useMemo, useState } from 'react';
import { Alert, Button, Card, Descriptions, Empty, Flex, Statistic, Table } from 'antd';
import { AimOutlined } from '@ant-design/icons';
import { useCompanion } from '../companion.jsx';
import { buildModel } from '../model.jsx';
import { MapCrop, Mark, Split, cropBox } from '../common.jsx';

const trainState = (t) => (t.derailed ? 'derailed' : t.speed > 0 ? 'moving' : t.docked ? 'docked' : 'stopped');
const TSTATE = { derailed: ['red', 'Derailed'], stopped: ['hatch', 'Stopped §'], docked: ['blocked', 'Docked'], moving: ['producing', 'Moving'] };
const ORDER = ['derailed', 'stopped', 'docked', 'moving'];

export default function Trains({ go }) {
  const { live, status } = useCompanion();
  const M = useMemo(() => buildModel(live, status), [live, status]);
  const TRAINS = useMemo(() => M.trains.map((t) => ({ ...t, key: t.id, st: trainState(t) })).sort((a, b) => ORDER.indexOf(a.st) - ORDER.indexOf(b.st)), [M]);
  const [sel, setSel] = useState(null);
  if (!TRAINS.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No trains yet." /></Card>;
  const t = TRAINS.find((x) => x.key === sel) || TRAINS[0];
  const n = (st) => TRAINS.filter((x) => x.st === st).length;
  const stations = M.stations.map((s) => ({ key: s.name, name: s.name, heading: TRAINS.filter((x) => x.to === s.name).length, docked: TRAINS.filter((x) => x.to === s.name && x.st === 'docked').length }))
    .sort((a, b) => b.heading - a.heading || a.name.localeCompare(b.name));
  const rule = t.st === 'stopped' ? 'Stopped between stations. Check the track and the signals ahead.' : t.st === 'derailed' ? 'Derailed. Rebuild the track piece under it.' : null;
  return (
    <div className="stack">
      <Card size="small" className="topgrid" styles={{ body: { padding: 0, display: 'flex', flexWrap: 'wrap' } }}>
        {[['moving', 'Moving'], ['docked', 'Docked'], ['stopped', 'Stopped'], ['derailed', 'Derailed']].map(([k, l]) => (
          <Card.Grid key={k} hoverable={false} style={{ flex: '1 1 150px', width: 'auto', padding: '12px 16px' }}>
            <Statistic title={<Flex align="center" gap={6}><Mark sev={TSTATE[k][0]} size={10} />{l}</Flex>} value={n(k)} suffix={`/ ${TRAINS.length}`} />
          </Card.Grid>
        ))}
      </Card>
      <Split id="trains" cls="split" bp={1100} init={50} min={25}>
        <Card size="small" title="Trains">
          <Table size="small" pagination={false} rowKey="key" dataSource={TRAINS}
            onRow={(r) => ({ onClick: () => setSel(r.key), className: r.key === t.key ? 'picked' : '', style: { cursor: 'pointer' } })}
            columns={[
              { title: 'Train', dataIndex: 'name', render: (v, r) => <span style={{ fontWeight: r.key === t.key ? 600 : 400 }}>{v}</span> },
              { title: 'State', dataIndex: 'st', render: (st) => <Flex align="center" gap={6}><Mark sev={TSTATE[st][0]} size={10} />{TSTATE[st][1]}</Flex> },
              { title: 'Heading to', dataIndex: 'to', responsive: ['md'] },
              { title: 'Speed', dataIndex: 'speed', align: 'right', render: (v) => <span className="num">{Math.round(v)} km/h</span> },
            ]} />
        </Card>
        <Card size="small" className="detail" title={<Flex align="center" gap={8}><Mark sev={TSTATE[t.st][0]} />{t.name}<span className="sub">{TSTATE[t.st][1]}</span></Flex>}
          extra={<Button size="small" type="primary" icon={<AimOutlined />} onClick={() => go('map', `train-${t.id}`)}>Show on map</Button>}>
          <Descriptions size="small" column={1} items={[{ key: 'h', label: 'Heading to', children: t.to }, { key: 's', label: 'Speed', children: `${Math.round(t.speed)} km/h` }, { key: 'd', label: 'Docked', children: t.docked ? 'Yes' : 'No' }]} />
          <div className="crop" style={{ marginTop: 12 }}><MapCrop M={M} trains={[t]} box={cropBox([t.xy], 60)} /></div>
          {rule ? <Alert style={{ marginTop: 12 }} type={t.st === 'derailed' ? 'error' : 'warning'} showIcon={false} title={<span><b>What to do. </b>{rule}</span>} /> : null}
        </Card>
      </Split>
      <Card size="small" title="Stations">
        <Table size="small" pagination={false} rowKey="key" dataSource={stations} columns={[
          { title: 'Station', dataIndex: 'name' },
          { title: 'Trains heading there', dataIndex: 'heading', align: 'right', render: (v) => <span className="num">{v || '–'}</span> },
          { title: 'Docked now', dataIndex: 'docked', align: 'right', render: (v) => <span className="num">{v || '–'}</span> },
        ]} />
        <div className="sub foot">Timetables, cargo and round-trip times need saved history, which comes after the redesign.</div>
      </Card>
    </div>
  );
}
