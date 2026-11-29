// Small parts shared by the pages: number format, state marks, the resizable two-column Split and the map crop.
import { Children, useEffect, useMemo, useState } from 'react';
import { Splitter } from 'antd';
import {
  CheckCircleFilled, ClockCircleOutlined, CloseCircleFilled, ExclamationCircleFilled, MinusCircleOutlined, PauseCircleFilled, PauseOutlined, StopFilled, WarningFilled,
} from '@ant-design/icons';
import { C } from './theme.js';
import { useStaticLayers } from './companion.jsx';

export const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

/* A grey filled square: a docked train, as the map draws it. */
const DockedIcon = ({ style, ...p }) => (
  <svg viewBox="0 0 14 14" width="1em" height="1em" style={{ ...style, display: 'inline-block', verticalAlign: '-0.125em' }} {...p}><rect x="2" y="2" width="10" height="10" fill="currentColor" /></svg>
);

/* Status icons: shape differs per state, not only colour. Red only for no power and derailed. */
const MARKS = {
  red: [WarningFilled, C.red, 'No power'], derailed: [CloseCircleFilled, C.red, 'Derailed'], hatch: [StopFilled, C.orange, 'Stopped'], orange: [ExclamationCircleFilled, C.orange, 'Needs attention'],
  producing: [CheckCircleFilled, C.text2, 'Producing'], blocked: [PauseCircleFilled, C.text3, 'Backed up'], idle: [MinusCircleOutlined, C.text3, 'Idle'],
  docked: [DockedIcon, C.text3, 'Docked'], stale: [ClockCircleOutlined, C.text3, 'Unchanged'],
  paused: [PauseOutlined, C.text3, 'Paused'], grey: [MinusCircleOutlined, C.text3, 'None'],
};
/* Red states: no power (†) and derailed (‡). Everything else that needs attention is orange. */
export const isRed = (sev) => sev === 'red' || sev === 'derailed';
export function Mark({ sev, size = 12, title }) {
  const [Icon, color, label] = MARKS[sev] || [MinusCircleOutlined, C.text3, sev];
  return <Icon style={{ color, fontSize: size + 2, flex: 'none' }} aria-label={title || label} role="img" />;
}
export const RefMark = ({ m, sev }) => (m ? <span className="ref" style={{ color: isRed(sev) ? C.red : C.orange }}>{m}</span> : null);

/* The lead of every detail panel (Dashboard, Trains, Map): the place, "What to do" with its rule (red for no power and
   derailed, else orange), then the facts as label-over-value pairs. s: { where, rule, ruleSev, sev, items, note }. */
export function DetailLead({ s }) {
  const col = isRed(s.ruleSev || s.sev) ? C.red : C.orange;
  return (
    <div className="dlead">
      {s.where ? <div className="dwhere">{s.where}</div> : null}
      {s.rule ? <div className="dact" style={{ borderLeftColor: col }}><div className="ktitle">What to do</div><div className="dacttext">{s.rule}</div></div> : null}
      {s.items?.length ? <div className="facts">{s.items.map((it) => <div key={it.key} className="fact"><div className="ktitle">{it.label}</div><div>{it.children}</div></div>)}</div> : null}
      {s.note ? <div className="sub">{s.note}</div> : null}
    </div>
  );
}

/* Two columns side by side. From bp px up they sit in an antd Splitter (drag the bar, double-click it to reset);
   narrower they stack. Sizes survive page changes. */
const SPLIT_SIZES = {};
export function Split({ id, cls, bp, init, min, on = true, children }) {
  const [w, setW] = useState(window.innerWidth);
  const [pct, setPct] = useState(SPLIT_SIZES[id] ?? init);
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  const kids = Children.toArray(children);
  if (!on || w < bp || kids.length < 2) return <div className={cls}>{kids}</div>;
  const set = (v) => { SPLIT_SIZES[id] = v; setPct(v); };
  return (
    <div className={`${cls}-sp`} onDoubleClick={(e) => { if (e.target.closest?.('.ant-splitter-bar')) set(init); }}>
      <Splitter onResize={(z) => { if (z[0] + z[1] > 0) set(Math.round((z[0] / (z[0] + z[1])) * 1000) / 10); }}>
        <Splitter.Panel size={`${pct}%`} min={`${min}%`} max={`${100 - min}%`}><div style={{ paddingRight: 8 }}>{kids[0]}</div></Splitter.Panel>
        <Splitter.Panel><div style={{ paddingLeft: 8 }}>{kids[1]}</div></Splitter.Panel>
      </Splitter>
    </div>
  );
}

/* A crop of the map around some points (metres): static layers near them, then machines, storage, trains. */
export function cropBox(pts, pad = 20) {
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  const w = Math.max(x1 - x0, 80); const h = Math.max(y1 - y0, 40);
  const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2; const ww = Math.max(w, h * 2.2); const hh = ww / 2.2;
  return [cx - ww / 2, cy - hh / 2, ww, hh];
}
const pathD = (flat) => { let d = ''; for (let i = 0; i + 1 < flat.length; i += 2) d += `${i ? 'L' : 'M'}${(flat[i] / 100).toFixed(1)} ${(flat[i + 1] / 100).toFixed(1)}`; return d; };
const near = (flat, [x, y, w, h]) => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < flat.length; i += 2) { const px = flat[i] / 100, py = flat[i + 1] / 100; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
  return x1 >= x && x0 <= x + w && y1 >= y && y0 <= y + h;
};

