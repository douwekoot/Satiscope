// The Overview's first screen: six cards, two per row, each opening its page.
import {Button, Progress} from 'antd';
import {RightOutlined} from '@ant-design/icons';
import {trainWhere, whereOf} from '../model.jsx';
import {Mark, RefMark, fmt} from '../common.jsx';
import {useWorkList} from '../workdata.js';
import {useHistory} from '../history.jsx';
import {useForecast, forecastClause} from '../forecast.jsx';
import {TileKey, Tiles, useRows, useWide} from '../parts.jsx';
import {headOf, trainState} from '../shared.js';
import {C} from '../theme.js';

const GAME = {used: '#e8923a', max: '#5bb5c8', cap: '#c8c8c8'};

function Box({title, note, onOpen, open, children, cls = ''}) {
    const [ref, n] = useRows(30);
    return (
        <section className={`ovcard ${cls}`}>
            <header><h2>{title}</h2><span className="sub num">{note}</span>
                <Button type="text" size="small" onClick={onOpen}>{open}<RightOutlined style={{fontSize: 10}}/></Button></header>
            <div className="ovcard-b" ref={ref}>{typeof children === 'function' ? children(n) : children}</div>
        </section>
    );
}
const Row = ({sev, a, b, v, onClick, mark}) => (
    <button type="button" className="linerow" onClick={onClick}>
        {sev ? <Mark sev={sev}/> : null}<span className="linerow-a">{a}{mark ? <RefMark m={mark} sev={sev}/> : null}</span><span className="linerow-b">{b}</span><span className="num linerow-v">{v}</span>
    </button>
);

function Spark({data, cap}) {
    if (!data) return <div className="spark"/>;
    const s = data.series;
    const n = data.t.length;
    const top = cap * 1.08;
    const path = (v) => v.map((y, i) => (y == null ? '' : `${i && v[i - 1] != null ? 'L' : 'M'}${(i / (n - 1)) * 100},${100 - (y / top) * 100}`)).join('');
    return (
        <svg className="spark" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Power over the last 30 minutes">
            {[25, 50, 75].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} stroke={C.border} vectorEffect="non-scaling-stroke"/>)}
            {[['powerCapacityMW', GAME.cap], ['powerMaxMW', GAME.max], ['powerUsedMW', GAME.used]].map(([k, c]) => s[k] ? <path key={k} d={path(s[k])} fill="none" stroke={c} strokeWidth="2" vectorEffect="non-scaling-stroke"/> : null)}
        </svg>
    );
}

const vState = (v) => (v.state === 'nofuel' ? 'nofuel' : v.state === 'stuck' ? 'stopped' : v.state === 'moving' ? 'moving' : 'docked');
const tState = (t) => trainState(t).replace('saved', 'docked');

