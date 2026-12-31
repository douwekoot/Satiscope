// The recap over a longer stretch (GET /api/history/recap): since you last had the app open, against the session before
// that, or the last 7 days against the 7 before. Numbers only; a difference is never turned into advice.
import {useEffect, useRef, useState} from 'react';
import {Empty, Flex, Progress, Skeleton, Table} from 'antd';
import {Figs} from './parts.jsx';
import {fmt} from './common.jsx';
import {ItemIcon} from './itemicon.jsx';
import {seenBefore} from './recapseen.js';

const DAY = 86400e3;
const AWAY_MIN = 10 * 60e3; // shorter than this is a reload, not time away
const ITEMS_SHOWN = 6;

const day = (t) => new Date(t).toLocaleDateString([], {weekday: 'short', day: 'numeric', month: 'short'});
const when = (t) => `${day(t)} ${new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}`;
const dur = (ms) => {
    const min = Math.round(ms / 60000);
    return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
};
const signed = (n) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(Math.abs(n))}` : '0');
const count = (s, kind) => (s?.events || []).filter((e) => e.kind === kind).length;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/* The end value of a metric in both stretches and the difference. */
function change(data, key) {
    const now = data.current?.metrics?.[key]?.end;
    const then = data.previous?.metrics?.[key]?.end;
    if (now == null) return null;
    return {now: Math.round(now), then: then == null ? null : Math.round(then), d: then == null ? null : Math.round(now) - Math.round(then)};
}

function fig(k, label, c, unit) {
    if (!c) return {k, label, value: '—'};
    return {
        k, label,
        value: c.d == null ? `${fmt(c.now)}${unit}` : `${signed(c.d)}${unit}`,
        sub: c.d ? `${fmt(c.then)} → ${fmt(c.now)}${unit}` : c.d === 0 ? `${fmt(c.now)}${unit}` : null,
    };
}

export default function Period({kind, sessions}) {
    const [res, setRes] = useState(null);
    const lastKind = useRef(kind);

    useEffect(() => {
        let on = true;
        if (lastKind.current !== kind) {
            lastKind.current = kind;
            setRes(null);
        }
        const to = Date.now();
        let from = to - 7 * DAY;
        let compare = 'window';
        if (kind === 'away') {
            const seen = seenBefore();
            // First visit, or back within minutes: count from the end of the session before the latest one.
            from = seen && to - seen > AWAY_MIN ? seen : sessions[1]?.endT;
            compare = 'session';
        }
        if (!from) {
            setRes({none: true});
            return undefined;
        }
        fetch(`/api/history/recap?from=${from}&to=${to}&compare=${compare}`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
            .then((x) => on && setRes(x || {error: true}));
        return () => {
            on = false;
        };
    }, [kind, sessions]);

    const empty = (text) => <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text}/>;
    if (!res) return <Skeleton active paragraph={{rows: 6}}/>;
    if (res.error) return empty('Could not load the history.');
    if (res.none || !res.current) return empty(kind === 'away' ? 'Nothing was recorded while you were away.' : 'Nothing recorded in the last 7 days.');

    const cur = res.current;
    const prev = res.previous;
    const fuse = count(cur, 'fuseTripped');
    const derail = count(cur, 'trainsDerailed');
    const stuck = count(cur, 'trainsStuck');
    const items = res.items
        .filter((i) => i.made != null && i.prevMade != null && Math.abs(i.made - i.prevMade) >= 1)
        .sort((a, b) => Math.abs(b.made - b.prevMade) - Math.abs(a.made - a.prevMade))
        .slice(0, ITEMS_SHOWN);
    const noItems = !res.items.some((i) => i.made != null) || !res.items.some((i) => i.prevMade != null);
    const most = Math.max(1, ...res.days.map((d) => d.activeMs));
    const num = (v) => <span className="num">{v}</span>;

    return (
        <Flex vertical gap={16}>
            <div className="sub">
                {kind === 'away'
                    ? `Since ${when(res.from)}${prev ? `, compared with the session of ${day(prev.startT)}` : ''}`
                    : `Last 7 days${prev ? ', compared with the 7 days before' : ''}`}
            </div>
            <Figs items={[
                {
                    k: 'a', label: 'Played', value: dur(cur.activeMs),
                    sub: kind === 'week' && prev ? `${dur(prev.activeMs)} before` : plural(res.sessions, 'session'),
                },
                fig('m', 'Machines', change(res, 'machinesTotal'), ''),
                fig('p', 'Power capacity', change(res, 'powerCapacityMW'), ' MW'),
                {
                    k: 'i', label: 'Incidents', value: fuse + derail + stuck,
                    sub: [fuse && plural(fuse, 'fuse trip'), derail && plural(derail, 'derail'), stuck && `${stuck} stopped`].filter(Boolean).join(' · ') || null,
                },
            ]}/>

            {!prev ? <div className="sub">Nothing was recorded before this, so there is nothing to compare with.</div> : (
                <div>
                    <div className="ktitle" style={{marginBottom: 6}}>Items made per minute, average</div>
                    <Table size="small" pagination={false} rowKey="name" dataSource={items}
                           locale={{emptyText: noItems ? 'No item history for one of these periods.' : 'No item changed by 1/min or more.'}}
                           columns={[
                               {title: 'Item', dataIndex: 'name', render: (v) => <><ItemIcon name={v}/>{v}</>},
                               {title: 'Before', dataIndex: 'prevMade', align: 'right', render: (v) => num(fmt(Math.round(v)))},
                               {title: kind === 'week' ? 'This week' : 'Now', dataIndex: 'made', align: 'right', render: (v) => num(fmt(Math.round(v)))},
                               {title: 'Change', key: 'd', align: 'right', render: (_, r) => num(signed(Math.round(r.made - r.prevMade)))},
                           ]}/>
                </div>
            )}

            {kind === 'week' ? (
                <div>
                    <div className="ktitle" style={{marginBottom: 6}}>Played per day</div>
                    {res.days.map((d) => (
                        <Flex key={d.t} align="center" gap={12}>
                            <span style={{width: 110, flex: 'none'}}>{day(d.t)}</span>
                            <Progress aria-hidden="true" percent={(d.activeMs / most) * 100} showInfo={false} strokeColor="var(--line)" size="small" style={{flex: 1, margin: 0}}/>
                            <span className="num" style={{width: 80, flex: 'none', textAlign: 'right'}}>{dur(d.activeMs)}</span>
                        </Flex>
                    ))}
                </div>
            ) : null}
        </Flex>
    );
}
