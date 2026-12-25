// Predicted speed layer on the Map page: loading the simulator's answer, the Layers switch, the Causes tab, the key and
// the parts of the detail card. The data side is flowcore.js, the canvas side flowdraw.js.
import {useEffect, useMemo, useState} from 'react';
import {Button, Card, Checkbox, Empty, Flex, List, Skeleton, Table} from 'antd';
import {AimOutlined, CloseOutlined} from '@ant-design/icons';
import {C} from '../theme.js';
import {useCompanion} from '../companion.jsx';
import {plural} from '../model.jsx';
import {fmt, seenAt} from '../common.jsx';
import {withContext} from '../contextmenu.jsx';
import {causeArea, causeGroups, prepFlow} from './flowcore.js';

const pct = (v) => `${Math.round(v * 100)}%`;
const STATE = {full: 'Full speed', slow: 'Held back', waiting: 'Waiting', unpowered: 'No power', off: 'Off'};
const BELT_STATE = {moving: 'Moving', full: 'Full', backed: 'Backed up', stopped: 'Stopped'};
const FIRST = 12; // causes listed before Show all

let cache = null; // the last answer, kept while the page is away: { world, view }

/**
 * The simulator's answer for the world on show while `on`: { F, state: 'off' | 'loading' | 'ready' | 'error', error }.
 * Asked again when the companion reloads its layers; an unchanged save answers at once.
 */
export function useFlow(on, M, world) {
    const {staticAt} = useCompanion();
    const [got, setGot] = useState(cache?.world === world ? cache.view : null);
    const [error, setError] = useState(null);
    useEffect(() => {
        if (!on) return undefined;
        let live = true;
        const have = cache?.world === world ? cache.view : null;
        setGot(have);
        setError(null);
        if (have && document.hidden) return undefined; // nobody is looking: the next reload asks
        fetch(`/api/flow${have ? `?have=${have.saved}` : ''}`).then(async (r) => {
            const d = await r.json().catch(() => null);
            if (!live) return;
            if (!r.ok || !d) {
                if (!have) setError(d?.error || 'The simulator did not answer');
                return;
            }
            if (d.unchanged) return;
            cache = {world, view: d};
            setGot(d);
        }).catch(() => live && !have && setError('Satiscope did not answer'));
        return () => {
            live = false;
        };
    }, [on, staticAt, world]);
    const F = useMemo(() => (on && got ? prepFlow(got, M) : null), [on, got, M]);
    return {F, error, state: !on ? 'off' : F ? 'ready' : error ? 'error' : 'loading'};
}

/* The switch in the Layers panel, with how far the simulator is. */
export function FlowSwitch({on, onChange, flow, onCauses}) {
    return (
        <div>
            <div className="ktitle" style={{marginBottom: 6}}>Simulator</div>
            <Checkbox id="layer-flow" checked={on} onChange={(e) => onChange(e.target.checked)}>Predicted speed</Checkbox>
            {on ? <div className="flowstate" role="status">
                {flow.state === 'loading' ? 'Reading the newest save…' : flow.state === 'error' ? flow.error : <>
                    <span>{`Save of ${seenAt(flow.F.saved)}`}</span>
                    <Button size="small" type="link" onClick={onCauses}>Show causes</Button></>}
            </div> : null}
        </div>
    );
}

function Gauge({state, rate = 0.5, size = 16}) {
    const col = state === 'slow' ? C.orange : state === 'waiting' ? C.text3 : state === 'off' || state === 'none' ? C.text4 : C.text2;
    const fill = state === 'full' ? 1 : state === 'off' || state === 'none' ? 0 : rate;
    const h = 13 * fill;
    return (
        <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" style={{flex: 'none', display: 'block'}}>
            {state === 'unpowered' ? <g><circle cx="8" cy="8" r="7" fill={C.red}/>
                <path d="M9 3.5L5.2 8.8h2.6L7 12.5l3.8-5.3H8.2L9 3.5z" fill={C.ink}/></g>
                : state === 'none' ? <circle cx="8" cy="8" r="3" fill="none" stroke={col} strokeWidth="1.4"/> : <g>
                    {h > 0 ? <rect x="4" y={14.5 - h} width="8" height={h} rx={state === 'waiting' ? Math.min(4, h / 2) : 0.5} fill={col}/> : null}
                    <rect x="4" y="1.5" width="8" height="13" rx={state === 'waiting' ? 4 : 1.2} fill="none" stroke={col} strokeWidth="1.4"
                          strokeDasharray={state === 'off' ? '2 2' : undefined}/></g>}
        </svg>
    );
}

