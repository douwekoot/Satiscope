// Server Performance tab: tick rate and players over 3 h, 24 h or 7 d, and the server load week by week.
import {useEffect, useState} from 'react';
import {Card, Empty, Segmented, Table} from 'antd';
import {C} from '../theme.js';
import {bytes, getServer, span} from './shared.jsx';

const RANGES = [{label: '3 h', value: '3h'}, {label: '24 h', value: '24h'}, {label: '7 d', value: '7d'}];
const REFRESH_MS = 30000;
const W = 640;
const L = 28;
const R = 8;

/** Tick rate panel: 0..30 ticks per second over y 8..88. */
const tickY = (t) => 8 + (1 - Math.min(30, Math.max(0, t)) / 30) * 80;

/** Monday 00:00 of the week holding time t, in ms. */
function mondayOf(t) {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getTime();
}

/** "This week", "20 to 26 Nov", "30 Nov to 6 Dec". */
function weekName(start, thisWeek) {
    if (mondayOf(start) === thisWeek) return 'This week';
    const a = new Date(start);
    const b = new Date(a);
    b.setDate(a.getDate() + 6);
    const month = (d) => d.toLocaleDateString([], {month: 'short'});
    return a.getMonth() === b.getMonth() ? `${a.getDate()} to ${b.getDate()} ${month(b)}` : `${a.getDate()} ${month(a)} to ${b.getDate()} ${month(b)}`;
}

/** SVG path of one series; a null value breaks the line instead of drawing zero. */
function pathOf(points, key, xOf, yOf, step) {
    let d = '';
    let pen = false;
    points.forEach((p, i) => {
        const v = p[key];
        if (v == null) {
            pen = false;
            return;
        }
        const xi = xOf(i).toFixed(1);
        const yi = yOf(v).toFixed(1);
        d += step && pen ? ` H${xi} V${yi}` : ` ${pen ? 'L' : 'M'}${xi},${yi}`;
        pen = true;
    });
    return d.trim();
}

function Chart({data, range}) {
    const points = data.points ?? [];
    const n = points.length;
    const xOf = (i) => L + (n > 1 ? i / (n - 1) : 0) * (W - L - R);
    const top = Math.max(4, ...points.map((p) => p.players ?? 0));
    const playerY = (v) => 132 - (v / top) * 30;
    const tickPath = pathOf(points, 'tick', xOf, tickY, false);
    const playerPath = pathOf(points, 'players', xOf, playerY, true);
    const span3 = data.to - data.from;
    const stamp = (t) => (range === '7d'
        ? new Date(t).toLocaleDateString([], {day: 'numeric', month: 'short'})
        : new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}));
    const times = [data.from, data.from + span3 / 3, data.from + (2 * span3) / 3, data.to];
    const anchors = ['start', 'middle', 'middle', 'end'];
    const label = RANGES.find((r) => r.value === range)?.label ?? range;
    return (
        <svg className="sv-chart" viewBox="0 0 640 150" role="img" aria-label={`Tick rate and connected players over ${label}`}>
            {[0, 10, 20, 30].map((t) => (
                <g key={t}>
                    <line x1={L} x2={W - R} y1={tickY(t)} y2={tickY(t)} stroke={t === 10 ? C.line : C.border} strokeDasharray={t === 10 ? '4 4' : undefined}/>
                    <text x={L - 6} y={tickY(t) + 4} textAnchor="end" fontSize="11" fill={C.text3}>{t}</text>
                </g>
            ))}
            <text x={W - R} y={tickY(10) - 4} textAnchor="end" fontSize="11" fill={C.text3}>Slow below 10 /s</text>
            <line x1={L} x2={W - R} y1={132} y2={132} stroke={C.border}/>
            <text x={L - 6} y={136} textAnchor="end" fontSize="11" fill={C.text3}>0</text>
            <line x1={L} x2={W - R} y1={102} y2={102} stroke={C.border}/>
            <text x={L - 6} y={106} textAnchor="end" fontSize="11" fill={C.text3}>{top}</text>
            <path d={tickPath} fill="none" stroke={C.text2} strokeWidth="1.5"/>
            <path d={playerPath} fill="none" stroke={C.text3} strokeWidth="1.5"/>
            <text x={L + 4} y={tickY(16)} fontSize="11" fill={C.text2}>Ticks per second</text>
            <text x={L + 4} y={99} fontSize="11" fill={C.text2}>Players</text>
            {times.map((t, i) => (
                <text key={i} x={L + (i / 3) * (W - L - R)} y={147} textAnchor={anchors[i]} fontSize="11" fill={C.text3}>{stamp(t)}</text>
            ))}
        </svg>
    );
}

export default function PerformanceTab() {
    const [range, setRange] = useState('24h');
    const [data, setData] = useState(null);

    useEffect(() => {
        let live = true;
        const load = () => getServer(`history?range=${range}`).then((d) => {
            if (live) setData(d);
        }, () => {});
        load();
        const id = setInterval(load, REFRESH_MS);
        return () => {
            live = false;
            clearInterval(id);
        };
    }, [range]);

    const thisWeek = mondayOf(Date.now());
    const hasSamples = data?.points?.some((p) => p.tick != null || p.players != null);
    const columns = [
        {title: 'Week', key: 'week', render: (_, w) => weekName(w.start, thisWeek)},
        {title: 'Save size', key: 'size', align: 'right', className: 'num', render: (_, w) => bytes(w.bytes)},
        {title: 'Machines', key: 'machines', align: 'right', className: 'num', render: (_, w) => w.machines ?? '—'},
        {title: 'Tick rate', key: 'tick', align: 'right', className: 'num', render: (_, w) => (w.tick == null ? '—' : `${w.tick} /s`)},
        {title: 'Slow for', key: 'slow', align: 'right', className: 'num', render: (_, w) => (w.slowMin ? span(w.slowMin) : 'None')},
    ];

    return (
        <>
            <Card
                size="small"
                title="Tick rate and players"
                className="sv-min0"
                extra={<Segmented size="small" value={range} onChange={setRange} options={RANGES}/>}
            >
                {data && (hasSamples ? <Chart data={data} range={range}/> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No samples yet"/>)}
            </Card>
            <Card size="small" title="Server load by week" className="sv-min0" styles={{body: {padding: 0}}}>
                <Table size="small" pagination={false} rowKey="start" scroll={{x: 520}} dataSource={data?.weeks ?? []} columns={columns}/>
            </Card>
        </>
    );
}
