// Dashboard: favourites bar, problems (pager, list, detail; side by side from 1600 px), items table.
import { useEffect, useMemo, useState } from 'react';
import {
  App as AntApp, Button, Card, Checkbox, Divider, Empty, Flex, Grid, List, Popover, Progress, Segmented, Space, Statistic, Table, TimePicker, Tooltip, Typography,
} from 'antd';
import {
  AimOutlined, ArrowRightOutlined, CheckCircleFilled, CheckOutlined, CheckSquareOutlined, ClockCircleOutlined, DownOutlined, EditOutlined, EyeInvisibleOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { C } from '../theme.js';
import { useCompanion } from '../companion.jsx';
import { buildModel, keyOf, needsAttn, selection, stateLabel } from '../model.jsx';
import { DetailLead, MapCrop, Mark, RefMark, Split, cropBox, fmt } from '../common.jsx';
import { useStore } from '../store.js';
import { ForecastFigure } from '../forecast.jsx';

const { Text } = Typography;
const HOW = { fixed: 'Marked fixed', snoozed: 'Snoozed', hidden: 'Hidden for good' };

/* ---------- Favourites ---------- */
const FIGS = [
  ['power', 'Power used'], ['machines', 'Machines producing'], ['supply', 'Items short'], ['trains', 'Trains moving'], ['storage', 'Storage full'],
  ['forecast', 'Power forecast'], ['generators', 'Generators running'], ['areas', 'Areas with problems'], ['players', 'Players online'],
];
const FAV_DEFAULT = ['power', 'machines', 'supply', 'trains', 'storage'];
const FAV_MAX = 6;
const loadFavs = () => { try { const v = JSON.parse(localStorage.getItem('sc-favs')); if (Array.isArray(v) && v.length) return v; } catch { /* default */ } return FAV_DEFAULT; };

function TopBar({ M, sel, onSel }) {
  const [favs, setFavsRaw] = useState(loadFavs);
  const setFavs = (v) => { setFavsRaw(v); try { localStorage.setItem('sc-favs', JSON.stringify(v)); } catch { /* ignore */ } };
  const s = M.summary; const p = M.power;
  const gensOn = M.generators.filter((g) => g.state === 'producing').length;
  const probAreas = new Set(M.issues.filter((i) => i.area).map((i) => i.area)).size;
  const online = M.players.filter((x) => x.online).length;
  const nShort = M.short.length;
  const trip = M.issues.find((i) => i.key.startsWith('fuse-'));
  const BODY = {
    power: p ? (
      <>
        <Statistic title={trip ? <Flex align="center" gap={6}><Mark sev="red" size={10} /><span>Power used<span style={{ color: C.red }}>, fuse tripped †</span></span></Flex> : 'Power used'} value={p.used} suffix={`/ ${fmt(p.cap)} MW`} />
        <Tooltip title={`Peak ${fmt(p.peak)} MW`}>
          <Progress percent={(p.peak / p.cap) * 100} success={{ percent: (p.used / p.cap) * 100, strokeColor: C.text2 }} strokeColor={C.line} showInfo={false} size="small" />
        </Tooltip>
        <Text type="secondary" style={{ fontSize: 12 }}>Now {Math.round((p.used / p.cap) * 100)}%, peak {fmt(p.peak)} MW</Text>
      </>
    ) : <Statistic title="Power used" value="–" />,
    machines: (
      <>
        <Statistic title="Machines producing" value={s.producing} suffix={`/ ${s.machines}`} />
        <Progress percent={s.machines ? ((s.producing + s.backed) / s.machines) * 100 : 0} success={{ percent: s.machines ? (s.producing / s.machines) * 100 : 0, strokeColor: C.text2 }} strokeColor={C.line} showInfo={false} size="small" />
      </>
    ),
    supply: <Statistic title="Items short" value={M.attnShort.length} suffix={nShort > M.attnShort.length ? `+ ${nShort - M.attnShort.length} small` : undefined} />,
    trains: <Statistic title="Trains moving" value={s.moving} suffix={`/ ${s.trains}`} />,
    storage: <Statistic title="Storage full" value={s.storageFull} suffix={`/ ${s.storage}`} />,
    forecast: <ForecastFigure />,
    generators: <Statistic title="Generators running" value={gensOn} suffix={`/ ${M.generators.length}`} />,
    areas: <Statistic title="Areas with problems" value={probAreas} suffix={`/ ${M.areas.length}`} />,
    players: <Statistic title={<span>Players online <ArrowRightOutlined aria-label="opens the map" style={{ fontSize: 10, marginLeft: 2 }} /></span>} value={online} suffix={`/ ${M.players.length}`} />,
  };
  const target = { power: trip ? trip.key : 'power', forecast: 'page:power', generators: 'power', areas: M.ORDER[0]?.key ?? 'machines', players: 'map:players' };
  const cell = (id) => {
    const to = target[id] || id; const on = sel === to;
    return (
      <Card.Grid key={id} hoverable className={on ? 'gridon' : ''} style={{ flex: id === 'power' ? '2 1 280px' : id === 'forecast' ? '1 1 200px' : '1 1 150px', width: 'auto', padding: '12px 16px', cursor: 'pointer' }}
        onClick={() => onSel(to)} role="button" tabIndex={0} aria-pressed={on} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSel(to)}>
        {BODY[id]}
      </Card.Grid>
    );
  };
  const picker = (
    <Flex vertical gap={8} style={{ width: 240 }}>
      <Text type="secondary" style={{ fontSize: 12 }}>Pick up to {FAV_MAX}. They show in this order.</Text>
      <Checkbox.Group value={favs} onChange={(v) => setFavs(FIGS.map(([k]) => k).filter((k) => v.includes(k)))}>
        <Flex vertical gap={6}>{FIGS.map(([k, l]) => <Checkbox key={k} value={k} disabled={!favs.includes(k) && favs.length >= FAV_MAX}>{l}</Checkbox>)}</Flex>
      </Checkbox.Group>
      <Divider style={{ margin: '4px 0' }} />
      <Flex justify="space-between"><Button size="small" type="text" onClick={() => setFavs(FAV_DEFAULT)}>Reset</Button><Text type="secondary" style={{ fontSize: 12 }}>{favs.length} of {FAV_MAX}</Text></Flex>
    </Flex>
  );
  return (
    <Card size="small" className="topgrid" title={<span className="sub">Favourites</span>}
      extra={<Popover trigger="click" placement="bottomRight" title="Figures in this bar" content={picker}><Button size="small" type="text" icon={<EditOutlined />}>Edit</Button></Popover>}
      styles={{ body: { padding: 0, display: 'flex', flexWrap: 'wrap' } }}>
      {favs.length ? favs.map(cell) : <div style={{ padding: 16 }}><Text type="secondary">No favourites. Use Edit to pick figures.</Text></div>}
    </Card>
  );
}

