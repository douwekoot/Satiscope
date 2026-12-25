// Timeline: what changed in the factory over the recorded play time, from the history (GET /api/history/events). Opened
// from Overview. Host only.
import {useState} from 'react';
import {Button, Card, Empty, Flex, Segmented, Skeleton, Table} from 'antd';
import {AimOutlined, DatabaseOutlined, MinusOutlined, PlayCircleOutlined, ToolOutlined} from '@ant-design/icons';
import {namedTrains} from '../../../src/trainnames.js';
import {Legend, TimeChart} from '../chart.jsx';
import {useCompanion} from '../companion.jsx';
import {Mark} from '../common.jsx';
import {S} from '../history.jsx';
import {useLog} from '../logdata.js';
import {Figs} from '../parts.jsx';
import {useStore} from '../store.js';
import {C} from '../theme.js';

const KINDS = {
    built: [ToolOutlined, C.text3, 'building'], removed: [MinusOutlined, C.text3, 'building'], session: [PlayCircleOutlined, C.text3, 'building'],
    fuse: ['red', null, 'problems'], derailed: ['derailed', null, 'problems'], full: [DatabaseOutlined, C.orange, 'problems'],
};
const SHOW = {derailed: 'train-', full: 'store:'};
const RANGES = [{value: 'session', label: 'Last session'}, {value: '7', label: '7 days'}, {value: 'all', label: 'All'}];
const PAGE = 200; // events shown before Show older
const mins = (ms) => {
    const m = Math.max(1, Math.round(ms / 60000));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

// `names`: train id to what the list calls it now, since older events were recorded as "Train".
function textOf(e, names) {
    const lasted = e.end == null ? 'Still going on.' : `For ${mins(e.end - e.t)}.`;
    switch (e.kind) {
        case 'built':
            return [`+${e.delta} machines in ${e.name}`, ''];
        case 'removed':
            return [`${-e.delta} machines removed`, ''];
        case 'fuse':
            return [`Fuse tripped on ${e.name.toLowerCase()}`, lasted];
        case 'derailed': {
            const name = names.get(e.ids?.[0]) ?? e.name;
            return [`${/^train\b/i.test(name) ? '' : 'Train '}${name} derailed`, lasted];
        }
        case 'full':
            return [`${e.name} full`, lasted];
        default:
            return [e.name, e.text ?? ''];
    }
}

const load = async (from, to, read, known) => {
    const step = Math.max(60, Math.ceil((to - from) / 1000 / 600));
    const [log, hist, sessions] = await Promise.all([
        read(`/api/history/events?from=${from}&to=${to}`),
        read(`/api/history?from=${from}&to=${to}&step=${step}&metrics=machinesTotal,machinesProducing,generatorsTotal`),
        known ?? read(`/api/history/sessions?limit=1000&from=${from}`).then((r) => r.sessions),
    ]);
    const played = sessions.filter((s) => s.endT >= from);
    const events = [...log.events, ...played.map((s) => ({t: s.startT, kind: 'session', name: 'Session started', text: `Played ${mins(s.activeMs)}.`, ids: []}))]
        .sort((a, b) => b.t - a.t);
    return {from, to, hist, events, played: played.reduce((a, s) => a + Math.min(s.activeMs, s.endT - from), 0)};
};

const dayOf = (t) => {
    const d = new Date(t).toDateString();
    if (d === new Date().toDateString()) return 'Today';
    if (d === new Date(Date.now() - 86400000).toDateString()) return 'Yesterday';
    return new Date(t).toLocaleDateString([], {day: 'numeric', month: 'short'});
};

export default function Timeline({go}) {
    const {live} = useCompanion();
    const names = new Map(namedTrains((live?.trains || []).map((t) => ({ID: t.id, id: t.id, Name: t.name}))).map((t) => [t.id, t.Name]));
    const [stored, setRange] = useStore('sc-timeline-range', '7');
    const range = RANGES.some((r) => r.value === stored) ? stored : 'all'; // '30' from before
    const [shown, setShown] = useState(PAGE);
    const [only, setOnly] = useStore('sc-timeline-only', 'all');
    const {data: d, error} = useLog(range, load);
    const tools = (
        <Flex wrap gap={8}>
            <Segmented aria-label="Period" value={range} onChange={setRange} options={RANGES}/>
        </Flex>
    );
    if (error || !d) {
        return <>{tools}<Card size="small">{error ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={error}/> : <Skeleton active/>}</Card></>;
    }
    const total = d.hist.series.machinesTotal ?? [];
    const figure = (values) => {
        const known = values.filter((v) => v != null);
        const grown = known.length ? Math.round(known.at(-1) - known[0]) : 0;
        return {value: known.length ? Math.round(known.at(-1)) : '–', sub: grown ? `${grown > 0 ? '+' : '−'}${Math.abs(grown)}` : null};
    };
    const problems = d.events.filter((e) => KINDS[e.kind]?.[2] === 'problems');
    const rows = d.events.filter((e) => only === 'all' || KINDS[e.kind]?.[2] === only);
    const days = new Map();
    for (const e of rows.slice(0, shown)) (days.get(dayOf(e.t)) ?? days.set(dayOf(e.t), []).get(dayOf(e.t))).push(e);
    const series = [
        S('all', 'All machines', total, C.text, 'solid', 'circle'),
        S('producing', 'Producing', d.hist.series.machinesProducing ?? [], C.tealLit, 'solid', 'square'),
    ];
    return (
        <Flex vertical gap={12}>
            {tools}
            <div className="tlfigs"><Figs items={[
                {k: 'm', label: 'Machines', ...figure(total)},
                {k: 'g', label: 'Power plants', ...figure(d.hist.series.generatorsTotal ?? [])},
                {k: 'p', label: 'Problems', value: problems.length},
                {k: 'h', label: 'Played', value: mins(d.played)},
            ]}/></div>
            <Card size="small" title="Machines over time" extra={<Legend series={series}/>}>
                <TimeChart id="timeline" t={d.hist.t} series={series} from={d.from} to={d.to} gapMs={d.hist.stepSeconds * 2500} labels={false}
                           digits={0} label="Machines over time" emptyText="Nothing recorded in this period"
                           events={problems.filter((e) => e.kind !== 'full').map((e) => ({t: e.t, label: textOf(e, names)[0]}))}/>
            </Card>
            <Card size="small" title="Events" extra={<Segmented size="small" aria-label="Show" value={only} onChange={setOnly}
                                                                options={[{value: 'all', label: 'All'}, {value: 'problems', label: 'Problems'}, {value: 'building', label: 'Building'}]}/>}>
                {days.size ? [...days].map(([day, list]) => (
                    <div key={day} style={{marginBottom: 10}}>
                        <div className="ktitle">{day}</div>
                        <Table size="small" showHeader={false} pagination={false} rowKey={(e) => `${e.t}-${e.kind}-${e.name}`} dataSource={list}
                               columns={[
                                   {key: 't', width: 80, render: (_, e) => <span className="num sub">{new Date(e.t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}</span>},
                                   {key: 'i', width: 32, render: (_, e) => {
                                       const [Icon, color] = KINDS[e.kind] ?? KINDS.built;
                                       if (typeof Icon === 'string') return <Mark sev={Icon}/>; // the app's own state mark
                                       return <Icon style={{color}} aria-hidden="true"/>;
                                   }},
                                   {key: 'x', render: (_, e) => <>{textOf(e, names)[0]} <span className="sub">{textOf(e, names)[1]}</span></>},
                                   {key: 'm', width: 140, align: 'right', render: (_, e) => (e.ids?.length
                                       ? <Button size="small" icon={<AimOutlined/>} onClick={() => go('map', SHOW[e.kind] ? `${SHOW[e.kind]}${e.ids[0]}` : `ids:${e.ids.join(',')}`)}>Show on map</Button> : null)},
                               ]}/>
                    </div>
                )) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No events in this period"/>}
                {rows.length > shown ? <Button size="small" onClick={() => setShown(shown + PAGE)}>Show older</Button> : null}
            </Card>
        </Flex>
    );
}
