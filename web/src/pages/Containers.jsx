// The Containers view of the Resources page: one row per factory, one tile per container, filled as far as the container is.
// Empty and unchanged come from the server's StorageWatch (live.storage[].use); full is the shared rule the Dashboard counts by.
import {memo, useMemo, useRef, useState} from 'react';
import {Button, Card, Empty, Flex, Input, Segmented, Table, Tooltip} from 'antd';
import {AimOutlined, SearchOutlined} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {withContext} from '../contextmenu.jsx';
import {ItemIcon} from '../itemicon.jsx';
import {buildModel} from '../model.jsx';
import {Mark, Split, cropBox, fmt} from '../common.jsx';
import {useStore} from '../store.js';
import {C} from '../theme.js';
import MiniMap from '../map/MiniMap.jsx';
import {TILE, TileKey} from '../parts.jsx';

const MARK = {full: 'blocked', some: 'producing', stale: 'stale', empty: 'grey'};
const STATES = ['full', 'some', 'stale', 'empty'];
const stateOf = (s) => (s.full ? 'full' : s.use === 'empty' || !s.used ? 'empty' : s.use === 'stale' ? 'stale' : 'some');
/* "Iron Plate 1200" as {item, n}. */
const parse = (c) => {
    const m = String(c).match(/^(.*) (\d+)$/);
    return m ? {item: m[1], n: +m[2]} : {item: String(c), n: 0};
};

/* A large save has thousands of these, each with its tooltip: one only renders again when something on it changes. */
const Tile = memo(function Tile({id, label, st, fill, on, hit, act}) {
    return (
        <Tooltip title={label}>
            <button type="button" className={`t-${st}${on ? ' on' : ''}${hit ? '' : ' dim'}`} style={{'--f': `${fill}%`}}
                    aria-label={`${label}, ${TILE[st].toLowerCase()}`} aria-pressed={on}
                    disabled={!hit} onClick={() => act.current.pick(id)}
                    onContextMenu={withContext([{key: 'map', icon: <AimOutlined/>, label: 'Show on map'}], () => act.current.show(id))}/>
        </Tooltip>
    );
});

export default function Containers({go}) {
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const [id, setId] = useState(null);
    const [filter, setFilter] = useStore('sc-st-filter', 'all');
    const [q, setQ] = useState('');
    const act = useRef({}); // the tiles' actions, the same object every time so an unchanged tile does not render again
    act.current.pick = setId;
    act.current.show = (x) => go('map', `store:${x}`);
    const all = useMemo(() => M.storage.map((s) => ({
        ...s, st: stateOf(s), key: s.area || 'none', items: s.contents.map(parse).sort((a, b) => b.n - a.n), fill: s.slots ? Math.round((s.used / s.slots) * 100) : 0,
    })), [M]);
    if (!all.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No storage containers found."/></Card>;

    const state = STATES.includes(filter) ? filter : 'all'; // a value saved by the former Storage page
    const ql = q.trim().toLowerCase();
    // The others stay in place, dimmed, so a factory's row keeps its shape.
    const hit = (s) => (state === 'all' || s.st === state) && (!ql || s.items.some((x) => x.item.toLowerCase().includes(ql)));
    const hits = all.filter(hit);
    const rows = Object.values(all.reduce((acc, s) => {
        (acc[s.key] ||= {key: s.key, name: s.area ? M.areaName(s.area) : 'No factory', list: []}).list.push(s);
        return acc;
    }, {})).map((r) => ({...r, hits: r.list.filter(hit).length})).filter((r) => r.hits).sort((a, b) => b.list.length - a.list.length);
    const s = hits.find((x) => x.id === id) || rows[0]?.list.find(hit);
    const count = (k) => all.filter((x) => x.st === k).length;
    const nameOf = (x) => x.items[0]?.item || 'Empty container';
    return (
        <div className="pgsplit">
            <Split id="containers" cls="pgtwo" bp={1100} init={58} min={30}>
                <Card size="small" className="pglist" title="Containers by factory" extra={<span className="sub num">{hits.length === all.length ? all.length : `${hits.length} of ${all.length}`}</span>}>
                    <Flex gap={8} wrap style={{padding: 12}}>
                        <Input allowClear aria-label="Find an item" prefix={<SearchOutlined style={{color: C.text3}}/>} placeholder="Find an item"
                               value={q} onChange={(e) => setQ(e.target.value)} style={{flex: 1, minWidth: 140}}/>
                        <Segmented aria-label="Show" value={state} onChange={setFilter}
                                   options={[{value: 'all', label: 'All'}, ...STATES.filter((k) => k !== 'some').map((k) => ({value: k, label: `${TILE[k]} ${count(k)}`}))]}/>
                    </Flex>
                    <Table size="small" pagination={false} rowKey="key" dataSource={rows}
                           locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No containers match."/>}}
                           columns={[
                               {title: 'Factory', dataIndex: 'name', width: '30%'},
                               {
                                   title: 'Containers', key: 'c', render: (_, r) => (
                                       <span className="tiles tiles-big">
                                           {r.list.map((x) => (
                                               <Tile key={x.id} id={x.id} label={`${nameOf(x)}, ${x.used} of ${x.slots} slots`} st={x.st} fill={x.fill}
                                                     on={x.id === s?.id} hit={hit(x)} act={act}/>
                                           ))}
                                       </span>
                                   ),
                               },
                               {title: 'Full', key: 'f', width: 80, align: 'right', render: (_, r) => <span className="num">{r.list.filter((x) => x.st === 'full').length} / {r.list.length}</span>},
                           ]}/>
                    <div style={{padding: 12}}><TileKey states={STATES}/></div>
                </Card>
                {s ? (
                    <Card size="small" className="detail pgdetail" title={<><ItemIcon name={s.items[0]?.item}/>{nameOf(s)}</>}
                          extra={<Button size="small" type="primary" icon={<AimOutlined/>} onClick={() => go('map', `store:${s.id}`)}>Show on map</Button>}>
                        <dl className="inlinefacts">
                            <div><dt>Factory</dt><dd>{s.area ? M.areaName(s.area) : 'None'}</dd></div>
                            <div><dt>Slots</dt><dd className="num">{s.used} of {s.slots}</dd></div>
                            <div><dt>State</dt><dd><Flex gap={6} align="center"><Mark sev={MARK[s.st]} size={10}/>{TILE[s.st]}</Flex></dd></div>
                        </dl>
                        {s.items.length ? (
                            <Table size="small" pagination={false} rowKey="item" dataSource={s.items} showHeader={false} columns={[
                                {dataIndex: 'item', render: (v) => <><ItemIcon name={v}/>{v}</>},
                                {dataIndex: 'n', align: 'right', render: (v) => <span className="num">{fmt(v)}</span>},
                            ]}/>
                        ) : null}
                        <div className="pgmap"><MiniMap key={s.id} M={M} focus={[s]} box={cropBox([s.xy], 40)} label="Map around the container"/></div>
                    </Card>
                ) : <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No containers match."/></Card>}
            </Split>
        </div>
    );
}