/* ---------- Problem pager, actions, list ---------- */
function ProblemPager({ sel, onSel, list, hidden, onRestore }) {
  const cur = list.find((i) => i.key === keyOf(sel));
  const groups = ['Power', 'Trains', 'Supply'].map((g) => ({ g, n: list.filter((i) => i.group === g).length, sev: g === 'Power' ? 'red' : g === 'Trains' ? 'hatch' : 'orange' }));
  const hiddenBy = Object.keys(HOW).map((how) => ({ how, rows: hidden.filter((x) => x.how === how) })).filter((x) => x.rows.length);
  return (
    <Flex className="pager" align="center" gap={8} wrap>
      <Text type="secondary" style={{ fontSize: 12 }}>Problems</Text>
      <Segmented size="small" value={cur ? cur.group : null} onChange={(g) => { const f = list.find((i) => i.group === g); if (f) onSel(f.key); }}
        options={groups.map(({ g, n, sev }) => ({ value: g, label: `${g} ${n}`, disabled: !n, icon: <Mark sev={sev} size={10} /> }))} />
      <span style={{ flex: 1 }} />
      {hidden.length ? (
        <Popover trigger="click" placement="bottomRight" title="Hidden problems" content={(
          <Flex vertical gap={12} style={{ width: 340 }}>
            {hiddenBy.map(({ how, rows }) => (
              <div key={how}>
                <Text type="secondary" style={{ fontSize: 12 }}>{HOW[how]} {rows.length}</Text>
                <List size="small" dataSource={rows} renderItem={(x) => (
                  <List.Item actions={[<Button key="r" size="small" onClick={() => onRestore(x.key)}>Show again</Button>]}>
                    <span>{x.title} <Text type="secondary" style={{ fontSize: 12 }}>{x.how === 'snoozed' ? `until ${x.until}` : x.where}</Text></span>
                  </List.Item>
                )} />
              </div>
            ))}
          </Flex>
        )}>
          <Button size="small" type="text" icon={<EyeInvisibleOutlined />}>{hidden.length} hidden</Button>
        </Popover>
      ) : null}
    </Flex>
  );
}

