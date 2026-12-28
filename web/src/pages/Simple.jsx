// Simple mode of the Dashboard: an always-on view for a window beside the game or a second monitor. The map takes the
// screen; under it one strip holds the most urgent problem with its "What to do", the next problems (as many as fit)
// and the key figures. Everything fits the window: no page scroll. Problems hidden on the Dashboard (sc-hidden) stay
// hidden here. A click leaves Simple mode and opens the problem in the full Dashboard, or the thing on the full map.
import {worldKey} from '../worldscope.js';
import {useEffect, useMemo, useRef, useState} from 'react';
import {App as AntApp, Button, Empty, Flex, Skeleton, Space, Tooltip, Typography} from 'antd';
import {
    AimOutlined,
    CheckCircleFilled,
    CheckOutlined,
    ExpandOutlined,
    EyeOutlined,
    MinusOutlined,
    PlusOutlined,
    UnorderedListOutlined
} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {C} from '../theme.js';
import {gameState, useCompanion, useStaticLayers} from '../companion.jsx';
import {undoHidden} from '../hidden.js';
import {buildModel, selection, whereOf} from '../model.jsx';
import {Mark, PowerMeter, RefMark, fmt, isRed} from '../common.jsx';
import {useStore} from '../store.js';
import MapCanvas, {prepStatic} from '../map/MapCanvas.jsx';
import {useAreaIcons, useMapDetail} from '../map/areaicon.jsx';
import {useNodeIcons} from '../map/nodeicons.js';
import {useWorldBg} from '../map/worldbg.js';
import {usePins} from '../map/pins.jsx';
import {LAYERS0} from '../shared.js';
import {useWorkList, workGroups} from '../workdata.js';
import SimpleWork, {WORK0} from './SimpleWork.jsx';

const NONE = new Set(); // a stable empty set: a new one per render would redraw the map
const ROW_H = 36; // px per row in the Next list; the list shows as many rows as its box holds

/* Hidden as the Dashboard keeps it: a snooze that has run out no longer hides. */
const isHidden = (h, now) => !!h && !(h.how === 'snoozed' && h.at && h.at <= now);

/* Rows that fit in an element's height, followed as the window resizes. */
function useRowsThatFit(rowH, reserve) {
    const [el, setEl] = useState(null); // a callback ref: the list mounts only once live data is there
    const [n, setN] = useState(3);
    useEffect(() => {
        if (!el) return undefined;
        const ro = new ResizeObserver(([e]) => setN(Math.max(1, Math.floor((e.contentRect.height - reserve) / rowH))));
        ro.observe(el);
        return () => ro.disconnect();
    }, [el, rowH, reserve]);
    return [setEl, n];
}

/* What a click on the Simple map opens in the full map. */
const mapTargetOf = (o) => (!o ? null : o.kind === 'train' ? `train-${o.id}` : o.kind === 'storage' ? `store:${o.id}` : o.kind === 'station' ? `station:${o.name}`
    : o.kind === 'area' ? `area:${o.areaId}` : o.kind === 'machine' && o.area ? `area:${o.area}` : null);