/* M: the model; rows: one per factory (rowsOf in Overview.jsx); onAll opens the factory list, onOpen(f) a factory's window. */
export default function OverviewCards({M, rows, saved, go, onAll, onOpen, menuOf}) {
    const wide = useWide();
    const W = useWorkList(M);
    const res = useHistory('30m');
    const f = useForecast();
    const attn = new Set(M.doctor.filter((d) => d.sev !== 'blocked').flatMap((d) => (d.machines || []).map((x) => x.id)));
    // A machine that produces but needs attention keeps the teal of the count beside it and gets an orange corner.
    const tileOf = (u) => ({id: u.id, name: u.name, st: u.s === 'unpowered' ? 'unpowered' : attn.has(u.id) ? (u.s === 'producing' ? 'slow' : 'attn') : u.s});
    const p = M.power;
    const fulls = M.storage.filter((x) => x.full).length;
    const short = M.short;
    const tasks = W.all.filter((t) => !W.done[t.key]).sort((a, b) => !!a.rule - !!b.rule);
    const own = tasks.filter((t) => !t.rule).length;
    const badV = M.vehicles.filter((v) => v.state === 'nofuel' || v.state === 'stuck');
    const badT = M.trains.filter((t) => ['derailed', 'stopped'].includes(tState(t)));
    const nMoving = M.trains.filter((t) => t.speed > 0).length + M.vehicles.filter((v) => v.state === 'moving').length;
    return (
        <div className="ovcards">
            <Box title="Factories" note={`${M.summary.producing} of ${M.summary.machines} machines producing`} open={`All ${rows.length}`} onOpen={onAll}>
                {(n) => <><div className="facgrid">
                    {rows.slice(0, Math.max(3, Math.floor((n * 30 - 24) / 34)) * (wide ? 2 : 1)).map((r) => (
                        <button type="button" key={r.f.id} onClick={() => onOpen(r.f)} onContextMenu={menuOf(r.f)}>
                            <Mark sev={r.st}/><span className="facgrid-n">{r.f.name}</span>
                            <Tiles list={r.units.map(tileOf)} label={`${r.run} of ${r.tot} producing`}/>
                            <span className="num sub">{r.run}/{r.tot}</span>
                        </button>
                    ))}
                </div>
                <TileKey states={['unpowered', 'attn', 'slow', 'blocked', 'idle', 'producing']}/></>}
            </Box>
            <Box title="Problems" note={`${M.ORDER.length}`} open="Dashboard" onOpen={() => go('dashboard')}>
                {(n) => (M.ORDER.length ? M.ORDER.slice(0, n).map((i) => <Row key={i.key} sev={i.sev} mark={i.mark} a={i.title} b={i.item ? '' : whereOf(i)} v={i.value} onClick={() => go('dashboard', i.key)}/>) : <p className="ovnone">No problems</p>)}
            </Box>
            <Box title="Power" note={f?.power ? forecastClause(f) : ''} open="Power" onOpen={() => go('power')} cls="powbox">
                {p ? <Spark data={res.data} cap={p.cap || 1}/> : <p className="ovnone">{saved ? 'Figures from your save are on the Power page. The graph needs the Ficsit Remote Monitoring mod.' : 'No power data yet'}</p>}
                <div className="powbox-f">
                    {p ? [['Consumption', p.used, GAME.used], ['Max consumption', p.peak, GAME.max], ['Capacity', p.cap, GAME.cap]].map(([l, v, c]) => <div key={l}><span className="sub"><i style={{background: c}}/>{l}</span><b className="num">{fmt(v)} MW</b></div>) : null}
                    {f?.battery ? <div><span className="sub">Batteries</span><b className="num">{fmt(f.battery.pct)}%</b></div> : null}
                </div>
            </Box>
            <Box title="Transport" note={`${nMoving} of ${M.trains.length + M.vehicles.length} moving`} open="Transport" onOpen={() => go('trains')}>
                <div className="tileline"><span>Trains</span><Tiles size={18} label="Trains" list={M.trains.map((t) => ({id: t.id, name: t.name, st: tState(t)}))}/></div>
                <div className="tileline"><span>Trucks and drones</span><Tiles size={18} label="Vehicles" list={M.vehicles.map((v) => ({id: v.id, name: v.name, st: vState(v)}))}/></div>
                {badT.slice(0, 3).map((t) => <Row key={t.id} sev={t.derailed ? 'derailed' : 'hatch'} mark={t.derailed ? '‡' : '§'} a={t.derailed ? 'Train derailed' : 'Train stopped'} b={trainWhere(t)} v="0 km/h" onClick={() => go('trains', `train-${t.id}`)}/>)}
                {badV.slice(0, 2).map((v) => <Row key={v.id} sev="orange" a={v.state === 'nofuel' ? 'Out of fuel' : 'Stuck'} b={`${v.name}, ${v.route}`} v={v.speed ? `${v.speed} km/h` : ''} onClick={() => go('trains', `vehicle-${v.id}`)}/>)}
                <TileKey states={['derailed', 'stopped', 'docked', 'moving']}/>
            </Box>
            <Box title="Resources" note={`${fulls} of ${M.storage.length} containers full`} open="Resources" onOpen={() => go('resources')}>
                {(n) => (short.length ? short.slice(0, n).map((i) => (
                    <button type="button" className="linerow resrow" key={i.name} onClick={() => go('resources', `item:${i.name}`)}>
                        <span className="linerow-a">{i.name}</span>
                        <Progress aria-hidden="true" percent={(i.made / i.used) * 100} showInfo={false} size="small" strokeColor={i.used - i.made >= 1 && i.made / i.used < 0.95 ? C.orange : C.text3} railColor={C.border}/>
                        <span className="num sub">{fmt(i.made, 1)} of {fmt(i.used, 1)} /min</span>
                        <span className="num linerow-v">−{fmt(i.used - i.made, 1)} /min</span>
                    </button>
                )) : <p className="ovnone">No item is short</p>)}
            </Box>
            <Box title="Work" note={`${own} open, ${tasks.length - own} suggested`} open="Work" onOpen={() => go('work')}>
                {(n) => tasks.slice(0, n).map((t) => (
                    <button type="button" className="linerow" key={t.key} onClick={() => go('work', `task:${t.key}`)}>
                        <span className="taskbox" aria-hidden="true"/><span className="linerow-a">{t.rule ? headOf(t.text) : t.text}</span><span className="linerow-b">{t.area?.name}</span><span className="sub">{t.rule ? 'Suggested' : ''}</span>
                    </button>
                ))}
            </Box>
        </div>
    );
}
