// Trains: counts per state, the train list with a detail panel (built like the Dashboard detail), grouped by the station each is heading to.
import {lazy, Suspense, useMemo, useState} from 'react';
import {Badge, Button, Card, Empty, Flex, Segmented, Table, Tabs} from 'antd';
import {useStore} from '../store.js';
import {AimOutlined, EyeOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {useCompanion} from '../companion.jsx';
import {RULES, buildModel} from '../model.jsx';
import {DetailLead, Split} from '../common.jsx';
import {C} from '../theme.js';
import MapCrop from '../map/MiniMap.jsx';

const trainState = (t) => (t.derailed ? 'derailed' : t.speed > 0 ? 'moving' : t.docked ? 'docked' : 'stopped');
/* [mark, label, reference mark] per state: shapes as on the map (filled arrow, grey square, hatched §, red ‡). */
const TSTATE = {
    derailed: ['derailed', 'Derailed', '‡'],
    stopped: ['hatch', 'Stopped', '§'],
    docked: ['docked', 'Docked'],
    moving: ['producing', 'Moving']
};
const ORDER = ['derailed', 'stopped', 'docked', 'moving'];

const Vehicles = lazy(() => import('./Vehicles.jsx'));
const PortsAndStations = lazy(() => import('./Vehicles.jsx').then((m) => ({default: m.PortsAndStations})));

/* Transport: Trains, Vehicles (drones, trucks, tractors) and Ports & stations as tabs; the tab is remembered. */
export default function Transport({go}) {
    const {live} = useCompanion();
    const [tab, setTab] = useStore('sc-transport-tab', 'trains');
    const nV = (live?.vehicles || []).length;
    const attn = (live?.vehicles || []).filter((v) => v.state === 'stuck' || v.state === 'nofuel').length;
    const ports = live?.dronePorts || [];
    const nS = ports.length + (live?.truckStations || []).length;
    const lowFuel = ports.filter((p) => p.fuelAmount === 0 || p.status === 'Not Enough Fuel').length;
    return (
        <div className="stack">
            <Tabs activeKey={tab} onChange={setTab} style={{marginBottom: -12}} items={[
                {key: 'trains', label: 'Trains'},
                {
                    key: 'vehicles',
                    label: (
                        <Flex align="center" gap={6}>
                            <span>Vehicles</span>
                            {attn ? <Badge count={attn} color={C.orange}/> : nV ? <span className="sub num">{nV}</span> : null}
                        </Flex>
                    ),
                },
                {
                    key: 'stations',
                    label: (
                        <Flex align="center" gap={6}>
                            <span>Ports &amp; stations</span>
                            {lowFuel ? <Badge count={lowFuel} color={C.orange}/> : nS ? <span className="sub num">{nS}</span> : null}
                        </Flex>
                    ),
                },
            ]}/>
            {tab === 'vehicles'
                ? <Suspense fallback={<Card size="small" loading/>}><Vehicles go={go}/></Suspense>
                : tab === 'stations'
                    ? <Suspense fallback={<Card size="small" loading/>}><PortsAndStations/></Suspense>
                    : <Trains go={go}/>}
        </div>
    );
}

function Trains({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const TRAINS = useMemo(() => M.trains.map((t) => ({
        ...t,
        key: t.id,
        st: trainState(t)
    })).sort((a, b) => ORDER.indexOf(a.st) - ORDER.indexOf(b.st)), [M]);
    const [filter, setFilter] = useState('all');
    const [sel, setSel] = useState(null);
    if (M.offline) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                    description="Game not running"/></Card>;
    if (!TRAINS.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                         description="No trains"/></Card>;
    const n = (st) => TRAINS.filter((x) => x.st === st).length;
    const rows = filter === 'all' ? TRAINS : TRAINS.filter((x) => x.st === filter);
    const t = rows.find((x) => x.key === sel) || rows[0] || TRAINS[0];
    const [mk] = TSTATE[t.st];
    // The crop takes in the station the train is heading to, so it shows the track between them.
    const dest = M.stations.find((s) => s.name === t.to);
    const pts = dest ? [t.xy, dest.xy] : [t.xy];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const sq = Math.max(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 120, 160);
    const box = [(Math.min(...xs) + Math.max(...xs)) / 2 - sq / 2, (Math.min(...ys) + Math.max(...ys)) / 2 - sq / 2, sq, sq];
    const pctX = (x) => ((x - box[0]) / sq) * 100;
    const pctY = (y) => ((y - box[1]) / sq) * 100;
    const labels = M.stations.filter((s) => s.xy[0] >= box[0] && s.xy[0] <= box[0] + sq && s.xy[1] >= box[1] && s.xy[1] <= box[1] + sq);
    const detail = {
        sev: mk,
        rule: t.st === 'stopped' ? RULES.stopped : t.st === 'derailed' ? RULES.derailed : null,
    };
    const stateColor = (st) => (st === 'derailed' ? C.red : st === 'stopped' ? C.orange : C.text3);
    return (
        <Split id="trains" cls="split" bp={1100} init={50} min={25}>
            <Card size="small" title="Trains" extra={
                <Segmented size="small" aria-label="Filter trains by state" value={filter} onChange={setFilter} options={[
                    {value: 'all', label: `All ${TRAINS.length}`},
                    ...ORDER.map((k) => ({value: k, label: `${TSTATE[k][1]} ${n(k)}`})),
                ]}/>
            }>
                <Table size="small" pagination={false} rowKey="key" dataSource={rows}
                       locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No trains in this state."/>}}
                       onRow={(r) => ({
                           tabIndex: 0, onClick: () => setSel(r.key),
                           onKeyDown: (e) => {
                               if (e.key === 'Enter' || e.key === ' ') {
                                   e.preventDefault();
                                   setSel(r.key);
                               }
                           },
                           onContextMenu: withContext([
                               {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
                               {key: 'map', icon: <AimOutlined/>, label: 'Show on map'},
                           ], (key) => {
                               if (key === 'open') setSel(r.key); else go('map', `train-${r.id}`);
                           }),
                           className: r.key === t.key ? 'picked' : '', style: {cursor: 'pointer'}
                       })}
                       columns={[
                           {
                               title: 'Train',
                               dataIndex: 'name',
                               render: (v, r) => <span style={{fontWeight: r.key === t.key ? 600 : 400}}>{v}</span>
                           },
                           {
                               title: 'Heading to',
                               dataIndex: 'to',
                               render: (v, r) => (v ? (r.st === 'docked' ? `Next stop ${v}` : v) : <span style={{color: 'var(--text3)'}}>Unknown</span>)
                           },
                           {
                               title: 'State',
                               dataIndex: 'st',
                               render: (st) => <span style={{color: stateColor(st)}}>{TSTATE[st][1]}</span>
                           },
                           {
                               title: 'Speed',
                               dataIndex: 'speed',
                               align: 'right',
                               render: (v) => <span className="num">{Math.round(v)} km/h</span>
                           },
                       ]}/>
            </Card>
            <Card size="small" className="detail"
                  title={t.name}
                  extra={<Button size="small" type="primary" onClick={() => go('map', `train-${t.id}`)}>Show
                      on map</Button>}>
                <div className="dbody">
                    {detail.rule ? <DetailLead s={detail}/> : null}
                    <div style={{
                        position: 'relative',
                        flex: '1 1 360px',
                        maxWidth: '100%',
                        aspectRatio: '16 / 10',
                        border: '1px solid var(--border)',
                        borderRadius: 4,
                        overflow: 'hidden',
                        background: 'var(--ground)'
                    }}>
                        <MapCrop M={M} trains={[t]} box={box} label={`Map around ${t.name}`}/>
                        {labels.map((s) => <span key={s.name} style={{
                            position: 'absolute',
                            left: `${pctX(s.xy[0])}%`,
                            top: `${pctY(s.xy[1])}%`,
                            transform: 'translate(6px, -50%)',
                            fontSize: 12,
                            lineHeight: 1.2,
                            color: 'var(--text2)',
                            whiteSpace: 'nowrap',
                            pointerEvents: 'none',
                            fontWeight: s.name === t.to ? 600 : 400
                        }}>{s.name}</span>)}
                    </div>
                </div>
            </Card>
        </Split>
    );
}
