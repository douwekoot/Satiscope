// Overview: what the whole world makes and uses per minute, and factories. Every production area counts as a
// factory; the user can group areas into factories of their own (localStorage sc-factories).
import { useMemo, useState } from 'react';
import { Alert, App as AntApp, Button, Card, Drawer, Empty, Flex, Form, Grid, Input, Modal, Popconfirm, Progress, Segmented, Select, Space, Statistic, Table, Tag, Typography } from 'antd';
import { DeleteOutlined, EnvironmentOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { C } from '../theme.js';
import { useCompanion } from '../companion.jsx';
import { buildModel, needsAttn } from '../model.jsx';
import { Mark, Split, fmt } from '../common.jsx';
import { useStore } from '../store.js';
import { Legend, TimeChart } from '../chart.jsx';
import { HistoryGate, RangePick, S, gapOf, lastOf, useHistory, useRange } from '../history.jsx';

const RAW = /Ore$|^Coal$|^Limestone$|^Water$|^Crude Oil$|^Sulfur$|^Raw Quartz$|^Bauxite$|^Uranium$|^SAM$|^Nitrogen Gas$/;
const ST_TEXT = { red: 'Machines without power', orange: 'Machines starved', producing: 'Running' };

function itemRows(items) {
  return items.map((it) => {
    const net = Math.round((it.made - it.used) * 10) / 10;
    // Short as the Dashboard counts it (made < used); orange only where it needs attention (needsAttn), as there.
    return { key: it.name, ...it, net, raw: RAW.test(it.name), attn: needsAttn(it), st: it.made < it.used ? 'short' : net > Math.max(1, it.made * 0.15) ? 'surplus' : 'even' };
  });
}

/* Per minute, summed over a factory's areas (area.flows from src/areas.js): net outputs, net inputs, and the raw part of the inputs. */
function flowSums(as, key, onlyRaw) {
  const t = {};
  for (const a of as) for (const x of a.flows?.[key] || []) if (!onlyRaw || x.raw) t[x.name] = (t[x.name] || 0) + (x.perMin || 0);
  return Object.entries(t).map(([name, perMin]) => ({ name, perMin: Math.round(perMin * 10) / 10 })).sort((a, b) => b.perMin - a.perMin);
}
function RateList({ list }) {
  if (!list.length) return <span className="sub">–</span>;
  return (
    <div>
      {list.slice(0, 3).map((x) => <div key={x.name} className="num" style={{ whiteSpace: 'nowrap' }}>{x.name} <span className="sub">{fmt(x.perMin, 1)}/min</span></div>)}
      {list.length > 3 ? <div className="sub">+ {list.length - 3} more</div> : null}
    </div>
  );
}

function factoryStats(f, M) {
  const ms = M.machines.filter((x) => f.areas.includes(x.area));
  const as = f.areas.map((id) => M.areaById[id]).filter(Boolean);
  const by = (s) => ms.filter((x) => x.state === s).length;
  const recipes = Object.values(ms.reduce((acc, x) => {
    const r = acc[x.recipe] || (acc[x.recipe] = { key: x.recipe || x.name, recipe: x.recipe || 'No recipe', machine: x.name, n: 0, producing: 0, blocked: 0, idle: 0, unpowered: 0 });
    r.n++; r[x.state] = (r[x.state] || 0) + 1; return acc;
  }, {})).sort((a, b) => b.n - a.n);
  // Backed up is normal (overproduction), so only no power (red) and a starved-area problem (orange) mark a factory.
  const starved = f.areas.some((id) => M.issues.some((i) => i.key === 'starved-' + id));
  const st = by('unpowered') ? 'red' : starved ? 'orange' : 'producing';
  const pct = ms.length ? Math.round(ms.reduce((s, x) => s + (x.prod || 0), 0) / ms.length) : 0;
  return {
    ms, as, recipes, out: flowSums(as, 'out'), inp: flowSums(as, 'in'), raw: flowSums(as, 'in', true), n: ms.length, producing: by('producing'), unpowered: by('unpowered'), st, pct,
    mw: as.reduce((s, a) => s + (a.mw || 0), 0), peak: as.reduce((s, a) => s + (a.peakMw || 0), 0),
  };
}

function FactoryDrawer({ f, M, onClose, onDelete, go }) {
  const s = factoryStats(f, M);
  return (
    <Drawer open onClose={onClose} width={520} title={f.name} extra={(
      <Space>
        <Button icon={<EnvironmentOutlined />} onClick={() => go('map', 'area:' + f.areas[0])}>Show on map</Button>
        {f.auto ? null : (
          <Popconfirm title="Remove this factory?" description="Only the grouping goes. Nothing in the game changes." okText="Remove" onConfirm={() => onDelete(f.id)}>
            <Button icon={<DeleteOutlined />} aria-label="Remove factory" />
          </Popconfirm>
        )}
      </Space>
    )}>
      <div className="stack">
        <Flex wrap gap={24}>
          <Statistic title="Producing" value={s.producing} suffix={`/ ${s.n}`} />
          <Statistic title="Productivity" value={s.pct} suffix="%" />
          <Statistic title="Power now" value={s.mw} suffix="MW" />
          <Statistic title="Peak" value={s.peak} suffix="MW" />
        </Flex>
        {s.unpowered ? <Alert type="error" showIcon={false} title={`${s.unpowered} machine${s.unpowered > 1 ? 's have' : ' has'} no power. Connect or remove ${s.unpowered > 1 ? 'them' : 'it'}.`} /> : null}
        <div>
          <div className="ktitle" style={{ marginBottom: 6 }}>Lines</div>
          <Table size="small" pagination={false} dataSource={s.recipes} columns={[
            { title: 'Recipe', dataIndex: 'recipe', render: (v, r) => <div>{v}<div className="sub">{r.machine}</div></div> },
            { title: 'Machines', dataIndex: 'n', align: 'right', render: (v) => <span className="num">{v}</span> },
            { title: 'State', key: 'st', render: (_, r) => (
              <Flex gap={10} wrap>
                {[['producing', r.producing], ['blocked', r.blocked], ['idle', r.idle], ['red', r.unpowered]].filter(([, v]) => v).map(([k, v]) => (
                  <Flex key={k} align="center" gap={4}><Mark sev={k} size={10} /><span className="num">{v}</span></Flex>
                ))}
              </Flex>
            ) },
          ]} />
        </div>
        <div>
          <div className="ktitle" style={{ marginBottom: 6 }}>Areas</div>
          <Flex gap={6} wrap>{s.as.map((a) => <Tag key={a.id}>{a.name}</Tag>)}</Flex>
        </div>
      </div>
    </Drawer>
  );
}

function NewFactory({ open, M, onClose, onAdd }) {
  const [form] = Form.useForm();
  return (
    <Modal open={open} title="New factory" okText="Add factory" onCancel={onClose} destroyOnHidden
      onOk={() => form.validateFields().then((v) => { onAdd({ id: 'f-' + Date.now(), name: v.name, areas: v.areas }); form.resetFields(); })}>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item name="name" label="Name" rules={[{ required: true, message: 'Give it a name.' }]}><Input placeholder="For example: Steel mill" /></Form.Item>
        <Form.Item name="areas" label="Areas" help="A factory groups one or more map areas." rules={[{ required: true, message: 'Pick at least one area.' }]}>
          <Select mode="multiple" placeholder="Pick areas" options={M.areas.map((a) => ({ value: a.id, label: a.name }))} optionFilterProp="label" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/* Machines, biggest net rate and storage over time, from saved history. */
function OverTime({ data, info, hover, setHover }) {
  const { t } = data; const v = data.series;
  const common = { t, from: data.from, to: data.to, gapMs: gapOf(data, info), hover, onHover: setHover };
  const total = Math.max(0, ...(v.machinesTotal || []).filter((x) => x != null));
  const mach = [
    S('prod', 'Producing', v.machinesProducing, C.text2, 'solid', 'circle', { digits: 0 }),
    S('blk', 'Backed up', v.machinesBlocked, C.text3, 'dashed', 'ring'),
    S('idle', 'Idle', v.machinesIdle, '#7d7d83', 'dotted', 'square'),
    S('unp', 'No power †', v.machinesUnpowered, C.red, 'solid', 'triangle'),
  ];
  const top = [S('top', 'Net', v.topItemNetPerMin, C.text2, 'solid', 'circle', { unit: '/min', signed: true, name: (i) => v.topItem?.[i] || 'Net' })];
  const store = [S('full', 'Full', v.storageFull, C.text2, 'solid', 'square', { step: true })];
  const ti = lastOf(v.topItemNetPerMin);
  return (
    <Split id="overtime" cls="wide2" bp={1600} init={60} min={30}>
      <div>
        <Flex justify="space-between" align="baseline" wrap gap={8}><span className="ktitle">Machines</span><Legend series={mach} /></Flex>
        <TimeChart id="mach" label="Machines producing, backed up, idle and without power over time" series={mach} yMax={total || undefined} digits={0} height={220} {...common} />
        <div className="minor">
          <span className="ktitle">Biggest net rate{ti >= 0 ? <span className="sub"> · now {v.topItem?.[ti]} {v.topItemNetPerMin[ti] > 0 ? '+' : ''}{fmt(v.topItemNetPerMin[ti], 1)}/min</span> : null}</span>
          <TimeChart id="top" label="Net rate of the item with the biggest surplus or shortfall, per minute" series={top} symmetric digits={1} height={110} {...common} />
        </div>
      </div>
      <div>
        <span className="ktitle">Storage full</span>
        <TimeChart id="store" label="Storage containers full over time" series={store} digits={0} height={220} {...common} />
      </div>
    </Split>
  );
}

export default function Overview({ go }) {
  const [range, setRange] = useRange();
  const res = useHistory(range);
  const [hover, setHover] = useState(null);
  const narrow = !Grid.useBreakpoint().md;
  const { live, status } = useCompanion();
  const M = useMemo(() => buildModel(live, status), [live, status]);
  const { message } = AntApp.useApp();
  const [filter, setFilter] = useStore('sc-ov-filter', 'all');
  const [q, setQ] = useState('');
  const [custom, setCustom] = useStore('sc-factories', []);
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const items = useMemo(() => itemRows(M.items), [M]);
  if (!M.machines.length && !items.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No production data yet." /></Card>;

  const auto = M.areas.filter((a) => a.role !== 'power' && (a.machines || M.machinesOf(a.id).length)).map((a) => ({ id: 'f-' + a.id, name: a.name, areas: [a.id], auto: true }));
  const known = new Set(M.areas.map((a) => a.id));
  const factories = [...custom.map((f) => ({ ...f, areas: f.areas.filter((id) => known.has(id)) })).filter((f) => f.areas.length), ...auto];
  const facRows = factories.map((f) => ({ key: f.id, f, ...factoryStats(f, M) }));
  const rows = items.filter((it) => (filter === 'all' || (filter === 'raw' ? it.raw : !it.raw && it.st === filter)) && it.name.toLowerCase().includes(q.toLowerCase()));
  const short = items.filter((i) => i.st === 'short');

  const prodCard = (
    <Card size="small" title="Production">
      <Flex gap={8} wrap style={{ marginBottom: 12 }}>
        <Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'short', label: `Short ${short.length}` }, { value: 'surplus', label: 'Surplus' }, { value: 'raw', label: 'Raw' }]} />
        <Input allowClear prefix={<SearchOutlined style={{ color: C.text3 }} />} placeholder="Find an item" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: narrow ? '100%' : 200 }} />
      </Flex>
      <Table size="small" pagination={false} dataSource={rows} scroll={{ y: 520 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No items match." /> }}
        columns={[
          { title: 'Item', dataIndex: 'name', render: (v, r) => <Flex align="center" gap={8}>{r.attn ? <Mark sev="orange" size={10} title="Needs attention" /> : <span style={{ width: 12, flex: 'none' }} />}<span>{v}</span>{r.raw ? <Tag bordered={false}>Raw</Tag> : null}</Flex> },
          { title: 'Made', dataIndex: 'made', align: 'right', sorter: (a, b) => a.made - b.made, defaultSortOrder: 'descend', render: (v) => <span className="num">{fmt(v, 1)}</span> },
          { title: 'Used', dataIndex: 'used', align: 'right', sorter: (a, b) => a.used - b.used, render: (v) => <span className="num">{fmt(v, 1)}</span> },
          { title: 'Net', dataIndex: 'net', align: 'right', sorter: (a, b) => a.net - b.net, render: (v, r) => <span className="num" style={{ color: r.attn ? C.orange : C.text2, fontWeight: r.attn ? 600 : 400 }}>{v > 0 ? '+' : v < 0 ? '−' : ''}{fmt(Math.abs(v), 1)}</span> },
          { title: 'Covered', key: 'u', responsive: ['lg'], width: 160, render: (_, r) => <Progress size="small" percent={r.used ? Math.min(100, Math.round((r.made / r.used) * 1000) / 10) : 100} showInfo={false} strokeColor={r.attn ? C.orange : C.text3} /> },
        ]} />
    </Card>
  );

  const facCard = (
    <Card size="small" title="Factories" extra={<Button size="small" icon={<PlusOutlined />} onClick={() => setAdding(true)}>New factory</Button>}>
      <Table size="small" pagination={false} dataSource={facRows} onRow={(r) => ({ onClick: () => setOpen(r.f), style: { cursor: 'pointer' } })}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No production areas yet." /> }}
        columns={[
          { title: 'Factory', key: 'name', render: (_, r) => <Flex align="center" gap={8}><Mark sev={r.st} size={10} title={ST_TEXT[r.st]} /><div>{r.f.name}{r.f.auto ? null : <div className="sub">Your factory · {r.as.length} area{r.as.length > 1 ? 's' : ''}</div>}</div></Flex> },
          { title: 'Producing', key: 'p', align: 'right', sorter: (a, b) => a.producing / (a.n || 1) - b.producing / (b.n || 1), render: (_, r) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{r.producing} of {r.n}</span> },
          { title: 'Output', key: 'out', responsive: ['md'], render: (_, r) => <RateList list={r.out} /> },
          { title: 'Input', key: 'inp', responsive: ['md'], render: (_, r) => <RateList list={r.inp} /> },
          { title: 'Resource cost', key: 'raw', responsive: ['lg'], render: (_, r) => <RateList list={r.raw} /> },
          { title: 'Productivity', key: 'pct', width: 140, responsive: ['lg'], sorter: (a, b) => a.pct - b.pct, render: (_, r) => <Progress size="small" percent={r.pct} strokeColor={C.text3} format={(p) => <span className="num">{p}%</span>} /> },
          { title: 'Power', key: 'mw', align: 'right', sorter: (a, b) => a.mw - b.mw, render: (_, r) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{fmt(r.mw)} MW</span> },
        ]} />
    </Card>
  );

  return (
    <div className="stack">
      <Split id="overview" cls="wide2" bp={1600} init={55} min={30}>{prodCard}{facCard}</Split>
      <Card size="small" title="Over time" className="history" extra={<RangePick range={range} setRange={setRange} />}>
        <HistoryGate res={res} range={range} go={go}><OverTime data={res.data} info={res.info} hover={hover} setHover={setHover} /></HistoryGate>
      </Card>
      {open ? <FactoryDrawer f={open} M={M} go={go} onClose={() => setOpen(null)} onDelete={(id) => { setCustom(custom.filter((x) => x.id !== id)); setOpen(null); message.info('Factory removed.'); }} /> : null}
      <NewFactory open={adding} M={M} onClose={() => setAdding(false)} onAdd={(f) => { setCustom([f, ...custom]); setAdding(false); message.success(`${f.name} added.`); }} />
    </div>
  );
}
