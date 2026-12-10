// Power forecast from GET /api/forecast: use against capacity, minutes to the limit, battery time left.
// Contract: { at, power: { usedMW, capacityMW, headroomMW, trendMWPerHour, capacityTrendMWPerHour, minutesToLimit|null,
// level: 'ok'|'watch'|'warn', windowMin, samples }, battery: { state: 'none'|'charging'|'draining'|'idle', pct, netMW,
// minutesLeft|null, minutesToFull|null }, notes: string[] }. A 404 or 503 (no endpoint, no history) hides the card.
import {useEffect, useState} from 'react';
import {Card, Flex, Statistic, Tooltip, Typography} from 'antd';
import {CheckCircleFilled, ClockCircleOutlined, ExclamationCircleFilled} from '@ant-design/icons';
import {C} from './theme.js';
import {fmt} from './common.jsx';
import {gameState, useCompanion} from './companion.jsx';

const POLL_MS = 30000;

/* null while loading, false when the companion has no forecast, else the answer. Shared by every user on the page. */
let cache = {at: 0, data: null};

export function useForecast() {
    const state = gameState(useCompanion());
    const noForecast = state === 'closed' || state === 'menu' || state === 'away';
    const [d, setD] = useState(cache.at ? cache.data : null);
    useEffect(() => {
        let live = true;
        const load = () => fetch('/api/forecast')
            .then((r) => (r.ok ? r.json() : false))
            .catch(() => false)
            .then((x) => {
                const v = x && x.power ? x : false;
                cache = {at: Date.now(), data: v};
                if (live) setD(v);
            });
        if (Date.now() - cache.at > 5000) load();
        const id = setInterval(load, POLL_MS);
        return () => {
            live = false;
            clearInterval(id);
        };
    }, []);
    // A forecast looks forward from now. With the game off or at the main menu the figures are old, and without a
    // known capacity there is nothing to compare use against, so there is none to show.
    if (noForecast) return null;
    if (!d) return d;
    if (!(d.power.capacityMW > 0) || d.power.headroomMW == null) return null;
    // Paused: the factory is frozen, so a countdown would mean nothing.
    return state === 'paused' ? {...d, power: {...d.power, minutesToLimit: null}} : d;
}

/* Free power as a figure: "1,250 MW free (23%)". */
export function headroomText(p) {
    const pct = p.capacityMW > 0 ? Math.round((p.headroomMW / p.capacityMW) * 100) : null;
    return `${fmt(Math.max(0, p.headroomMW))} MW free${pct == null ? '' : ` (${Math.max(0, pct)}%)`}`;
}

export function duration(min) {
    if (min == null || !Number.isFinite(min)) return null;
    const m = Math.max(0, Math.round(min));
    if (m < 60) return `${m} min`;
    if (m < 48 * 60) {
        const h = Math.floor(m / 60);
        const r = m % 60;
        return r ? `${h} h ${r} min` : `${h} h`;
    }
    return `${Math.round(m / 1440)} days`;
}

