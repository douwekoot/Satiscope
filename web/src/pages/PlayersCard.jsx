// Who plays, on the Multiplayer page: online, where, and how long the companion has seen each player (src/players.js).
import {useMemo} from 'react';
import {Button, Card, Table} from 'antd';
import {useCompanion} from '../companion.jsx';
import {buildModel} from '../model.jsx';
import {cellOf} from '../map/MapCanvas.jsx';
import {Mark} from '../common.jsx';
import {duration, when} from '../shared.js';

/* The factory area a player stands in, else the map grid cell. */
function placeOf(p, areas) {
    const [x, y] = p.xy;
    const a = areas.find((q) => x >= q.box[0] && x <= q.box[2] && y >= q.box[1] && y <= q.box[3]);
    return a ? a.name : cellOf(x, y);
}

export default function PlayersCard({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const rows = [...M.players].sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
    const n = rows.filter((p) => p.online).length;
    return (
        <Card title="Players" extra={rows.length ? <span className="sub num">{n} of {rows.length} online</span> : null}>
            <Table size="small" pagination={false} rowKey="name" dataSource={rows} scroll={{x: 560}}
                   locale={{emptyText: 'No players yet. They show up once the game runs.'}}
                   columns={[
                       {title: 'Player', key: 'name', render: (p) => <span style={{display: 'inline-flex', alignItems: 'center', gap: 8}}>
                           <Mark sev={p.online ? 'producing' : 'idle'} title={p.online ? 'Online' : 'Offline'}/>{p.name}</span>},
                       {title: 'Status', key: 'status', render: (p) => (p.online ? 'Online' : 'Offline')},
                       {title: 'Where', key: 'where', render: (p) => (p.online ? placeOf(p, M.areas) : '–')},
                       {title: 'Today', key: 'today', align: 'right', className: 'num', render: (p) => duration(p.todayMs)},
                       {title: 'All time', key: 'total', align: 'right', className: 'num', render: (p) => duration(p.totalMs)},
                       {title: 'Last seen', key: 'seen', render: (p) => (p.online ? 'Now' : when(p.lastSeen))},
                       {title: <span className="vh">Map</span>, key: 'map', align: 'right', render: (p) => (p.online
                           ? <Button size="small" onClick={() => go('map', `player:${p.name}`)}>Show on map</Button> : null)},
                   ]}/>

            <div className="sub" style={{marginTop: 8}}>Play time counts while Satiscope is running.</div>
        </Card>
    );
}
