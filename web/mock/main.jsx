import {createRoot} from 'react-dom/client';
import {ConfigProvider, Layout, Menu, Flex, Card, Table, Segmented, Button, Tag} from 'antd';
import {AppstoreOutlined, BarChartOutlined, MedicineBoxOutlined, CompassOutlined, CheckSquareOutlined, ThunderboltOutlined, NodeIndexOutlined, ExperimentOutlined, SettingOutlined, AimOutlined, PlusOutlined, WarningOutlined, ToolOutlined, DatabaseOutlined, CloseSquareOutlined, SaveOutlined} from '@ant-design/icons';
import {themeConfig, C} from '../src/theme.js';
import {Figs} from '../src/parts.jsx';
import '../src/styles.css';
import '../src/pages.css';

const NAV = [
    ['dashboard', <AppstoreOutlined/>, 'Dashboard'], ['overview', <BarChartOutlined/>, 'Overview'], ['doctor', <MedicineBoxOutlined/>, 'Doctor'],
    ['map', <CompassOutlined/>, 'Map'], ['work', <CheckSquareOutlined/>, 'Work'], ['power', <ThunderboltOutlined/>, 'Power'],
    ['trains', <NodeIndexOutlined/>, 'Transport'], ['resources', <ExperimentOutlined/>, 'Resources'],
].map(([key, icon, label]) => ({key, icon, label}));

function Shell({page, title, tools, children}) {
    return (
        <ConfigProvider theme={themeConfig}>
            <Layout style={{minHeight: '100vh'}}>
                <Layout.Sider width={200} className="sider">
                    <div className="brand"><span>Satiscope</span></div>
                    <div className="railbody"><Menu mode="inline" selectedKeys={[page]} items={NAV}/></div>
                </Layout.Sider>
                <Layout><Layout.Content className="content">
                    <Flex className="pagehead" align="center" justify="space-between" wrap gap={8}><h1>{title}</h1><Flex gap={12} align="center">{tools}</Flex></Flex>
                    {children}
                </Layout.Content></Layout>
            </Layout>
        </ConfigProvider>
    );
}

const Spark = ({v, w = 90, h = 22, col = C.text3}) => {
    const mx = Math.max(...v), mn = Math.min(...v);
    const pts = v.map((y, i) => `${(i / (v.length - 1)) * w},${h - 2 - ((y - mn) / (mx - mn || 1)) * (h - 4)}`).join(' ');
    return <svg width={w} height={h} aria-hidden="true"><polyline points={pts} fill="none" stroke={col} strokeWidth="1.5"/></svg>;
};

