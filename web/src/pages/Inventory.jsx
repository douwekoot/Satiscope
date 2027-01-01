// Inventory tab inside Resources (approved final mock-up): search bar, player ordered slot grid + equipment, and Dimensional Depot list.
// Reads host-only GET /api/inventory (src/inventory.js). Never rendered for guests.
import {useEffect, useMemo, useRef, useState} from 'react';
import {Card, Empty, Input, Select} from 'antd';
import {CheckOutlined, SearchOutlined, UploadOutlined} from '@ant-design/icons';
import {fmt} from '../common.jsx';
import {useCompanion} from '../companion.jsx';
import {useOnChange} from '../moves.js';
import ItemModal, {itemMenu, itemRow} from '../itemmodal.jsx';
import './inventory.css';

const EQ = [['hands', 'Hands'], ['body', 'Body'], ['back', 'Back'], ['head', 'Head'], ['legs', 'Legs']];

const agoText = (ms) => {
    if (!ms) return null;
    const min = Math.max(1, Math.round((Date.now() - ms) / 60000));
    if (min < 60) return `${min} min ago`;
    const h = Math.round(min / 60);
    return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

const initials = (name) => {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    return (parts.length >= 2 ? parts[0][0] + parts[1][0] : (parts[0] || '?').slice(0, 2)).toUpperCase();
};

function TilePic({name, size = 28}) {
    const [bad, setBad] = useState(false);
    useEffect(() => setBad(false), [name]);
    if (!name || bad) return <span className="inv-slot-fb" aria-hidden="true">{initials(name)}</span>;
    return <img src={`/api/icon/${encodeURIComponent(name)}`} alt="" width={size} height={size}
                loading="lazy" onError={() => setBad(true)}/>;
}

const hit = (q, item) => !q || String(item || '').toLowerCase().includes(q.trim().toLowerCase());

const DEPOT_ORDER = {
    'Uploading first': (a, b) => ((b.uploadRate ?? 0) > 0) - ((a.uploadRate ?? 0) > 0)
        || (a.limit != null && a.amount >= a.limit ? 1 : 0) - (b.limit != null && b.amount >= b.limit ? 1 : 0)
        || a.name.localeCompare(b.name),
    'Least full': (a, b) => {
        const fa = a.limit ? a.amount / a.limit : 1;
        const fb = b.limit ? b.amount / b.limit : 1;
        return fa - fb || a.name.localeCompare(b.name);
    },
    Name: (a, b) => a.name.localeCompare(b.name),
};

const pickPlayer = (players) => {
    if (!players.length) return null;
    return players.find((p) => p.online === true)
        ?? players.reduce((best, p) => ((p.slotsUsed ?? 0) > (best.slotsUsed ?? 0) ? p : best), players[0]);
};

export default function Inventory({go}) {
    const [item, open] = useState(null);
    const [data, setData] = useState(null);
    const [err, setErr] = useState(null);
    const [q, setQ] = useState('');
    const [playerId, setPlayerId] = useState(null);
    const [sort, setSort] = useState('Uploading first');

    const {staticAt, status} = useCompanion();
    const source = status?.source;
    const reload = useRef(null);
    useEffect(() => {
        let on = true;
        const load = () => fetch('/api/inventory')
            .then(async (r) => {
                if (!r.ok) {
                    const d = await r.json().catch(() => ({}));
                    throw new Error(d.error || `HTTP ${r.status}`);
                }
                return r.json();
            })
            .then((d) => {
                if (!on) return;
                setData(d);
                setErr(null);
                setPlayerId((prev) => {
                    const list = d.players ?? [];
                    if (list.some((p) => p.id === prev)) return prev;
                    return pickPlayer(list)?.id ?? null;
                });
            })
            .catch((e) => { if (on) setErr(e.message); });
        load();
        reload.current = load;
        const id = setInterval(load, 5000);
        return () => { on = false; clearInterval(id); };
    }, []);
    const synced = useRef(false);
    useEffect(() => {
        if (!synced.current) {
            synced.current = true;
            return;
        }
        reload.current?.();
    }, [staticAt, source]);
    useOnChange(['getPlayer', 'getCentralStorage'], () => reload.current?.());

    const totals = useMemo(() => {
        if (!data) return [];
        const by = new Map();
        const ensure = (name) => by.get(name) ?? by.set(name, {item: name, depot: 0, who: {}, total: 0}).get(name);
        for (const it of data.depot?.items ?? []) {
            const e = ensure(it.name);
            e.depot += it.amount;
            e.total += it.amount;
        }
        for (const p of data.players ?? []) {
            for (const s of p.slots ?? []) {
                if (!s.name || !s.amount) continue;
                const e = ensure(s.name);
                e.who[p.id] = (e.who[p.id] ?? 0) + s.amount;
                e.total += s.amount;
            }
        }
        return [...by.values()].sort((a, b) => a.item.localeCompare(b.item));
    }, [data]);

    if (err && !data) {
        return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Could not load inventory: ${err}.`}/></Card>;
    }
    if (!data) return <Card size="small" loading/>;

    const players = data.players ?? [];
    const player = players.find((p) => p.id === playerId) ?? pickPlayer(players);
    const isSave = data.source === 'save';
    const match = q.trim()
        ? (totals.find((t) => t.item.toLowerCase() === q.trim().toLowerCase()) ?? totals.find((t) => hit(q, t.item)))
        : null;

    const depot = data.depot;
    const limited = !!depot?.items?.some((d) => d.limit != null);
    const sortOpts = Object.keys(DEPOT_ORDER).filter((k) => (!isSave || k !== 'Uploading first') && (limited || k !== 'Least full'));
    const sortKey = sortOpts.includes(sort) ? sort : sortOpts[0];
    const depotList = [...(depot?.items ?? [])].sort(DEPOT_ORDER[sortKey]);

    return (
        <div className="inv-root">
            <div className="inv-sbar">
                <Input size="large" allowClear prefix={<SearchOutlined/>} placeholder="Find an item"
                       aria-label="Find an item" value={q} onChange={(e) => setQ(e.target.value)}/>
                {match ? (
                    <div className="inv-who" role="status">
                        <span className="inv-lt"><TilePic name={match.item} size={26}/></span>
                        <strong>{fmt(match.total)}</strong>
                        <span className={`inv-who-item${match.depot ? '' : ' none'}`}>
                            <i>Depot</i><b>{match.depot ? fmt(match.depot) : '–'}</b>
                        </span>
                        {players.map((p) => {
                            const n = match.who[p.id] ?? 0;
                            return (
                                <span key={p.id} className={`inv-who-item${n ? '' : ' none'}`}>
                                    <i>{p.name}</i><b>{n ? fmt(n) : '–'}</b>
                                </span>
                            );
                        })}
                    </div>
                ) : q.trim() ? (
                    <div className="inv-who" role="status"><span>No player or Depot has this.</span></div>
                ) : null}
            </div>

            <div className="inv-grid-wrap">
                <Card size="small" className="inv-card-flush inv-card-flex">
                    {players.length ? (
                        <>
                            <div className="inv-utabs" role="tablist" aria-label="Players">
                                {players.map((p) => {
                                    const offline = p.online === false;
                                    const seen = offline ? agoText(p.lastSeenMs) : null;
                                    const on = p.id === player?.id;
                                    return (
                                        <button key={p.id} type="button" role="tab"
                                                aria-selected={on}
                                                className={`${on ? 'on' : ''}${offline ? ' off' : ''}`}
                                                onClick={() => setPlayerId(p.id)}>
                                            {p.name}{seen ? <small>{seen}</small> : null}
                                        </button>
                                    );
                                })}
                            </div>
                            {player ? (
                                <>
                                    <div className="inv-pgame">
                                        <div className="inv-equip">
                                            {EQ.map(([key, label]) => {
                                                const item = player.equipment?.[key];
                                                return (
                                                    <div key={key} className={`inv-slot eq${item ? '' : ' empty'}`}
                                                         title={item ? `${label}: ${item.name}` : label}
                                                         aria-label={item ? `${label}: ${item.name}` : `${label}: empty`}>
                                                        {item ? <TilePic name={item.name} size={40}/> : null}
                                                        <i>{label}</i>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        <div className={`inv-slots${player.slotsTotal > 45 ? ' cols12' : ''}`}>
                                            {(player.slots ?? []).map((s) => {
                                                if (!s.name || !s.amount) {
                                                    return <div key={s.index} className="inv-slot empty" aria-label="Empty slot"/>;
                                                }
                                                const lit = hit(q, s.name);
                                                return (
                                                    <button key={s.index} type="button"
                                                            className={`inv-slot${q.trim() ? (lit ? ' lit' : ' dim') : ''}`}
                                                            title={`${s.name}: ${fmt(s.amount)}`}
                                                            aria-label={`${fmt(s.amount)} ${s.name}`}
                                                            onContextMenu={itemMenu(s.name, {open, go})}
                                                            onClick={() => setQ((prev) => (prev === s.name ? '' : s.name))}>
                                                        <TilePic name={s.name} size={40}/>
                                                        <b>{fmt(s.amount)}</b>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <div className="inv-pfoot">{fmt(player.slotsFree)} free slots</div>
                                </>
                            ) : null}
                        </>
                    ) : (
                        <div style={{padding: 20}}>
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No player inventory data yet."/>
                        </div>
                    )}
                </Card>

                <Card size="small" title="Dimensional Depot" className="inv-card-flush inv-card-flex"
                      extra={depot?.items?.length ? (
                          <Select size="small" variant="borderless" aria-label="Sort Dimensional Depot"
                                  value={sortKey} onChange={setSort} popupMatchSelectWidth={false}
                                  options={sortOpts.map((o) => ({value: o, label: o}))}/>
                      ) : null}>
                    {depot?.researched === false ? (
                        <div style={{padding: 20}}>
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="The Dimensional Depot isn't researched yet."/>
                        </div>
                    ) : !depotList.length ? (
                        <div style={{padding: 20}}>
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing is stored in the Dimensional Depot."/>
                        </div>
                    ) : (
                        <div className="inv-drows">
                            {depotList.map((d) => {
                                const full = d.limit != null && d.amount >= d.limit;
                                const uploading = (d.uploadRate ?? 0) > 0 && !full;
                                const pct = d.limit ? Math.min(100, (d.amount / d.limit) * 100) : 0;
                                const titleText = `${d.name}: ${fmt(d.amount)}${d.limit != null ? ` of ${fmt(d.limit)}` : ''}${uploading ? `, ${fmt(d.uploadRate)} per minute` : ''}`;
                                return (
                                    <div key={d.className || d.name} title={titleText} {...itemRow(d.name, {open, go})}
                                         className={`inv-drow${q.trim() ? (hit(q, d.name) ? ' lit' : ' dim') : ''}`}>
                                        <span className="inv-lt"><TilePic name={d.name} size={26}/></span>
                                        <div style={{minWidth: 0}}>
                                            <div className="inv-prt">
                                                <b>{d.name}</b>
                                                <span className="num">
                                                    {full ? <CheckOutlined aria-label="Full"/>
                                                        : uploading ? <span className="inv-up"><UploadOutlined/> {fmt(d.uploadRate)} /min</span>
                                                            : null}
                                                    <span>{fmt(d.amount)}{d.limit != null ? ` / ${fmt(d.limit)}` : ''}</span>
                                                </span>
                                            </div>
                                            {d.limit != null ? (
                                                <div className={`inv-bar${full ? ' full' : uploading ? ' up' : ''}`}>
                                                    <i style={{width: `${pct}%`}}/>
                                                </div>
                                            ) : null}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Card>
            </div>
            <ItemModal item={item} go={go} onClose={() => open(null)}/>
        </div>
    );
}
