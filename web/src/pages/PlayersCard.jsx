// Who plays, on the Multiplayer page: where each player is, when they were last seen and the play time the companion
// counted (src/players.js). A click on an online player opens the Map there.
import {useMemo} from 'react';
import {Button, Card, Table} from 'antd';
import {AimOutlined} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {useWide} from '../parts.jsx';
import {buildModel} from '../model.jsx';
import {cellOf} from '../map/MapCanvas.jsx';
import {duration, when} from '../shared.js';

/* The factory area a player stands in, else the map grid cell. */
function placeOf(p, areas) {
    const [x, y] = p.xy;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return '–';
    const a = areas.find((q) => x >= q.box[0] && x <= q.box[2] && y >= q.box[1] && y <= q.box[3]);
    return a ? a.name : cellOf(x, y);
}

export default function PlayersCard({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const rows = [...M.players].sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
    const n = rows.filter((p) => p.online).length;
    const wide = useWide();
    const seen = (p) => (p.lastSeen ? when(p.lastSeen) : '–');
    const show = (p) => go('map', `player:${p.id || p.name}`);
    return (
        <Card size="small" className="mplist" title="Players" extra={rows.length ? <span className="sub num">{n} of {rows.length} online</span> : null}>
            {rows.length ? (
                <Table size="small" pagination={false} rowKey={(p) => p.id || p.name} dataSource={rows} tableLayout="fixed"
                       rowClassName={(p) => (p.online ? 'go' : 'away')} onRow={(p) => (p.online ? {onClick: () => show(p)} : {})}
                       columns={[
                           {title: 'Player', dataIndex: 'name', ellipsis: true},
                           {title: 'Where', key: 'where', ellipsis: true, render: (_, p) => (p.online ? placeOf(p, M.areas) : wide ? '–' : seen(p).split(',')[0])},
                           ...(wide ? [{title: 'Last seen', key: 'seen', className: 'num', ellipsis: true, render: (_, p) => (p.online ? 'Now' : seen(p))}] : []),
                           {title: 'Today', key: 'today', align: 'right', className: 'num', render: (_, p) => (p.todayMs == null ? '–' : duration(p.todayMs))},
                           ...(wide ? [{title: 'All time', key: 'total', align: 'right', className: 'num', render: (_, p) => (p.totalMs == null ? '–' : duration(p.totalMs))}] : []),
                           {title: <span className="vh">Map</span>, key: 'go', align: 'right', width: 40, render: (_, p) => (p.online
                               ? <Button type="text" size="small" icon={<AimOutlined/>} aria-label={`Show ${p.name} on the map`}
                                         onClick={(e) => { e.stopPropagation(); show(p); }}/> : null)},
                       ]}/>
            ) : <div className="mpnone">No players yet.</div>}
        </Card>
    );
}