export function MapCrop({ M, focus = [], trains = [], box, picked, label }) {
  const st = useStaticLayers();
  const vb = box;
  const k = vb[2] / 260; // marker size follows the crop, so a small crop does not draw giant dots
  const layer = (list) => (list || []).filter((l) => near(l.path, vb)).map((l, i) => ({ i, d: pathD(l.path) }));
  const layers = useMemo(() => ({ cables: layer(st?.powerLines), rails: layer(st?.rails), belts: layer(st?.belts) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [st, vb.join(',')]);
  const focusSet = new Set(focus.map((x) => x.id));
  const inView = (xy) => xy[0] >= vb[0] && xy[0] <= vb[0] + vb[2] && xy[1] >= vb[1] && xy[1] <= vb[1] + vb[3];
  const r = 4 * k;
  return (
    <svg className="map" viewBox={vb.join(' ')} role="img" aria-label={label || 'Map of the area'} preserveAspectRatio="xMidYMid meet">
      <defs><pattern id="hatch" width={4 * k} height={4 * k} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={4 * k} height={4 * k} fill={C.surface} /><rect width={2 * k} height={4 * k} fill={C.orange} /></pattern></defs>
      <rect x={vb[0]} y={vb[1]} width={vb[2]} height={vb[3]} fill={C.ground} />
      {layers.cables.map((l) => <path key={'c' + l.i} d={l.d} stroke={C.line} strokeWidth={k} strokeDasharray={`${k} ${3 * k}`} fill="none" />)}
      {layers.rails.map((l) => <path key={'r' + l.i} d={l.d} stroke={C.text3} strokeWidth={1.2 * k} strokeDasharray={`${6 * k} ${3 * k}`} fill="none" />)}
      {layers.belts.map((l) => <path key={'b' + l.i} d={l.d} stroke={C.line} strokeWidth={1.6 * k} fill="none" />)}
      {M.storage.filter((s) => inView(s.xy)).map((s) => <rect key={s.id} x={s.xy[0] - 2.5 * k} y={s.xy[1] - 2.5 * k} width={5 * k} height={5 * k} fill={s.full ? C.text3 : C.line} />)}
      {M.generators.filter((g) => inView(g.xy)).map((g, i) => <rect key={'g' + i} x={g.xy[0] - r} y={g.xy[1] - r} width={2 * r} height={2 * r} fill={g.state === 'producing' ? C.text2 : 'none'} stroke={C.text2} strokeDasharray={g.state === 'producing' ? undefined : `${2 * k} ${2 * k}`} />)}
      {M.machines.filter((x) => inView(x.xy)).map((x) => {
        const [px, py] = x.xy; const sel = picked && picked.id === x.id; const on = focusSet.has(x.id);
        let g;
        if (x.state === 'unpowered') g = <g><polygon points={`${px},${py - 6 * k} ${px + 6 * k},${py + 4.5 * k} ${px - 6 * k},${py + 4.5 * k}`} fill={C.red} /></g>;
        else if (x.state === 'blocked') g = <g><circle cx={px} cy={py} r={r} fill={C.ground} stroke={C.text2} strokeWidth={1.5 * k} /><circle cx={px} cy={py} r={1.4 * k} fill={C.text2} /></g>;
        else if (x.state === 'idle') g = <circle cx={px} cy={py} r={r} fill={C.ground} stroke={C.text3} strokeWidth={1.5 * k} strokeDasharray={`${2 * k} ${2 * k}`} />;
        else g = <circle cx={px} cy={py} r={r} fill={C.text2} />;
        return <g key={x.id}>{g}{on || sel ? <circle cx={px} cy={py} r={10 * k} fill="none" stroke={sel ? C.text : C.orange} strokeWidth={1.5 * k} /> : null}</g>;
      })}
      {M.trains.filter((t) => inView(t.xy)).map((t) => {
        const [px, py] = t.xy; const ring = trains.some((x) => x.id === t.id);
        const shape = t.derailed ? <g><circle cx={px} cy={py} r={6 * k} fill={C.red} /><path d={`M${px - 3 * k} ${py - 3 * k}L${px + 3 * k} ${py + 3 * k}M${px + 3 * k} ${py - 3 * k}L${px - 3 * k} ${py + 3 * k}`} stroke={C.ink} strokeWidth={1.6 * k} /></g>
          : t.speed > 0 ? <polygon points={`${px - 6 * k},${py - 5 * k} ${px + 6 * k},${py} ${px - 6 * k},${py + 5 * k}`} fill={C.text} />
          : t.docked ? <rect x={px - 5 * k} y={py - 5 * k} width={10 * k} height={10 * k} fill={C.text3} />
          : <rect x={px - 6 * k} y={py - 6 * k} width={12 * k} height={12 * k} fill="url(#hatch)" stroke={C.orange} strokeWidth={1.5 * k} />;
        return <g key={t.id}>{shape}{ring ? <circle cx={px} cy={py} r={12 * k} fill="none" stroke={C.orange} strokeWidth={1.5 * k} /> : null}</g>;
      })}
    </svg>
  );
}
