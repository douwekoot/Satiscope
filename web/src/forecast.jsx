// Power forecast from GET /api/forecast: use against capacity, minutes to the limit, battery time left.
// Contract: { at, power: { usedMW, capacityMW, headroomMW, trendMWPerHour, capacityTrendMWPerHour, minutesToLimit|null,
// level: 'ok'|'watch'|'warn', windowMin, samples }, battery: { state: 'none'|'charging'|'draining'|'idle', pct, netMW,
// minutesLeft|null, minutesToFull|null }, notes: string[] }. A 404 or 503 (no endpoint, no history) hides the card.
import { useEffect, useState } from 'react';
import { Card, Flex, Statistic, Typography } from 'antd';
import { CheckCircleFilled, ClockCircleOutlined, ExclamationCircleFilled } from '@ant-design/icons';
import { C } from './theme.js';
import { fmt } from './common.jsx';

const POLL_MS = 30000;

/* null while loading, false when the companion has no forecast, else the answer. Shared by every user on the page. */
let cache = { at: 0, data: null };
export function useForecast() {
  const [d, setD] = useState(cache.at ? cache.data : null);
  useEffect(() => {
    let live = true;
    const load = () => fetch('/api/forecast')
      .then((r) => (r.ok ? r.json() : false))
      .catch(() => false)
      .then((x) => { const v = x && x.power ? x : false; cache = { at: Date.now(), data: v }; if (live) setD(v); });
    if (Date.now() - cache.at > 5000) load();
    const id = setInterval(load, POLL_MS);
    return () => { live = false; clearInterval(id); };
  }, []);
  return d;
}

export function duration(min) {
  if (min == null || !Number.isFinite(min)) return null;
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) { const h = Math.floor(m / 60); const r = m % 60; return r ? `${h} h ${r} min` : `${h} h`; }
  return `${Math.round(m / 1440)} days`;
}
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v || 0))}`;

/* State never by colour alone: each level has its own icon and word. Orange only when the limit is near. */
export const LEVEL = {
  ok: { Icon: CheckCircleFilled, color: C.text2, label: 'On track' },
  watch: { Icon: ClockCircleOutlined, color: C.text3, label: 'Watch' },
  warn: { Icon: ExclamationCircleFilled, color: C.orange, label: 'Needs attention' },
};

export function limitText(p) {
  if (p.headroomMW <= 0) return 'At the limit';
  const d = duration(p.minutesToLimit);
  return d || 'Not on this trend';
}

export function batteryText(b, short) {
  if (!b || b.state === 'none') return short ? null : 'No batteries';
  const pct = `${fmt(b.pct)}%`;
  if (b.state === 'draining') { const d = duration(b.minutesLeft); return short ? (d ? `batteries ${d} left` : 'batteries draining') : `Draining, ${pct}${d ? `, ${d} left` : ''}`; }
  if (b.state === 'charging') { const d = duration(b.minutesToFull); return short ? `batteries charging, ${pct}` : `Charging, ${pct}${d ? `, full in ${d}` : ''}`; }
  return short ? `batteries ${pct}` : `Idle, ${pct}`;
}

export default function ForecastCard() {
  const f = useForecast();
  if (!f) return null;
  const p = f.power; const lv = LEVEL[p.level] || LEVEL.ok;
  const notes = f.notes || [];
  const fact = (label, value, small) => (
    <div className="fact"><div className="ktitle">{label}</div><div className="fval num">{value}{small ? <small>{small}</small> : null}</div></div>
  );
  return (
    <Card size="small" className="forecast" aria-label="Power forecast"
      title={<Flex align="center" gap={8}><lv.Icon style={{ color: lv.color }} aria-hidden="true" />Power forecast<span className="sub">{lv.label}</span></Flex>}
      extra={<span className="sub">Trend over the last {fmt(p.windowMin)} min, {fmt(p.samples)} samples</span>}>
      <Flex vertical gap={12}>
        {/* "What to do" only when there is something to do; on track, the first note is just the trend. */}
        {p.level !== 'ok' ? (
          <div className="dact" style={{ borderLeftColor: p.level === 'warn' ? C.orange : C.line }}>
            <div className="ktitle">What to do</div>
            <div className="dacttext">{p.level === 'warn' ? 'Add power or cut load now.' : 'Plan more power soon.'}</div>
          </div>
        ) : null}
        {notes.length ? <div className="dacttext" style={{ fontSize: 14, lineHeight: '22px', color: C.text2 }}>{notes[0]}</div> : null}
        <div className="facts">
          {fact('Used now', fmt(p.usedMW), `/ ${fmt(p.capacityMW)} MW`)}
          {fact('Headroom', fmt(p.headroomMW), 'MW')}
          {fact('Use trend', signed(p.trendMWPerHour), 'MW/h')}
          {fact('Capacity trend', signed(p.capacityTrendMWPerHour), 'MW/h')}
          {fact('Limit in', limitText(p))}
          {fact('Batteries', batteryText(f.battery))}
        </div>
        {notes.slice(1).map((n) => <Typography.Text key={n} type="secondary">{n}</Typography.Text>)}
        <span className="sub">Forecasts assume the recent trend goes on. A trip, a new factory or a pause changes them.</span>
      </Flex>
    </Card>
  );
}

/* The Dashboard favourite: time to the limit, then the trend and the batteries on one line. */
export function ForecastFigure() {
  const f = useForecast();
  if (!f) return <Statistic title="Power forecast" value="–" suffix={<span className="sub">{f === false ? 'not available' : ''}</span>} />;
  const p = f.power; const lv = LEVEL[p.level] || LEVEL.ok;
  // Short form for the tile so it fits on one line: "14 h", "3 h 20", "45 min".
  const m = p.minutesToLimit; const timed = m != null && p.headroomMW > 0;
  const lim = p.headroomMW <= 0 ? 'At limit' : !timed ? 'No limit' : m < 60 ? `${Math.round(m)} min`
    : m < 600 ? `${Math.floor(m / 60)} h${Math.round(m % 60) ? ` ${Math.round(m % 60)}` : ''}` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
  const bat = batteryText(f.battery, true);
  return (
    <>
      <Statistic title={<Flex align="center" gap={6}><lv.Icon style={{ color: lv.color, fontSize: 12 }} aria-label={lv.label} />Power forecast</Flex>}
        value={lim} className="nowrap" />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{timed ? 'to limit · ' : p.headroomMW > 0 ? 'on this trend · ' : ''}{signed(p.trendMWPerHour)} MW/h{bat ? ` · ${bat}` : ''}</Typography.Text>
    </>
  );
}