const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v || 0))}`;

/* State never by colour alone: each level has its own icon and word. Orange only when the limit is near. */
export const LEVEL = {
    ok: {Icon: CheckCircleFilled, color: C.text2, label: 'On track'},
    watch: {Icon: ClockCircleOutlined, color: C.text3, label: 'Watch'},
    warn: {Icon: ExclamationCircleFilled, color: C.orange, label: 'Needs attention'},
};

export function limitText(p) {
    if (p.headroomMW <= 0) return 'At the limit';
    const d = duration(p.minutesToLimit);
    return d || 'Not on this trend';
}

export function batteryText(b, short) {
    if (!b || b.state === 'none') return short ? null : 'No batteries';
    const pct = `${fmt(b.pct)}%`;
    if (b.state === 'draining') {
        const d = duration(b.minutesLeft);
        return short ? (d ? `batteries ${d} left` : 'batteries draining') : `Draining, ${pct}${d ? `, ${d} left` : ''}`;
    }
    if (b.state === 'charging') {
        const d = duration(b.minutesToFull);
        return short ? `batteries charging, ${pct}` : `Charging, ${pct}${d ? `, full in ${d}` : ''}`;
    }
    return short ? `batteries ${pct}` : `Idle, ${pct}`;
}

/* One line for the whole forecast, in one duration format: "limit in 13 h 19 min, batteries full in 14 h 38 min". */
export function forecastClause(f) {
    const p = f.power;
    const b = f.battery;
    const parts = [];
    if (p.headroomMW <= 0) parts.push('at the limit');
    else {
        const d = duration(p.minutesToLimit);
        parts.push(d ? `${headroomText(p)}, limit in ${d}` : headroomText(p));
    }
    if (b && b.state === 'draining') {
        const d = duration(b.minutesLeft);
        parts.push(d ? `batteries empty in ${d}` : `batteries draining, ${fmt(b.pct)}%`);
    } else if (b && b.state === 'charging') {
        const d = duration(b.minutesToFull);
        parts.push(d ? `batteries full in ${d}` : `batteries charging, ${fmt(b.pct)}%`);
    } else if (b && b.state === 'idle') parts.push(`batteries ${fmt(b.pct)}%`);
    return parts.join(', ');
}

/* lead: the page already states the forecast in its lead sentence, so an on-track forecast adds no second line. */
export default function ForecastCard({lead}) {
    const f = useForecast();
    if (!f) return null;
    const p = f.power;
    const lv = LEVEL[p.level] || LEVEL.ok;
    if (p.level === 'ok') {
        if (lead) return null;
        return (
            <Card size="small" className="forecast" aria-label="Power forecast">
                <Flex align="center" justify="space-between" gap={12} wrap>
                    <Flex align="center" gap={8}>
                        <lv.Icon style={{color: lv.color}} aria-hidden="true"/>
                        <b>Power forecast</b>
                        <span className="sub">{lv.label}</span>
                    </Flex>
                    <span className="num" style={{color: C.text2}}>{forecastClause(f)}</span>
                </Flex>
            </Card>
        );
    }
    const notes = f.notes || [];
    const fact = (label, value, small) => (
        <div className="fact">
            <div className="ktitle">{label}</div>
            <div className="fval num">{value}{small ? <Tooltip title="Megawatts per hour: how fast the value rises or falls."><small tabIndex={0}>{small}</small></Tooltip> : null}</div>
        </div>
    );
    return (
        <Card size="small" className="forecast" aria-label="Power forecast"
              title={<Flex align="center" gap={8}>
                  <lv.Icon style={{color: lv.color}} aria-hidden="true"/>
                  Power forecast<span className="sub">{lv.label}</span></Flex>}>
            <Flex vertical gap={12}>
                <div className="dact" style={{borderLeftColor: p.level === 'warn' ? C.orange : C.line}}>
                    <div className="ktitle">What to do</div>
                    <div
                        className="dacttext">{p.level === 'warn' ? 'Add power or cut load now.' : 'Plan more power soon.'}</div>
                </div>
                {notes.length ? <div className="dacttext"
                                     style={{fontSize: 14, lineHeight: '22px', color: C.text2}}>{notes[0]}</div> : null}
                <div className="facts">
                    {fact('Consumption trend', signed(p.trendMWPerHour), 'MW/h')}
                    {p.capacityTrendMWPerHour ? fact('Capacity trend', signed(p.capacityTrendMWPerHour), 'MW/h') : null}
                    {fact('Capacity reached in', limitText(p))}
                    {fact('Batteries', batteryText(f.battery))}
                </div>
                {notes.slice(1).map((n) => <Typography.Text key={n} type="secondary">{n}</Typography.Text>)}
            </Flex>
        </Card>
    );
}

/* The Dashboard favourite: time to the limit, then the trend and the batteries on one line. */
export function ForecastFigure() {
    const f = useForecast();
    if (!f) return <Statistic title="Power forecast" value="–"
                              suffix={<span className="sub">{f === false ? 'not available' : ''}</span>}/>;
    const p = f.power;
    const lv = LEVEL[p.level] || LEVEL.ok;
    // Short form for the tile so it fits on one line: "14 h", "3 h 20", "45 min".
    const m = p.minutesToLimit;
    const timed = m != null && p.headroomMW > 0;
    const lim = p.headroomMW <= 0 ? 'At limit' : !timed ? 'No limit' : m < 60 ? `${Math.round(m)} min`
        : m < 600 ? `${Math.floor(m / 60)} h${Math.round(m % 60) ? ` ${Math.round(m % 60)}` : ''}` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
    const bat = batteryText(f.battery, true);
    return (
        <>
            <Statistic title={<Flex align="center" gap={6}>
                <lv.Icon style={{color: lv.color, fontSize: 12}} aria-label={lv.label}/>
                Power forecast</Flex>}
                       value={lim} className="nowrap"/>
            <Typography.Text type="secondary"
                             style={{fontSize: 12}}>{timed ? 'to limit · ' : p.headroomMW > 0 ? 'on this trend · ' : ''}{signed(p.trendMWPerHour)} <Tooltip title="Megawatts per hour: how fast the value rises or falls."><span tabIndex={0}>MW/h</span></Tooltip>{bat ? ` · ${bat}` : ''}</Typography.Text>
        </>
    );
}
