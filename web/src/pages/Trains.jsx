// Trains: counts per state, the train list with a detail panel (built like the Dashboard detail), grouped by the station each is heading to.
import { useMemo, useState } from 'react';
import { Button, Card, Empty, Flex, Statistic, Table, Tooltip } from 'antd';
import { AimOutlined, EnvironmentOutlined, EyeOutlined } from '@ant-design/icons';
import { withContext } from '../contextmenu.jsx';
import { useCompanion } from '../companion.jsx';
import { RULES, buildModel } from '../model.jsx';
import { DetailLead, Mark, RefMark, Split } from '../common.jsx';
import MapCrop from '../map/MiniMap.jsx';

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
  // Trains grouped by the station they are heading to; a group row carries the station's counts and Show on map.
  const rows = [];
  const names = [...new Set(TRAINS.map((x) => x.to))];
  const worst = (nm) => Math.min(...TRAINS.filter((x) => x.to === nm).map((x) => ORDER.indexOf(x.st)));
  names.sort((x, y) => worst(x) - worst(y) || String(x).localeCompare(String(y)));
  for (const nm of names) {
    const list = TRAINS.filter((x) => x.to === nm);
    rows.push({ key: `g:${nm}`, group: true, name: nm, heading: list.length, docked: list.filter((x) => x.st === 'docked').length });
    rows.push(...list);
  }
  const [mk, label, ref] = TSTATE[t.st];
  // The crop takes in the station the train is heading to, so it shows the track between them.
  const dest = M.stations.find((s) => s.name === t.to);
  const pts = dest ? [t.xy, dest.xy] : [t.xy];
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  const sq = Math.max(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 120, 160);
  const box = [(Math.min(...xs) + Math.max(...xs)) / 2 - sq / 2, (Math.min(...ys) + Math.max(...ys)) / 2 - sq / 2, sq, sq];
  const pctX = (x) => ((x - box[0]) / sq) * 100; const pctY = (y) => ((y - box[1]) / sq) * 100;
  const labels = M.stations.filter((s) => s.xy[0] >= box[0] && s.xy[0] <= box[0] + sq && s.xy[1] >= box[1] && s.xy[1] <= box[1] + sq);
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
          <Table size="small" pagination={false} rowKey="key" dataSource={rows}
            onRow={(r) => r.group ? ({ tabIndex: 0,
              onKeyDown: (e) => { if (e.key === 'Enter') go('map', `station:${r.name}`); },
              onContextMenu: withContext([{ key: 'map', icon: <EnvironmentOutlined />, label: 'Show on map' }], () => go('map', `station:${r.name}`)) })
              : ({ tabIndex: 0, onClick: () => setSel(r.key),
              onKeyDown: (e) => { if (e.key === 'Enter') setSel(r.key); },
              onContextMenu: withContext([
                { key: 'open', icon: <EyeOutlined />, label: 'Open details' },
                { key: 'map', icon: <AimOutlined />, label: 'Show on map' },
              ], (key) => { if (key === 'open') setSel(r.key); else go('map', `train-${r.id}`); }),
              className: r.key === t.key ? 'picked' : '', style: { cursor: 'pointer' } })}
            columns={[
              { title: 'Train', dataIndex: 'name', onCell: (r) => (r.group ? { colSpan: 3 } : {}),
                render: (v, r) => r.group
                  ? <Flex align="center" justify="space-between" gap={8}>
                      <span style={{ fontWeight: 600 }}>Heading to {r.name} <span className="num" style={{ fontWeight: 400 }}>({r.heading}{r.docked ? `, ${r.docked} docked` : ''})</span></span>
                      <Tooltip title="Show on map"><Button type="text" size="small" icon={<EnvironmentOutlined />} aria-label={`Show ${r.name} on the map`} onClick={() => go('map', `station:${r.name}`)} /></Tooltip>
                    </Flex>
                  : <span style={{ fontWeight: r.key === t.key ? 600 : 400 }}>{v}</span> },
              { title: 'State', dataIndex: 'st', onCell: (r) => (r.group ? { colSpan: 0 } : {}), render: (st, r) => r.group ? null : <Flex align="center" gap={6}><Mark sev={TSTATE[st][0]} size={10} />{TSTATE[st][1]}<RefMark m={TSTATE[st][2]} sev={TSTATE[st][0]} /></Flex> },
              { title: 'Speed', dataIndex: 'speed', align: 'right', onCell: (r) => (r.group ? { colSpan: 0 } : {}), render: (v, r) => r.group ? null : <span className="num">{Math.round(v)} km/h</span> },
            ]} />
        </Card>
        <Card size="small" className="detail" title={<Flex align="center" gap={8}><Mark sev={mk} />{t.name}<RefMark m={ref} sev={mk} /></Flex>}
          extra={<Button size="small" icon={<AimOutlined />} onClick={() => go('map', `train-${t.id}`)}>Show on map</Button>}>
          <div className="dbody">
            <DetailLead s={detail} />
            <div style={{ position: 'relative', flex: '0 0 360px', maxWidth: '100%', aspectRatio: '1', border: '1px solid var(--border)', borderRadius: 4, overflow: 'hidden', background: 'var(--ground)' }}>
              <MapCrop M={M} trains={[t]} box={box} label={`Map around ${t.name}`} />
              {labels.map((s) => <span key={s.name} style={{ position: 'absolute', left: `${pctX(s.xy[0])}%`, top: `${pctY(s.xy[1])}%`, transform: 'translate(6px, -50%)', fontSize: 12, lineHeight: 1.2, color: '#bfbfbf', whiteSpace: 'nowrap', pointerEvents: 'none', fontWeight: s.name === t.to ? 600 : 400 }}>{s.name}</span>)}
            </div>
          </div>
        </Card>
      </Split>
    </div>
  );
}