export default function Simple({open}) {
    const c = useCompanion();
    const {live, status} = c;
    const {message} = AntApp.useApp();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const st = useStaticLayers();
    const S = useMemo(() => prepStatic(st), [st]);
    const [hid, setHid] = useStore('sc-hidden', {});
    const [layers] = useStore('sc-map-layers', LAYERS0);
    const [mode] = useStore('sc-map-bg', 'dark');
    const bg = useWorldBg(mode);
    const [wopt, setWopt] = useStore('sc-simple-work', WORK0);
    const [showDone] = useStore('sc-work-show-done', false);
    const [showSug] = useStore('sc-work-show-suggested', true);
    const W = useWorkList(M);
    const workOpenN = useMemo(() => {
        const scope = ['all', 'none', 'rules'].includes(wopt.scope) || W.projects.some((p) => p.id === wopt.scope) ? wopt.scope : 'all';
        const group = scope !== 'all' && wopt.group === 'project' ? 'phase' : wopt.group;
        return workGroups(W, M, {scope, group, showDone, showSug}).open;
    }, [W, M, wopt.scope, wopt.group, showDone, showSug]);
    const workShown = wopt.open === null || wopt.open === undefined ? workOpenN > 0 : !!wopt.open;
    const [pins] = usePins(worldKey(status) || 'default');
    const [detail] = useMapDetail();
    const [areaIcons] = useAreaIcons(worldKey(status) || 'default');
    const nodeIcons = useNodeIcons();
    const L = useMemo(() => new Set(layers), [layers]);
    const canvas = useRef(null);
    const fitted = useRef(false);
    const [nextRef, fit] = useRowsThatFit(ROW_H, 4);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 30000);
        return () => clearInterval(id);
    }, []);

    const list = M.ORDER.filter((i) => !isHidden(hid[i.key], now));
    const top = list[0];
    const s = top ? selection(top.key, M) : null;
    // The top problem's machines or train get the orange ring on the map.
    const ringKey = s ? (s.train ? [s.train.id] : (top.machines || []).map((x) => x.id)).join('|') : '';
    const rings = useMemo(() => (ringKey ? new Set(ringKey.split('|')) : NONE), [ringKey]);

    // The map opens on the whole factory (machines, generators, trains) once the data is there.
    const fitFactory = () => {
        const pts = [...M.machines.map((x) => x.xy), ...M.generators.map((x) => x.xy), ...M.trains.map((x) => x.xy)];
        if (pts.length) canvas.current?.flyTo(pts, 60); else canvas.current?.whole();
    };
    useEffect(() => {
        if (!fitted.current && M.machines.length && canvas.current) {
            fitted.current = true;
            fitFactory();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [M.machines.length]);

    const markTopFixed = () => {
        if (!top) return;
        const next = {...hid, [top.key]: {how: 'fixed'}};
        const undo = undoHidden(hid, next, setHid);
        setHid(next);
        const mk = `simple-fix-${Date.now()}`;
        message.success({
            key: mk, duration: 6,
            content: <span><b>Marked fixed.</b> {top.title}. <Button size="small" type="link" onClick={() => {
                undo();
                message.destroy(mk);
            }}>Undo</Button></span>,
        });
    };

    if (gameState(c) === 'loading') return <div className="simplebody"><Skeleton active paragraph={{rows: 6}}/></div>;
    if (!live || !live.factories) return <div className="simplebody"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                                            description="Game not running."/>
    </div>;

    const next = list.slice(1, 1 + fit);
    const more = list.length - 1 - next.length;
    const Sm = M.summary;
    const p = M.power;
    const mapKey = s ? (s.train ? `train-${s.train.id}` : s.mapKey || (s.machines ? top.key : null)) : null;
    const ruleCol = s && isRed(s.ruleSev || s.sev) ? C.red : C.orange;

    return (
        <div className="simplebody">
            <div className="simplewrap">
                <div className="simplemain">
                    <div className="simplemap" aria-label="Factory map">
                        <MapCanvas ref={canvas} M={M} S={S} layers={L} pins={pins} bg={bg} mode={mode}
                                   detail={detail} areaIcons={areaIcons} icons={nodeIcons}
                                   onlyProblems={false} problemIds={NONE}
                                   ringIds={rings} selId={null} onPick={(o) => {
                            const t = mapTargetOf(o);
                            if (t) open('map', t);
                        }}/>
                        <Space.Compact orientation="vertical" className="mapzoom">
                            <Tooltip title="Zoom in" placement="left"><Button icon={<PlusOutlined/>}
                                                                              aria-label="Zoom in"
                                                                              onClick={() => canvas.current?.zoom(1.5)}/></Tooltip>
                            <Tooltip title="Zoom out" placement="left"><Button icon={<MinusOutlined/>}
                                                                               aria-label="Zoom out"
                                                                               onClick={() => canvas.current?.zoom(1 / 1.5)}/></Tooltip>
                            <Tooltip title="Whole factory" placement="left"><Button icon={<ExpandOutlined/>}
                                                                                    aria-label="Whole factory"
                                                                                    onClick={fitFactory}/></Tooltip>
                        </Space.Compact>
                        {workShown ? null : (
                            <Tooltip title="Show work list" placement="right">
                                <Button className="simplework-show" icon={<UnorderedListOutlined/>}
                                        aria-label="Show the work list"
                                        onClick={() => setWopt({...WORK0, ...wopt, open: true})}>
                                    Work <span className="num sub">{workOpenN}</span>
                                </Button>
                            </Tooltip>
                        )}
                    </div>

                    <div className="simplestrip">
                        <section className="simplecell simple-now" aria-label="Most urgent problem"
                                 onContextMenu={top && s ? withContext([
                                     {key: 'fix', icon: <CheckOutlined/>, label: 'Mark fixed'},
                                     {key: 'dashboard', icon: <EyeOutlined/>, label: 'Open in Dashboard'},
                                     ...(mapKey ? [{key: 'map', icon: <AimOutlined/>, label: 'Show on map'}] : []),
                                 ], (k) => (k === 'fix' ? markTopFixed() : k === 'map' ? open('map', mapKey) : open('dashboard', top.key))) : undefined}>
                            {top && s ? (
                                <>
                                    <Flex align="center" gap={8} className="simplehead">
                                        <Mark sev={top.sev} size={14}/><b>{s.title}</b><RefMark m={s.mark} sev={s.sev}/>
                                        <span className="sub simple-where">{top.plugin ? whereOf(top) : s.where}</span>
                                    </Flex>
                                    {s.rule ? <div className="dact" style={{borderLeftColor: ruleCol}}>
                                        <div className="ktitle">What to do</div>
                                        <div
                                            className="dacttext">{s.rule}</div>
                                    </div> : null}
                                    <Flex gap={8} wrap className="simpleacts">
                                        <Button size="small" icon={<CheckOutlined/>} onClick={markTopFixed}>Mark fixed</Button>
                                        <Button size="small" onClick={() => open('dashboard', top.key)}>Open in
                                            Dashboard</Button>
                                        {mapKey ? <Button size="small" type="primary" icon={<AimOutlined/>}
                                                          onClick={() => open('map', mapKey)}>Show on
                                            map</Button> : null}
                                    </Flex>
                                </>
                            ) : (
                                <Flex align="center" gap={12} style={{height: '100%'}}>
                                    <CheckCircleFilled style={{color: C.text2, fontSize: 28}} aria-hidden="true"/>
                                    <div>
                                        <div className="simple-ok">Nothing needs you</div>
                                        <Typography.Text type="secondary">No power, train or supply problems right
                                            now.</Typography.Text>
                                    </div>
                                </Flex>
                            )}
                        </section>

                        <section className="simplecell simple-next" aria-label="Next problems">
                            <Flex align="center" justify="space-between" className="simplehead">
                                <b>Next</b>{list.length > 1 ?
                                <span className="sub">{list.length - 1} open</span> : null}
                            </Flex>
                            <div className="simplerows" ref={nextRef}>
                                {next.length ? next.map((i) => (
                                    <div key={i.key} className="mrow simple-row" role="button" tabIndex={0}
                                         aria-label={`${i.title}, ${whereOf(i)}. Open in Dashboard`}
                                         onContextMenu={withContext([{
                                             key: 'dashboard',
                                             icon: <EyeOutlined/>,
                                             label: 'Open in Dashboard'
                                         }], () => open('dashboard', i.key))}
                                         onClick={() => open('dashboard', i.key)} onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            open('dashboard', i.key);
                                        }
                                    }}>
                                        <Mark sev={i.sev} size={12}/>
                                        <span className="simple-rowtitle">{i.title}<RefMark m={i.mark}
                                                                                            sev={i.sev}/></span>
                                        <span
                                            className="sub simple-rowwhere">{i.item ? 'Whole factory' : whereOf(i)}</span>
                                        <span className="num">{i.value}</span>
                                    </div>
                                )) : <Typography.Text
                                    type="secondary">{top ? 'Nothing else is open.' : 'Nothing is open.'}</Typography.Text>}
                            </div>
                            {more > 0 ? (
                                <Button type="link" size="small" className="simplemore"
                                        onClick={() => open('dashboard', list[1 + next.length]?.key)}>
                                    {more} more in the Dashboard
                                </Button>
                            ) : null}
                        </section>

                        <section className="simplecell simple-figs" aria-label="Figures">
                            {p ? (
                                <div className="simplepower simplefig-btn" role="button" tabIndex={0}
                                     aria-label="Consumption, open Power"
                                     onClick={() => open('power')}
                                     onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open('power'); } }}>
                                    <Flex justify="space-between" align="baseline"><span
                                        className="ktitle">Consumption</span><span
                                        className="num"><b>{fmt(p.used)}</b> <span
                                        className="sub">/ {fmt(p.cap)} MW</span></span></Flex>
                                    <PowerMeter power={p} compact/>
                                </div>
                            ) : null}
                            {[
                                ['Machines producing', Sm.producing, Sm.machines, () => open('overview')],
                                ['Trains moving', Sm.moving, Sm.trains, () => open('trains')],
                                ['Items short', M.attnShort.length, null, () => open('dashboard')],
                                ['Storage full', Sm.storageFull, Sm.storage, () => open('storage')],
                            ].map(([l, v, of, goTo]) => (
                                <Flex key={l} justify="space-between" align="baseline" className="simplefig simplefig-btn"
                                      role="button" tabIndex={0} aria-label={`${l}, open page`}
                                      onClick={goTo}
                                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goTo(); } }}>
                                    <span className="ktitle">{l}</span><span className="num"><b>{v}</b>{of != null ?
                                    <span className="sub"> / {of}</span> : null}</span>
                                </Flex>
                            ))}
                        </section>
                    </div>
                </div>
                {workShown ?
                    <SimpleWork M={M} open={open} onClose={() => setWopt({...WORK0, ...wopt, open: false})}/> : null}
            </div>
        </div>
    );
}