/* ---------- Doctor / Improvements ---------- */
const IMP = [
    {k: 1, t: '+84/min Iron Plate, +120/min Iron Ingot', share: 4.8, cost: '3 Mk.4 belts', mw: '+6 MW', area: 'Main factory, floor 2',
        steps: ['Replace 14 belt pieces with Mk.4 (now Mk.3) for Iron Ingot, starting at Foundry Hall.', 'Set 6 × Constructor (Iron Plate) to 150% clock speed (now 100%), at Main factory floor 2.'],
        or: 'Or, for 3.1%: Build 4 more next to each of 2 × Constructor (Iron Plate), on the same belts.', notes: ['9 machines faster. Needs 6 power shards. Uses 6 MW more.', 'Falls to 3.9% within the hour, once stock runs out.']},
    {k: 2, t: '+36/min Copper Sheet', share: 2.1, cost: '1 Mk.3 pipe, 2 Smelters', mw: '+2 MW', area: 'Copper Works',
        steps: ['Replace 5 belt pieces with Mk.3 (now Mk.2) for Copper Ingot, starting at Copper Works.', 'Connect 2 × Smelter to a grid with power, starting with the Smelter at Copper Works.'],
        or: null, notes: ['4 machines faster. Uses 2 MW more.', 'Not calculated a second time.']},
    {k: 3, t: '+22/min Plastic, +9 MW', share: 1.4, cost: 'Replace 3 Miners', mw: '+9 MW', area: 'Oil Refinery',
        steps: ['Replace 3 × Miner Mk.1 (Crude Oil) with Miner Mk.2 at Oil Refinery.'], or: null, notes: ['2 machines faster, 1 machine slower. Uses 9 MW more.']},
    {k: 4, t: 'Overflow of Screws', share: 0.9, cost: '1 Smart Splitter', mw: '0 MW', area: 'Main factory, floor 1',
        steps: ['Add a Smart Splitter with its overflow to an AWESOME Sink on the Screw belt at Assembly Row.'], or: null, notes: ['3 machines faster.']},
    {k: 5, t: 'Switch Coal Generator 4 back on', share: 0.4, cost: 'None', mw: '+75 MW', area: 'Coal Power',
        steps: ['Switch the Coal Generator back on at Coal Power.'], or: null, notes: ['Not checked for how long it lasts.']},
];
function Improve() {
    const r = IMP[0];
    return (
        <Shell page="doctor" title="Doctor" tools={<Segmented value="imp" options={[{value: 'p', label: 'Problems 7'}, {value: 'imp', label: 'Improvements 5'}]}/>}>
            <div className="pgfill" style={{minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12}}>
                <Figs items={[{k: 'f', label: 'Full speed', value: '212', of: ' of 248 machines'}, {k: 'g', label: 'Best change', value: '+4.8%', of: ' of the factory'},
                    {k: 'o', label: 'All five together', value: '+8.2%'}, {k: 's', label: 'From save', value: '21:04', of: ' today'}]}/>
                <Flex gap={12} align="stretch" style={{flex: 1, minWidth: 0}}>
                    <Card size="small" style={{flex: '0 0 50%', minWidth: 0}} title="Changes, best first">
                        <Table size="small" pagination={false} rowKey="k" dataSource={IMP} rowClassName={(x) => (x.k === 1 ? 'picked' : '')}
                               columns={[{title: '#', dataIndex: 'k', width: 36}, {title: 'Change', dataIndex: 't', ellipsis: true},
                                   {title: 'Gain', dataIndex: 'share', width: 70, align: 'right', render: (v) => <span className="num">+{v}%</span>},
                                   {title: 'Needs', dataIndex: 'cost', width: 150, ellipsis: true}, {title: 'Power', dataIndex: 'mw', width: 70, align: 'right', render: (v) => <span className="num">{v}</span>}]}/>
                        <div className="sub" style={{marginTop: 10}}>Best order: 1 (+4.8%), 2 (+2.1%), 3 (+1.4%), 4 (+0.9%). Each figure counts on top of the ones before it. 5 adds nothing after these.</div>
                    </Card>
                    <Card size="small" className="detail" style={{flex: 1, minWidth: 0}} title={<Flex gap={8} align="center">1. {r.t}<span className="sub">{r.area}</span></Flex>}
                          extra={<Flex gap={8}><Button size="small" icon={<PlusOutlined/>}>Add to Work</Button><Button size="small" type="primary" icon={<AimOutlined/>}>Show on map</Button></Flex>}>
                        <div className="dlead"><div className="dact" style={{borderLeftColor: C.orange}}><div className="dacttext">Do these in order. The first removes the belt limit, the second uses it.</div></div></div>
                        <ol style={{margin: '12px 0 0 18px', padding: 0, display: 'flex', flexDirection: 'column', gap: 8}}>{r.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                        <div style={{margin: '12px 0 0'}} className="sub">{r.or}</div>
                        <dl className="inlinefacts" style={{marginTop: 14}}>
                            <div><dt>Gain now</dt><dd className="num">+4.8% of the factory</dd></div><div><dt>Gain after 1 h</dt><dd className="num">+3.9%</dd></div>
                            <div><dt>Power</dt><dd className="num">+6 MW</dd></div><div><dt>Power shards</dt><dd className="num">6</dd></div>
                            <div><dt>Machines</dt><dd className="num">9 faster, 0 slower</dd></div>
                        </dl>
                        <div className="sub" style={{marginTop: 10}}>{r.notes[1]} Not compared with a real rebuild yet: figures are the simulator's estimate.</div>
                    </Card>
                </Flex>
            </div>
        </Shell>
    );
}

/* ---------- Timeline ---------- */
const EV = [
    {d: 'Today', rows: [
        ['21:48', 'bad', 'Fuse tripped on circuit 3', 'Back on after 2 min. Oil Refinery lost 90 s.', WarningOutlined, true],
        ['21:12', 'bld', '+12 machines in Oil Refinery', '8 Refinery, 4 Packager. 248 machines in total.', ToolOutlined, true],
        ['20:31', 'bad', 'Storage Iron Hub full', 'Full for 14 min.', DatabaseOutlined, true],
        ['20:02', 'sav', 'Session started', 'Played 2 h 41 min, 3 saves.', SaveOutlined, false]]},
    {d: 'Yesterday', rows: [
        ['23:20', 'bad', 'Train Coal 2 derailed', 'Stuck for 6 min near Coal Depot.', CloseSquareOutlined, true],
        ['22:05', 'bld', '+34 machines in Main factory', 'Floor 2 built. 236 machines in total.', ToolOutlined, true],
        ['19:40', 'sav', 'Session started', 'Played 4 h 02 min, 6 saves.', SaveOutlined, false]]},
    {d: '21 Dec', rows: [['21:10', 'bld', '+3 power plants', 'Coal Power: 3 generators, +225 MW.', ToolOutlined, true]]},
];
const prod = [150, 152, 160, 158, 170, 168, 190, 205, 204, 188, 212, 214, 212, 150, 205, 212, 212, 210, 211, 212];
const tot = [160, 160, 166, 166, 180, 180, 200, 214, 214, 214, 236, 236, 236, 236, 236, 248, 248, 248, 248, 248];
function Timeline() {
    const W = 920, H = 150, px = (i) => 12 + (i / 19) * (W - 24), py = (v) => H - 14 - ((v - 140) / 120) * (H - 30);
    const line = (a) => a.map((v, i) => `${px(i)},${py(v)}`).join(' ');
    const marks = [[13, 'red'], [10, 'o'], [15, 'o']];
    return (
        <Shell page="overview" title="Timeline" tools={<Segmented value="7" options={[{value: 's', label: 'Last session'}, {value: '7', label: '7 days'}, {value: 'a', label: 'All'}]}/>}>
            <div className="pgfill" style={{minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12}}>
                <Figs items={[{k: 'm', label: 'Machines', value: '248', sub: '+88 in 7 days'}, {k: 'p', label: 'Power plants', value: '14', sub: '+3'}, {k: 'i', label: 'Problems', value: '4', sub: '2 fixed'}, {k: 'h', label: 'Played', value: '14 h 20 min'}]}/>
                <Card size="small" title="Machines over time" extra={<Flex gap={14} className="sub"><span>— All machines</span><span style={{color: C.text3}}>— Producing</span></Flex>}>
                    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Machines over seven days">
                        {[0, 1, 2, 3].map((i) => <line key={i} x1="12" x2={W - 12} y1={20 + i * 38} y2={20 + i * 38} stroke={C.border}/>)}
                        <polyline points={line(tot)} fill="none" stroke={C.text} strokeWidth="2"/>
                        <polyline points={line(prod)} fill="none" stroke={C.tealLit} strokeWidth="2"/>
                        {marks.map(([i, c]) => c === 'red'
                            ? <path key={i} d={`M${px(i) - 5},${H - 12} l10,0 l-5,-9 z`} fill={C.red}/>
                            : <rect key={i} x={px(i) - 4} y={H - 20} width="8" height="8" fill="none" stroke={C.orange} strokeWidth="2"/>)}
                        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => <text key={d} x={12 + i * 150} y={12} fill={C.text4} fontSize="11">{d}</text>)}
                    </svg>
                </Card>
                <Card size="small" title="Events" extra={<Segmented size="small" value="all" options={[{value: 'all', label: 'All'}, {value: 'p', label: 'Problems'}, {value: 'b', label: 'Building'}]}/>}>
                    {EV.map((g) => (
                        <div key={g.d} style={{marginBottom: 10}}>
                            <div className="ktitle" style={{margin: '4px 0'}}>{g.d}</div>
                            <Table size="small" showHeader={false} pagination={false} rowKey={(x) => x[0] + x[2]} dataSource={g.rows}
                                   columns={[{width: 56, render: (_, x) => <span className="num sub">{x[0]}</span>},
                                       {width: 28, render: (_, x) => { const I = x[4]; return <I style={{color: x[1] === 'bad' ? (x[2].includes('derailed') ? C.red : C.orange) : C.text3}}/>; }},
                                       {render: (_, x) => <><b style={{fontWeight: 500}}>{x[2]}</b> <span className="sub">{x[3]}</span></>},
                                       {width: 110, align: 'right', render: (_, x) => (x[5] ? <Button size="small" icon={<AimOutlined/>}>Show on map</Button> : null)}]}/>
                        </div>))}
                </Card>
            </div>
        </Shell>
    );
}

