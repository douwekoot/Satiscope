// Storage: every container with its contents, slots and state (full, unchanged 30+ min, empty, in use), and the
// stock per item. Empty and unchanged come from the server's StorageWatch (live.storage[].use); full is the model's
// shared rule (95% of slots, as the Dashboard counts it). Full storage is often a buffer, so it is grey with its own
// shape, not orange: orange stays for the problems on the Dashboard.
import { useMemo, useState } from 'react';
import { Button, Card, Empty, Flex, Grid, Input, Progress, Segmented, Select, Statistic, Table, Tag, Tooltip, Typography } from 'antd';
import { EnvironmentOutlined, SearchOutlined } from '@ant-design/icons';
import { C } from '../theme.js';
import { useCompanion } from '../companion.jsx';
import { buildModel } from '../model.jsx';
import { Mark, Split, fmt } from '../common.jsx';
import { useStore } from '../store.js';

const STATE_TXT = { full: 'Full', empty: 'Empty', stale: 'Unchanged 30+ min', ok: 'In use' };
const STATE_MARK = { full: 'blocked', empty: 'grey', stale: 'stale', ok: 'producing' };
const parse = (c) => { const m = String(c).match(/^(.*) (\d+)$/); return m ? { item: m[1], n: +m[2] } : { item: String(c), n: 0 }; };

export default function Storage({ go }) {
  const narrow = !Grid.useBreakpoint().md;
  const { live, status } = useCompanion();
  const M = useMemo(() => buildModel(live, status), [live, status]);
  const [filter, setFilter] = useStore('sc-st-filter', 'all');
  const [area, setArea] = useState(undefined);
  const [q, setQ] = useState('');
  const stores = useMemo(() => M.storage.map((st) => {
    const state = st.full ? 'full' : st.use === 'empty' || st.used === 0 ? 'empty' : st.use === 'stale' ? 'stale' : 'ok';
    const contents = st.contents.map(parse).sort((a, b) => b.n - a.n);
    return { key: st.id, ...st, contents, main: contents[0]?.item, state, fill: st.slots ? Math.round((st.used / st.slots) * 100) : 0, areaKey: st.area || 'none' };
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
        <Select allowClear placeholder="All areas" aria-label="Area" value={area} onChange={setArea} style={{ width: narrow ? '100%' : 200 }}
          options={[...new Set(stores.map((x) => x.areaKey))].map((id) => ({ value: id, label: M.areaName(id) }))} />
        <Input allowClear aria-label="Find an item" prefix={<SearchOutlined style={{ color: C.text3 }} />} placeholder="Find an item" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: narrow ? '100%' : 180 }} />
      </Flex>
      <Table size="small" dataSource={rows} pagination={false} scroll={{ y: 560 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No containers match." /> }}
        columns={[
          { title: 'Container', key: 'c', render: (_, r) => <Flex align="center" gap={8}><Mark sev={STATE_MARK[r.state]} size={10} title={STATE_TXT[r.state]} /><div>{r.main ? `${r.main} store` : 'Empty container'}<div className="sub">{r.name || 'Storage'} · {M.areaName(r.area)}</div></div></Flex> },
          { title: 'Contents', key: 'ct', render: (_, r) => (r.contents.length
            ? <Flex gap={4} wrap>{r.contents.map((c) => <Tag key={c.item} bordered={false}>{c.item} <span className="num">{fmt(c.n)}</span></Tag>)}</Flex>
            : <Typography.Text type="secondary">Nothing</Typography.Text>) },
          { title: 'Slots', key: 'fill', width: narrow ? 90 : 170, sorter: (a, b) => a.fill - b.fill, render: (_, r) => (
            <Flex align="center" gap={8}>
              {narrow ? null : <Progress size="small" percent={r.fill} showInfo={false} strokeColor={r.state === 'full' ? C.text2 : C.text3} style={{ width: 80, margin: 0 }} />}
              <span className="num" style={{ whiteSpace: 'nowrap' }}>{r.used} / {r.slots}</span>
            </Flex>
          ) },
          { title: 'State', key: 'st', responsive: ['lg'], render: (_, r) => <Typography.Text type={r.state === 'ok' ? 'secondary' : undefined}>{STATE_TXT[r.state]}</Typography.Text> },
          { title: '', key: 'go', width: 44, render: (_, r) => <Tooltip title="Show on map"><Button type="text" size="small" icon={<EnvironmentOutlined />} aria-label="Show on map" onClick={() => go('map', 'store:' + r.id)} /></Tooltip> },
        ]} />
      <div className="sub foot">Full: the items in it fill 95% or more of what it can hold of them, the rule the Dashboard and alerts use. A full container is often a buffer; the machines feeding it back up until it is emptied.</div>
    </Card>
  );

  const stockCard = (
    <Card size="small" title="Stock by item">
      <Table size="small" pagination={false} dataSource={stock} scroll={{ y: 560 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="All containers are empty." /> }}
        columns={[
          { title: 'Item', dataIndex: 'item' },
          { title: 'In storage', dataIndex: 'n', align: 'right', sorter: (a, b) => a.n - b.n, render: (v) => <span className="num">{fmt(v)}</span> },
          { title: 'Containers', key: 'b', align: 'right', render: (_, r) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{r.boxes}{r.full ? <span className="sub"> · {r.full} full</span> : null}</span> },
        ]} />
      <div className="sub foot">Counts come from containers only, not from belts or machines.</div>
    </Card>
  );

  return (
    <div className="stack">
      <Card size="small">
        <Flex wrap gap={32}>
          <Statistic title="Containers" value={stores.length} />
          <Statistic title={<Flex align="center" gap={6}><Mark sev="blocked" size={10} />Full</Flex>} value={full} />
          <Statistic title={<Flex align="center" gap={6}><Mark sev="stale" size={10} />Unchanged 30+ min</Flex>} value={count('stale')} />
          <Statistic title={<Flex align="center" gap={6}><Mark sev="grey" size={10} />Empty</Flex>} value={count('empty')} />
          <Statistic title="Items stored" value={stock.reduce((s, r) => s + r.n, 0)} />
        </Flex>
      </Card>
      <Split id="storage" cls="wide2" bp={1600} init={64} min={35}>{listCard}{stockCard}</Split>
    </div>
  );
}
