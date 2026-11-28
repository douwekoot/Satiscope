// Map tab: toolbar (search, layers, problems only, key), the map canvas with zoom buttons, scale bar and background
// switch, and a detail card on the right (a bottom Drawer on narrow screens). Show on map from the Dashboard and Work
// arrives as #/map?show=<target> and rings the target.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App as AntApp, AutoComplete, Button, Card, Checkbox, Divider, Drawer, Dropdown, Flex, Grid, Input, List, Popover, Segmented, Space, Switch, Tooltip } from 'antd';
import {
  BlockOutlined, CloseOutlined, DownloadOutlined, DownOutlined, ExpandOutlined, InfoCircleOutlined, MinusOutlined, PlusOutlined, PushpinOutlined, SearchOutlined, UploadOutlined, UserOutlined,
} from '@ant-design/icons';
import { C } from '../theme.js';
import { useCompanion, useStaticLayers } from '../companion.jsx';
import { buildModel, stateLabel } from '../model.jsx';
import { Mark, RefMark, fmt } from '../common.jsx';
import { useStore } from '../store.js';
import MapCanvas, { RES, cellOf, prepStatic } from '../map/MapCanvas.jsx';
import { useWorldBg } from '../map/worldbg.js';
import { PIN_KINDS, PinForm, PinGlyph, PinInfo, downloadPins, mergePins, newPinId, parsePinsFile, usePinUndo, usePins } from '../map/pins.jsx';

const LAYER_GROUPS = [
  ['Factory', [['machines', 'Machines'], ['generators', 'Generators'], ['storage', 'Storage']]],
  ['Transport', [['belts', 'Belts'], ['rails', 'Rails'], ['trains', 'Trains'], ['stations', 'Stations']]],
  ['Power', [['cables', 'Power lines']]],
  ['World', [['nodes', 'Resource nodes'], ['areas', 'Area names'], ['grid', 'Grid'], ['players', 'Players'], ['pins', 'Pins']]],
];
const LAYERS0 = ['machines', 'generators', 'storage', 'belts', 'rails', 'trains', 'stations', 'nodes', 'areas', 'grid', 'players', 'pins'];