/* ---------- Transport analytics ---------- */
const ROUTES = [
    {k: 1, r: 'Coal Depot → Coal Power', n: 3, rt: '9:40', d: '+2:05', w: 38, th: 'orange', v: [7.2, 7.4, 8, 8.4, 9, 9.3, 9.7]},
    {k: 2, r: 'Iron Hub → Main factory', n: 4, rt: '6:12', d: '+0:10', w: 14, v: [6, 6.1, 6.2, 6.1, 6.3, 6.2, 6.2]},
    {k: 3, r: 'Copper Works → Main factory', n: 2, rt: '5:30', d: '−0:20', w: 9, v: [5.9, 5.8, 5.7, 5.6, 5.6, 5.5, 5.5]},
    {k: 4, r: 'Oil Refinery → Plastic Plant', n: 3, rt: '4:48', d: '0:00', w: 11, v: [4.8, 4.8, 4.9, 4.8, 4.8, 4.8, 4.8]},
    {k: 5, r: 'Sulfur Camp → Main factory', n: 2, rt: '11:05', d: '+0:15', w: 12, v: [10.8, 10.9, 11, 11, 11, 11.1, 11.1]},
];
const STOPS = [
    {k: 1, s: 'Coal Depot', w: '2:10', d: '+1:20', q: 'Trains wait for a free platform', v: [0.8, 0.9, 1.2, 1.4, 1.8, 2, 2.2], th: true},
    {k: 2, s: 'Main factory', w: '0:48', d: '+0:03', q: '', v: [0.8, 0.8, 0.9, 0.8, 0.8, 0.8, 0.8]},
    {k: 3, s: 'Iron Hub', w: '0:35', d: '−0:05', q: '', v: [0.7, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6]},
    {k: 4, s: 'Plastic Plant', w: '0:22', d: '0:00', q: '', v: [0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4]},
];
const SPLIT = [['Coal 1', 52, 18, 30], ['Coal 2', 50, 20, 30], ['Coal 3', 55, 17, 28], ['Iron 1', 70, 16, 14], ['Iron 2', 71, 15, 14], ['Oil 1', 72, 17, 11]];
const dcol = (d) => (d.startsWith('+') && d !== '+0:03' && d !== '+0:10' && d !== '+0:15' ? C.orange : C.text3);
function Analytics() {
    return (
        <Shell page="trains" title="Transport" tools={<Segmented value="a" options={[{value: 'l', label: 'List'}, {value: 'a', label: 'Analytics'}]}/>}>
            <div className="pgfill" style={{minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12}}>
                <Flex gap={12} align="center"><Segmented size="small" value="7" options={[{value: 's', label: 'Last session'}, {value: '7', label: '7 days'}, {value: '30', label: '30 days'}]}/></Flex>
                <Figs items={[{k: 'r', label: 'Median round trip', value: '6:42'}, {k: 'w', label: 'Time waiting', value: '19%', sub: '+6 points'},
                    {k: 's', label: 'Slowest stop', value: 'Coal Depot', sub: '2:10 wait'}, {k: 't', label: 'Trips recorded', value: '312'}]}/>
                <div className="dlead"><div className="dact" style={{borderLeftColor: C.orange}}><div className="dacttext">Coal Depot is slowing the network. Its 3 trains wait 2 min 10 s for a platform, up from 50 s last week. Add a second loading platform or move one train to another route.</div></div></div>
                <Flex gap={12} align="stretch">
                    <Card size="small" style={{flex: 1.4}} title="Routes">
                        <Table size="small" pagination={false} rowKey="k" dataSource={ROUTES} rowClassName={(x) => (x.k === 1 ? 'picked' : '')}
                               columns={[{title: 'Route', dataIndex: 'r', ellipsis: true}, {title: 'Trains', dataIndex: 'n', width: 64, align: 'right'},
                                   {title: 'Round trip', dataIndex: 'rt', width: 86, align: 'right', render: (v) => <span className="num">{v}</span>},
                                   {title: 'vs last week', dataIndex: 'd', width: 92, align: 'right', render: (v, x) => <span className="num" style={{color: x.th ? C.orange : C.text3}}>{v}</span>},
                                   {title: 'Waiting', dataIndex: 'w', width: 70, align: 'right', render: (v) => <span className="num">{v}%</span>},
                                   {title: '7 days', width: 104, render: (_, x) => <Spark v={x.v} col={x.th ? C.orange : C.text3}/>}]}/>
                    </Card>
                    <Card size="small" style={{flex: 1}} title="Stops, longest wait first">
                        <Table size="small" pagination={false} rowKey="k" dataSource={STOPS} rowClassName={(x) => (x.th ? 'picked' : '')}
                               columns={[{title: 'Stop', dataIndex: 's', ellipsis: true}, {title: 'Average wait', dataIndex: 'w', width: 104, align: 'right', render: (v) => <span className="num">{v}</span>},
                                   {title: 'vs last week', dataIndex: 'd', width: 92, align: 'right', render: (v, x) => <span className="num" style={{color: x.th ? C.orange : C.text3}}>{v}</span>},
                                   {title: '7 days', width: 104, render: (_, x) => <Spark v={x.v} col={x.th ? C.orange : C.text3}/>}]}/>
                    </Card>
                </Flex>
                <Card size="small" title="Where each train's time goes" extra={<Flex gap={14} className="sub"><span>■ Travelling</span><span>▨ Loading</span><span style={{color: C.orange}}>□ Waiting</span></Flex>}>
                    <Flex vertical gap={8}>
                        {SPLIT.map(([n, t, l, w]) => (
                            <Flex key={n} align="center" gap={12}>
                                <span style={{width: 56}}>{n}</span>
                                <Flex style={{flex: 1, height: 14}}>
                                    <div style={{width: `${t}%`, background: C.line}}/>
                                    <div style={{width: `${l}%`, background: `repeating-linear-gradient(45deg, ${C.line} 0 2px, transparent 2px 5px)`}}/>
                                    <div style={{width: `${w}%`, border: `2px solid ${w > 25 ? C.orange : C.line}`, boxSizing: 'border-box'}}/>
                                </Flex>
                                <span className="num sub" style={{width: 40, textAlign: 'right'}}>{w}%</span>
                            </Flex>))}
                    </Flex>
                </Card>
            </div>
        </Shell>
    );
}

const P = {doctor: Improve, timeline: Timeline, transport: Analytics}[location.hash.slice(1)] || Improve;
createRoot(document.getElementById('root')).render(<P/>);