/* Two actions per problem. Mark fixed hides it until its rule fires again; Snooze hides it until a time, or for good. */
function ProblemActions({ onAct, count }) {
  const [done, setDone] = useState(false);
  const [at, setAt] = useState(null);
  const [open, setOpen] = useState(false);
  const fixed = () => { setDone(true); setTimeout(() => { setDone(false); onAct('fixed'); }, 200); };
  // Snooze hides a problem until a moment: { label: 'HH:mm', at: epoch ms }. A time of day already past means tomorrow.
  const snooze = (until) => { setOpen(false); onAct('snoozed', until); };
  const untilTime = (t) => { let d = dayjs().hour(t.hour()).minute(t.minute()).second(0).millisecond(0); if (!d.isAfter(dayjs())) d = d.add(1, 'day'); return { label: d.format('HH:mm'), at: d.valueOf() }; };
  const menu = (
    <Flex vertical gap={8} style={{ width: 240 }}>
      {[['15 minutes', 15], ['1 hour', 60], ['4 hours', 240]].map(([l, mins]) => { const d = dayjs().add(mins, 'minute'); return <Button key={l} block onClick={() => snooze({ label: d.format('HH:mm'), at: d.valueOf() })}>For {l}</Button>; })}
      <Space.Compact block>
        <TimePicker format="HH:mm" minuteStep={5} value={at} onChange={setAt} style={{ flex: 1 }} placeholder="Until a time" needConfirm={false} />
        <Button disabled={!at} onClick={() => snooze(untilTime(at))}>Set</Button>
      </Space.Compact>
      <Divider style={{ margin: '4px 0' }} />
      <Button block type="text" icon={<EyeInvisibleOutlined />} onClick={() => { setOpen(false); onAct('hidden'); }}>Hide for good</Button>
    </Flex>
  );
  return (
    <Space size={4} wrap>
      <Tooltip title="Hides it now. It comes back if the game still reports it.">
        <Button size="small" onClick={fixed} className={done ? 'checking' : ''} icon={done ? <CheckCircleFilled className="checkpop" /> : <CheckOutlined />}>{count ? `Mark ${count} fixed` : 'Mark fixed'}</Button>
      </Tooltip>
      <Popover trigger="click" open={open} onOpenChange={setOpen} title="Snooze" content={menu} placement="bottomRight">
        <Button size="small" icon={<ClockCircleOutlined />}>{count ? `Snooze ${count}` : 'Snooze'} <DownOutlined style={{ fontSize: 10 }} /></Button>
      </Popover>
    </Space>
  );
}

function ProblemList({ list, group, curKey, onPick, onAct }) {
  const [picked, setPicked] = useState([]);
  const [selecting, setSelecting] = useState(false);
  const rows = list.filter((i) => i.group === group);
  const keys = picked.filter((k) => rows.some((r) => r.key === k));
  const stop = () => { setSelecting(false); setPicked([]); };
  const idx = rows.findIndex((r) => r.key === curKey);
  /* Up and down step through this list only, while it has focus. */
  const onKey = (e) => {
    if (e.target.closest('input, textarea, [role="combobox"]') || !rows.length) return;
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!d) return;
    e.preventDefault(); onPick(rows[Math.max(0, Math.min(rows.length - 1, idx + d))].key);
  };
  return (
    <div className="plist" tabIndex={0} onKeyDown={onKey} aria-label={`${group} problems. Up and down arrows move between them.`}>
      {selecting || rows.length > 1 ? (
        <Flex align="center" justify="space-between" gap={8} wrap className="plisthead">
          <Text type="secondary" style={{ fontSize: 12 }}>{selecting ? `${keys.length} of ${rows.length} selected` : '↑ ↓ to move'}</Text>
          {selecting
            ? <Space size={4} wrap>{keys.length ? <ProblemActions count={keys.length} onAct={(how, until) => { onAct(how, until, keys); stop(); }} /> : null}<Button size="small" onClick={stop}>Cancel</Button></Space>
            : <Button size="small" icon={<CheckSquareOutlined />} onClick={() => setSelecting(true)}>Select</Button>}
        </Flex>
      ) : null}
      <Table size="small" pagination={false} rowKey="key" dataSource={rows} showHeader={false}
        rowSelection={selecting ? { selectedRowKeys: keys, onChange: setPicked } : undefined}
        onRow={(r) => ({
          onClick: (e) => { if (e.target.closest('.ant-table-selection-column')) return; if (selecting) setPicked(keys.includes(r.key) ? keys.filter((k) => k !== r.key) : [...keys, r.key]); else onPick(r.key); },
          className: r.key === curKey ? 'picked' : '', style: { cursor: 'pointer' },
        })}
        columns={[
          { title: 'Problem', dataIndex: 'title', render: (t, r) => <Flex align="center" gap={6}><Mark sev={r.sev} size={10} /><span style={{ fontWeight: r.key === curKey ? 600 : 400 }}>{t}</span></Flex> },
          { title: 'Where', dataIndex: 'where', responsive: ['md'], render: (w, r) => <Text type="secondary">{r.item ? 'Whole factory' : w}</Text> },
          { title: 'How bad', key: 'v', align: 'right', render: (_, r) => <span className="num">{r.item ? `−${fmt(r.item.used - r.item.made, 1)} /min` : r.value}</span> },
        ]} />
    </div>
  );
}

