// Connected networks of lines (power lines, belts, pipes, rails, hypertubes): which lines belong together, and the colours and
// names you give them. A network is found from the lines' end points: two lines are joined when their ends are close
// (splitters, junctions, lifts, track and tube pieces, poles). With "Through machines" lines that end at the same machine
// are joined too, which for belts and pipes usually means a whole factory.
// Saved per world in localStorage `sc-nets-<world>`: [{ id, name, color, layer, seeds: [lineId], through }], hidden ones in
// `sc-nets-hidden-<world>`. A saved network follows the lines by position, so new pieces built onto it take its colour.
import { useState } from 'react';
import { Button, Flex, Input, List, Modal, Popconfirm, Space, Switch, Typography } from 'antd';
import { DeleteOutlined, EditOutlined } from '@ant-design/icons';
import { useStore } from '../store.js';
import { C } from '../theme.js';
import { DRAW_COLORS } from './draw.jsx';
import { NET_LAYERS, networkOf } from './netcore.js';
export { NET_LAYERS, networkOf, resolveNetworks } from './netcore.js';

export function useNetworks(world) {
  const w = world || 'default';
  const [nets, setNets] = useStore(`sc-nets-${w}`, []);
  const [hidden, setHidden] = useStore(`sc-nets-hidden-${w}`, []);
  const list = Array.isArray(nets) ? nets : [];
  return {
    nets: list, hidden, setHidden,
    save: (net) => setNets(list.some((n) => n.id === net.id) ? list.map((n) => (n.id === net.id ? net : n)) : [...list, net]),
    remove: (id) => { setNets(list.filter((n) => n.id !== id)); setHidden(hidden.filter((h) => h !== id)); },
    restore: (net) => setNets([...list, net]),
  };
}
export const newNetId = () => `net-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function Swatches({ value, onChange }) {
  return (
    <Flex gap={8} role="radiogroup" aria-label="Colour">
      {DRAW_COLORS.map(([name, col]) => (
        <button key={col} type="button" role="radio" aria-checked={value === col} aria-label={name} title={name} onClick={() => onChange(col)}
          style={{ width: 24, height: 24, borderRadius: 4, border: `1px solid ${C.line}`, background: col, cursor: 'pointer', padding: 0, outline: value === col ? `2px solid ${C.text}` : 'none', outlineOffset: 2 }} />
      ))}
    </Flex>
  );
}

/** The Network block under a selected line: size, name, colour, Through machines, Save / Remove colour. */
export function NetworkBlock({ S, line, machines, N, resolved, onLines }) {
  const layer = line.layer;
  const [through, setThrough] = useState(false);
  const mine = resolved.find((n) => n.lines.some((l) => l.id === line.id));
  const th = mine ? mine.through : through;
  const lines = networkOf(S, layer, line.id, th ? machines : null);
  const [name, setName] = useState(mine?.name || '');
  const [color, setColor] = useState(mine?.color || DRAW_COLORS[3][1]);
  const word = NET_LAYERS[layer].toLowerCase();
  const doSave = () => {
    const seeds = lines.slice(0, 6).map((l) => l.id);
    N.save({ id: mine?.id || newNetId(), name: name.trim(), color, layer, seeds, through: th });
  };
  return (
    <div className="dlist netblock">
      <div className="ktitle">Network <b className="num">{lines.length}</b> {lines.length === 1 ? 'line' : 'lines'}</div>
      <div className="sub" style={{ marginLeft: 0, marginBottom: 8 }}>{th ? 'Joined through machines.' : 'Joined where lines meet (splitters, junctions, lifts, poles).'} It lights up while this card is open.</div>
      <Flex vertical gap={10}>
        <Input value={name} maxLength={60} placeholder="Name this network (optional)" onChange={(e) => setName(e.target.value)} aria-label="Network name" />
        <Swatches value={color} onChange={setColor} />
        <Flex align="center" gap={8}><Switch size="small" checked={th} onChange={(v) => { if (mine) N.save({ ...mine, through: v, seeds: networkOf(S, layer, line.id, v ? machines : null).slice(0, 6).map((l) => l.id) }); else setThrough(v); onLines?.(); }} aria-label="Through machines" /><span>Through machines</span></Flex>
        <Flex gap={8} wrap>
          <Button size="small" type="primary" onClick={doSave}>{mine ? 'Save changes' : `Colour this ${word} network`}</Button>
          {mine ? <Button size="small" onClick={() => N.remove(mine.id)}>Remove colour</Button> : null}
        </Flex>
      </Flex>
    </div>
  );
}

/** The window that lists networks: rename, recolour, delete. */
export function ManageNetworks({ open, onClose, N, message, flyTo }) {
  const [edit, setEdit] = useState(null); // { id, name, color }
  const save = () => { const n = N.nets.find((x) => x.id === edit.id); if (n) N.save({ ...n, name: edit.name.trim(), color: edit.color }); setEdit(null); };
  const del = (n) => {
    N.remove(n.id);
    const mk = `net-del-${n.id}`;
    message?.info({ key: mk, duration: 6, content: <span><b>Network removed.</b> {n.name || NET_LAYERS[n.layer]} <Button size="small" type="link" onClick={() => { N.restore(n); message.destroy(mk); }}>Undo</Button></span> });
  };
  return (
    <Modal open={open} onCancel={onClose} footer={null} centered title="Networks" width={460}>
      <List size="small" dataSource={N.nets} locale={{ emptyText: 'No networks yet. Click a line on the map to colour its network.' }} renderItem={(n) => (
        <List.Item key={n.id} actions={edit?.id === n.id ? [<Button key="s" size="small" onClick={save}>Save</Button>, <Button key="c" size="small" onClick={() => setEdit(null)}>Cancel</Button>] : [
          <Button key="f" size="small" onClick={() => { flyTo?.(n); onClose(); }}>Show</Button>,
          <Button key="r" size="small" icon={<EditOutlined />} onClick={() => setEdit({ id: n.id, name: n.name, color: n.color })}>Edit</Button>,
          <Popconfirm key="d" title="Remove this network?" description="Its lines look normal again." okText="Remove" cancelText="Keep" onConfirm={() => del(n)}><Button size="small" icon={<DeleteOutlined />}>Remove</Button></Popconfirm>,
        ]}>
          {edit?.id === n.id ? (
            <Flex vertical gap={8} style={{ width: '100%' }}><Input autoFocus value={edit.name} maxLength={60} onChange={(e) => setEdit({ ...edit, name: e.target.value })} onPressEnter={save} aria-label="Network name" /><Swatches value={edit.color} onChange={(color) => setEdit({ ...edit, color })} /></Flex>
          ) : (
            <Flex align="center" gap={8}><span style={{ width: 18, height: 4, borderRadius: 2, background: n.color, flex: 'none' }} /><b style={{ fontWeight: 500 }}>{n.name || `${NET_LAYERS[n.layer]} network`}</b><Typography.Text type="secondary" style={{ fontSize: 12 }}>{NET_LAYERS[n.layer]}</Typography.Text></Flex>
          )}
        </List.Item>
      )} />
      <Space />
    </Modal>
  );
}
