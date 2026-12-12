// Vehicles tab of Transport: drones, trucks, tractors and other vehicles with their routes, round-trip times, fuel and
// stuck or out-of-fuel warnings. Data: live.vehicles (src/vehicles.js), worked out by the companion.
import {useMemo, useState} from 'react';
import {Button, Card, Empty, Flex, Segmented, Table} from 'antd';
import {AimOutlined, EyeOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {useCompanion} from '../companion.jsx';
import {DetailLead, Mark, Split} from '../common.jsx';
import {ItemIcon} from '../itemicon.jsx';
import {buildModel} from '../model.jsx';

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

export const needsAttention = (v) => v.state === 'stuck' || v.state === 'nofuel';

export function duration(ms) {
    if (ms == null) return '—';
    const s = Math.round(ms / 1000);
    return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
}

const fuelText = (v) => (v.state === 'nofuel' ? 'Empty' : v.fuelPct != null ? `${v.fuelName} ${v.fuelPct}%` : '—');

export default function Vehicles({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const [only, setOnly] = useState('all');
    const [sel, setSel] = useState(null);
    const all = useMemo(() => [...M.vehicles].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.name.localeCompare(b.name)), [M]);
    const attn = all.filter(needsAttention).length;
    const rows = only === 'attn' ? all.filter(needsAttention) : all;
    if (!all.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No vehicles"/></Card>;
    const v = rows.find((x) => x.id === sel) ?? rows[0] ?? all[0];
    const [mk, label] = VSTATE[v.state];
    const detail = {
        sev: mk, where: v.route || v.type, rule: WHAT[v.state] ?? null,
        items: [
            {key: 's', label: 'State', children: label},
            {key: 'r', label: 'Round trip', children: duration(v.roundTripMs)},
            {key: 'v', label: 'Speed', children: `${v.speed} km/h`},
            {key: 'f', label: 'Fuel', children: fuelText(v)},
            ...(v.nextName ? [{key: 'n', label: 'Next stop', children: v.nextName}] : []),
            {key: 'c', label: 'Cargo', children: v.cargo.length ? v.cargo.map((c) => <div key={c.name}><ItemIcon name={c.name}/>{c.name} {c.amount.toLocaleString('en-US')}{c.max ? ` of ${c.max.toLocaleString('en-US')}` : ''}</div>) : 'Empty'},
        ],
    };
    return (
        <Split id="vehicles" cls="split" bp={1100} init={60} min={30}>
            <Card size="small" title="Vehicles" extra={<Segmented size="small" value={only} onChange={setOnly}
                                                                  options={[{value: 'all', label: `All ${all.length}`}, {value: 'attn', label: `Needs attention ${attn}`}]}/>}>
                <Table size="small" pagination={false} rowKey="id" dataSource={rows} locale={{emptyText: 'Nothing needs attention'}}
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
                           {title: 'Name', dataIndex: 'name', render: (n, r) => <span style={{fontWeight: r.id === v.id ? 600 : 400}}>{n}</span>},
                           {title: 'Route', dataIndex: 'route', render: (r) => r || '—'},
                           {title: 'State', dataIndex: 'state', render: (st) => <Flex align="center" gap={6}><Mark sev={VSTATE[st][0]} size={10}/>{VSTATE[st][1]}</Flex>},
                           {title: 'Round trip', dataIndex: 'roundTripMs', align: 'right', render: (ms) => <span className="num">{duration(ms)}</span>},
                           {title: 'Fuel', key: 'fuel', align: 'right', render: (_, r) => fuelText(r)},
                       ]}/>
            </Card>
            <Card size="small" className="detail" title={<Flex align="center" gap={8}><Mark sev={mk}/>{v.name}<span className="sub">{v.type}</span></Flex>}
                  extra={<Button size="small" type="primary" icon={<AimOutlined/>} onClick={() => go('map', `vehicle-${v.id}`)}>Show on map</Button>}>
                <div className="dbody"><DetailLead s={detail}/></div>
            </Card>
        </Split>
    );
}
