// Storage: every container with its contents, slots and state (full, unchanged 30+ min, empty, in use), and the
// stock per item. Empty and unchanged come from the server's StorageWatch (live.storage[].use); full is the model's
// shared rule (95% of slots, as the Dashboard counts it). Full storage is often a buffer, so it is grey with its own
// shape, not orange: orange stays for the problems on the Dashboard.
import {useMemo, useState} from 'react';
import {
    Button,
    Card,
    Empty,
    Flex,
    Grid,
    Input,
    Modal,
    Segmented,
    Select,
    Statistic,
    Table,
    Tag,
    Tooltip,
    Typography
} from 'antd';
import {EnvironmentOutlined, EyeOutlined, SearchOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {C} from '../theme.js';
import {useCompanion} from '../companion.jsx';
import {buildModel} from '../model.jsx';
import {Mark, fmt} from '../common.jsx';
import {useStore} from '../store.js';
import {ItemIcon} from '../itemicon.jsx';

const STATE_TXT = {full: 'Full', empty: 'Empty', stale: 'Unchanged 30+ min', ok: 'In use'};
const STATE_MARK = {full: 'blocked', empty: 'grey', stale: 'stale', ok: 'producing'};
const parse = (c) => {
    const m = String(c).match(/^(.*) (\d+)$/);
    return m ? {item: m[1], n: +m[2]} : {item: String(c), n: 0};
};

export default function Storage({go}) {
    const narrow = !Grid.useBreakpoint().md;
    const {live, status} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const [filter, setFilter] = useStore('sc-st-filter', 'all');
    const [view, setView] = useStore('sc-storage-view', 'containers');
    const [area, setArea] = useStore('sc-st-area', undefined);
    const [q, setQ] = useState('');
    const [openId, setOpenId] = useState(null);
    const stores = useMemo(() => M.storage.map((st) => {
        const state = st.full ? 'full' : st.use === 'empty' || st.used === 0 ? 'empty' : st.use === 'stale' ? 'stale' : 'ok';
        const contents = st.contents.map(parse).sort((a, b) => b.n - a.n);
        return {
            key: st.id, ...st,
            contents,
            main: contents[0]?.item,
            state,
            fill: st.slots ? Math.round((st.used / st.slots) * 100) : 0,
            areaKey: st.area || 'none'
        };
    }), [M]);
    if (!stores.length) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                         description="No storage containers found."/></Card>;

    const count = (s) => stores.filter((x) => x.state === s).length;
    const full = count('full');
    const ql = q.toLowerCase();
    const rows = stores.filter((x) => (filter === 'all' || x.state === filter) && (!area || x.areaKey === area) && (!q || x.contents.some((c) => c.item.toLowerCase().includes(ql))));
    const stock = Object.values(stores.reduce((acc, x) => {
        for (const c of x.contents) {
            const r = acc[c.item] || (acc[c.item] = {key: c.item, item: c.item, n: 0, boxes: 0, full: 0});
            r.n += c.n;
            r.boxes++;
            if (x.state === 'full') r.full++;
        }
        return acc;
    }, {})).sort((a, b) => b.n - a.n);

    const storeCtx = (r) => [
        {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
        {key: 'map', icon: <EnvironmentOutlined/>, label: 'Show on map'},
    ];
    const storePick = (r, key) => {
        if (key === 'open') setOpenId(r.id); else if (key === 'map') go('map', 'store:' + r.id);
    };
    const opened = stores.find((x) => x.id === openId);

    const listCard = (
        <Card size="small" title="Containers" extra={<span className="sub">{rows.length} of {stores.length}</span>}>
            <Flex gap={8} wrap style={{marginBottom: 12}}>
                <Select allowClear placeholder="All areas" aria-label="Area" value={area} onChange={setArea}
                        style={{width: narrow ? '100%' : 200}}
                        options={[...new Set(stores.map((x) => x.areaKey))].map((id) => ({
                            value: id,
                            label: M.areaName(id)
                        }))}/>
            </Flex>
            <Table size="small" dataSource={rows} pagination={false} scroll={{y: 560}}
                   onRow={(r) => ({
                       tabIndex: 0,
                       onContextMenu: withContext(storeCtx(r), (key) => storePick(r, key)),
                       onClick: () => setOpenId(r.id),
                       onKeyDown: (e) => {
                           if (e.target.closest('button')) return;
                           if (e.key === 'Enter' || e.key === ' ') {
                               e.preventDefault();
                               setOpenId(r.id);
                           }
                       },
                       style: {cursor: 'pointer'}
                   })}
                   locale={{
                       emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No containers match."/>
                   }}
                   columns={[
                       {
                           title: 'Item',
                           key: 'c',
                           render: (_, r) => <Flex align="center" gap={8}>{r.state === 'full' || r.state === 'stale' || r.state === 'empty' ?
                               <Mark sev={STATE_MARK[r.state]} size={10}
                                     title={STATE_TXT[r.state]}/> : null}<span><ItemIcon name={r.main}/>{r.main || 'Empty container'}</span></Flex>
                       },
                       {
                           title: 'Area',
                           key: 'a',
                           responsive: ['md'],
                           render: (_, r) => <Typography.Text type="secondary">{M.areaName(r.area)}</Typography.Text>
                       },
                       {
                           title: 'Slots',
                           key: 'fill',
                           width: 110,
                           align: 'right',
                           sorter: (a, b) => a.fill - b.fill,
                           render: (_, r) => <span className="num"
                                                   style={{whiteSpace: 'nowrap'}}>{r.used} / {r.slots}</span>
                       },
                       {
                           title: '',
                           key: 'go',
                           width: 44,
                           render: (_, r) => <Tooltip title="Show on map"><Button type="text" size="small"
                                                                                  icon={<EnvironmentOutlined/>}
                                                                                  aria-label="Show on map"
                                                                                  onClick={(e) => {
                                                                                      e.stopPropagation();
                                                                                      go('map', 'store:' + r.id);
                                                                                  }}/></Tooltip>
                       },
                   ]}/>
        </Card>
    );

    const stockRows = q ? stock.filter((r) => r.item.toLowerCase().includes(ql)) : stock;

    const stockCard = (
        <Card size="small" title="Stock by item">
            <Table size="small" pagination={false} dataSource={stockRows} scroll={{y: 560}}
                   locale={{
                       emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={q ? 'No items match.' : 'All containers are empty.'}/>
                   }}
                   columns={[
                       {title: 'Item', dataIndex: 'item', render: (v) => <><ItemIcon name={v}/>{v}</>},
                       {
                           title: 'In storage',
                           dataIndex: 'n',
                           align: 'right',
                           sorter: (a, b) => a.n - b.n,
                           render: (v) => <span className="num">{fmt(v)}</span>
                       },
                       {
                           title: 'Containers',
                           key: 'b',
                           align: 'right',
                           render: (_, r) => <span className="num" style={{whiteSpace: 'nowrap'}}>{r.boxes}{r.full ?
                               <span className="sub"> · {r.full} full</span> : null}</span>
                       },
                   ]}/>
        </Card>
    );

    const pick = (f) => {
        setFilter(f);
        setView('containers');
    };
    const stat = (f, title, value, on) => (
        <Card.Grid key={f} hoverable className={on ? 'gridon' : ''} role="button" tabIndex={0} aria-pressed={on}
                   style={{flex: '1 1 150px', width: 'auto', padding: '10px 16px', cursor: 'pointer'}}
                   onClick={() => pick(f)}
                   onKeyDown={(e) => {
                       if (e.key === 'Enter' || e.key === ' ') {
                           e.preventDefault();
                           pick(f);
                       }
                   }}>
            <Statistic title={title} value={value}/>
        </Card.Grid>
    );

    return (
        <div className="stack">
            <Card size="small" className="topgrid" styles={{body: {padding: 0, display: 'flex', flexWrap: 'wrap'}}}>
                {stat('all', 'Containers', stores.length, view === 'containers' && filter === 'all')}
                {stat('full', <Flex align="center" gap={6}><Mark sev="blocked"
                                                                 size={10}/>Full</Flex>, full, view === 'containers' && filter === 'full')}
                {stat('stale', <Flex align="center" gap={6}><Mark sev="stale" size={10}/>Unchanged 30+
                    min</Flex>, count('stale'), view === 'containers' && filter === 'stale')}
                {stat('empty', <Flex align="center" gap={6}><Mark sev="grey"
                                                                  size={10}/>Empty</Flex>, count('empty'), view === 'containers' && filter === 'empty')}
            </Card>
            <Flex gap={8} wrap align="center">
                <Segmented size="small" aria-label="Storage view" value={view} onChange={setView}
                           options={[{value: 'containers', label: 'Containers'}, {value: 'item', label: 'By item'}]}/>
                <Input allowClear aria-label="Find an item" prefix={<SearchOutlined style={{color: C.text3}}/>}
                       placeholder="Find an item" value={q} onChange={(e) => setQ(e.target.value)}
                       style={{width: narrow ? '100%' : 220}}/>
            </Flex>
            {view === 'item' ? stockCard : listCard}
            <Modal open={!!opened} onCancel={() => setOpenId(null)} footer={null} centered destroyOnHidden
                   title={opened ? (opened.main ? `${opened.main} store` : 'Empty container') : ''}>
                {opened ? (
                    <Flex vertical gap={12}>
                        <Flex align="center" gap={8}><Mark sev={STATE_MARK[opened.state]} size={10}
                                                           title={STATE_TXT[opened.state]}/>{STATE_TXT[opened.state]}
                        </Flex>
                        <div className="sub">{opened.name || 'Storage'} · {M.areaName(opened.area)}</div>
                        <div>Slots <span className="num">{opened.used} / {opened.slots}</span></div>
                        {opened.contents.length
                            ? <Flex gap={4} wrap>{opened.contents.map((c) => <Tag key={c.item} bordered={false}><ItemIcon name={c.item}/>{c.item}
                                <span className="num">{fmt(c.n)}</span></Tag>)}</Flex>
                            : <Typography.Text type="secondary">Nothing</Typography.Text>}
                        <Flex><Button type="primary" icon={<EnvironmentOutlined/>} onClick={() => {
                            setOpenId(null);
                            go('map', 'store:' + opened.id);
                        }}>Show on map</Button></Flex>
                    </Flex>
                ) : null}
            </Modal>
        </div>
    );
}
