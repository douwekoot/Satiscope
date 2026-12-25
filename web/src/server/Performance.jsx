// Server Performance tab: tick rate and players over 3 h, 24 h or 7 d, and the server load week by week.
import {useCallback, useEffect, useMemo, useState} from 'react';
import {Button, Card, Empty, Flex, Segmented, Skeleton, Table} from 'antd';
import {Legend, TimeChart} from '../chart.jsx';
import {C} from '../theme.js';
import {bytes, getServer, span} from './shared.jsx';
import {tickScale} from './tickscale.js';

const RANGES = [{label: '3 h', value: '3h'}, {label: '24 h', value: '24h'}, {label: '7 d', value: '7d'}];
const REFRESH_MS = 30000;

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

const SERIES_META = [
    {key: 'tick', label: 'Tick rate', color: C.text2, line: 'solid', marker: 'circle', unit: ' /s', digits: 1},
    {key: 'players', label: 'Players', color: C.text3, line: 'dashed', marker: 'square', step: true, unit: '', digits: 0},
];

function Chart({data, range, hover, setHover}) {
    const points = useMemo(() => data.points ?? [], [data.points]);
    const t = useMemo(() => points.map((p) => p.t), [points]);
    const series = useMemo(() => [
        {...SERIES_META[0], values: points.map((p) => p.tick)},
        {...SERIES_META[1], values: points.map((p) => p.players)},
    ], [points]);
    const gapMs = Math.max(120000, ((data.to - data.from) / Math.max(1, points.length)) * 2.5);
    const slowAt = data.slowAt ?? 10;
    const ticks = useMemo(() => tickScale(points), [points]);
    const label = RANGES.find((r) => r.value === range)?.label ?? range;
    return (
        <div className="sv-chartwrap">
            <TimeChart
                id="sv-perf"
                svgClass="sv-chart"
                label={`Tick rate and connected players over ${label}`}
                t={t}
                series={series}
                from={data.from}
                to={data.to}
                gapMs={gapMs}
                height={150}
                yMin={0}
                yMax={ticks.at(-1)}
                yTicks={ticks}
                refLine={{value: slowAt, label: `Slow below ${slowAt} /s`}}
                unit=" /s"
                digits={1}
                hover={hover}
                onHover={setHover}
            />
        </div>
    );
}

export default function PerformanceTab() {
    const [range, setRange] = useState('24h');
    const [data, setData] = useState(null);
    const [err, setErr] = useState(null);
    const [hover, setHover] = useState(null);

    const load = useCallback(() => getServer(`history?range=${range}`).then((d) => {
        setData(d);
        setErr(null);
    }, () => {
        setErr('Could not read server performance.');
    }), [range]);

    useEffect(() => {
        let live = true;
        const run = () => getServer(`history?range=${range}`).then((d) => {
            if (live) {
                setData(d);
                setErr(null);
            }
        }, () => {
            if (live) setErr('Could not read server performance.');
        });
        run();
        const id = setInterval(run, REFRESH_MS);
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
                extra={(
                    <Flex align="center" gap={12} wrap>
                        <Legend series={SERIES_META}/>
                        <Segmented size="small" value={range} onChange={setRange} options={RANGES}/>
                    </Flex>
                )}
            >
                {!data && !err ? <Skeleton active paragraph={{rows: 3}} title={false}/>
                    : !data && err ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={err}>
                            <Button size="small" onClick={load}>Try again</Button>
                        </Empty>
                    )
                        : hasSamples ? <Chart data={data} range={range} hover={hover} setHover={setHover}/>
                            : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No samples yet"/>}
            </Card>
            <Card size="small" title="Server load by week" className="sv-min0" styles={{body: {padding: 0}}}>
                {!data && !err ? <div className="sv-pad"><Skeleton active paragraph={{rows: 2}} title={false}/></div>
                    : <Table size="small" pagination={false} rowKey="start" scroll={{x: 520}} dataSource={data?.weeks ?? []} columns={columns}/>}
            </Card>
        </>
    );
}