/* What the layer's marks mean, above the rest of the key. */
export function FlowKey() {
    return (<>
        <div className="ktitle">Predicted speed</div>
        {[['full', 'Full speed'], ['slow', 'Held back, filled to its speed'], ['waiting', 'Waiting: enough is made'], ['unpowered', 'No power †'], ['off', 'Off, or no recipe'], ['none', 'Built after the save']].map(([s, l]) =>
            <Flex key={s} align="center" gap={8}><Gauge state={s}/>{l}</Flex>)}
        {[[C.text, 3, 'Belt, full'], [C.text3, 2.2, 'Belt, half full'], [C.line, 1.4, 'Belt, stopped', '2 3'], [C.orange, 3, 'Belt that holds machines back']].map(([col, w, l, dash]) =>
            <Flex key={l} align="center" gap={8}><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style={{flex: 'none'}}><path d="M0 8H16" stroke={col} strokeWidth={w} strokeDasharray={dash}/></svg>{l}</Flex>)}
        <Flex align="center" gap={8}><span className="keycount" aria-hidden="true">3</span>Machines below full speed in an area</Flex>
    </>);
}

const rowKeys = (fn) => (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fn();
    }
};

/* The Causes tab: what holds machines back, the largest first. */
export function FlowCauses({flow, M, picked, onPick}) {
    const [all, setAll] = useState(false);
    const groups = useMemo(() => (flow.F ? causeGroups(flow.F) : []), [flow.F]);
    if (flow.state === 'loading') return <div role="status" aria-label="Reading the newest save"><Skeleton active title={false} paragraph={{rows: 6}}/></div>;
    if (flow.state === 'error') return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={flow.error}/>;
    if (!flow.F) return null;
    const {counts, saved} = flow.F;
    const shown = all ? groups : groups.slice(0, FIRST);
    return (
        <Flex vertical gap={12}>
            <div className="facts">
                {[['full', 'Full speed'], ['slow', 'Held back'], ['waiting', 'Waiting'], ['unpowered', 'No power']].map(([k, l]) => (
                    <div key={k} className="fact flowcount"><div className="ktitle">{l}</div>
                        <Flex align="center" gap={6}><Gauge state={k} size={14}/><span className="num">{counts[k]}</span></Flex></div>))}
            </div>
            <div className="sub flowsaved">Save of {seenAt(saved)}</div>
            {groups.length ? <Flex justify="space-between" className="ktitle flowhead"><span>Cause</span><span>Holds back</span></Flex> : null}
            {groups.length ? <div className="dlist flowcauses" role="list" aria-label="Causes">
                {shown.map((g) => (
                    <div key={g.key} role="listitem"><div className={`mrow flowcause${picked === g.key ? ' picked' : ''}`} role="button" tabIndex={0} aria-pressed={picked === g.key}
                         onClick={() => onPick(g)} onKeyDown={rowKeys(() => onPick(g))}
                         onContextMenu={withContext([{key: 'show', icon: <AimOutlined/>, label: 'Show on map'}], () => onPick(g))}>
                        <div className="flowname"><span>{g.title}{g.list.length > 1 ? `\u00a0×\u00a0${g.list.length}` : ''}</span><span className="ktitle">{M.areaName(g.area)}</span></div>
                        <span className="num" aria-label={`${g.slows.size} held back`}>{g.slows.size || '–'}</span>
                    </div></div>))}
            </div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing is held back."/>}
            {groups.length > FIRST ? <Button size="small" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${groups.length}`}</Button> : null}
        </Flex>
    );
}

/* Machines with their predicted speed. `steps`: numbered, as on the map. */
function UnitRows({units, steps, onPick, label, max = 6}) {
    const [all, setAll] = useState(false);
    const list = all || steps ? units : units.slice(0, max);
    return (
        <div className="dlist">
            <div className="ktitle">{label}</div>
            <List size="small" dataSource={list} renderItem={(u, i) => (
                <List.Item key={u.id} className="mrow" role="button" tabIndex={0} onClick={() => onPick(u)} onKeyDown={rowKeys(() => onPick(u))}
                           onContextMenu={withContext([{key: 'show', icon: <AimOutlined/>, label: 'Show on map'}], () => onPick(u))}>
                    <Flex align="center" gap={8} style={{width: '100%', minWidth: 0}}>
                        {steps ? <span className="flowstep">{i + 1}</span> : null}<Gauge state={u.state} rate={u.rate}/>
                        <span className="flowunit">{u.name}</span><span className="sub">{u.o.name}</span><span className="num">{pct(u.rate)}</span></Flex>
                </List.Item>)}/>
            {!steps && units.length > max ? <Button size="small" type="link" style={{paddingInline: 0}} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${units.length}`}</Button> : null}
        </div>
    );
}

