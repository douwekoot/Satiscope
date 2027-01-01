// Transport: trains, trucks, drones and the ports and stations they stop at, in one list with what needs attention first.
// Trains read from a save are parked: a save holds no speeds. So is one that you left standing after driving it by hand.
import {useMemo, useState} from 'react';
import {Button, Card, Empty, Flex, Segmented, Table} from 'antd';
import PageTabs from '../pagetabs.jsx';
import {AimOutlined, EyeOutlined} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {withContext} from '../contextmenu.jsx';
import {ItemIcon} from '../itemicon.jsx';
import {RULES, buildModel} from '../model.jsx';
import {DetailLead, Mark, Split} from '../common.jsx';
import MiniMap from '../map/MiniMap.jsx';
import {useWide} from '../parts.jsx';
import {useStore} from '../store.js';
import {trainState} from '../shared.js';
import Analytics from '../analytics.jsx';
import {MapButton} from '../mapbutton.jsx';
import {StopList, VSTATE, duration, fuelText, isDrone, portFuel, whatToDo} from '../vehicles.jsx';

// [mark, label, order in the list]
const TRAIN = {derailed: ['derailed', 'Derailed', 0], stopped: ['hatch', 'Stopped', 1], docked: ['docked', 'Docked', 5], saved: ['docked', 'Parked', 5], moving: ['producing', 'Moving', 6]};
const VEHICLE_ORDER = {stuck: 2, nofuel: 3, docked: 5, idle: 5, moving: 6};
const EXTRA_LAYERS = ['vehicles'];
const KINDS = [['all', 'All'], ['trains', 'Trains'], ['vehicles', 'Vehicles'], ['stops', 'Ports and stations']];
const kmh = (v) => (v == null ? null : `${Math.round(v)} km/h`);

/* Every train, vehicle, port and station as one kind of row. */
function rowsOf(M) {
    const at = (list, name) => list.find((x) => x.name === name)?.xy;
    const trains = M.trains.map((t) => {
        const st = trainState(t);
        const [sev, state, o] = TRAIN[st];
        return {
            key: `train-${t.id}`, g: 'trains', kind: 'Train', name: t.name, to: t.to, sev, state, o, speed: t.saved ? null : t.speed, xy: t.xy,
            dest: at(M.stations, t.to), map: `train-${t.id}`, train: t, rule: st === 'stopped' ? RULES.stopped : st === 'derailed' ? RULES.derailed : null,
        };
    });
    const vehicles = M.vehicles.map((v) => ({
        key: `vehicle-${v.id}`, g: 'vehicles', kind: v.type, name: v.name, to: v.nextName || v.route, sev: VSTATE[v.state][0], state: VSTATE[v.state][1],
        o: VEHICLE_ORDER[v.state], speed: v.speed, xy: v.xy, dest: at([...M.dronePorts, ...M.truckStations], v.nextName), fuel: fuelText(v), v,
        map: `vehicle-${v.id}`, rule: whatToDo(v, isDrone(v) ? M.dronePorts.find((p) => p.name === v.home) : null),
        facts: [['Mode', isDrone(v) ? v.mode : v.autopilotStatus], ['Round trip', duration(v.roundTripMs)]],
        cargo: v.cargo,
    }));
    const ports = M.dronePorts.map((p) => {
        const low = p.fuelAmount === 0 || p.status === 'Not Enough Fuel';
        return {
            key: `port-${p.id}`, g: 'stops', kind: 'Drone Port', name: p.name, to: p.paired, sev: low ? 'orange' : p.status === 'Docked' ? 'docked' : p.status === 'No Drone' ? 'idle' : 'producing',
            state: low ? 'No fuel' : p.status || 'Active', o: low ? 4 : 7, xy: p.xy, dest: at(M.dronePorts, p.paired), fuel: portFuel(p),
            facts: [['In', `${p.inPerMin}/min`], ['Out', `${p.outPerMin}/min`]],
        };
    });
    const stations = M.truckStations.map((s) => ({
        key: `station-${s.id}`, g: 'stops', kind: 'Truck Station', name: s.name, to: null, sev: s.status === 'No Power' ? 'red' : s.fuelAmount ? 'producing' : 'docked',
        state: s.status === 'No Power' ? 'No power' : s.fuelAmount ? s.status || 'Active' : 'No fuel supply', o: s.status === 'No Power' ? 1 : 7, xy: s.xy,
        fuel: s.fuelAmount > 0 ? `${s.fuelName} · ${s.fuelAmount.toLocaleString('en-US')}` : 'Empty',
        facts: [['Mode', s.mode === 'load' ? 'Load' : s.mode === 'unload' ? 'Unload' : null],
            ['Transfer', `${Math.round(s.transferRate * 60)} items/min`],
            ['Limit', s.maxTransferRate ? `${Math.round(s.maxTransferRate * 60)} stacks/min` : null]],
    }));
    return [...trains, ...vehicles, ...ports, ...stations].sort((a, b) => a.o - b.o || a.name.localeCompare(b.name));
}

