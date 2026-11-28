// Storage: every container with its contents, slots and state (full, unchanged 30+ min, empty, in use), and the
// stock per item. Empty and unchanged come from the server's StorageWatch (live.storage[].use).
import { useMemo, useState } from 'react';
import { Alert, Button, Card, Empty, Flex, Grid, Input, Progress, Segmented, Select, Statistic, Table, Tag, Tooltip, Typography } from 'antd';
import { EnvironmentOutlined, SearchOutlined } from '@ant-design/icons';
import { C } from '../theme.js';
import { useCompanion } from '../companion.jsx';
import { buildModel } from '../model.jsx';
import { Mark, Split, fmt } from '../common.jsx';
import { useStore } from '../store.js';

const STATE_TXT = { full: 'Full', empty: 'Empty', stale: 'Unchanged 30+ min', ok: 'In use' };
const STATE_MARK = { full: 'orange', empty: 'grey', stale: 'idle', ok: 'producing' };
const parse = (c) => { const m = String(c).match(/^(.*) (\d+)$/); return m ? { item: m[1], n: +m[2] } : { item: String(c), n: 0 }; };

export default function Storage({ go }) {
  const narrow = !Grid.useBreakpoint().md;
  const { live, status } = useCompanion();
  const M = useMemo(() => buildModel(live, status), [live, status]);
  const [filter, setFilter] = useStore('sc-st-filter', 'all');
  const [area, setArea] = useState(undefined);
  const [q, setQ] = useState('');
  const stores = useMemo(() => M.storage.map((st, i) => {
    const state = st.slots && st.used >= st.slots ? 'full' : st.use === 'empty' || st.used === 0 ? 'empty' : st.use === 'stale' ? 'stale' : 'ok';
    return { key: st.id, ...st, contents: st.contents.map(parse), state, fill: st.slots ? Math.round((st.used / st.slots) * 100) : 0, no: i + 1, areaKey: st.area || 'none' };
  }), [M]);
  if (!stores.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No storage containers found." /></Card>;

  const count = (s) => stores.filter((x) => x.state === s).length;
  const full = count('full');
  const ql = q.toLowerCase();
  const rows = stores.filter((x) => (filter === 'all' || x.state === filter) && (!area || x.areaKey === area) && (!q || x.contents.some((c) => c.item.toLowerCase().includes(ql))));
  const stock = Object.values(stores.reduce((acc, x) => {
    for (const c of x.contents) { const r = acc[c.item] || (acc[c.item] = { key: c.item, item: c.item, n: 0, boxes: 0, full: 0 }); r.n += c.n; r.boxes++; if (x.state === 'full') r.full++; }
    return acc;
  }, {})).sort((a, b) => b.n - a.n);

  const listCard = (
    <Card size="small" title="Containers" extra={<span className="sub">{rows.length} of {stores.length}</span>}>
      <Flex gap={8} wrap style={{ marginBottom: 12 }}>
        <Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'full', label: `Full ${full}` }, { value: 'stale', label: `Unchanged ${count('stale')}` }, { value: 'empty', label: `Empty ${count('empty')}` }]} />
        <Select allowClear placeholder="All areas" value={area} onChange={setArea} style={{ width: narrow ? '100%' : 200 }}
          options={[...new Set(stores.map((x) => x.areaKey))].map((id) => ({ value: id, label: M.areaName(id) }))} />
        <Input allowClear prefix={<SearchOutlined style={{ color: C.text3 }} />} placeholder="Find an item" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: narrow ? '100%' : 180 }} />
      </Flex>
      <Table size="small" dataSource={rows} pagination={rows.length > 15 ? { pageSize: 15, size: 'small', showSizeChanger: false } : false}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No containers match." /> }}
        columns={[
          { title: 'Container', key: 'c', render: (_, r) => <Flex align="center" gap={8}><Mark sev={STATE_MARK[r.state]} size={10} title={STATE_TXT[r.state]} /><div>{r.name || 'Storage'} {r.no}<div className="sub">{M.areaName(r.area)}</div></div></Flex> },
          { title: 'Contents', key: 'ct', render: (_, r) => (r.contents.length
            ? <Flex gap={4} wrap>{r.contents.map((c) => <Tag key={c.item} bordered={false}>{c.item} <span className="num">{fmt(c.n)}</span></Tag>)}</Flex>
            : <Typography.Text type="secondary">Nothing</Typography.Text>) },
          { title: 'Slots', key: 'fill', width: narrow ? 90 : 170, sorter: (a, b) => a.fill - b.fill, render: (_, r) => (
            <Flex align="center" gap={8}>
              {narrow ? null : <Progress size="small" percent={r.fill} showInfo={false} strokeColor={r.state === 'full' ? C.orange : C.text3} style={{ width: 80, margin: 0 }} />}
              <span className="num" style={{ whiteSpace: 'nowrap' }}>{r.used} / {r.slots}</span>
            </Flex>
          ) },
          { title: 'State', key: 'st', responsive: ['lg'], render: (_, r) => <Typography.Text type={r.state === 'ok' ? 'secondary' : undefined}>{STATE_TXT[r.state]}</Typography.Text> },
          { title: '', key: 'go', width: 44, render: (_, r) => <Tooltip title="Show on map"><Button type="text" size="small" icon={<EnvironmentOutlined />} aria-label="Show on map" onClick={() => go('map', 'store:' + r.id)} /></Tooltip> },
        ]} />
    </Card>
  );

  const stockCard = (
    <Card size="small" title="Stock by item">
      <Table size="small" pagination={false} dataSource={stock} scroll={{ y: 560 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="All containers are empty." /> }}
        columns={[
          { title: 'Item', dataIndex: 'item' },
          { title: 'In storage', dataIndex: 'n', align: 'right', sorter: (a, b) => a.n - b.n, render: (v) => <span className="num">{fmt(v)}</span> },
          { title: 'Containers', key: 'b', align: 'right', render: (_, r) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{r.boxes}{r.full ? <span style={{ color: C.orange }}> · {r.full} full</span> : null}</span> },
        ]} />
      <div className="sub foot">Counts come from containers only, not from belts or machines.</div>
    </Card>
  );

  return (
    <div className="stack">
      {full ? (
        <Alert type="warning" showIcon={false} title={(
          <Flex align="center" justify="space-between" wrap gap={8}>
            <span><b>{full} of {stores.length} containers are full. </b>Machines that feed them back up until you empty them or add more.</span>
            <Button size="small" onClick={() => setFilter('full')}>Show full</Button>
          </Flex>
        )} />
      ) : null}
      <Card size="small">
        <Flex wrap gap={32}>
          <Statistic title="Containers" value={stores.length} />
          <Statistic title="Full" value={full} styles={full ? { content: { color: C.orange } } : undefined} />
          <Statistic title="Unchanged 30+ min" value={count('stale')} />
          <Statistic title="Empty" value={count('empty')} />
          <Statistic title="Items stored" value={stock.reduce((s, r) => s + r.n, 0)} />
        </Flex>
      </Card>
      <Split id="storage" cls="wide2" bp={1600} init={64} min={35}>{listCard}{stockCard}</Split>
    </div>
  );
}