/* ---------- Problem detail: the action first, the facts as a strip, the map beside them, machines as plain rows ---------- */
function DetailPanel({ M, s, go, curKey, onAct, narrow }) {
  const [mPick, setMPick] = useState(null);
  const pts = s.machines?.length ? s.machines.map((m) => m.xy) : s.train ? [s.train.xy] : null;
  const box = pts && !s.byType && !s.mapKey?.startsWith('fuse-') && !s.mapKey?.startsWith('battery-') ? cropBox(pts, s.train ? 45 : 20) : null;
  const isIssue = M.issues.some((i) => i.key === curKey);
  const fullStore = M.storage.filter((x) => x.full);
  const mapTo = s.train ? `train-${s.train.id}` : s.mapKey || (s.machines ? curKey : null);
  const actions = (
    <Space size={4} wrap>
      {onAct && isIssue ? <ProblemActions key={curKey} onAct={onAct} /> : null}
      {mapTo ? <Button size="small" type="primary" icon={<AimOutlined />} onClick={() => go('map', mapTo)} aria-label={`Show ${s.title.toLowerCase()} on the map`}>Show on map</Button> : null}
    </Space>
  );
  const mrow = (m) => (
    <List.Item key={m.id} className={`mrow${mPick && mPick.id === m.id ? ' picked' : ''}`} onClick={() => setMPick(mPick && mPick.id === m.id ? null : m)}>
      <Flex align="center" gap={12} style={{ width: '100%', minWidth: 0 }}>
        <Mark sev={m.state === 'unpowered' ? 'red' : m.state} size={10} />
        <b>{m.name}</b>
        <span className="sub" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.recipe}{narrow || !m.area ? '' : ` · ${M.areaName(m.area)}`}</span>
        <span>{stateLabel(m.state)}</span><span className="num sub" title="Clock speed">Clock {m.speed}%</span>
      </Flex>
    </List.Item>
  );
  return (
    <Card size="small" className="detail" title={<Flex align="center" gap={8}>{s.sev ? <Mark sev={s.sev} /> : null}{s.title}<RefMark m={s.mark} sev={s.sev} /></Flex>}
      extra={narrow ? null : actions}>
      {/* On a phone the actions go under the title, so the title keeps its room. */}
      {narrow ? <div style={{ marginBottom: 12 }}>{actions}</div> : null}
      <div className="dbody">
        <DetailLead s={s} />
        {box ? <div className="crop dcrop"><MapCrop M={M} focus={s.machines || []} trains={s.train ? [s.train] : []} box={box} picked={mPick} /></div> : null}
      </div>
      {s.byType ? (
        <Table style={{ marginTop: 12 }} size="small" pagination={false} rowKey="type" dataSource={M.byType} columns={[
          { title: 'Type', dataIndex: 'type' },
          { title: 'Count', dataIndex: 'n', align: 'right', render: (v) => <span className="num">{v}</span> },
          { title: 'Producing', key: 'p', width: narrow ? undefined : '34%', render: (_, t) => <Flex align="center" gap={8}><Progress percent={(t.producing / t.n) * 100} strokeColor={C.text2} showInfo={false} size="small" style={{ flex: 1, margin: 0 }} /><span className="num" style={{ minWidth: 44, textAlign: 'right' }}>{t.producing} / {t.n}</span></Flex> },
          { title: 'Backed up', dataIndex: 'blocked', align: 'right', responsive: ['md'], render: (v) => (v ? <span className="num">{v}</span> : <Text type="secondary">–</Text>) },
          { title: 'Idle', dataIndex: 'idle', align: 'right', responsive: ['md'], render: (v) => (v ? <span className="num">{v}</span> : <Text type="secondary">–</Text>) },
          { title: 'No power', dataIndex: 'unpowered', align: 'right', render: (v) => (v ? <Flex align="center" justify="flex-end" gap={4}><Mark sev="red" size={10} /><span className="num">{v}</span></Flex> : <Text type="secondary">–</Text>) },
        ]} />
      ) : null}
      {s.machines ? <div className="dlist"><div className="ktitle">Machines <b className="num">{s.machines.length}</b></div><List size="small" dataSource={s.machines.slice(0, 40)} renderItem={mrow} />{s.machines.length > 40 ? <div className="sub">and {s.machines.length - 40} more</div> : null}</div> : null}
      {s.storage ? (
        <div className="dlist"><div className="ktitle">Storage <b className="num">{fullStore.length}</b></div>
          <List size="small" dataSource={fullStore.slice(0, 40)} renderItem={(st) => (
            <List.Item key={st.id}><Flex align="center" gap={12} style={{ width: '100%' }}><b style={{ flex: 1 }}>{(st.contents || []).join(', ') || 'Empty'}</b><span className="num sub">{st.slots} slots</span></Flex></List.Item>
          )} />
        </div>
      ) : null}
    </Card>
  );
}

