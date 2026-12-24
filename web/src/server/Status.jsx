// Server Status tab: what is coming up, the last 24 hours of availability, the world's facts and the activity log.
import {useState} from 'react';
import {Button, Card, Empty, Table} from 'antd';
import {KV, inTime, isAway, span, when} from './shared.jsx';

const SEGMENT_MIN = 20;
const SHOWN = 8;

const LEGEND = [['ok', 'Running'], ['slow', 'Running slow'], ['off', 'Not reachable']];

const minutesOf = (segments, kind) => segments.filter((seg) => seg === kind).length * SEGMENT_MIN;

const durationOf = (min) => (min ? span(min) : 'None');

function ComingUp({s, openSettings}) {
    const backup = s.backup ?? {};
    let autosave = '—';
    if (!isAway(s)) autosave = s.nextAutosave == null ? (s.state?.players === 0 ? 'When someone joins' : '—') : inTime(s.nextAutosave);
    let backupValue = 'Off';
    if (backup.enabled) backupValue = isAway(s) ? 'Waiting for the server' : inTime(backup.nextAt);
    const rows = [['Autosave', autosave], ['Backup to this PC', backupValue]];
    if (backup.error) rows.push(['Last backup', 'Failed']);
    rows.push(['Restart', s.waiting ? 'When everyone has left' : 'Not planned']);
    return (
        <Card size="small" title="Coming up" extra={<Button size="small" type="text" onClick={openSettings}>Change</Button>}>
            <KV rows={rows}/>
            {backup.error && <div className="sub sv-gap">{backup.error}</div>}
        </Card>
    );
}

function LastDay({s}) {
    const segments = s.segments ?? [];
    const counts = {ok: minutesOf(segments, 'ok'), slow: minutesOf(segments, 'slow'), off: minutesOf(segments, 'off')};
    const sentence = `Running ${span(counts.ok)}, running slow ${span(counts.slow)}, not reachable ${span(counts.off)}`;
    return (
        <Card size="small" title="Last 24 hours">
            <div className="sv-avail" role="img" aria-label={sentence}>
                {segments.map((seg, i) => <i key={i} className={seg ?? 'none'}/>)}
            </div>
            <div className="sv-gap">
                <dl className="sv-kv">
                    {LEGEND.map(([kind, label]) => (
                        <div key={kind}>
                            <dt><span className="sv-avail sv-key"><i className={kind}/></span>{label}</dt>
                            <dd className="num">{durationOf(counts[kind])}</dd>
                        </div>
                    ))}
                </dl>
            </div>
        </Card>
    );
}

function Uptime({s}) {
    const u = s.uptime;
    if (!u) return null;
    const row = (label, pick) => ({key: label, label, day: pick(u.day), week: pick(u.week)});
    const percent = (x) => (x.percent == null ? '—' : `${x.percent} %`);
    return (
        <Card size="small" title="Uptime" styles={{body: {padding: 0}}}>
            <Table size="small" pagination={false} rowKey="key" dataSource={[
                row('Answering', percent),
                row('Outages', (x) => x.outages),
                row('Longest outage', (x) => durationOf(x.longestMin)),
            ]} columns={[
                {title: <span className="vh">Figure</span>, dataIndex: 'label'},
                {title: '24 hours', dataIndex: 'day', align: 'right', className: 'num'},
                {title: '7 days', dataIndex: 'week', align: 'right', className: 'num'},
            ]}/>
        </Card>
    );
}

function Players({s}) {
    const p = s.players;
    if (!p) return null;
    const row = (label, pick) => ({key: label, label, day: pick(p.day), week: pick(p.week)});
    return (
        <Card size="small" title="Players" styles={{body: {padding: 0}}}
              extra={<span className="sub">{p.now == null || isAway(s) ? '—' : `${p.now} of ${p.limit} now`}</span>}>
            <Table size="small" pagination={false} rowKey="key" dataSource={[
                row('Most at once', (x) => x.peak ?? '—'),
                row('Time with someone on', (x) => durationOf(x.busyMin)),
            ]} columns={[
                {title: <span className="vh">Figure</span>, dataIndex: 'label'},
                {title: '24 hours', dataIndex: 'day', align: 'right', className: 'num'},
                {title: '7 days', dataIndex: 'week', align: 'right', className: 'num'},
            ]}/>
        </Card>
    );
}

function Mods({s}) {
    const mods = s.mods;
    let body;
    if (mods?.length) {
        body = <Table size="small" pagination={false} rowKey={(m) => m.reference || m.name} dataSource={mods} scroll={{y: 240}} columns={[
            {title: 'Mod', dataIndex: 'name'},
            {title: 'Version', dataIndex: 'version', width: 100, align: 'right', className: 'num'},
        ]}/>;
    } else {
        const why = s.modded === false ? 'No mods in the newest save' : 'Open the Factory tab to read the newest save';
        body = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={why}/>;
    }
    return <Card size="small" title="Mods" extra={mods?.length ? <span className="sub num">{mods.length}</span> : null} styles={{body: {padding: 0}}}>{body}</Card>;
}

function About({s}) {
    const loaded = isAway(s) || !s.state?.durationS ? '—' : span(s.state.durationS / 60);
    return (
        <Card size="small" title="About">
            <KV rows={[
                ['Tech tier', s.state?.tier ?? '—'],
                ['Project phase', s.state?.phase ?? '—'],
                ['Game build', s.build ?? '—'],
                ['Loads on start', s.state?.autoLoad || '—'],
                ['World loaded for', loaded],
            ]}/>
        </Card>
    );
}

function Activity({s}) {
    const [showAll, setShowAll] = useState(false);
    const rows = s.activity ?? [];
    const more = rows.length > SHOWN;
    return (
        <Card
            size="small"
            title="Activity"
            styles={{body: {padding: 0}}}
            extra={more ? <Button size="small" type="text" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : 'Show all'}</Button> : null}
        >
            {rows.length ? (
                <Table
                    size="small"
                    pagination={false}
                    showHeader={false}
                    rowKey={(r) => `${r[0]}|${r[1]}`}
                    dataSource={showAll ? rows : rows.slice(0, SHOWN)}
                    columns={[
                        {key: 't', width: 130, className: 'num', render: (_, r) => when(r[0])},
                        {key: 'x', render: (_, r) => r[1]},
                    ]}
                />
            ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing yet"/>}
        </Card>
    );
}

export default function StatusTab({s, openSettings}) {
    return (
        <>
            <div className="sv-cols sv-three">
                <ComingUp s={s} openSettings={openSettings}/>
                <LastDay s={s}/>
                <About s={s}/>
            </div>
            <div className="sv-cols sv-three">
                <Uptime s={s}/>
                <Players s={s}/>
                <Mods s={s}/>
            </div>
            <Activity s={s}/>
        </>
    );
}
