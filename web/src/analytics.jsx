// Transport > Analytics: round trips per route, waits per stop and where each train's, vehicle's or drone's time goes.
// A drone's data has no waiting time (only flying or at a port), so it gets the time at the port instead.
import {namedTrains} from '../../src/trainnames.js';
import {Card, Empty, Flex, Segmented, Skeleton, Table, Tooltip} from 'antd';
import {C} from './theme.js';
import {DetailLead} from './common.jsx';
import {LOG_RANGES, useLog} from './logdata.js';
import {Figs} from './parts.jsx';
import {useStore} from './store.js';
import {MapButton} from './mapbutton.jsx';
import {change, clock, trainStats} from './trainstats.js';

const KINDS = {
    trains: {label: 'Trains', one: 'train', fix: 'Add a platform there or move a train to another route.'},
    vehicles: {label: 'Vehicles', one: 'vehicle', fix: 'Add a station there or move a vehicle to another route.'},
    drones: {label: 'Drones', one: 'drone'},
};
const kindOf = (v) => (v.train.startsWith('drone:') ? 'drones' : v.train.startsWith('vehicle:') ? 'vehicles' : 'trains');
const load = async (from, to, read) => {
    const {visits, truncated} = await read(`/api/history/trains?from=${from - (to - from)}&to=${to}`);
    // Only the newest visits fit in one answer: on a busy network the figures start later than the period.
    const since = truncated && visits[0].t > from ? visits[0].t : null;
    const stats = (k) => trainStats(visits.filter((v) => kindOf(v) === k), since ?? from, to);
    return {since, ...Object.fromEntries(Object.keys(KINDS).map((k) => [k, stats(k)]))};
};
const pct = (v) => `${Math.round(v * 100)}%`;

function Spark({v, color}) {
    if (v.length < 2) return <span className="sub">–</span>;
    const max = Math.max(...v);
    const min = Math.min(...v);
    const pts = v.map((y, i) => `${(i / (v.length - 1)) * 90},${20 - ((y - min) / (max - min || 1)) * 18}`).join(' ');
    return <svg width="90" height="22" aria-hidden="true"><polyline points={pts} fill="none" stroke={color} strokeWidth="1.5"/></svg>;
}

// Travelling is solid, loading hatched, waiting an outline: told apart without colour.
const PARTS = [
    ['travel', 'Travelling', {background: C.line}],
    ['load', 'Loading', {background: `repeating-linear-gradient(45deg, ${C.line} 0 2px, transparent 2px 5px)`}],
    ['wait', 'Waiting', {border: `2px solid ${C.text3}`, boxSizing: 'border-box'}],
];