/* A map box (metres) that takes in the place and where it is heading. */
function boxOf(r) {
    const pts = r.dest ? [r.xy, r.dest] : [r.xy];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const w = Math.max(Math.max(...xs) - Math.min(...xs) + 200, 240);
    const h = Math.max(Math.max(...ys) - Math.min(...ys) + 200, 240);
    return [(Math.min(...xs) + Math.max(...xs)) / 2 - w / 2, (Math.min(...ys) + Math.max(...ys)) / 2 - h / 2, w, h];
}

export default function Transport({go}) {
    const wide = useWide();
    const {live, status, limited} = useCompanion();
    const [view, setView] = useStore('sc-transport-view', 'list');
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const [kind, setKind] = useState('all');
    const [sel, setSel] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('show'));
    const all = useMemo(() => rowsOf(M), [M]);
    // Analytics reads the recorded trips, so it also works with no train on the map now. Not on a friend's link.
    const views = limited ? null : <PageTabs label="Transport view" value={view} onChange={setView} items={[{value: 'list', label: 'List'}, {value: 'stats', label: 'Analytics'}]}/>;
    if (view === 'stats' && !limited) {
        const names = new Map([...M.trains.map((t) => [t.id, t.name]), ...M.vehicles.map((v) => [`${v.type === 'Drone' ? 'drone' : 'vehicle'}:${v.id}`, v.name])]);
        // What is in the list now can be shown on the map, under the same ids the recorded trips use.
        const targets = new Map(all.filter((x) => x.map).map((x) => [x.g === 'trains' ? x.train.id : `${x.kind === 'Drone' ? 'drone' : 'vehicle'}:${x.v.id}`, x.map]));
        return <Analytics views={views} names={names} targets={targets} go={go}/>;
    }
    if (!all.length) {
        return (
            <div className="pgfill">
                <div className="pgtools">{views}</div>
                <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={M.offline ? 'Game not running' : 'No trains or vehicles'}/></Card>
            </div>
        );
    }

    const count = (k) => (k === 'all' ? all.length : all.filter((x) => x.g === k).length);
    const list = all.filter((x) => kind === 'all' || x.g === kind);
    const r = list.find((x) => x.key === sel) || list[0];
    const places = r?.g === 'trains' ? M.stations : [...M.dronePorts, ...M.truckStations];
    const facts = r ? [['State', r.state], ['Next stop', r.to], ['Speed', kmh(r.speed)], ['Fuel', r.fuel], ...(r.facts || [])].filter((x) => x[1]) : [];
    return (
        <div className="pgfill">
            <div className="pgtools">
                {views}
                <Segmented aria-label="Show" value={kind} onChange={(k) => {
                    setKind(k);
                    setSel(null);
                }} options={KINDS.map(([value, label]) => ({value, label: `${label} ${count(value)}`}))}/>
            </div>
            <div className="pgsplit">
                <Split id="transport" cls="pgtwo" bp={1100} init={60} min={30}>
                    <Card size="small" className="pglist">
                        <Table size="small" pagination={false} rowKey="key" dataSource={list}
                               locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="None in this world yet"/>}}
                               rowClassName={(x) => (x.key === r?.key ? 'picked' : '')}
                               onRow={(x) => ({
                                   tabIndex: 0, style: {cursor: 'pointer'}, onClick: () => setSel(x.key),
                                   onKeyDown: (e) => {
                                       if (e.target !== e.currentTarget) return; // the row's own button
                                       if (e.key === 'Enter' || e.key === ' ') {
                                           e.preventDefault();
                                           setSel(x.key);
                                       }
                                   },
                                   onContextMenu: withContext([
                                       {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
                                       ...(x.map ? [{key: 'map', icon: <AimOutlined/>, label: 'Show on map'}] : []),
                                   ], (key) => (key === 'map' ? go('map', x.map) : setSel(x.key))),
                               })}
                               columns={[
                                   {title: 'Name', key: 'n', width: wide ? '14%' : undefined, ellipsis: true, render: (_, x) => <span className="pname"><Mark sev={x.sev}/><span title={x.name}>{x.name}</span></span>},
                                   ...(wide ? [{title: 'Type', dataIndex: 'kind', width: 108, render: (v) => <span className="sub">{v}</span>}] : []),
                                   {title: 'State', dataIndex: 'state', width: wide ? 116 : 96},
                                   {title: 'Next stop', dataIndex: 'to', ellipsis: true, responsive: ['sm'], render: (v) => (v ? <span title={v}>{v}</span> : <span className="sub">–</span>)},
                                   {title: 'Speed', dataIndex: 'speed', width: 88, align: 'right', responsive: ['sm'], render: (v) => <span className="num">{kmh(v) ?? '–'}</span>},
                                   ...(wide ? [{title: 'Fuel', dataIndex: 'fuel', width: '25%', ellipsis: true, align: 'right', render: (v) => <span className="num" title={v || undefined}>{v || '–'}</span>}] : []),
                                   {
                                       title: '', key: 'map', width: 48, align: 'center', render: (_, x) => (x.map ? <MapButton name={x.name} onClick={() => go('map', x.map)}/> : null),
                                   },
                               ]}/>
                    </Card>
                    {r ? (
                        <Card size="small" className="detail pgdetail" title={<Flex align="center" gap={8}><Mark sev={r.sev}/>{r.name}<span className="sub">{r.kind}</span></Flex>}
                              extra={r.map ? <Button size="small" type="primary" icon={<AimOutlined/>} onClick={() => go('map', r.map)}>Show on map</Button> : null}>
                            {r.rule ? <DetailLead s={{sev: r.sev, rule: r.rule}}/> : null}
                            <dl className="inlinefacts">
                                {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}
                                {r.cargo ? (
                                    <div>
                                        <dt>Cargo</dt>
                                        <dd>{r.cargo.length ? r.cargo.map((c) => (
                                            <div key={c.name}><ItemIcon name={c.name}/>{c.name} <span className="num">{c.amount.toLocaleString('en-US')}{c.max ? ` of ${c.max.toLocaleString('en-US')}` : ''}</span></div>
                                        )) : 'Empty'}</dd>
                                    </div>
                                ) : null}
                            </dl>
                            {r.v ? <StopList v={r.v} M={M}/> : null}
                            <div className="pgmap">
                                <MiniMap key={r.key} M={M} trains={r.train ? [r.train] : []} focus={r.v ? [r.v] : []} extraLayers={EXTRA_LAYERS} box={boxOf(r)} label={`Map around ${r.name}`}
                                         labels={places.map((s) => ({name: s.name, xy: s.xy, main: s.name === r.to || s.name === r.name}))}/>
                            </div>
                        </Card>
                    ) : <Card size="small"/>}
                </Split>
            </div>
        </div>
    );
}
