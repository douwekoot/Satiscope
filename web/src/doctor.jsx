// Factory doctor parts shared by the Doctor page, the Overview factory window and the Dashboard: the diagnosis title,
// its full detail (What to do, needed vs arrives, fixes, chain, machines) and a compact list for a factory window.
// The diagnoses come from the companion (live.doctor, src/doctor.js); this file only shows them.
import { App as AntApp, Button, Flex, Progress, Table, Tag, Timeline, Tooltip } from 'antd';
import { AimOutlined, PlusOutlined } from '@ant-design/icons';
import { C } from './theme.js';
import { Mark, RefMark, fmt } from './common.jsx';
import { useStore } from './store.js';

export const TYPES = ['Power', 'Transport', 'Supply'];
const STATE = { producing: 'Producing', idle: 'Idle', blocked: 'Backed up' };

/* How long a diagnosis has lasted, from its first-seen time. */
export function sinceText(since, now = Date.now()) {
  if (!since) return null;
  const min = Math.max(0, Math.round((now - since) / 60000));
  if (min < 1) return 'Under a minute';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

export const Likely = () => (
  <Tooltip title="Read from the rate: it sits at the belt or pipe limit. FRM does not report belt load.">
    <Tag style={{ marginInlineEnd: 0, color: C.text2 }} tabIndex={0}>Likely</Tag>
  </Tooltip>
);

export function DiagTitle({ d, strong }) {
  return (
    <Flex align="center" gap={8} style={{ minWidth: 0 }}>
      <Mark sev={d.sev} />
      <span style={{ color: C.text, fontWeight: strong ? 500 : 400 }}>{d.title}</span>
      <RefMark m={d.mark} sev={d.sev} />
      {d.likely ? <Likely /> : null}
    </Flex>
  );
}

/* Needed vs arrives as a meter: orange below 100%, grey for backed up (taken vs made). */
function Coverage({ d }) {
  if (d.need == null || d.got == null || !d.need) return null;
  const p = Math.min(100, Math.round((d.got / d.need) * 100));
  const [a, b] = d.coverLabel || ['Arrives', 'Needed'];
  return (
    <div className="dcover" role="meter" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label={`${a} ${fmt(d.got, 1)} of ${fmt(d.need, 1)} ${d.unit}`}>
      <Flex justify="space-between" className="sub">
        <span>{a} <span className="num" style={{ color: C.text }}>{fmt(d.got, 1)}</span> {d.unit}</span>
        <span>{b} <span className="num" style={{ color: C.text }}>{fmt(d.need, 1)}</span> {d.unit}</span>
      </Flex>
      <Progress percent={p} showInfo={false} size="small" strokeColor={p < 100 && d.sev !== 'blocked' ? C.orange : C.text3} railColor={C.border} />
    </div>
  );
}

function Chain({ d, onPick }) {
  const items = d.chain.map((s, i) => ({
    key: i,
    icon: <Mark sev={s.sev || 'orange'} />,
    content: (
      <div className="chainstep">
        <div>
          {s.key && s.key !== d.key && onPick
            ? <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} onClick={() => onPick(s.key)}>{s.title}</Button>
            : <span style={{ color: C.text, fontWeight: s.key === d.key ? 500 : 400 }}>{s.title}</span>}
          <RefMark m={s.mark} sev={s.sev} />
          {s.root ? <Tag style={{ marginInlineStart: 8, color: C.text2 }}>Root cause</Tag> : null}
        </div>
        <div className="sub">{s.where}</div>
      </div>
    ),
  }));
  return <Timeline items={items} />;
}