// `names`: train id to what the list calls it now, since older visits were recorded as "Train".
export default function Analytics({names, views, targets, go}) {
    const [range, setRange] = useStore('sc-transport-range', '7');
    const {data: d, error} = useLog(range, load);
    const [kind, setKind] = useStore('sc-transport-kind', 'trains');
    const {label, one, fix} = KINDS[kind] ?? KINDS.trains;
    const drones = kind === 'drones';
    const parts = drones ? [['travel', 'Flying', PARTS[0][2]], ['load', 'At port', PARTS[1][2]]] : PARTS;
    // Same bar as the list: the view switch on the left, what is shown on the right.
    const wrap = (body) => (
        <div className="pgfill anl">
            <div className="pgtools">
                {views}
                <Flex gap={12} wrap>
                    <Segmented aria-label="Kind" value={kind} onChange={setKind} options={Object.entries(KINDS).map(([value, k]) => ({value, label: k.label}))}/>
                    <Segmented aria-label="Period" value={range} onChange={setRange} options={LOG_RANGES}/>
                </Flex>
            </div>
            {body}
        </div>
    );
    if (error) return wrap(<Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={error}/></Card>);
    if (!d) return wrap(<Card size="small"><Skeleton active/></Card>);
    const stats = d[KINDS[kind] ? kind : 'trains'];
    if (!stats.trips) return wrap(<Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`No ${one} trips recorded yet. They are recorded while the game runs.`}/></Card>);
    const s = drones ? null : stats.slow;
    // Old visits of trains that are not in the list (removed since) were all recorded as "Train": number them apart.
    const gone = new Map(namedTrains(stats.trains.filter((t) => !names.has(t.id) && t.name === 'Train').map((t) => ({ID: t.id, id: t.id})))
        .map((t) => [t.id, `Old ${t.Name.toLowerCase()}`]));
    const tone = (stop) => (s && stop === s.stop ? C.orange : C.text3);
    const points = stats.waitingBefore == null ? null : Math.round((stats.waiting - stats.waitingBefore) * 100);
    return wrap(
        <>
            <Figs items={[
                {k: 'round', label: 'Median round trip', value: clock(stats.round)},
                ...(drones ? [] : [
                    {k: 'wait', label: 'Time waiting', value: pct(stats.waiting), sub: points ? `${points > 0 ? '+' : '−'}${Math.abs(points)} points` : null},
                    {k: 'slow', label: 'Longest wait', value: stats.stops[0].stop, sub: clock(stats.stops[0].wait)},
                ]),
                {k: 'trips', label: drones ? 'Port visits' : 'Station visits', value: stats.trips},
            ]}/>
            {d.since ? <div className="sub">Too many visits for the whole period. These figures start on {new Date(d.since).toLocaleString([], {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}.</div> : null}
            {s ? <Card size="small"><DetailLead s={{
                sev: 'orange',
                rule: `${s.stop} is slowing the network. ${s.trains === 1 ? `Its ${one} waits` : `Its ${s.trains} ${one}s wait`} ${clock(s.wait)} on average before they can dock${s.change > 10 ? `, up from ${clock(s.prev)}` : ''}. ${fix}`,
            }}/></Card> : null}
            <Flex gap={12} wrap align="stretch">
                <Card size="small" title="Routes" style={{flex: '1.4 1 520px', minWidth: 0}}>
                    <Table size="small" pagination={false} rowKey="key" dataSource={stats.routes} scroll={{x: 'max-content'}}
                           columns={[
                               {title: 'Route', dataIndex: 'name'},
                               {title: label, dataIndex: 'trains', align: 'right'},
                               {title: 'Round trip', dataIndex: 'round', align: 'right', render: (v) => <span className="num">{clock(v)}</span>},
                               {title: 'Change', dataIndex: 'change', align: 'right', render: (v) => <span className="num sub">{change(v)}</span>},
                               ...(drones ? [] : [{title: 'Waiting', dataIndex: 'waiting', align: 'right', render: (v) => <span className="num">{pct(v)}</span>}]),
                               {title: 'Trend', dataIndex: 'trend', render: (v) => <Spark v={v} color={C.text3}/>},
                           ]}/>
                </Card>
                {drones ? null : <Card size="small" title="Stops, longest wait first" style={{flex: '1 1 380px', minWidth: 0}}>
                    <Table size="small" pagination={false} rowKey="stop" dataSource={stats.stops} scroll={{x: 'max-content'}}
                           columns={[
                               {title: 'Stop', dataIndex: 'stop'},
                               {title: 'Wait', dataIndex: 'wait', align: 'right', render: (v) => <span className="num">{clock(v)}</span>},
                               {title: 'Change', dataIndex: 'change', align: 'right', render: (v, x) => <span className="num" style={{color: tone(x.stop)}}>{change(v)}</span>},
                               {title: 'Trend', dataIndex: 'trend', render: (v, x) => <Spark v={v} color={tone(x.stop)}/>},
                           ]}/>
                </Card>}
            </Flex>
            <Card size="small" title="Time breakdown" extra={<Flex gap={14}>{parts.map(([k, label, style]) => (
                <Flex key={k} align="center" gap={6} className="sub"><span style={{width: 12, height: 10, ...style}}/>{label}</Flex>))}</Flex>}>
                <Flex vertical gap={8}>
                    {stats.trains.map((t) => (
                        <Flex key={t.id} align="center" gap={8}>
                            <Tooltip title={parts.map(([k, label]) => `${label} ${pct(t[k])}`).join(', ')}>
                                <Flex align="center" gap={12} tabIndex={0} style={{flex: 1, minWidth: 0}}>
                                    <span style={{width: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{names.get(t.id) ?? gone.get(t.id) ?? t.name}</span>
                                    <Flex style={{flex: 1, height: 14}}>{parts.map(([k, , style]) => <div key={k} style={{width: `${t[k] * 100}%`, ...style}}/>)}</Flex>
                                    <span className="num sub" style={{width: 40, textAlign: 'right'}}>{pct(drones ? t.load : t.wait)}</span>
                                </Flex>
                            </Tooltip>
                            {targets.has(t.id) ? <MapButton name={names.get(t.id) ?? t.name} onClick={() => go('map', targets.get(t.id))}/>
                                : <span style={{width: 24, flex: 'none'}}/>}
                        </Flex>
                    ))}
                </Flex>
            </Card>
        </>,
    );
}
