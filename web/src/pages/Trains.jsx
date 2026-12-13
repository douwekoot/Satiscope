// Trains: counts per state, the train list with a detail panel (built like the Dashboard detail), grouped by the station each is heading to.
import {lazy, Suspense, useMemo, useState} from 'react';
import {Button, Card, Empty, Flex, Segmented, Statistic, Table} from 'antd';
import {useStore} from '../store.js';
import {AimOutlined, EyeOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {useCompanion} from '../companion.jsx';
import {RULES, buildModel, headingLabel, trainWhere} from '../model.jsx';
import {DetailLead, Mark, RefMark, Split} from '../common.jsx';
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
            <Segmented value={tab} onChange={setTab} options={[
                {value: 'trains', label: 'Trains'},
                {value: 'vehicles', label: `Vehicles${nV ? ` ${nV}` : ''}${attn ? ` · ${attn} need attention` : ''}`},
                {value: 'stations', label: `Ports & stations${nS ? ` ${nS}` : ''}${lowFuel ? ` · ${lowFuel} low fuel` : ''}`},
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
    const [sel, setSel] = useState(null);
    if (M.offline) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                    description="Game not running"/></Card>;
    if (!TRAINS.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                         description="No trains"/></Card>;
    const t = TRAINS.find((x) => x.key === sel) || TRAINS[0];
    const n = (st) => TRAINS.filter((x) => x.st === st).length;
    // One row per train, sorted by state; the destination is a column.
    const rows = TRAINS;
    const [mk, label, ref] = TSTATE[t.st];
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
        sev: mk, where: trainWhere(t),
        rule: t.st === 'stopped' ? RULES.stopped : t.st === 'derailed' ? RULES.derailed : null,
        items: [{key: 's', label: 'State', children: label}, {
            key: 'v',
            label: 'Speed',
            children: `${Math.round(t.speed)} km/h`
        }, {key: 'h', label: headingLabel(t), children: t.to || 'Unknown'}],
    };
    return (
        <div className="stack">
            <Card size="small" className="topgrid" styles={{body: {padding: 0, display: 'flex', flexWrap: 'wrap'}}}>
                {ORDER.map((k) => {
                    const cnt = n(k);
                    const sev = cnt === 0 && (k === 'derailed' || k === 'stopped') ? 'grey' : TSTATE[k][0];
                    return (
                        <Card.Grid key={k} hoverable={false}
                                   style={{flex: '1 1 150px', width: 'auto', padding: '12px 16px'}}>
                            <Statistic title={<Flex align="center" gap={6}><Mark sev={sev}
                                                                                 size={10}/>{TSTATE[k][1]}{TSTATE[k][2] ? ` ${TSTATE[k][2]}` : ''}
                            </Flex>} value={cnt} suffix={`/ ${TRAINS.length}`}/>
                        </Card.Grid>
                    );
                })}
            </Card>
            <Split id="trains" cls="split" bp={1100} init={50} min={25}>
                <Card size="small" title="Trains">
                    <Table size="small" pagination={false} rowKey="key" dataSource={rows}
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
                                   render: (st) => <Flex align="center" gap={6}><Mark sev={TSTATE[st][0]}
                                                                                      size={10}/>{TSTATE[st][1]}</Flex>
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
                      title={<Flex align="center" gap={8}><Mark sev={mk}/>{t.name}<RefMark m={ref} sev={mk}/></Flex>}
                      extra={<Button size="small" type="primary" icon={<AimOutlined/>} onClick={() => go('map', `train-${t.id}`)}>Show
                          on map</Button>}>
                    <div className="dbody">
                        <DetailLead s={detail}/>
                        <div style={{
                            position: 'relative',
                            flex: '0 0 360px',
                            maxWidth: '100%',
                            aspectRatio: '1',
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
        </div>
    );
}