/* Marks for the key: the shapes the canvas draws. */
function KeyMark({ sev }) {
  const s = 12;
  const g = {
    producing: <circle cx="6" cy="6" r="4.5" fill={C.text2} />,
    blocked: <g><circle cx="6" cy="6" r="4.5" fill="none" stroke={C.text2} strokeWidth="1.5" /><circle cx="6" cy="6" r="1.6" fill={C.text2} /></g>,
    idle: <circle cx="6" cy="6" r="4.5" fill="none" stroke={C.text3} strokeWidth="1.5" strokeDasharray="2 2" />,
    red: <polygon points="6,1 11,11 1,11" fill={C.red} />,
    derailed: <polygon points="6,1 11,11 1,11" fill={C.red} />,
    hatch: <g><defs><pattern id="keyhatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill={C.surface} /><rect width="2" height="4" fill={C.orange} /></pattern></defs><rect x="1.5" y="1.5" width="9" height="9" fill="url(#keyhatch)" stroke={C.orange} strokeWidth="1.5" /></g>,
  }[sev];
  return <svg width={s} height={s} viewBox="0 0 12 12" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>{g}</svg>;
}

function infoOf(o, M) {
  if (!o) return null;
  const cell = cellOf(o.xy?.[0] ?? 0, o.xy?.[1] ?? 0);
  if (o.kind === 'machine') {
    const np = o.state === 'unpowered';
    return { sev: np ? 'red' : o.state, mark: np ? '†' : null, title: o.name, where: `${o.recipe || 'No recipe'} · ${o.area ? M.areaName(o.area) : 'Outside any area'} · ${cell}`,
      rule: np ? 'No circuit. Connect it to a power pole, or remove it.' : o.state === 'blocked' ? 'Output is full. Take items out, or add a belt to storage.' : null,
      items: [{ key: 's', label: 'State', children: stateLabel(o.state) }, { key: 'p', label: 'Productive', children: o.prod != null ? `${o.prod}%` : '–' }, { key: 'k', label: 'Clock', children: `${o.speed}%` }, { key: 'w', label: 'Power', children: np ? 'None' : `${o.mw} of ${o.maxMw} MW` }] };
  }
  if (o.kind === 'generator') {
    return { sev: o.state === 'producing' ? 'producing' : 'idle', title: o.name, where: cell, rule: o.state === 'producing' ? null : 'Idle: no fuel. Feed it, or retire it.',
      items: [{ key: 'l', label: 'Load', children: `${o.load}%` }, { key: 'c', label: 'Capacity', children: `${o.cap} MW` }] };
  }
  if (o.kind === 'storage') {
    const full = o.used >= o.slots;
    return { sev: full ? 'blocked' : 'idle', title: 'Storage container', where: cell, items: [{ key: 'u', label: 'Slots used', children: `${o.used} of ${o.slots}` }, { key: 'c', label: 'Holds', children: (o.contents || []).join(', ') || 'Empty' }] };
  }
  if (o.kind === 'train') {
    const st = o.derailed ? 'derailed' : o.speed > 0 ? 'moving' : o.docked ? 'docked' : 'stopped';
    const sev = { derailed: 'red', stopped: 'hatch', docked: 'blocked', moving: 'producing' }[st];
    return { sev, mark: st === 'stopped' ? '§' : st === 'derailed' ? '‡' : null, title: o.name, where: `To ${o.to} · ${cell}`,
      rule: st === 'stopped' ? 'Stopped between stations. Check the track and the signals ahead.' : st === 'derailed' ? 'Off the track. Re-rail it or rebuild the track section.' : null,
      items: [{ key: 's', label: 'State', children: { derailed: 'Derailed', stopped: 'Stopped', docked: 'Docked', moving: 'Moving' }[st] }, { key: 'v', label: 'Speed', children: `${Math.round(o.speed)} km/h` }, { key: 't', label: 'Heading to', children: o.to }] };
  }
  if (o.kind === 'station') {
    const n = M.trains.filter((t) => t.to === o.name).length;
    return { sev: null, title: o.name, where: `Train station · ${cell}`, items: [{ key: 'h', label: 'Trains heading here', children: `${n}` }] };
  }
  if (o.kind === 'node') return { sev: null, title: `${o.type} node`, where: `${o.purity} · ${cell}`, items: [{ key: 'p', label: 'Purity', children: o.purity }, { key: 'u', label: 'Miner', children: o.used ? 'Yes' : 'None yet' }], node: true };
  if (o.kind === 'area') {
    const a = M.areaById[o.areaId]; if (!a) return null;
    const c = [(a.box[0] + a.box[2]) / 2, (a.box[1] + a.box[3]) / 2];
    return { sev: a.counts?.unpowered ? 'red' : null, title: a.name, where: `${a.role === 'power' ? `${a.generators} generators` : `${a.machines} machines`} · ${cellOf(c[0], c[1])}`,
      rule: (a.tasks || []).find((t) => t.phase === 'fix')?.text,
      items: [{ key: 'p', label: 'Productive', children: a.pct == null ? 'None producing' : `${a.pct}%` }, { key: 'w', label: 'Power', children: `${fmt(a.mw)} MW, peak ${fmt(a.peakMw)} MW` }], machines: M.machinesOf(a.id) };
  }
  return null;
}

function MapInfo({ o, M, onClose, onPick, go }) {
  const s = infoOf(o, M); if (!s) return null;
  const sevCol = s.sev === 'red' ? C.red : C.orange;
  return (
    <Card size="small" className="mapinfo detail" title={<Flex align="center" gap={8}>{s.sev ? <Mark sev={s.sev} /> : s.node ? <span className="nodedot" style={{ background: RES[o.type] }} /> : null}{s.title}<RefMark m={s.mark} sev={s.sev === 'red' ? 'red' : 'orange'} /></Flex>}
      extra={<Button size="small" type="text" aria-label="Close details" icon={<CloseOutlined />} onClick={onClose} />}>
      <div className="dlead">
        <div className="dwhere">{s.where}</div>
        {s.rule ? <div className="dact" style={{ borderLeftColor: sevCol }}><div className="ktitle">What to do</div><div className="dacttext">{s.rule}</div></div> : null}
        <div className="facts">{s.items.map((it) => <div key={it.key} className="fact"><div className="ktitle">{it.label}</div><div>{it.children}</div></div>)}</div>
      </div>
      {s.machines?.length ? (
        <div className="dlist"><div className="ktitle">Machines <b className="num">{s.machines.length}</b></div>
          <List size="small" dataSource={s.machines.slice(0, 40)} renderItem={(m) => (
            <List.Item key={m.id} className="mrow" onClick={() => onPick(m)}>
              <Flex align="center" gap={10} style={{ width: '100%', minWidth: 0 }}><Mark sev={m.state === 'unpowered' ? 'red' : m.state} size={10} /><span style={{ flex: 1 }}>{m.name}</span><span className="sub">{m.recipe}</span></Flex>
            </List.Item>
          )} />
        </div>
      ) : null}
      {o.kind === 'train' ? <Button size="small" style={{ marginTop: 12 }} onClick={() => go('trains')}>Open in Trains</Button> : null}
    </Card>
  );
}

/* What Show on map opens: an issue key (np-A9, starved-A1, train-<id>, short-<item>), area:<id>, trains, or an alert (JSON). */
function showTarget(show, M) {
  if (!show) return null;
  const mk = (ids, pts, text, pick) => ({ ids: new Set(ids), pts, text, pick });
  if (show === 'trains') return mk(M.trains.map((t) => t.id), M.trains.map((t) => t.xy), `Showing all ${M.trains.length} trains.`);
  if (show.startsWith('{')) {
    let a; try { a = JSON.parse(show); } catch { return null; }
    const t = a.target || {};
    if (t.type === 'trains') { const tr = M.trains.find((x) => x.id === t.id || x.name === t.id); return tr ? mk([tr.id], [tr.xy], a.title || `${tr.name}`, { ...tr, kind: 'train' }) : mk(M.trains.map((x) => x.id), M.trains.map((x) => x.xy), a.title || 'Trains'); }
    if (t.type === 'storage') { const s = M.storage.find((x) => x.id === t.id); return s ? mk([s.id], [s.xy], a.title || 'Storage', { ...s, kind: 'storage' }) : null; }
    if (t.type === 'circuit') {
      const cs = new Set(t.circuits || [t.id]); const ms = M.machines.filter((x) => cs.has(x.circuit)); const gs = M.generators.filter((x) => cs.has(x.circuit));
      const pts = [...ms.map((x) => x.xy), ...gs.map((x) => x.xy)];
      return pts.length ? mk(ms.map((x) => x.id), pts, `${a.title || 'Circuit'}: ${ms.length} machines on it.`) : null;
    }
    return null;
  }
  if (show.startsWith('store:')) { const st = M.storage.find((x) => x.id === show.slice(6)); return st ? mk([st.id], [st.xy], `Storage in ${M.areaName(st.area)}: ${st.used} of ${st.slots} slots used.`, { ...st, kind: 'storage' }) : null; }
  const train = show.startsWith('train-') ? M.trains.find((t) => `train-${t.id}` === show) : null;
  if (train) return mk([train.id], [train.xy], `${train.name} on the way to ${train.to}.`, { ...train, kind: 'train' });
  const pre = show.match(/^(np|starved|area)[-:](.+)$/);
  if (pre) {
    const a = M.areaById[pre[2]]; if (!a) return null;
    const ms = pre[1] === 'np' ? M.machinesOf(a.id, 'unpowered') : M.machinesOf(a.id);
    const c = [(a.box[0] + a.box[2]) / 2, (a.box[1] + a.box[3]) / 2];
    return mk(ms.map((x) => x.id), ms.length ? ms.map((x) => x.xy) : [c], pre[1] === 'np' ? `${ms.length} machines without power in ${a.name}.` : `${a.name}: ${ms.length} machines.`, { ...a, id: `area-${a.id}`, areaId: a.id, kind: 'area' });
  }
  if (show.startsWith('short-')) { const name = show.slice(6); const ms = M.machines.filter((x) => x.recipe === name); return ms.length ? mk(ms.map((x) => x.id), ms.map((x) => x.xy), `${name} is made here by ${ms.length} machines.`) : null; }
  return null;
}

function scaleBar(scale) {
  const step = [10, 25, 50, 100, 250, 500, 1000, 2000, 5000].find((s) => s * scale >= 70) || 5000;
  return { px: step * scale, label: step >= 1000 ? `${step / 1000} km` : `${step} m` };
}

export default function MapPage({ go }) {
  const narrow = !Grid.useBreakpoint().md;
  const { live, status } = useCompanion();
  const M = useMemo(() => buildModel(live, status), [live, status]);
  const st = useStaticLayers();
  const S = useMemo(() => prepStatic(st), [st]);
  const [layers, setLayers] = useStore('sc-map-layers', LAYERS0);
  const [mode, setMode] = useStore('sc-map-bg', 'colour');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [picked, setPicked] = useState(null);
  const [view, setView] = useState({ scale: 0.1 });
  const [hover, setHover] = useState('');
  const [q, setQ] = useState('');
  const bg = useWorldBg(mode);
  const canvas = useRef(null);
  const initialShow = useMemo(() => { const qs = window.location.hash.split('?')[1] || ''; return new URLSearchParams(qs).get('show'); }, []);
  const [target, setTarget] = useState(() => showTarget(initialShow, M));
  const targetApplied = useRef(false);
  const L = useMemo(() => new Set(layers), [layers]);
  const { message: msg } = AntApp.useApp();
  const world = status?.health?.world || 'default';
  const [pins, setPins] = usePins(world);
  const [placing, setPlacing] = useState(null); // null, 'new' or the id of the pin being moved
  const [pinForm, setPinForm] = useState(null); // { pin, editing } while the form is open
  const ctxAt = useRef(null);
  const fileIn = useRef(null);
  const pinUndo = usePinUndo();
  const pickedPin = picked?.kind === 'pin' ? pins.find((p) => p.id === picked.id) : null;

  useEffect(() => {
    if (!placing) return undefined;
    const f = (e) => { if (e.key === 'Escape') setPlacing(null); };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, [placing]);
  const showPins = () => { if (!layers.includes('pins')) setLayers([...layers, 'pins']); };
  const startPin = (x, y) => { setPlacing(null); setPinForm({ pin: { x, y }, editing: false }); };
  const onPlace = (x, y) => {
    if (placing && placing !== 'new') { setPins((l) => l.map((p) => (p.id === placing ? { ...p, x, y } : p))); setPlacing(null); showPins(); return; }
    startPin(x, y);
  };
  const savePin = (v) => {
    const f = pinForm; setPinForm(null);
    if (f.editing) { setPins((l) => l.map((p) => (p.id === f.pin.id ? { ...p, ...v } : p))); return; }
    const pin = { id: newPinId(), x: f.pin.x, y: f.pin.y, ...v, created: Date.now() };
    setPins((l) => [...l, pin]); showPins(); setPicked({ id: pin.id, kind: 'pin', xy: [pin.x, pin.y] });
  };
  const deletePin = (pin) => {
    const at = pins.findIndex((p) => p.id === pin.id);
    setPins((l) => l.filter((p) => p.id !== pin.id)); setPicked(null);
    pinUndo(pin, () => setPins((l) => (l.some((p) => p.id === pin.id) ? l : [...l.slice(0, at), pin, ...l.slice(at)])));
  };
  const importPins = (file) => {
    if (!file) return;
    file.text().then((t) => {
      const { pins: got, skipped } = parsePinsFile(t);
      setPins((l) => mergePins(l, got)); showPins();
      msg.success(`Imported ${got.length} ${got.length === 1 ? 'pin' : 'pins'}${skipped ? `, skipped ${skipped} without a title or position` : ''}.`);
    }).catch((e) => msg.error(`Could not import pins: ${e instanceof SyntaxError ? 'not a JSON file.' : e.message}`));
  };
  const pinMenu = { items: [
    { key: 'export', label: 'Export pins', icon: <DownloadOutlined />, disabled: !pins.length },
    { key: 'import', label: 'Import pins', icon: <UploadOutlined /> },
  ], onClick: ({ key }) => { if (key === 'export') downloadPins(pins, world); else fileIn.current?.click(); } };

  const problemIds = useMemo(() => new Set([...M.machines.filter((m) => m.state === 'unpowered').map((m) => m.id), ...M.trains.filter((t) => t.derailed || (!t.speed && !t.docked)).map((t) => t.id)]), [M]);

  // Show on map: the target may arrive after the first render (live data comes by SSE), so it is looked up until the
  // data is there, then the view flies to it once.
  useEffect(() => {
    if (targetApplied.current) return;
    const t = target || (initialShow && M.machines.length ? showTarget(initialShow, M) : null);
    if (!t || !canvas.current) return;
    if (!target) setTarget(t);
    targetApplied.current = true; canvas.current.flyTo(t.pts, 60); if (t.pick) setPicked(t.pick);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [M, target]);

  const searchOpts = useMemo(() => [
    ...(pins.length ? [{ label: 'Pins', options: pins.map((p) => ({ value: `pin:${p.id}`, label: `${p.title} (${p.kind.toLowerCase()} pin)`, search: `${p.title} ${p.note}` })) }] : []),
    { label: 'Areas', options: M.areas.map((a) => ({ value: `area:${a.id}`, label: a.name })) },
    { label: 'Trains and stations', options: [...M.trains.map((t) => ({ value: `train:${t.id}`, label: `${t.name} to ${t.to}` })), ...M.stations.map((s) => ({ value: `station:${s.name}`, label: `${s.name} station` }))] },
    { label: 'Machines', options: Object.values(M.machines.reduce((acc, m) => { const key = `${m.name}|${m.area}`; acc[key] = acc[key] || { value: `m:${m.id}`, label: `${m.name}, ${m.area ? M.areaName(m.area) : 'outside any area'}` }; return acc; }, {})) },
  ], [M, pins]);
  const onFind = (v) => {
    setQ('');
    const c = canvas.current; if (!c) return;
    if (v.startsWith('pin:')) { const p = pins.find((x) => x.id === v.slice(4)); if (p) { showPins(); c.flyTo([[p.x, p.y]], 40); setPicked({ id: p.id, kind: 'pin', xy: [p.x, p.y] }); } }
    else if (v.startsWith('area:')) { const a = M.areaById[v.slice(5)]; const ms = M.machinesOf(a.id); const cen = [(a.box[0] + a.box[2]) / 2, (a.box[1] + a.box[3]) / 2]; c.flyTo(ms.length ? ms.map((m) => m.xy) : [cen], 30); setPicked({ ...a, id: `area-${a.id}`, areaId: a.id, kind: 'area' }); }
    else if (v.startsWith('train:')) { const t = M.trains.find((x) => x.id === v.slice(6)); c.flyTo([t.xy], 50); setPicked({ ...t, kind: 'train' }); }
    else if (v.startsWith('station:')) { const s = M.stations.find((x) => x.name === v.slice(8)); c.flyTo([s.xy], 50); setPicked({ ...s, id: `st-${s.name}`, kind: 'station' }); }
    else { const m = M.machines.find((x) => x.id === v.slice(2)); c.flyTo([m.xy], 20); setPicked({ ...m, kind: 'machine' }); }
  };

  const layerPanel = (
    <Flex vertical gap={12} style={{ width: 220 }}>
      {LAYER_GROUPS.map(([g, opts]) => (
        <div key={g}><div className="ktitle" style={{ marginBottom: 6 }}>{g}</div>
          <Checkbox.Group value={layers} onChange={(v) => setLayers([...layers.filter((x) => !opts.some(([o]) => o === x)), ...v.filter((x) => opts.some(([o]) => o === x))])}>
            <Flex vertical gap={4}>{opts.map(([v, l]) => <Checkbox key={v} value={v} id={`layer-${v}`}>{l}</Checkbox>)}</Flex>
          </Checkbox.Group>
        </div>
      ))}
      <Divider style={{ margin: 0 }} /><Button size="small" type="text" onClick={() => setLayers(LAYERS0)}>Reset</Button>
    </Flex>
  );
  const keyPanel = (
    <Flex vertical gap={8} style={{ width: 230 }}>
      {[['producing', 'Producing'], ['blocked', 'Backed up'], ['idle', 'Idle'], ['red', 'No power †'], ['derailed', 'Train derailed ‡'], ['hatch', 'Train stopped §']].map(([s, l]) => <Flex key={s} align="center" gap={8}><KeyMark sev={s} />{l}</Flex>)}
      <Divider style={{ margin: '2px 0' }} /><div className="ktitle">Resource nodes</div>
      <div className="nodekey">{Object.keys(RES).map((n) => <span key={n}><span className="nodedot" style={{ background: RES[n] }} />{n}</span>)}</div>
      <div className="sub">Bigger dot: purer node. Dot with a centre: has a miner.</div>
      <Divider style={{ margin: '2px 0' }} /><div className="ktitle">Your pins</div>
      <div className="nodekey">{PIN_KINDS.map((k) => <Flex key={k} align="center" gap={6}><PinGlyph kind={k} />{k}</Flex>)}</div>
    </Flex>
  );
  const toolbar = (
    <Flex className="mapbar" gap={8} wrap align="center">
      <AutoComplete value={q} onChange={setQ} options={searchOpts} onSelect={onFind} style={{ width: narrow ? '100%' : 280 }}
        filterOption={(input, o) => o.label && String(o.search ?? o.label).toLowerCase().includes(input.toLowerCase())} popupMatchSelectWidth={320}>
        <Input prefix={<SearchOutlined style={{ color: C.text3 }} />} placeholder="Find an area, machine, train, station or pin" allowClear />
      </AutoComplete>
      <Space.Compact>
        <Tooltip title={placing ? 'Click the map to place the pin. Escape cancels.' : 'Add a pin: click the button, then the map'}>
          <Button icon={<PushpinOutlined />} aria-pressed={!!placing} type={placing ? 'primary' : 'default'} onClick={() => setPlacing(placing ? null : 'new')}>{placing ? 'Click the map' : 'Pin'}</Button>
        </Tooltip>
        <Dropdown menu={pinMenu} trigger={['click']} placement="bottomRight"><Button icon={<DownOutlined />} aria-label="Pin options" /></Dropdown>
      </Space.Compact>
      <input ref={fileIn} type="file" accept="application/json,.json" hidden onChange={(e) => { importPins(e.target.files?.[0]); e.target.value = ''; }} aria-label="Import pins file" />
      <Popover trigger="click" placement="bottomLeft" title="Layers" content={layerPanel}><Button icon={<BlockOutlined />}>Layers</Button></Popover>
      <Tooltip title="Fades everything that is fine"><Flex align="center" gap={6} className="mapswitch"><Switch size="small" id="only-problems" checked={onlyProblems} onChange={setOnlyProblems} /><label htmlFor="only-problems">Problems only</label></Flex></Tooltip>
      <Popover trigger="click" placement="bottomLeft" title="Key" content={keyPanel}><Button icon={<InfoCircleOutlined />}>Key</Button></Popover>
    </Flex>
  );
  const sb = scaleBar(view.scale);
  const player = M.players.find((p) => p.online) || M.players[0];
  const info = pickedPin ? (
    <PinInfo pin={pickedPin} onClose={() => setPicked(null)} onEdit={() => setPinForm({ pin: pickedPin, editing: true })}
      onMove={() => { setPlacing(pickedPin.id); msg.info({ key: 'pin-move', content: 'Click the map where the pin goes. Escape cancels.' }); }} onDelete={() => deletePin(pickedPin)} />
  ) : picked && picked.kind !== 'pin' ? <MapInfo o={picked} M={M} onClose={() => setPicked(null)} onPick={(m) => { setPicked({ ...m, kind: 'machine' }); canvas.current?.flyTo([m.xy], 20); }} go={go} /> : null;

  return (
    <div className="mapwrap">
      {toolbar}
      {pinForm ? <PinForm pin={pinForm.pin} editing={pinForm.editing} onSave={savePin} onCancel={() => setPinForm(null)} /> : null}
      {target ? <Alert type="info" showIcon={false} title={target.text} closable={{ 'aria-label': 'Stop highlighting' }} onClose={() => setTarget(null)} /> : null}
      {bg.state === 'missing' ? <Alert type="warning" showIcon={false} title="World map not downloaded" description={<span>Run <code>npm run map:fetch</code> to download it. The map shows the plain ground until then.</span>} /> : null}
      <div className={`mapstage${info && !narrow ? ' withinfo' : ''}`}>
        <div className="mapview">
          <Dropdown trigger={['contextMenu']} menu={{ items: [{ key: 'pin', label: 'Add pin here', icon: <PushpinOutlined /> }], onClick: () => ctxAt.current && startPin(...ctxAt.current) }}>
          <div className="bigmapwrap">
          <MapCanvas ref={canvas} M={M} S={S} layers={L} pins={pins} placing={placing} onPlace={onPlace} onContext={(x, y) => { ctxAt.current = [x, y]; }} onlyProblems={onlyProblems} problemIds={problemIds} bg={bg} mode={mode}
            ringIds={target ? target.ids : new Set()} selId={picked?.id} onPick={setPicked}
            onView={(v) => setView((o) => (Math.abs(o.scale - v.scale) > 1e-9 ? { scale: v.scale } : o))}
            onHover={(x, y) => setHover(x == null ? '' : `${cellOf(x, y)} · ${fmt(x)} m, ${fmt(y)} m`)} />
          </div>
          </Dropdown>
          <Space.Compact orientation="vertical" className="mapzoom">
            <Tooltip title="Zoom in" placement="left"><Button icon={<PlusOutlined />} aria-label="Zoom in" onClick={() => canvas.current?.zoom(1.5)} /></Tooltip>
            <Tooltip title="Zoom out" placement="left"><Button icon={<MinusOutlined />} aria-label="Zoom out" onClick={() => canvas.current?.zoom(1 / 1.5)} /></Tooltip>
            <Tooltip title="Whole map" placement="left"><Button icon={<ExpandOutlined />} aria-label="Whole map" onClick={() => canvas.current?.whole()} /></Tooltip>
            <Tooltip title={player ? `Go to ${player.name}` : 'No player'} placement="left"><Button icon={<UserOutlined />} aria-label="Go to player" disabled={!player} onClick={() => player && canvas.current?.flyTo([player.xy], 60)} /></Tooltip>
          </Space.Compact>
          <div className="mapbg"><Segmented size="small" value={mode} onChange={setMode} options={[{ value: 'colour', label: 'Colour map' }, { value: 'dark', label: 'Dark map' }]} aria-label="Map background" /></div>
          <div className="mapscale" aria-hidden="true"><div className="bar" style={{ width: sb.px }} /><span>{sb.label}</span>{hover ? <span className="sub">{hover}</span> : null}</div>
        </div>
        {info && !narrow ? info : null}
      </div>
      {info && narrow ? <Drawer open placement="bottom" height="60%" onClose={() => setPicked(null)} closable={false}>{info}</Drawer> : null}
    </div>
  );
}