/* On a machine's card: predicted against measured speed, what holds it back, its inputs and the way to the cause. */
export function FlowBlock({F, M, unit, way, onPick}) {
    if (!unit.p) return <div className="sub flowblock">Built after the save of {seenAt(F.saved)}: no predicted speed.</div>;
    const p = unit.p;
    const c = p.cause != null ? F.causes[p.cause] : null;
    const area = c ? causeArea(F, c) : null;
    const red = c?.kind === 'unpowered';
    const chain = way ? way.order.map((id) => F.unitById.get(id)).filter(Boolean) : [];
    const short = p.limit?.[0] === 'in' ? p.limit[1] : null;
    return (
        <div className="flowblock">
            {c && !c.fine && p.state !== 'full' ? <div className="dact" style={{borderLeftColor: red ? C.red : C.orange}}>
                <div className="dacttext">{c.text}</div>
                {area != null && area !== unit.area ? <div className="ktitle">{M.areaName(area)}</div> : null}
            </div> : null}
            <div className="facts">
                <div className="fact"><div className="ktitle">Predicted speed</div><Flex align="center" gap={6}><Gauge state={p.state} rate={p.rate} size={14}/><span><span className="num">{pct(p.rate)}</span> · {STATE[p.state]}</span></Flex></div>
                {p.measured != null ? <div className="fact"><div className="ktitle">Measured in the save</div><div className="num">{pct(p.measured)}</div></div> : null}
            </div>
            {short && p.in ? <Table size="small" pagination={false} rowKey="0" dataSource={p.in} className="flowneeds" columns={[
                {title: 'Input', dataIndex: 0},
                {title: 'Needs /min', dataIndex: 1, align: 'right', render: (v) => <span className="num">{fmt(v, 1)}</span>},
                {title: 'Gets /min', dataIndex: 2, align: 'right', render: (v, r) => <span className="num" style={r[0] === short ? {color: C.orange} : undefined}>{fmt(v, 1)}</span>},
            ]}/> : null}
            {chain.length > 1 ? <UnitRows units={chain} steps label="Way to the cause" onPick={onPick}/> : null}
        </div>
    );
}

/* The card of a cause picked in the Causes tab. */
export function FlowCauseCard({F, M, group, cell, onPick, onClose}) {
    const units = [...group.slows].map((id) => F.unitById.get(id)).filter(Boolean).sort((a, b) => a.rate - b.rate || a.name.localeCompare(b.name));
    const at = group.list.map((i) => F.unitById.get(F.causes[i].node)).filter(Boolean);
    const areas = new Set(units.map((u) => u.area));
    const texts = [...group.texts];
    return (
        <Card size="small" variant="borderless" className="mapinfo detail" title={group.title}
              onContextMenu={withContext([{key: 'close', icon: <CloseOutlined/>, label: 'Close details'}], onClose)}
              extra={<Button size="small" type="text" aria-label="Close details" icon={<CloseOutlined/>} onClick={onClose}/>}>
            <div className="dlead">
                <div className="dwhere">{M.areaName(group.area)} · {cell}</div>
                <div className="dact" style={{borderLeftColor: group.kind === 'unpowered' ? C.red : C.orange}}>
                    <div className="dacttext">{group.list.length > 1 && at.length ? `${plural(at.length, 'machine', 'machines')} here with the same cause.` : texts[0]}</div>
                    {at.length ? null : texts.slice(1, 4).map((t) => <div key={t}>{t}</div>)}
                </div>
                {units.length ? <div className="facts"><div className="fact"><div className="ktitle">Holds back</div>
                    <div>{plural(units.length, 'machine', 'machines')}{areas.size > 1 ? ` in ${areas.size} areas` : ''}</div></div></div> : null}
            </div>
            {at.length > 1 || (at.length && !units.length) ? <UnitRows units={at} label="Where" onPick={onPick}/> : null}
            {units.length ? <UnitRows units={units} label="Held back" onPick={onPick}/> : null}
        </Card>
    );
}

/* What a belt carries, for the detail card (infoOf in MapPage.jsx). */
export const beltItems = (b) => [
    {key: 's', label: 'State', children: BELT_STATE[b.state]},
    {key: 'f', label: 'Predicted flow', children: `${fmt(b.flow, 1)}${b.cap ? ` of ${fmt(b.cap)}` : ''} /min`},
    ...b.items.map(([name, v]) => ({key: `i-${name}`, label: name, children: `${fmt(v, 1)} /min`})),
];