function Machines({ d }) {
  const cols = [
    { title: 'Machine', dataIndex: 'name', key: 'n' },
    { title: 'State', key: 's', render: (_, m) => <Flex gap={6} align="center"><Mark sev={m.state} size={10} /><span>{STATE[m.state] || m.state}</span></Flex> },
    { title: 'Clock', key: 'c', align: 'right', render: (_, m) => <span className="num">{m.clock}%</span> },
    { title: d.type === 'Power' ? 'Load' : 'Productivity', key: 'p', align: 'right', render: (_, m) => <span className="num">{m.productivity}%</span> },
    {
      title: `${d.slotSide === 'out' ? 'Output' : 'Input'} slot, ${d.slotItem}`, key: 'i', width: 200,
      render: (_, m) => (m.slotMax ? (
        <Flex align="center" gap={8}>
          <Progress percent={Math.round((m.slot / m.slotMax) * 100)} showInfo={false} size="small" strokeColor={C.text3} railColor={C.border} style={{ flex: 1, margin: 0 }} />
          <span className="num sub">{m.slot}/{m.slotMax}</span>
        </Flex>
      ) : <span className="sub">Empty</span>),
    },
  ];
  return <Table size="small" pagination={false} rowKey="id" columns={cols} dataSource={d.machines} scroll={{ y: 248, x: 640 }} />;
}

/* "Add to Work": one of your own tasks in the Fix phase, with Undo. */
function useAddToWork() {
  const { message } = AntApp.useApp();
  const [userTasks, setUserTasks] = useStore('sc-work-user', []);
  return (text, area) => {
    const before = userTasks;
    setUserTasks([...userTasks, { key: `u-${Date.now()}`, text, phase: 'fix', project: 'none', area: area || null }]);
    const undo = () => { setUserTasks(before); message.destroy('work'); };
    message.success({ key: 'work', content: <span>Added to Work, phase Fix. <Button type="link" size="small" onClick={undo}>Undo</Button></span> });
  };
}

/* The whole detail of one diagnosis. onPick opens another diagnosis (a chain step); go opens the map. */
export function DiagDetail({ d, onPick, go, actions }) {
  const add = useAddToWork();
  const since = sinceText(d.since);
  const facts = [...(d.facts || []), ...(since ? [['Since', since]] : [])];
  return (
    <div className="dlead" style={{ gap: 20 }}>
      <div className="dwhere">{d.areaName} · {d.where} · {d.type}</div>
      <div className="dact" style={{ borderLeftColor: d.sev === 'red' ? C.red : C.orange }}>
        <div className="ktitle">What to do</div>
        <div className="dacttext">{d.rule}</div>
      </div>
      <Coverage d={d} />
      <div className="facts">{facts.map(([k, v]) => <div key={k} className="fact"><div className="ktitle">{k}</div><div className="num">{v}</div></div>)}</div>
      <div className="dsect">
        <div className="dsect-h">Fixes</div>
        {d.fixes.map(([what, eff], i) => (
          <Flex key={i} className="dfix" justify="space-between" align="flex-start" gap={12}>
            <div style={{ minWidth: 0 }}><div style={{ color: C.text }}>{what}</div><div className="sub">{eff}</div></div>
            <Button size="small" icon={<PlusOutlined />} onClick={() => add(`${what.replace(/^Or /, '').replace(/\.$/, '')} (${d.areaName})`, d.area)}>Add to Work</Button>
          </Flex>
        ))}
      </div>
      <div className="dsect"><div className="dsect-h">{d.chain.length > 1 ? 'Chain' : 'Cause'}</div><Chain d={d} onPick={onPick} /></div>
      <div className="dsect"><div className="dsect-h">Machines</div><Machines d={d} /></div>
      <Flex justify="flex-end" gap={8} wrap>
        {actions}
        {go ? <Button type="primary" size="small" icon={<AimOutlined />} onClick={() => go('map', 'doc-' + d.key)}>Show on map</Button> : null}
      </Flex>
    </div>
  );
}

/* The Diagnosis part of a factory window: one row per diagnosis in the factory's areas. */
export function DiagnosisList({ list, onOpen }) {
  if (!list.length) return <div className="sub">No problems in this factory.</div>;
  return (
    <div className="fdiag-list">
      {list.map((d) => (
        <div key={d.key} className="fdiag">
          <Flex justify="space-between" align="center" gap={8} wrap>
            <DiagTitle d={d} /><span className="num sub">{d.loss}</span>
          </Flex>
          <div className="fdiag-rule">{d.rule}</div>
          <div className="fdiag-rule"><Button type="link" size="small" style={{ padding: 0 }} onClick={() => onOpen(d.key)}>Open in Doctor</Button></div>
        </div>
      ))}
    </div>
  );
}