/* ---------- Items table ---------- */
function ItemsCard({ M, sel, pick, narrow }) {
  const [view, setView] = useState('Short');
  const rows = M.items.map((i) => ({ ...i, key: i.name, net: +(i.made - i.used).toFixed(1), attn: needsAttn(i) }))
    .filter((i) => view === 'All' || (view === 'Short' ? i.net < 0 : i.net > 0))
    .sort((a, b) => (view === 'Surplus' ? b.net - a.net : a.net - b.net));
  const columns = [
    { title: 'Item', dataIndex: 'name', align: 'left', render: (n, r) => <Flex align="center" gap={8} style={{ whiteSpace: 'nowrap' }}>{r.attn ? <Mark sev="orange" size={10} title="Needs attention" /> : <span style={{ width: 12, flex: 'none' }} />}<span>{n}</span></Flex> },
    { title: 'Made', dataIndex: 'made', align: 'right', responsive: ['md'], sorter: (a, b) => a.made - b.made, render: (v) => <span className="num">{fmt(v, 1)}</span> },
    { title: 'Used', dataIndex: 'used', align: 'right', responsive: ['md'], sorter: (a, b) => a.used - b.used, render: (v) => <span className="num">{fmt(v, 1)}</span> },
    { title: 'Net', dataIndex: 'net', align: 'right', sorter: (a, b) => a.net - b.net, render: (v, r) => <span className="num" style={{ color: r.attn ? C.orange : C.text2, fontWeight: r.attn ? 600 : 400 }}>{v > 0 ? '+' : v < 0 ? '−' : ''}{fmt(Math.abs(v), 1)}</span> },
    { title: 'Covered', key: 'cov', width: narrow ? 110 : 240, render: (_, r) => {
      const pct = r.used ? Math.min(100, (r.made / r.used) * 100) : 100;
      return <Progress percent={Math.round(pct * 10) / 10} size="small" strokeColor={r.attn ? C.orange : C.text3} showInfo={!narrow} format={(v) => (r.used ? `${v}%` : '–')} />;
    } },
  ];
  return (
    <Card size="small" title={<span>Items <span className="sub">per minute</span></span>} extra={<Segmented size="small" value={view} onChange={setView} options={['Short', 'Surplus', 'All']} />}>
      <Table size="small" pagination={false} dataSource={rows} columns={columns} scroll={{ y: 420 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No items to show." /> }}
        onRow={(r) => ({ onClick: () => pick('item:' + r.name), className: sel === 'item:' + r.name ? 'picked' : '', style: { cursor: 'pointer' } })} />
      <div className="sub foot">Orange: under 95% covered and at least 1/min short. Covered is what is made as a share of what is used.</div>
    </Card>
  );
}

/* ---------- Page ---------- */
export default function Dashboard({ go }) {
  const { message: msg } = AntApp.useApp();
  const narrow = !Grid.useBreakpoint().md;
  const { live, status } = useCompanion();
  const M = useMemo(() => buildModel(live, status), [live, status]);
  // Other pages can open a problem here: #/dashboard?show=<problem key> (Power's "Open in problems").
  const [sel, setSel] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('show'));
  /* Hidden problems are remembered: { [key]: { how: 'fixed' | 'snoozed' | 'hidden', until: 'HH:mm', at: epoch ms } }.
     A snooze ends at its time. Mark fixed ends when the game stops reporting the problem, so it shows again if it comes back.
     Hide for good stays until you show it again. */
  const [hid, setHid] = useStore('sc-hidden', {});
  const issueKeys = M.issues.map((i) => i.key).join('|');
  useEffect(() => {
    if (!live?.factories) return undefined;
    const prune = () => {
      const now = Date.now(); const keys = new Set(M.issues.map((i) => i.key)); let changed = false; const n = { ...hid };
      for (const [k, v] of Object.entries(hid)) {
        if ((v.how === 'snoozed' && v.at && v.at <= now) || (v.how === 'fixed' && !keys.has(k))) { delete n[k]; changed = true; }
      }
      if (changed) setHid(n);
    };
    prune();
    const id = setInterval(prune, 20000);
    return () => clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueKeys, JSON.stringify(hid), !!live?.factories]);

  if (!live || !live.factories) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Waiting for live figures from the game." /></Card>;

  const list = M.ORDER.filter((i) => !hid[i.key]);
  const hidden = M.ORDER.filter((i) => hid[i.key]).map((i) => ({ ...i, ...hid[i.key] }));
  // The selection falls back to the first problem, or to the power figure when nothing is wrong.
  const cur = sel && selection(sel, M) ? sel : (list[0]?.key ?? 'power');
  const pick = (k) => setSel(k);
  const act = (how, until, keys) => {
    const k = keyOf(cur); const ks = keys || [k]; const before = hid; const at = list.findIndex((i) => i.key === k);
    const rest = list.filter((i) => !ks.includes(i.key));
    const n = { ...hid }; ks.forEach((x) => { n[x] = { how, until: until?.label, at: until?.at }; }); setHid(n);
    until = until?.label;
    if (ks.includes(k) && rest.length) pick(rest[Math.min(Math.max(at, 0), rest.length - 1)].key);
    const what = ks.length > 1 ? `${ks.length} problems` : 'Problem';
    const text = how === 'fixed' ? `${what === 'Problem' ? 'It' : what} ${ks.length > 1 ? 'come' : 'comes'} back if the game still reports ${ks.length > 1 ? 'them' : 'it'}.`
      : how === 'snoozed' ? `${what} snoozed until ${until}.` : `${what} hidden for good.`;
    const mk = 'act-' + Date.now();
    /* In-app feedback is a message (max 3 stacked). Message has no action slot, so Undo is a link-style button in the content. */
    msg[how === 'fixed' ? 'success' : 'info']({
      key: mk, duration: 6,
      content: <span><b>{HOW[how]}.</b> {text} <Button size="small" type="link" onClick={() => { setHid(before); pick(k); msg.destroy(mk); }}>Undo</Button></span>,
    });
  };
  const restore = (k) => { const n = { ...hid }; delete n[k]; setHid(n); pick(k); };
  const curItem = list.find((i) => i.key === keyOf(cur));
  const s = selection(cur, M);

  return (
    <div className="stack">
      <TopBar M={M} sel={cur.startsWith('short-') ? 'supply' : cur} onSel={(id) => (id === 'page:power' ? go('power') : id === 'map:players' ? go('map') : pick(id))} />
      <section id="detail-d" className="attached" aria-label="Problems">
        <ProblemPager sel={cur} onSel={pick} list={list} hidden={hidden} onRestore={restore} />
        <Split id="probs" cls="probsplit" bp={1600} init={35} min={22}>
          {curItem ? <ProblemList key={curItem.group} list={list} group={curItem.group} curKey={keyOf(cur)} onPick={pick} onAct={act} /> : null}
          <DetailPanel key={cur} M={M} s={s} go={go} curKey={keyOf(cur)} onAct={act} narrow={narrow} />
        </Split>
      </section>
      <ItemsCard M={M} sel={cur} pick={pick} narrow={narrow} />
    </div>
  );
}
