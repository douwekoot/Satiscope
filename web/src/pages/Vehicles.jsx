// Vehicles tab of Transport: drones, trucks, tractors and other vehicles with their routes, round-trip times, fuel and
// stuck or out-of-fuel warnings. Data: live.vehicles (src/vehicles.js), worked out by the companion; the ports and
// stations a vehicle stops at come from live.dronePorts and live.truckStations.
import {useMemo, useState} from 'react';
import {Button, Card, Empty, Flex, Segmented, Statistic, Table, Tag} from 'antd';
import {AimOutlined, EyeOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {useCompanion} from '../companion.jsx';
import {DetailLead, Mark, Split} from '../common.jsx';
import {ItemIcon} from '../itemicon.jsx';
import {buildModel} from '../model.jsx';
import MapCrop from '../map/MiniMap.jsx';

/* [mark, label] per state: filled circle moving, hollow square docked, hatched triangle stuck, orange diamond no fuel. */
const VSTATE = {
    stuck: ['hatch', 'Stuck'],
    nofuel: ['blocked', 'No fuel'],
    docked: ['docked', 'Docked'],
    idle: ['docked', 'Parked'],
    moving: ['producing', 'Moving'],
};
const ORDER = ['stuck', 'nofuel', 'docked', 'idle', 'moving'];
const WHAT = {
    stuck: 'Not moving with Autopilot on and no dock. Check for a blocked path near its next stop.',
    nofuel: 'Out of fuel. Load fuel into it or add a supply at its stop.',
};
const EXTRA_LAYERS = ['vehicles'];

export const needsAttention = (v) => v.state === 'stuck' || v.state === 'nofuel';
export const isDrone = (v) => v.type === 'Drone';

export function duration(ms) {
    if (ms == null) return '—';
    const s = Math.round(ms / 1000);
    return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
}

const fuelText = (v) => (v.state === 'nofuel' ? (isDrone(v) ? 'Port empty' : 'Empty') : v.fuelPct != null ? `${v.fuelName} ${v.fuelPct}%` : '—');
const perMin = (n) => (n ? ` (${n}/min)` : '');
/* A drone port's fuel as "Batteries · 184 (4.2/min)", or Empty when the slot holds none. */
export const portFuel = (p) => (p.fuelAmount > 0 ? `${p.fuelName ?? 'Fuel'} · ${p.fuelAmount.toLocaleString('en-US')}${perMin(p.fuelPerMin)}` : p.fuelName ? `${p.fuelName} · 0` : 'Empty');

/* What to do for a vehicle without fuel: a drone burns the fuel of its home port. */
const whatToDo = (v, port) => {
    if (v.state === 'nofuel' && isDrone(v) && v.home) return `Home port is out of ${port?.fuelName ?? 'fuel'}. Supply fuel to ${v.home} to resume flights.`;
    return WHAT[v.state] ?? null;
};

/* The ports a drone flies between, or the stations a truck stops at, with the fuel each one holds. */
function StopList({v, M}) {
    const drone = isDrone(v);
    const rows = drone
        ? [['Home', v.home], ['Paired', v.stops?.[1]]].filter(([, n]) => n).map(([role, name]) => {
            const p = M.dronePorts.find((x) => x.name === name);
            return {key: role, role, name, next: v.nextName === name, sub: p ? `${p.inPerMin}/min in · ${p.outPerMin}/min out` : null,
                fuel: p ? portFuel(p) : '—', low: p ? p.fuelAmount === 0 : false};
        })
        : (v.stops || []).map((name, i) => {
            const s = M.truckStations.find((x) => x.name === name);
            return {key: `${i}-${name}`, role: s?.mode === 'load' ? 'Load' : s?.mode === 'unload' ? 'Unload' : null, name, next: v.next === i,
                sub: s?.status || null, fuel: s ? (s.fuelAmount > 0 ? `${s.fuelName} ${s.fuelAmount.toLocaleString('en-US')}` : 'No fuel supply') : '—', low: false};
        });
    if (!rows.length) return null;
    return (
        <div style={{marginTop: 16}}>
            <div className="ktitle">{drone ? 'Ports and fuel' : 'Stops and station fuel'}</div>
            <Flex vertical gap={4} style={{marginTop: 4}}>
                {rows.map((r) => (
                    <Flex key={r.key} justify="space-between" align="center" gap={12}
                          style={{border: '1px solid var(--border)', borderRadius: 4, padding: '6px 10px', borderLeft: r.next ? '2px solid var(--orange)' : undefined}}>
                        <div style={{minWidth: 0}}>
                            <div style={{fontWeight: 500}}>{r.role ? `${r.role}: ` : ''}{r.name} {r.next ? <Tag bordered color="orange" style={{margin: 0}}>Next</Tag> : null}</div>
                            {r.sub ? <div className="sub">{r.sub}</div> : null}
                        </div>
                        <span className="num" style={{color: r.low ? 'var(--orange)' : 'var(--text2)', textAlign: 'right'}}>{r.fuel}</span>
                    </Flex>
                ))}
            </Flex>
        </div>
    );
}

/* A square map crop around the vehicle and the ports or stations it stops at, each named. */
function RouteCrop({v, M}) {
    const drone = isDrone(v);
    const seen = new Set();
    const places = (v.stops || []).map((name) => (drone ? M.dronePorts : M.truckStations).find((s) => s.name === name)).filter((s) => s && !seen.has(s.id) && seen.add(s.id));
    const pts = [v.xy, ...places.map((p) => p.xy)];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const sq = Math.max(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 120, 160);
    const box = [(Math.min(...xs) + Math.max(...xs)) / 2 - sq / 2, (Math.min(...ys) + Math.max(...ys)) / 2 - sq / 2, sq, sq];
    const pct = (a, o) => ((a - box[o]) / sq) * 100;
    return (
        <div style={{position: 'relative', flex: '0 0 360px', maxWidth: '100%', aspectRatio: '1', border: '1px solid var(--border)', borderRadius: 4, overflow: 'hidden', background: 'var(--ground)'}}>
            <MapCrop M={M} focus={[v]} box={box} extraLayers={EXTRA_LAYERS} label={`Map around ${v.name}`}/>
            {places.map((s) => (
                <span key={s.id} style={{position: 'absolute', left: `${pct(s.xy[0], 0)}%`, top: `${pct(s.xy[1], 1)}%`, transform: 'translate(6px, -50%)',
                    fontSize: 12, lineHeight: 1.2, color: 'var(--text2)', whiteSpace: 'nowrap', pointerEvents: 'none', fontWeight: s.name === v.nextName ? 600 : 400}}>{s.name}</span>
            ))}
        </div>
    );
}

export default function Vehicles({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const [only, setOnly] = useState('all');
    const [sel, setSel] = useState(null);
    const all = useMemo(() => [...M.vehicles].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.name.localeCompare(b.name)), [M]);
    const attn = all.filter(needsAttention).length;
    const nDrones = all.filter(isDrone).length;
    const rows = only === 'attn' ? all.filter(needsAttention) : only === 'drone' ? all.filter(isDrone) : only === 'truck' ? all.filter((x) => !isDrone(x)) : all;
    if (!all.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No vehicles"/></Card>;
    const v = rows.find((x) => x.id === sel) ?? rows[0] ?? all[0];
    const [mk, label] = VSTATE[v.state];
    const port = isDrone(v) ? M.dronePorts.find((p) => p.name === v.home) : null;
    const n = (k) => all.filter((x) => x.state === k).length;
    const detail = {
        sev: mk, where: v.route || v.type, rule: whatToDo(v, port),
        items: [
            {key: 's', label: 'State', children: label},
            ...(isDrone(v) ? (v.mode ? [{key: 'm', label: 'Mode', children: v.mode}] : []) : v.autopilotStatus ? [{key: 'm', label: 'Mode', children: v.autopilotStatus}] : []),
            {key: 'r', label: 'Round trip', children: duration(v.roundTripMs)},
            {key: 'v', label: 'Speed', children: `${v.speed} km/h`},
            {key: 'f', label: 'Fuel', children: fuelText(v)},
            ...(v.nextName ? [{key: 'n', label: 'Next stop', children: v.nextName}] : []),
            {key: 'c', label: 'Cargo', children: v.cargo.length ? v.cargo.map((c) => <div key={c.name}><ItemIcon name={c.name}/>{c.name} {c.amount.toLocaleString('en-US')}{c.max ? ` of ${c.max.toLocaleString('en-US')}` : ''}</div>) : 'Empty'},
        ],
    };
    return (
        <div className="stack">
            <Card size="small" className="topgrid" styles={{body: {padding: 0, display: 'flex', flexWrap: 'wrap'}}}>
                {ORDER.map((k) => {
                    const cnt = n(k);
                    const sev = cnt === 0 && (k === 'stuck' || k === 'nofuel') ? 'grey' : VSTATE[k][0];
                    return (
                        <Card.Grid key={k} hoverable={false} style={{flex: '1 1 150px', width: 'auto', padding: '12px 16px'}}>
                            <Statistic title={<Flex align="center" gap={6}><Mark sev={sev} size={10}/>{VSTATE[k][1]}</Flex>} value={cnt} suffix={`/ ${all.length}`}/>
                        </Card.Grid>
                    );
                })}
            </Card>
            <Split id="vehicles" cls="split" bp={1100} init={60} min={30}>
                <Card size="small" title="Vehicles" extra={<Segmented size="small" value={only} onChange={setOnly}
                                                                      options={[{value: 'all', label: `All ${all.length}`},
                                                                          {value: 'drone', label: `Drones ${nDrones}`},
                                                                          {value: 'truck', label: `Trucks ${all.length - nDrones}`},
                                                                          {value: 'attn', label: `Needs attention ${attn}`}]}/>}>
                    <Table size="small" pagination={false} rowKey="id" dataSource={rows} locale={{emptyText: only === 'attn' ? 'Nothing needs attention' : 'No vehicles of this kind'}}
                           onRow={(r) => ({
                               tabIndex: 0, onClick: () => setSel(r.id),
                               onKeyDown: (e) => {
                                   if (e.key === 'Enter' || e.key === ' ') {
                                       e.preventDefault();
                                       setSel(r.id);
                                   }
                               },
                               onContextMenu: withContext([
                                   {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
                                   {key: 'map', icon: <AimOutlined/>, label: 'Show on map'},
                               ], (key) => {
                                   if (key === 'open') setSel(r.id); else go('map', `vehicle-${r.id}`);
                               }),
                               className: r.id === v.id ? 'picked' : '', style: {cursor: 'pointer'},
                           })}
                           columns={[
                               {title: 'Name', dataIndex: 'name', render: (nm, r) => <span style={{fontWeight: r.id === v.id ? 600 : 400}}>{nm}</span>},
                               {title: 'Route', dataIndex: 'route', render: (r) => r || '—'},
                               {title: 'State', dataIndex: 'state', render: (st) => <Flex align="center" gap={6}><Mark sev={VSTATE[st][0]} size={10}/>{VSTATE[st][1]}</Flex>},
                               {title: 'Round trip', dataIndex: 'roundTripMs', align: 'right', render: (ms) => <span className="num">{duration(ms)}</span>},
                               {title: 'Fuel', key: 'fuel', align: 'right', render: (_, r) => <span style={{color: r.state === 'nofuel' ? 'var(--orange)' : undefined}}>{fuelText(r)}</span>},
                           ]}/>
                </Card>
                <Card size="small" className="detail" title={<Flex align="center" gap={8}><Mark sev={mk}/>{v.name}<span className="sub">{v.type}</span></Flex>}
                      extra={<Button size="small" type="primary" icon={<AimOutlined/>} onClick={() => go('map', `vehicle-${v.id}`)}>Show on map</Button>}>
                    <div className="dbody">
                        <div style={{flex: '1 1 260px', minWidth: 0}}>
                            <DetailLead s={detail}/>
                            <StopList v={v} M={M}/>
                        </div>
                        <RouteCrop v={v} M={M}/>
                    </div>
                </Card>
            </Split>
        </div>
    );
}

/* Ports & stations tab of Transport: drone ports and truck stations with fuel and transfer rates. */
export function PortsAndStations() {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const rows = useMemo(() => {
        const ports = M.dronePorts.map((p) => {
            const low = p.fuelAmount === 0 || p.status === 'Not Enough Fuel';
            const sev = low ? 'blocked' : p.status === 'Docked' ? 'docked' : 'producing';
            const stateLabel = low ? 'No fuel' : p.status || 'Active';
            return {
                key: `port-${p.id}`,
                name: p.name,
                type: 'Drone Port',
                mode: p.paired ? `Paired: ${p.paired}` : 'Unpaired',
                sev,
                stateLabel,
                low,
                fuel: portFuel(p),
                rate: `${p.inPerMin} in · ${p.outPerMin} out/min`,
            };
        });
        const stations = M.truckStations.map((s) => {
            const modeWord = s.mode === 'load' ? 'Load' : s.mode === 'unload' ? 'Unload' : s.transferring ? 'Transferring' : 'Idle';
            const noSupply = s.fuelAmount === 0;
            return {
                key: `station-${s.id}`,
                name: s.name,
                type: 'Truck Station',
                mode: s.maxTransferRate ? `${modeWord} · ${s.maxTransferRate} stacks/min` : modeWord,
                sev: noSupply ? 'docked' : 'producing',
                stateLabel: noSupply ? 'No fuel supply' : s.status || 'Active',
                low: false,
                fuel: s.fuelAmount > 0 ? `${s.fuelName} · ${s.fuelAmount.toLocaleString('en-US')}` : 'Empty',
                rate: `${s.transferRate} stacks/min`,
            };
        });
        return [...ports, ...stations].sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name));
    }, [M]);
    if (!rows.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No drone ports or truck stations"/></Card>;
    return (
        <Card size="small" title="Ports and stations" extra={<span className="sub">Fuel and transfer rates from drone ports and truck stations</span>}>
            <Table size="small" pagination={false} rowKey="key" dataSource={rows}
                   columns={[
                       {title: 'Station', dataIndex: 'name', render: (nm) => <span style={{fontWeight: 500}}>{nm}</span>},
                       {title: 'Type', dataIndex: 'type'},
                       {title: 'Paired / Mode', dataIndex: 'mode'},
                       {title: 'State', key: 'state', render: (_, r) => <Flex align="center" gap={6}><Mark sev={r.sev} size={10}/>{r.stateLabel}</Flex>},
                       {title: 'Fuel', dataIndex: 'fuel', align: 'right', render: (f, r) => <span className="num" style={{color: r.low ? 'var(--orange)' : undefined}}>{f}</span>},
                       {title: 'Throughput', dataIndex: 'rate', align: 'right', render: (r) => <span className="num">{r}</span>},
                   ]}/>
        </Card>
    );
}
