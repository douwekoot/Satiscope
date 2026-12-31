// Fluids page (approved final mock-up): height/flow problem drawing, buffers, pumps, and fluid balance.
// Reads GET /api/fluids (src/fluids.js). Unknown values from a save are left unflagged.
import {Fragment, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {ArrowDownOutlined, ArrowUpOutlined, LeftOutlined, RightOutlined} from '@ant-design/icons';
import {Button, Card, Empty, Select} from 'antd';
import {Mark, fmt} from '../common.jsx';
import {C} from '../theme.js';
import {Tabler} from '../tabler.jsx';
import {useCompanion} from '../companion.jsx';
import {useOnChange} from '../moves.js';
import ItemModal, {itemRow} from '../itemmodal.jsx';
import './fluids.css';

const MAX_LIFT = 50;
const RANK = {red: 0, orange: 1, ok: 2};

const sevColor = (sev) => (sev === 'red' ? C.red : sev === 'orange' ? C.orange : C.tealLit);
const markSev = (sev) => (sev === 'red' ? 'power' : sev === 'orange' ? 'orange' : 'producing');
const signed = (n) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(Math.abs(n))}` : '0');
// Under 1 m³/min either way is rounding, not a shortage.
const leftOf = (b) => Math.round(b.made - b.used) || 0;
const timeText = (min) => (min < 60 ? `${Math.max(1, Math.round(min))} min` : `${Math.floor(min / 60)} h${Math.round(min % 60) ? ` ${Math.round(min % 60)} min` : ''}`);

const initials = (name) => {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    return (parts.length >= 2 ? parts[0][0] + parts[1][0] : (parts[0] || '?').slice(0, 2)).toUpperCase();
};

function Pic({name, size = 24}) {
    const [bad, setBad] = useState(false);
    const tries = useRef(0);
    useEffect(() => { tries.current = 0; setBad(false); }, [name]);
    // The first request for an icon only queues its download: ask again a few seconds later.
    useEffect(() => {
        if (!bad || tries.current >= 2) return undefined;
        const id = setTimeout(() => { tries.current += 1; setBad(false); }, 4000);
        return () => clearTimeout(id);
    }, [bad]);
    if (!name || bad) return <span className="fl-fb" aria-hidden="true">{initials(name)}</span>;
    return <img src={`/api/icon/${encodeURIComponent(name)}`} alt="" width={size} height={size}
                loading="lazy" onError={() => setBad(true)} style={{objectFit: 'contain', display: 'block'}}/>;
}

function useBoxWidth() {
    const [box, ref] = useState(null);
    const [w, setW] = useState(640);
    useLayoutEffect(() => {
        if (!box) return undefined;
        const ro = new ResizeObserver((entries) => {
            const nw = Math.round(entries[0]?.contentRect?.width ?? 0);
            if (nw > 40) setW(nw);
        });
        ro.observe(box);
        return () => ro.disconnect();
    }, [box]);
    return [ref, w];
}

function LiftDrawing({p, fix, color, w, h}) {
    const given = fix ? fix.given : p.given;
    const need = Math.max(1, p.need || 20);
    const ok = given >= need;
    const ground = h - 26;
    const top = 34;
    const y = (m) => ground - 10 - (m / Math.max(need, given)) * (ground - 10 - top);
    const x0 = 56;
    const px = Math.max(130, w * 0.22);
    const rx = w * 0.54;
    const mx = w - 82;
    const t = 13;
    const lvl = Math.min(given, need);
    const bad = sevColor(p.sev);
    const full = `M${x0} ${y(0)}H${rx}V${y(need)}H${mx}`;
    const wet = given <= 0 ? `M${x0} ${y(0)}H${px}` : ok ? full : `M${x0} ${y(0)}H${rx}V${y(lvl)}`;
    const ticks = [0, 10, 20, 30, 40, 50].filter((m) => m <= Math.max(need, given));
    return (
        <svg width={w} height={h} role="img" aria-label={`Lifts ${given} m, needs ${need} m`}>
            {ticks.map((m) => (
                <g key={m}>
                    <path d={`M46 ${y(m)}H${w - 8}`} stroke="var(--border)"/>
                    <text x={40} y={y(m) + 4} textAnchor="end" fill="var(--text3)" fontSize="11">{m} m</text>
                </g>
            ))}
            <path d={`M${x0 - 4} ${ground}H${w - 8}`} stroke="var(--line)" strokeWidth="2"/>
            <path d={full} fill="none" stroke="var(--line)" strokeWidth={t + 4} strokeLinejoin="round"/>
            <path d={full} fill="none" stroke="#111113" strokeWidth={t} strokeLinejoin="round"/>
            <path d={wet} fill="none" stroke={color} strokeWidth={t} strokeLinejoin="round"/>
            {!ok ? (
                <>
                    <path d={`M${rx - 52} ${y(lvl)}H${w - 16}`} stroke={bad} strokeWidth="2" strokeDasharray="6 5"/>
                    <path d={`M${rx + 22} ${y(lvl)}V${y(need) + 6}m-5 0h10m-10 ${y(lvl) - y(need) - 6}h10`} stroke={bad} strokeWidth="2" fill="none"/>
                    <text x={rx + 36} y={(y(lvl) + y(need)) / 2 + 5} fill={bad} fontSize="13" fontWeight="600">
                        {Math.round((need - lvl) * 10) / 10} m short
                    </text>
                </>
            ) : null}
            <text x={rx - 14} y={y(need) - 4} textAnchor="end" fill="var(--text)" fontSize="13" fontWeight="600">{need} m</text>
            {!ok && lvl > 0 ? (
                <text x={rx - 58} y={y(lvl) + 4} textAnchor="end" fill={bad} fontSize="12" fontWeight="600">{lvl} m</text>
            ) : null}
            <rect x={px - 22} y={y(0) - 18} width="44" height="26" fill="var(--surface)" stroke="var(--line)"/>
            <text x={px} y={ground + 18} textAnchor="middle" fill={given ? 'var(--text2)' : bad} fontSize="12">
                {given ? (fix?.pic || p.pump) : 'No power †'}
            </text>
            <rect x={mx} y={y(need) - 20} width="52" height="34" fill="var(--surface)" stroke="var(--line)"/>
            <text x={mx + 26} y={ground + 18} textAnchor="middle" fill="var(--text2)" fontSize="12">
                {p.count} × {p.machine}
            </text>
            {fix?.second ? (
                <rect x={rx - 18} y={y(fix.second) - 12} width="36" height="24" fill="var(--surface)" stroke={C.tealLit}/>
            ) : null}
        </svg>
    );
}

function FlowDrawing({p, fix, color, w, h}) {
    const given = fix ? fix.given : p.given;
    const ok = given >= p.need;
    const cy = h / 2 - 4;
    const a = 76;
    const b = w - 84;
    const maxW = Math.max(given, p.need, 300);
    const k = Math.min(86, h * 0.44) / maxW;
    const th = given * k;
    const needH = p.need * k;
    return (
        <svg width={w} height={h} role="img" aria-label={`Carries ${given}, needs ${p.need} m³ per minute`}>
            {ok ? (
                <rect x={a} y={cy - needH / 2} width={b - a} height={needH} fill={color} stroke="var(--line)" strokeWidth="2"/>
            ) : (
                <>
                    <rect x={a} y={cy + th / 2 - needH} width={b - a} height={needH - th} fill="none" stroke={C.orange} strokeWidth="2" strokeDasharray="6 5"/>
                    <rect x={a} y={cy - th / 2} width={b - a} height={th} fill={color} stroke="var(--line)" strokeWidth="2"/>
                </>
            )}
            <text x={w / 2} y={cy + 5} textAnchor="middle" fill="#101012" fontSize="15" fontWeight="700">
                {fmt(Math.min(given, p.need))} m³/min
            </text>
            {!ok ? (
                <text x={w / 2} y={cy + th / 2 - needH - 8} textAnchor="middle" fill={C.orange} fontSize="13" fontWeight="600">
                    {fmt(p.need - given)} m³/min short
                </text>
            ) : null}
            <text x={42} y={cy + 40} textAnchor="middle" fill="var(--text2)" fontSize="11">{p.source || 'Extractor'}</text>
            <text x={w - 44} y={cy + 40} textAnchor="middle" fill="var(--text2)" fontSize="11">{p.count} × {p.machine}</text>
        </svg>
    );
}

function grouped(list, sort, order) {
    const k = {Area: 'area', Fluid: 'fluid'}[sort];
    if (!k) return [[null, [...list].sort(order[sort])]];
    const names = [...new Set(list.map((x) => x[k]))].sort();
    const first = Object.values(order)[0];
    return names.map((n) => [n, list.filter((x) => x[k] === n).sort((a, b) => first(a, b) || a.area.localeCompare(b.area))]);
}

const Groups = ({groups, children}) => groups.map(([n, list]) => (
    <Fragment key={n || 'all'}>
        {n ? <h3 className="fl-grp">{n}</h3> : null}
        {list.map(children)}
    </Fragment>
));

const leftRank = (b) => (b.rate < 0 ? b.now / -b.rate : b.rate > 0 ? 1e4 + (b.cap - b.now) / b.rate : 1e6 + b.now / b.cap);
const BUFFER_ORDER = {
    'First to run out': (a, b) => leftRank(a) - leftRank(b),
    'Least full': (a, b) => a.now / a.cap - b.now / b.cap,
};
const PUMP_ORDER = {
    'Problems first': (a, b) => RANK[a.sev] - RANK[b.sev] || ((b.need ?? 0) - (b.given ?? 0)) - ((a.need ?? 0) - (a.given ?? 0)),
    'Highest first': (a, b) => (b.need ?? 0) - (a.need ?? 0),
};
const BALANCE_ORDER = {
    'Shortages first': (a, b) => Math.min(0, leftOf(a)) - Math.min(0, leftOf(b)) || b.made - a.made,
    'Most made': (a, b) => b.made - a.made,
    Name: (a, b) => a.fluid.localeCompare(b.fluid),
};

export default function Fluids({go}) {
    const [item, open] = useState(null);
    const [data, setData] = useState(null);
    const [err, setErr] = useState(null);
    const [problemId, setProblemId] = useState(null);
    const [fixId, setFixId] = useState(null);
    const [bufSort, setBufSort] = useState('First to run out');
    const [pumpSort, setPumpSort] = useState('Problems first');
    const [balSort, setBalSort] = useState('Shortages first');
    const [drawRef, drawW] = useBoxWidth();

    const {updatedAt, staticAt, status} = useCompanion();
    const source = status?.source;
    const reload = useRef(null);
    useEffect(() => {
        let on = true;
        const load = () => fetch('/api/fluids')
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
                if (d.source === 'save') setBufSort((s) => (s === 'First to run out' ? 'Least full' : s));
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
    }, [updatedAt, staticAt, source]);
    useOnChange(['getFluids'], () => reload.current?.());

    if (err && !data) {
        return <div className="fl-root"><Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Could not load fluids: ${err}.`}/></Card></div>;
    }
    if (!data) return <div className="fl-root"><Card size="small" loading/></div>;
    if (data.empty) {
        return <div className="fl-root"><Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="This world has no pipes yet."/></Card></div>;
    }

    const isSave = data.source === 'save';
    const problems = data.problems ?? [];
    const activeProb = problems.find((x) => x.id === problemId) ?? problems[0] ?? null;
    const activeIdx = activeProb ? problems.indexOf(activeProb) : 0;
    const activeFix = activeProb?.fixes?.find((f) => f.id === fixId) ?? null;
    const useSelect = problems.length > 4;

    const buffers = data.buffers ?? [];
    const bufSortKey = isSave && bufSort === 'First to run out' ? 'Least full' : bufSort;
    const bufOpts = [...(isSave ? [] : ['First to run out']), 'Area', 'Fluid', 'Least full'];
    const smallBuffers = buffers.length > 4;

    const pumps = data.pumps ?? [];
    const balance = (data.balance ?? []).filter((b) => b.made >= 0.5 || b.used >= 0.5).sort(BALANCE_ORDER[balSort]);
    // A save has no head lift or power per pump: one row per area, fluid and tier instead of a row of unknowns each.
    const pumpKinds = [...pumps.reduce((m, p) => {
        const key = `${p.area}|${p.fluid}|${p.name}`;
        const row = m.get(key) ?? m.set(key, {...p, id: key, count: 0}).get(key);
        row.count += 1;
        return m;
    }, new Map()).values()];
    const topBal = Math.max(1, ...balance.map((b) => Math.max(b.made, b.used)));
    const tilde = isSave ? '~' : '';
    const colorOf = (fluid) => data.colors?.[fluid] ?? C.tealLit;

    const pickProblem = (id) => {
        setProblemId(id);
        setFixId(null);
    };

    const problemLabel = (x) => (
        <span style={{display: 'inline-flex', alignItems: 'center', gap: 6}}>
            <Mark sev={markSev(x.sev)} size={11}/>
            <b>{x.title}{x.ref ? <sup>{x.ref}</sup> : null}</b>
            <i>{x.area}</i>
        </span>
    );

    return (
        <div className="fl-root">
            <div className={`fl-top${problems.length ? '' : ' no-problems'}`}>
                {problems.length && activeProb ? (
                    <Card size="small" className="fl-card-flush">
                        <div className="fl-pbar">
                            {useSelect ? (
                                <div className="fl-psel">
                                    <Select variant="borderless" aria-label="Problem" value={activeProb.id}
                                            onChange={pickProblem} popupMatchSelectWidth={false}
                                            options={problems.map((x) => ({value: x.id, label: problemLabel(x)}))}/>
                                    <span className="num sub">{activeIdx + 1} of {problems.length}</span>
                                    <Button type="text" size="small" aria-label="Previous problem" icon={<LeftOutlined/>}
                                            disabled={activeIdx === 0} onClick={() => pickProblem(problems[activeIdx - 1].id)}/>
                                    <Button type="text" size="small" aria-label="Next problem" icon={<RightOutlined/>}
                                            disabled={activeIdx === problems.length - 1} onClick={() => pickProblem(problems[activeIdx + 1].id)}/>
                                </div>
                            ) : (
                                <div className="fl-ptabs" role="tablist" aria-label="Fluid problems">
                                    {problems.map((x) => (
                                        <button key={x.id} type="button" role="tab" aria-selected={x.id === activeProb.id}
                                                className={`fl-ptab-btn${x.id === activeProb.id ? ' on' : ''}`}
                                                onClick={() => pickProblem(x.id)}>
                                            {problemLabel(x)}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div className="fl-pbody">
                            <div ref={drawRef} className="fl-drawbox" style={{height: 196}}>
                                {activeProb.kind === 'flow' ? (
                                    <FlowDrawing p={activeProb} fix={activeFix} color={colorOf(activeProb.fluid)} w={drawW} h={196}/>
                                ) : (
                                    <LiftDrawing p={activeProb} fix={activeFix} color={colorOf(activeProb.fluid)} w={drawW} h={196}/>
                                )}
                            </div>
                            <div className="fl-fixes">
                                {(activeProb.fixes ?? []).map((f) => (
                                    <button key={f.id} type="button"
                                            className={`fl-fixb${activeFix?.id === f.id ? ' on' : ''}`}
                                            aria-pressed={activeFix?.id === f.id}
                                            onClick={() => setFixId((prev) => (prev === f.id ? null : f.id))}>
                                        <span className="fl-lt"><Pic name={f.pic} size={26}/></span>
                                        <span>
                                            <b>{f.text}</b>
                                            <i>{activeProb.kind === 'flow' ? 'Carries' : 'Lifts'} {f.to}</i>
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </Card>
                ) : null}

                <Card size="small" title="Buffers" className="fl-card-flush"
                      extra={buffers.length ? (
                          <Select size="small" variant="borderless" aria-label="Sort buffers"
                                  value={bufSortKey} onChange={setBufSort} popupMatchSelectWidth={false}
                                  options={bufOpts.map((o) => ({value: o, label: o}))}/>
                      ) : null}>
                    {!buffers.length ? (
                        <div style={{padding: 16}}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No fluid buffers yet."/></div>
                    ) : smallBuffers ? (
                        <div className="fl-brows">
                            <Groups groups={grouped(buffers, bufSortKey, isSave ? {'Least full': BUFFER_ORDER['Least full']} : BUFFER_ORDER)}>
                                {(b) => {
                                    const full = b.now >= b.cap;
                                    const eta = b.rate < 0 ? `Empty in ${timeText(b.now / -b.rate)}`
                                        : b.rate > 0 ? `Full in ${timeText((b.cap - b.now) / b.rate)}`
                                            : null;
                                    return (
                                        <div key={b.id} className="fl-brow" title={`${b.area}, ${b.fluid}: ${fmt(b.now)} of ${fmt(b.cap)} m³`}>
                                            <span className={`fl-lt-sm${b.warn && !isSave ? ' warn' : ''}`}>
                                                <Pic name={b.name} size={24}/>
                                                <span className="fl-vg"><i style={{height: `${Math.min(100, (b.now / b.cap) * 100)}%`, background: colorOf(b.fluid)}}/></span>
                                            </span>
                                            <div style={{minWidth: 0}}>
                                                <div className="fl-prt">
                                                    <b>{bufSortKey === 'Fluid' ? b.area : b.fluid}</b>
                                                    <span className="num" style={b.warn && !isSave ? {color: C.orange} : undefined}>
                                                        {fmt(b.now)} m³
                                                        {full ? ' Full' : !isSave && eta ? (
                                                            <> {b.rate < 0 ? <ArrowDownOutlined aria-label="Draining"/> : <ArrowUpOutlined aria-label="Filling"/>}</>
                                                        ) : null}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                }}
                            </Groups>
                        </div>
                    ) : (
                        <div className="fl-bblds">
                            {grouped(buffers, bufSortKey, isSave ? {'Least full': BUFFER_ORDER['Least full']} : BUFFER_ORDER).flatMap(([, l]) => l).map((b) => {
                                const warn = b.warn && !isSave;
                                const eta = b.rate === null ? b.area
                                    : b.rate < -0.05 ? `Empty in ${timeText(b.now / -b.rate)}`
                                        : b.rate > 0.05 ? `Full in ${timeText((b.cap - b.now) / b.rate)}`
                                            : 'Steady';
                                return (
                                    <div key={b.id} className="fl-bbld" title={`${b.area}: ${fmt(b.now)} / ${fmt(b.cap)} m³`}>
                                        <div className={`fl-lt-big${warn ? ' warn' : ''}`}>
                                            <Pic name={b.name} size={52}/>
                                            <span className="fl-vg"><i style={{height: `${Math.min(100, (b.now / b.cap) * 100)}%`, background: colorOf(b.fluid)}}/></span>
                                        </div>
                                        <b>{b.fluid}</b>
                                        <i>{fmt(b.now)} / {fmt(b.cap)} m³</i>
                                        <i style={warn ? {color: C.orange} : undefined}>{isSave || bufSortKey === 'Area' ? b.area : eta}</i>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Card>
            </div>

            <div className="fl-bottom">
                <Card size="small" title="Pumps" className="fl-card-flush"
                      extra={!pumps.length ? null : isSave ? <span className="sub">Head lift shows while the game runs</span> : (
                          <Select size="small" variant="borderless" aria-label="Sort pumps"
                                  value={pumpSort} onChange={setPumpSort} popupMatchSelectWidth={false}
                                  options={['Problems first', 'Area', 'Fluid', 'Highest first'].map((o) => ({value: o, label: o}))}/>
                      )}>
                    {!pumps.length ? (
                        <div style={{padding: 16}}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No pipeline pumps yet."/></div>
                    ) : isSave ? (
                        <div className={`fl-prows${pumpKinds.length > 6 ? ' two-col' : ''}`}>
                            {[...pumpKinds].sort((a, b) => a.area.localeCompare(b.area) || a.fluid.localeCompare(b.fluid)).map((p) => (
                                <div key={p.id} className="fl-prow" title={`${p.area}: ${p.count} × ${p.name}, up to ${p.designLift} m each`}>
                                    <span className="fl-lt-sm"><Pic name={p.name} size={26}/></span>
                                    <div className="fl-prt">
                                        <span className="fl-pwhere"><b>{p.area}</b>{p.fluid === 'Fluid' ? null : <span className="sub">{p.fluid}</span>}</span>
                                        <span className="num">{p.count} × {p.designLift} m</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className={`fl-prows${pumps.length > 6 ? ' two-col' : ''}`}>
                            <Groups groups={grouped(pumps, pumpSort, PUMP_ORDER)}>
                                {(p) => (
                                    <div key={p.id} className="fl-prow"
                                         title={`${p.area}, ${p.fluid}: ${p.given !== null ? `lifts ${p.given} m` : 'head lift unknown'}${p.need !== null ? `, needs ${p.need} m` : ''}`}>
                                        <span className="fl-lt-sm"><Pic name={p.name} size={26}/></span>
                                        <div>
                                            <div className="fl-prt">
                                                <b>{pumpSort === 'Area' ? p.fluid : p.area}</b>
                                                <span className="num" style={p.sev === 'ok' ? undefined : {color: sevColor(p.sev)}}>
                                                    {p.sev !== 'ok' ? <><Mark sev={markSev(p.sev)} size={11}/> </> : null}
                                                    {p.sev === 'red' ? <>No power<sup>†</sup></>
                                                        : p.given !== null && p.need !== null ? `${p.given} / ${p.need} m`
                                                            : p.given !== null ? `${p.given} m`
                                                                : 'Unknown'}
                                                </span>
                                            </div>
                                            <div className="fl-bar">
                                                {p.given !== null ? (
                                                    <i style={{width: `${Math.min(100, (p.given / MAX_LIFT) * 100)}%`, background: p.sev === 'ok' ? C.teal : sevColor(p.sev)}}/>
                                                ) : null}
                                                {p.need !== null ? <u style={{left: `${Math.min(100, (p.need / MAX_LIFT) * 100)}%`}}/> : null}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </Groups>
                        </div>
                    )}
                </Card>

                <Card size="small" title="Fluid balance" className="fl-card-flush"
                      extra={
                          <span style={{display: 'inline-flex', alignItems: 'center', gap: 8}}>
                              <Select size="small" variant="borderless" aria-label="Sort fluid balance"
                                      value={balSort} onChange={setBalSort} popupMatchSelectWidth={false}
                                      options={Object.keys(BALANCE_ORDER).map((o) => ({value: o, label: o}))}/>
                              <span className="sub">m³/min</span>
                          </span>
                      }>
                    {!balance.length ? (
                        <div style={{padding: 16}}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No fluid production yet."/></div>
                    ) : (
                        <div className="fl-bal">
                            <div className="fl-bal-row head">
                                <span/><span/><span/><span>Made</span><span>Used</span><span>Left</span>
                            </div>
                            {balance.map((b) => {
                                const left = leftOf(b);
                                return (
                                    <div key={b.fluid} className="fl-bal-row" {...itemRow(b.fluid, {open, go})}>
                                        <Pic name={b.fluid} size={18}/>
                                        <span style={{overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{b.fluid}</span>
                                        <span className="fl-two">
                                            <i style={{width: `${(b.made / topBal) * 100}%`, background: C.teal}}/>
                                            <i style={{width: `${(b.used / topBal) * 100}%`, background: leftOf(b) < 0 ? C.orange : C.line}}/>
                                        </span>
                                        <span>{tilde}{fmt(b.made)}</span>
                                        <span>{tilde}{fmt(b.used)}</span>
                                        <strong style={left < 0 ? {color: C.orange} : undefined}>{signed(left)}</strong>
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
