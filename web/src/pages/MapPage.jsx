// Map tab: toolbar (search, layers, problems only, key), the map canvas with zoom buttons, scale bar and background
// switch, and a centred details window. Show on map from the Dashboard and Work
// arrives as #/map?show=<target> and rings the target.
import {Suspense, lazy, useEffect, useMemo, useRef, useState} from 'react';
import {
    Alert,
    App as AntApp,
    AutoComplete,
    Badge,
    Button,
    Card,
    Checkbox,
    Collapse,
    Divider,
    Dropdown,
    Empty,
    Flex,
    Grid,
    Input,
    List,
    Segmented,
    Skeleton,
    Space,
    Tooltip,
    Typography,
} from 'antd';
import PageTabs from '../pagetabs.jsx';
import {
    AimOutlined,
    CloseOutlined,
    MedicineBoxOutlined,
    DownloadOutlined,
    DownOutlined,
    EditOutlined,
    ExpandOutlined,
    EyeInvisibleOutlined,
    EyeOutlined,
    LeftOutlined,
    RightOutlined,
    MinusOutlined,
    PlusOutlined,
    PushpinOutlined,
    SearchOutlined,
    UndoOutlined,
    UploadOutlined,
    UserOutlined,
    ZoomInOutlined,
    ZoomOutOutlined,
} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {C} from '../theme.js';
import {HYDRO_NODES, nodesHere} from '../modnodes.js';
import {useCompanion, useStaticLayers} from '../companion.jsx';
import {RULES, buildModel, headingLabel, plural, stateLabel, trainWhere} from '../model.jsx';
import {DetailLead, Mark, RefMark, fmt} from '../common.jsx';
import {useStore} from '../store.js';
import {LAYERS0, duration} from '../shared.js';
import MapCanvas, {
    FILTERS0,
    PIPE_COLOR,
    PURITIES,
    RES,
    TUBE_COLOR,
    cellOf,
    filtersActive,
    nodeResChanges,
    mergeFilters,
    prepStatic,
    problemIdsOf,
    GROUP_NOUN
} from '../map/MapCanvas.jsx';
import {AreaIconModal, useAreaIcons, useMapDetail} from '../map/areaicon.jsx';
import {useWorldBg} from '../map/worldbg.js';
import {useNodeIcons, nodeIconNames} from '../map/nodeicons.js';
import {COLLECT, COLLECT_KINDS, CollectIcon, collectFilterCount} from '../map/collect.jsx';
import {Tabler} from '../tabler.jsx';
import {
    NET_LAYERS,
    ManageNetworks,
    NetworkBlock,
    NewNetwork,
    linesInBox,
    networkOf,
    newNetId,
    optOf,
    resolveNetworks,
    useNetworks
} from '../map/networks.jsx';
import {CategoryPick, ManageCategories, NO_CAT, areaKey, useCategories} from '../map/cats.jsx';
import {DRAW_COLORS, DrawForm, SHAPE_NAMES} from '../map/draw.jsx';
import {hasPin, pinsOf} from '../links.js';
import {TaskBlock, pinTaskCounts} from '../map/tasks.jsx';
import {worldKey} from '../worldscope.js';
import {canWriteBoard} from '../boardstore.js';
import {FloorsPanel} from '../map/floors.jsx';
import {FlowBlock, FlowCauseCard, FlowCauses, FlowKey, FlowSwitch, beltItems, useFlow} from '../map/flow.jsx';
import {livePick, pointsOf, samePick, wayOfGroup, wayOfMachine} from '../map/flowcore.js';

const View3D = lazy(() => import('../map/View3D.jsx')); // three.js stays out of the main chunk
import {
    PIN_KINDS,
    PinForm,
    PinGlyph,
    PinInfo,
    downloadPins,
    mergePins,
    newPinId,
    parsePinsFile,
    usePinUndo,
    usePins
} from '../map/pins.jsx';
import {moved, onMoves} from '../moves.js';

const LAYER_GROUPS = [
    ['Factory', [['machines', 'Machines'], ['generators', 'Generators'], ['extractors', 'Extractors'], ['storage', 'Storage']]],
    ['Transport', [['belts', 'Belts'], ['pipes', 'Pipes'], ['rails', 'Rails'], ['hypertubes', 'Hypertubes'], ['trains', 'Trains'], ['vehicles', 'Vehicles'], ['stations', 'Stations']]],
    ['Power', [['cables', 'Power lines'], ['poles', 'Poles and towers']]],
    ['World', [['nodes', 'Resource nodes'], ['collect', 'Collectibles'], ['areaboxes', 'Area boxes'], ['areas', 'Area names'], ['grid', 'Grid'], ['players', 'Players'], ['pins', 'Pins'], ['drawings', 'Drawings']]],
];

/* Icons for the key (resource nodes, extractors, poles, power lines): the shapes the canvas draws. */
function KeyShape({k}) {
    const s = 18;
    const c = C.text2;
    const P = {fill: C.ground, stroke: c, strokeWidth: 1.5};
    const node = (shape, r, extra) => <g>{shape === 'circle' ?
        <circle cx="9" cy="9" r={r} fill={c}/> : shape === 'diamond' ?
            <polygon points={`9,${9 - r * 1.25} ${9 + r * 1.1},9 9,${9 + r * 1.25} ${9 - r * 1.1},9`}
                     fill={c}/> : shape === 'square' ?
                <rect x={9 - r * 0.9} y={9 - r * 0.9} width={r * 1.8} height={r * 1.8} fill={c}/> :
                <polygon points={`9,${9 - r * 1.2} ${9 + r * 1.1},${9 + r * 0.8} ${9 - r * 1.1},${9 + r * 0.8}`}
                         fill={c}/>}{extra}</g>;
    const body = {
        solid: node('circle', 5),
        liquid: node('diamond', 5),
        gas: node('square', 5),
        geyser: node('tri', 5),
        impure: node('circle', 3),
        normal: node('circle', 4.5),
        pure: node('circle', 4.5, <circle cx="9" cy="9" r="7.3" fill="none" stroke={c} strokeWidth="1"/>),
        miner: node('circle', 5, <circle cx="9" cy="9" r="1.8" fill={C.ground}/>),
        xminer: <g>
            <rect x="2.5" y="2.5" width="13" height="13" rx="3" fill={c}/>
            <path d="M9 5v5.5M6.5 8.5L9 11l2.5-2.5M6 13h6" stroke={C.ink} strokeWidth="1.5" fill="none"
                  strokeLinecap="round" strokeLinejoin="round"/>
        </g>,
        xpump: <g>
            <rect x="2.5" y="2.5" width="13" height="13" rx="3" fill={c}/>
            <path d="M9 4.6c-2 2.4-3 3.8-3 5.2a3 3 0 0 0 6 0c0-1.4-1-2.8-3-5.2z" fill="none" stroke={C.ink}
                  strokeWidth="1.4" strokeLinejoin="round"/>
        </g>,
        pole: <g>
            <circle cx="9" cy="9" r="4.2" {...P} />
            <circle cx="9" cy="9" r="1.3" fill={c}/>
        </g>,
        outlet: <rect x="6" y="6" width="6" height="6" fill={C.text3} stroke={C.ground}/>,
        tower: <g>
            <polygon points="9,2 15,14 3,14" fill={C.ground} stroke={C.text} strokeWidth="2" strokeLinejoin="round"/>
            <path d="M6 10h6M9 6v8" stroke={C.text} strokeWidth="1.3"/>
        </g>,
        low: <path d="M0 9H18" stroke={C.text3} strokeWidth="1.4" strokeDasharray="2 3"/>,
        high: <path d="M0 9H18" stroke={C.text} strokeWidth="2.4" strokeDasharray="8 3.5"/>,
    }[k];
    return <svg width={s} height={s} viewBox="0 0 18 18" aria-hidden="true" style={{flex: 'none'}}>{body}</svg>;
}

/* The game's image of a resource (when downloaded), else its coloured dot. */
function ResIcon({n}) {
    const [bad, setBad] = useState(false);
    if (bad || !nodeIconNames.has(n)) return <span className="nodedot" style={{background: RES[n]}}/>;
    return <img src={`/assets/res/${n.replace(/ /g, '_')}.png`} alt="" width="16" height="16"
                onError={() => setBad(true)} style={{marginRight: 6, verticalAlign: '-3px'}}/>;
}

const KeyGroup = ({title, items}) => (
    <div>
        <div className="ktitle" style={{marginBottom: 6}}>{title}</div>
        <div className="keygrid">{items.map(([k, l]) => <Flex key={k} align="center" gap={6}><KeyShape k={k}/>{l}
        </Flex>)}</div>
    </div>
);

/* Marks for the key: the shapes the canvas draws. */
function KeyMark({sev}) {
    const s = 16;
    const g = {
        producing: <circle cx="8" cy="8" r="4.5" fill={C.text2}/>,
        blocked: <g>
            <circle cx="8" cy="8" r="5" fill="none" stroke={C.text2} strokeWidth="1.6"/>
            <circle cx="8" cy="8" r="1.8" fill={C.text2}/>
        </g>,
        idle: <circle cx="8" cy="8" r="5" fill="none" stroke={C.text3} strokeWidth="1.5" strokeDasharray="2.2 2"/>,
        red: <g>
            <circle cx="8" cy="8" r="7" fill={C.red}/>
            <path d="M9 3.5L5.2 8.8h2.6L7 12.5l3.8-5.3H8.2L9 3.5z" fill={C.ink}/>
        </g>,
        derailed: <g>
            <circle cx="8" cy="8" r="7" fill={C.red}/>
            <path d="M5 5l6 6M11 5l-6 6" stroke={C.ink} strokeWidth="1.8" strokeLinecap="round"/>
        </g>,
        docked: <rect x="3" y="3" width="10" height="10" rx="1.5" fill={C.text3}/>,
        moving: <g>
            <circle cx="8" cy="8" r="6.8" fill={C.surface} stroke={C.text} strokeWidth="1.5"/>
            <rect x="4.5" y="5.8" width="7" height="3.8" rx="1" fill={C.text}/>
            <circle cx="6.2" cy="10.8" r="1" fill={C.text}/>
            <circle cx="9.8" cy="10.8" r="1" fill={C.text}/>
        </g>,
        supply: <g>
            <circle cx="8" cy="8" r="5.5" fill="none" stroke={C.orange} strokeWidth="1.8"/>
            <circle cx="8" cy="8" r="1.8" fill={C.orange}/>
        </g>,
        merged: <g>
            <rect x="2" y="2" width="12" height="12" rx="2.5" fill={C.raised} stroke={C.line}/>
            <circle cx="8" cy="8" r="2.2" fill={C.text2}/>
        </g>,
        pipe: <path d="M0 8H16" stroke={PIPE_COLOR} strokeWidth="2.4"/>,
        tube: <path d="M0 8H16" stroke={TUBE_COLOR} strokeWidth="2.4" strokeDasharray="1.5 3.5"/>,
        hatch: <g>
            <circle cx="8" cy="8" r="7" fill={C.orange}/>
            <rect x="5.4" y="4.8" width="1.8" height="6.4" rx="0.4" fill={C.ink}/>
            <rect x="8.8" y="4.8" width="1.8" height="6.4" rx="0.4" fill={C.ink}/>
        </g>,
    }[sev];
    return <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true"
                style={{flex: 'none', display: 'block'}}>{g}</svg>;
}

const LINE_KIND = {
    belts: 'Conveyor belt',
    pipes: 'Pipeline',
    rails: 'Railway',
    hypertubes: 'Hypertube',
    cables: 'Power line'
};

function infoOf(o, M, S) {
    if (!o) return null;
    const cell = cellOf(o.xy?.[0] ?? 0, o.xy?.[1] ?? 0);
    if (o.kind === 'machine') {
        const np = o.state === 'unpowered';
        return {
            sev: np ? 'red' : o.state,
            mark: np ? '†' : null,
            title: o.name,
            where: `${o.recipe || 'No recipe'} · ${o.area ? M.areaName(o.area) : 'Outside any area'} · ${cell}`,
            rule: np ? RULES.machineNoPower(o) : o.state === 'blocked' ? 'Output is full: nothing after it takes more. Take items out or add storage.' : null,
            items: [{key: 's', label: 'State', children: stateLabel(o.state)}, {
                key: 'p',
                label: 'Productive',
                children: o.prod != null ? `${o.prod}%` : '–'
            }, {key: 'k', label: 'Clock', children: `${o.speed}%`}, {
                key: 'w',
                label: 'Power',
                children: np ? 'None' : `${o.mw} of ${o.maxMw} MW`
            }, {key: 'x', label: 'Position', children: `${fmt(o.xy[0])} m, ${fmt(o.xy[1])} m`}]
        };
    }
    if (o.kind === 'extractor') {
        const np = o.state === 'unpowered';
        return {
            sev: np ? 'red' : o.state,
            mark: np ? '†' : null,
            title: o.name,
            where: `${o.recipe || 'Extractor'} · ${cell}`,
            rule: np ? RULES.machineNoPower(o) : null,
            items: [{key: 's', label: 'State', children: stateLabel(o.state)}, ...(o.maxRate ? [{
                key: 'o',
                label: 'Output',
                children: `${fmt(o.rate, 1)} of ${fmt(o.maxRate, 1)} /min ${o.recipe || ''}`.trim()
            }] : []), {
                key: 'p',
                label: 'Productive',
                children: o.prod != null ? `${o.prod}%` : '–'
            }, ...(o.speed ? [{
                key: 'c',
                label: <Tooltip title="The machine's overclock setting. 100% is the normal rate."><span tabIndex={0}>Clock speed</span></Tooltip>,
                children: `${o.speed}%`
            }] : []), ...(o.shards ? [{key: 'h', label: 'Power shards', children: o.shards}] : []), {
                key: 'w',
                label: 'Power',
                children: np ? 'None' : `${o.mw} of ${o.maxMw} MW`
            }, {key: 'x', label: 'Position', children: `${fmt(o.xy[0])} m, ${fmt(o.xy[1])} m`}]
        };
    }
    if (o.kind === 'switch') {
        return {
            sev: null,
            title: o.name || (o.priority ? 'Priority power switch' : 'Power switch'),
            where: `${o.priority ? `Priority power switch${o.priorityNo != null ? ` ${o.priorityNo}` : ''}` : 'Power switch'} · ${cell}`,
            items: [{
                key: 's',
                label: 'State',
                children: o.on ? 'On: the two sides are joined' : 'Off: the two sides are apart'
            }, {key: 'a', label: 'Side A', children: o.sideA != null ? `Circuit ${o.sideA}` : '–'}, {
                key: 'b',
                label: 'Side B',
                children: o.sideB != null ? `Circuit ${o.sideB}` : '–'
            }, {key: 'x', label: 'Position', children: `${fmt(o.xy[0])} m, ${fmt(o.xy[1])} m`}]
        };
    }
    if (o.kind === 'generator') {
        return {
            sev: o.state === 'producing' ? 'producing' : 'idle',
            title: o.name,
            where: cell,
            rule: o.state === 'producing' ? null : 'No fuel. Feed it or retire it.',
            items: [{key: 'l', label: 'Load', children: `${o.load}%`}, {
                key: 'c',
                label: 'Capacity',
                children: `${o.cap} MW`
            }, {key: 'x', label: 'Position', children: `${fmt(o.xy[0])} m, ${fmt(o.xy[1])} m`}]
        };
    }
    if (o.kind === 'storage') {
        return {
            sev: o.full ? 'blocked' : 'idle',
            title: o.full ? 'Storage container, full' : 'Storage container',
            where: `${o.area ? M.areaName(o.area) : 'Outside any area'} · ${cell}`,
            items: [{key: 'u', label: 'Slots used', children: `${o.used} of ${o.slots}`}, {
                key: 'c',
                label: 'Holds',
                children: (o.contents || []).join(', ') || 'Empty'
            }]
        };
    }
    if (o.kind === 'vehicle') {
        const label = {moving: 'Moving', docked: 'Docked', stuck: 'Stuck', nofuel: 'No fuel', idle: 'Parked'}[o.state];
        return {
            sev: o.state === 'moving' ? 'producing' : o.state === 'stuck' ? 'hatch' : o.state === 'nofuel' ? 'blocked' : 'docked',
            title: o.name,
            where: o.route ? `${o.route} · ${cell}` : cell,
            rule: o.state === 'stuck' ? 'Stuck. Check for a blocked path near its next stop.' : o.state === 'nofuel' ? 'No fuel. Load fuel into it or add a supply at its stop.' : null,
            items: [{key: 's', label: 'State', children: label}, {key: 'v', label: 'Speed', children: `${o.speed} km/h`},
                ...(o.nextName ? [{key: 'n', label: 'Next stop', children: o.nextName}] : [])],
        };
    }
    if (o.kind === 'train') {
        const st = o.derailed ? 'derailed' : o.saved ? 'saved' : o.speed > 0 ? 'moving' : o.docked ? 'docked' : o.manual ? 'saved' : 'stopped';
        const sev = {derailed: 'derailed', stopped: 'hatch', docked: 'docked', saved: 'docked', moving: 'producing'}[st];
        return {
            sev,
            mark: st === 'stopped' ? '§' : st === 'derailed' ? '‡' : null,
            title: o.name,
            where: o.to ? `To ${o.to} · ${cell}` : cell,
            rule: st === 'stopped' ? RULES.stopped : st === 'derailed' ? RULES.derailed : null,
            items: [{
                key: 's',
                label: 'State',
                children: {derailed: 'Derailed', stopped: 'Stopped', docked: 'Docked', saved: 'Parked', moving: 'Moving'}[st]
            }, ...(o.saved ? [] : [{key: 'v', label: 'Speed', children: `${Math.round(o.speed)} km/h`}]), {
                key: 't',
                label: headingLabel(o),
                children: o.to || 'Unknown'
            }]
        };
    }
    if (o.kind === 'station') {
        const n = M.trains.filter((t) => t.to === o.name).length;
        return {
            sev: null,
            title: o.name,
            where: `Train station · ${cell}`,
            items: [{key: 'h', label: 'Trains heading here', children: `${n}`}]
        };
    }
    if (o.kind === 'node') {
        const same = S?.nodes?.filter((n) => n.type === o.type) || [];
        const hydro = /^Water (Dam|Turbine) Node$/.test(o.type);
        const geyser = o.type === 'Geyser';
        const title = hydro || geyser ? o.type : `${o.type} ${o.nodeType === 'Fracking Satellite' ? 'fracking satellite' : 'node'}`;
        return {
            sev: null, title, where: `${o.purity} purity · ${cell}`, node: true,
            items: [{key: 'p', label: 'Purity', children: o.purity}, {
                key: 'u',
                label: 'Miner',
                children: o.used ? 'Yes' : 'None yet'
            }, {key: 'k', label: 'Kind', children: o.nodeType || 'Node'},
                ...(o.form && o.form !== 'Invalid' ? [{key: 'f', label: 'Form', children: o.form}] : []), {
                    key: 'x',
                    label: 'Position',
                    children: `${fmt(o.xy[0])} m, ${fmt(o.xy[1])} m`
                },
                ...(same.length ? [{
                    key: 's',
                    label: `All ${o.type}`,
                    children: `${plural(same.length, "node", "nodes")}, ${same.filter((n) => !n.used).length} without a miner`
                }] : [])]
        };
    }
    if (o.kind === 'collect') {
        const k = COLLECT[o.type];
        const left = (S?.collect || []).filter((c) => c.type === o.type && !c.looted).length;
        const pod = o.type === 'dropPod';
        const state = o.looted ? 'Looted' : o.opened ? 'Opened, not looted' : 'Closed';
        const needs = [o.need ? `${o.need.amount} ${o.need.item}` : null, o.powerMw ? `${o.powerMw} MW` : null].filter(Boolean).join(', ');
        const near = nearestPlayer(o.xy, M.players);
        return {
            sev: null, title: o.name, where: `${pod ? state : 'Not collected'} · ${cell}`,
            items: [
                ...(pod ? [{key: 'st', label: 'State', children: state},
                    ...(needs && !o.looted ? [{key: 'n', label: 'To open', children: needs}] : [])] : []),
                ...(o.z != null ? [{key: 'z', label: 'Height', children: `${fmt(o.z)} m`}] : []),
                {key: 'x', label: 'Position', children: `${fmt(o.xy[0])} m, ${fmt(o.xy[1])} m`},
                ...(near ? [{key: 'd', label: `From ${near.p.name || 'player'}`, children: `${fmt(near.d)} m`}] : []),
                {key: 'l', label: pod ? 'Not looted' : 'Left on the map', children: `${left} ${left === 1 ? k.name : k.short}`},
            ]
        };
    }
    if (o.kind === 'pole') return {
        sev: null,
        title: o.name,
        where: `${o.form === 'tower' ? 'Power tower' : o.form === 'outlet' ? 'Wall outlet' : 'Power pole'} · ${cell}`,
        items: [{key: 'x', label: 'Position', children: `${fmt(o.xy[0])} m, ${fmt(o.xy[1])} m`}]
    };
    if (o.kind === 'entrance') return {
        sev: null,
        title: 'Hypertube entrance',
        where: cell,
        items: [{key: 'x', label: 'Position', children: `${fmt(o.xy[0])} m, ${fmt(o.xy[1])} m`}]
    };
    if (o.kind === 'player') return {
        sev: null,
        title: o.name,
        where: `Player · ${cell}`,
        items: [{key: 'h', label: 'Health', children: o.hp != null ? `${Math.round(o.hp)}%` : '–'},
            ...(o.totalMs != null ? [{key: 't', label: 'Play time today', children: duration(o.todayMs)},
                {key: 'all', label: 'All time', children: duration(o.totalMs)}] : []), {
            key: 'x',
            label: 'Position',
            children: `${fmt(o.xy[0])} m, ${fmt(o.xy[1])} m`
        }]
    };
    if (o.kind === 'line') {
        const a = [o.p[0], o.p[1]];
        const b = [o.p[o.p.length - 2], o.p[o.p.length - 1]];
        if (o.flow != null) return {
            sev: null, title: o.name, where: `${LINE_KIND.belts} · ${cellOf(...(o.at || a))}`, line: 'belts',
            items: [...beltItems(o), {key: 'l', label: 'Length', children: `${fmt(o.len)} m`}]
        };
        return {
            sev: null, title: o.name, where: `${LINE_KIND[o.layer]} · ${cellOf(...(o.at || a))}`, line: o.layer,
            items: [{key: 'l', label: 'Length', children: `${fmt(o.len)} m`}, ...(o.ipm ? [{
                key: 'i',
                label: 'Capacity',
                children: `${fmt(o.ipm)} items/min`
            }] : []),
                {key: 'a', label: 'From', children: `${cellOf(...a)} · ${fmt(a[0])}, ${fmt(a[1])} m`}, {
                    key: 'b',
                    label: 'To',
                    children: `${cellOf(...b)} · ${fmt(b[0])}, ${fmt(b[1])} m`
                }]
        };
    }
    if (o.kind === 'cluster') {
        const areas = new Set(o.items.map((x) => x.area).filter(Boolean));
        const types = countBy(o.items, 'name');
        return {
            sev: null,
            title: `${o.n} ${GROUP_NOUN[o.group][1]}`,
            where: `${areas.size === 1 ? M.areaName([...areas][0]) : areas.size ? `${areas.size} areas` : 'Outside any area'} · ${cell}`,
            items: types.length > 1 || types[0]?.[0] ? types.map(([v, , n]) => ({key: v || 'o', label: v || 'Storage container', children: `${n}`})) : [],
            zoom: true
        };
    }
    if (o.kind === 'pcluster') {
        return {
            sev: o.list.some((q) => q.red) ? 'red' : o.list.every((q) => q.type === 'backed') ? 'blocked' : 'orange',
            title: `${o.list.length} problems`,
            where: cell,
            problems: o.list,
            zoom: true
        };
    }
    if (o.kind === 'problem') {
        const q = o.problem;
        const d = q.doc || q.docs[0];
        const ids = new Set(q.ids);
        const backed = q.type === 'backed';
        return {
            sev: backed ? 'blocked' : d.sev,
            mark: backed ? null : d.mark,
            title: q.title,
            where: `${q.where} · ${cell}`,
            rule: d.rule,
            ruleSev: backed ? 'blocked' : d.sev,
            items: backed ? q.docs.slice(0, 6).map((x) => ({key: x.key, label: x.item || x.title, children: x.where}))
                : d.loss ? [{key: 'l', label: 'Lost', children: d.loss}] : [],
            machines: M.machines.filter((x) => ids.has(x.id)),
            doctor: d.key,
            zoom: true
        };
    }
    if (o.kind === 'area') {
        const a = M.areaById[o.areaId];
        if (!a) return null;
        const c = [(a.box[0] + a.box[2]) / 2, (a.box[1] + a.box[3]) / 2];
        return {
            sev: a.counts?.unpowered ? 'red' : null,
            title: a.name,
            where: `${a.role === 'power' ? `${a.generators} generators` : `${a.machines} machines`} · ${cellOf(c[0], c[1])}`,
            rule: (a.tasks || []).find((t) => t.phase === 'fix')?.text,
            items: [{
                key: 'p',
                label: 'Productive',
                children: a.pct == null ? 'None producing' : `${a.pct}%`
            }, {key: 'w', label: 'Power', children: `${fmt(a.mw)} MW, max consumption ${fmt(a.peakMw)} MW`}],
            box: [[a.box[0], a.box[1]], [a.box[2], a.box[3]]],
            machines: M.machinesOf(a.id)
        };
    }
    return null;
}

/* Edit on a factory area's card: your own name, and a box you draw on the map (two clicks). Machines inside the box
   count as that factory. Saved in the companion's settings per world (POST /api/areas/edit), remembered by where the
   area sits, so it survives reloads and new machines. Reset brings back the made-up name and box. */
const postAreaEdit = (body) => fetch('/api/areas/edit', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
}).then(async (r) => {
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `${r.status}`);
    return r.json();
});

function AreaEditBlock({area, onDrawBox, onSaved, message}) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState(area.name);
    useEffect(() => setName(area.name), [area.name]);
    const anchor = area.edited ? {x: area.edited.x, y: area.edited.y} : {x: area.x, y: area.y};
    const send = (body, ok) => postAreaEdit({...anchor, ...body})
        .then(() => {
            onSaved(anchor);
            if (ok) message.success(ok);
        })
        .catch((e) => message.error(`Could not change the area: ${e.message}.`));
    if (!open) {
        return (
            <Flex gap={8} wrap style={{marginTop: 12}}>
                <Button size="small" icon={<EditOutlined/>} onClick={() => setOpen(true)}>Edit area</Button>
                {area.edited ? <Button size="small" onClick={() => send({reset: true}, 'Area back to how the app sees it.')}>Reset</Button> : null}
            </Flex>
        );
    }
    return (
        <div className="dlist" style={{marginTop: 12}}>
            <div className="ktitle">Edit area</div>
            <Flex vertical gap={8}>
                <Input value={name} maxLength={60} aria-label="Area name" placeholder="Name"
                       onChange={(e) => setName(e.target.value)}
                       onPressEnter={() => send({name}, 'Name saved.')}/>
                <Flex gap={8} wrap>
                    <Button size="small" type="primary" onClick={() => send({name}).then(() => setOpen(false))}>Save name</Button>
                    <Button size="small" onClick={() => onDrawBox(anchor, name)}>Draw a new box</Button>
                    <Button size="small" onClick={() => setOpen(false)}>Close</Button>
                </Flex>
                <Typography.Text type="secondary" style={{fontSize: 12}}>
                    Draw a new box with two clicks on the map. Machines inside it count as this factory.
                </Typography.Text>
            </Flex>
        </div>
    );
}

/* The machines of an area or problem: the first SHOWN, then Show all, so a big factory's list stays short. */
const SHOWN = 6;

function MachinesBlock({machines, starved, onPick}) {
    const [all, setAll] = useState(false);
    const list = all ? machines : machines.slice(0, SHOWN);
    return (
        <div className="dlist">
            <div className="ktitle">Machines <b className="num">{machines.length}</b></div>
            <List size="small" dataSource={list} renderItem={(m) => (
                        <List.Item key={m.id} className="mrow" role="button" tabIndex={0} onClick={() => onPick(m)}
                                   onKeyDown={(e) => {
                                       if (e.key === 'Enter' || e.key === ' ') {
                                           e.preventDefault();
                                           onPick(m);
                                       }
                                   }} onContextMenu={withContext([{
                            key: 'show',
                            icon: <AimOutlined/>,
                            label: 'Show on map'
                        }], () => onPick(m))}>
                            <Flex align="center" gap={10} style={{width: '100%', minWidth: 0}}><Mark
                                sev={m.state === 'unpowered' ? 'red' : m.state === 'producing' && starved ? 'idle' : m.state}
                                size={10}/><span style={{flex: 1}}>{m.name}</span><span
                                className="sub">{m.recipe}</span></Flex>
                        </List.Item>
            )}/>
            {machines.length > SHOWN ? (
                <Button size="small" type="link" style={{paddingInline: 0}} onClick={() => setAll(!all)}>
                    {all ? 'Show fewer' : `Show all ${machines.length}`}
                </Button>
            ) : null}
        </div>
    );
}

/* The problems merged into one mark: a row each, picking one flies to it. */
function ProblemsBlock({list, onPick}) {
    return (
        <div className="dlist">
            <List size="small" dataSource={list} renderItem={(q) => (
                <List.Item key={q.key} className="mrow" role="button" tabIndex={0} onClick={() => onPick(q)}
                           onKeyDown={(e) => {
                               if (e.key === 'Enter' || e.key === ' ') {
                                   e.preventDefault();
                                   onPick(q);
                               }
                           }} onContextMenu={withContext([{
                    key: 'show', icon: <AimOutlined/>, label: 'Show on map'
                }], () => onPick(q))}>
                    <Flex align="center" gap={10} style={{width: '100%', minWidth: 0}}><Mark
                        sev={q.red ? 'red' : q.type === 'backed' ? 'blocked' : 'orange'} size={10}/><span
                        style={{flex: 1}}>{q.title}</span><span className="sub">{q.where}</span></Flex>
                </List.Item>
            )}/>
        </div>
    );
}

function MapInfo({limited, o, M, S, onClose, onPick, go, onOnly, onOnlyCollect, onNext, tasks, floors, onZoom, onProblem, onIcon, flow, flowCause}) {
    const s = infoOf(o, M, S);
    if (!s) return null;
    if (flowCause) s.rule = null; // the simulator's cause says what to do
    // Same verdict as the problem list (model.jsx 'starved'): a machine in a starved area is not shown as producing.
    const area = o.kind === 'area' ? M.areaById[o.areaId] : null;
    const starved = !!(area && area.pct != null && area.pct < 50 && area.starved);
    return (<>
        <Card size="small" variant="borderless" className="mapinfo detail"
              title={<Flex align="center" gap={8}>{s.sev ? <Mark sev={s.sev}/> : s.node ?
                  <ResIcon n={o.type}/> : s.line ? <span className="linedot"
                                                         style={{background: s.line === 'pipes' ? PIPE_COLOR : s.line === 'hypertubes' ? TUBE_COLOR : C.text2}}/> : null}{s.title}<RefMark
                  m={s.mark} sev={s.sev}/></Flex>}
              onContextMenu={withContext([
                  ...(o.kind === 'train' ? [{key: 'trains', icon: <AimOutlined/>, label: 'Open in Transport'}] : []),
                  {key: 'close', icon: <CloseOutlined/>, label: 'Close details'},
              ], (key) => {
                  if (key === 'trains') go('trains'); else onClose();
              })}
              extra={<Button size="small" type="text" aria-label="Close details" icon={<CloseOutlined/>}
                             onClick={onClose}/>}>
            {flow ? <><div className="dlead"><div className="dwhere">{s.where}</div></div>{flow}<DetailLead s={{...s, where: null}}/></> : <DetailLead s={s}/>}
            {s.problems ? <ProblemsBlock list={s.problems} onPick={onProblem}/> : null}
            {s.zoom || s.box || s.doctor ? <Flex gap={8} wrap style={{marginTop: 12}}>
                {s.zoom ? <Button size="small" icon={<ZoomInOutlined/>} onClick={() => onZoom(o)}>Zoom in</Button> : null}
                {s.box ? <Button size="small" icon={<ZoomInOutlined/>} onClick={() => onZoom(o, s.box)}>Zoom to area</Button> : null}
                {s.box && canWriteBoard() ? <Button size="small" onClick={onIcon}>Change icon</Button> : null}
                {o.kind === 'area' && !limited ? <Button size="small" onClick={() => go('rebuild', o.areaId)}>Rebuild</Button> : null}
                {s.doctor ? <Button size="small" icon={<MedicineBoxOutlined/>} onClick={() => go('doctor', s.doctor)}>Open
                    in Doctor</Button> : null}
            </Flex> : null}
            {s.machines?.length ? <MachinesBlock key={o.kind + (o.id ?? o.areaId ?? '')} machines={s.machines} starved={starved}
                                                 onPick={onPick}/> : null}
            {tasks}
            {o.kind === 'vehicle' ? <Button size="small" style={{marginTop: 12}} onClick={() => go('trains')}>Open in Transport</Button> : null}
            {o.kind === 'train' ? <Button size="small" style={{marginTop: 12}} onClick={() => go('trains')}>Open in
                Transport</Button> : null}
            {o.kind === 'node' ? <Button size="small" style={{marginTop: 12}} onClick={() => onOnly(o.type)}>Show
                only {o.type} nodes</Button> : null}
            {o.kind === 'collect' ? <Flex gap={8} wrap style={{marginTop: 12}}>
                <Button size="small" icon={<AimOutlined/>} onClick={() => onNext(o)}>Next nearest</Button>
                <Button size="small" onClick={() => onOnlyCollect(o.type)}>Show only {COLLECT[o.type].short}</Button>
            </Flex> : null}
        </Card>
        {floors}
    </>);
}

/* What Show on map opens: an issue key (np-A9, starved-A1, train-<id>, short-<item>, doc-<diagnosis>), area:<id>, trains, or an alert (JSON). */
function showTarget(show, M) {
    if (!show) return null;
    const mk = (ids, pts, text, pick) => ({ids: new Set(ids), pts, text, pick});
    if (show === 'vehicles') return mk(M.vehicles.map((v) => v.id), M.vehicles.map((v) => v.xy), `Showing all ${M.vehicles.length} vehicles.`);
    if (show.startsWith('vehicle-')) {
        const v = M.vehicles.find((x) => x.id === show.slice(8));
        return v ? mk([v.id], [v.xy], `${v.name}${v.route ? `: ${v.route}` : ''}.`, {...v, kind: 'vehicle'}) : null;
    }
    if (show === 'trains') return mk(M.trains.map((t) => t.id), M.trains.map((t) => t.xy), `Showing all ${M.trains.length} trains.`);
    if (show.startsWith('{')) {
        let a;
        try {
            a = JSON.parse(show);
        } catch {
            return null;
        }
        const t = a.target || {};
        if (t.type === 'player') return showTarget(`player:${t.id}`, M);
        if (t.type === 'trains') {
            const tr = M.trains.find((x) => x.id === t.id || x.name === t.id);
            return tr ? mk([tr.id], [tr.xy], a.title || `${tr.name}`, {
                ...tr,
                kind: 'train'
            }) : mk(M.trains.map((x) => x.id), M.trains.map((x) => x.xy), a.title || 'Trains');
        }
        if (t.type === 'storage') {
            const s = M.storage.find((x) => x.id === t.id);
            return s ? mk([s.id], [s.xy], a.title || 'Storage', {...s, kind: 'storage'}) : null;
        }
        if (t.type === 'circuit') {
            const cs = new Set(t.circuits || [t.id]);
            const ms = M.machines.filter((x) => cs.has(x.circuit));
            const gs = M.generators.filter((x) => cs.has(x.circuit));
            const pts = [...ms.map((x) => x.xy), ...gs.map((x) => x.xy)];
            return pts.length ? mk(ms.map((x) => x.id), pts, `${a.title || 'Circuit'}: ${plural(ms.length, 'machine', 'machines')} on it.`) : null;
        }
        return null;
    }
    if (show.startsWith('player:')) {
        const key = show.slice(7);
        const p = M.players.find((x) => x.online && x.id === key) || M.players.find((x) => x.online && x.name === key);
        return p ? mk([], [p.xy], `${p.name}.`, {...p, id: `player-${p.id || p.name}`, kind: 'player'}) : null;
    }
    if (show.startsWith('ids:')) {
        // Machines, containers and extractors by id (Resources > Where it is).
        const want = new Set(show.slice(4).split(','));
        const hit = [...M.machines, ...M.generators, ...M.extractors, ...M.storage].filter((x) => want.has(x.id));
        return hit.length ? mk(hit.map((x) => x.id), hit.map((x) => x.xy), `Showing ${plural(hit.length, 'place', 'places')}.`) : null;
    }
    if (show.startsWith('store:')) {
        const st = M.storage.find((x) => x.id === show.slice(6));
        return st ? mk([st.id], [st.xy], `Storage in ${M.areaName(st.area)}: ${st.used} of ${st.slots} slots used.`, {
            ...st,
            kind: 'storage'
        }) : null;
    }
    if (show.startsWith('station:')) {
        const s = M.stations.find((x) => x.name === show.slice(8));
        if (!s) return null;
        return mk([], [s.xy], `${s.name} station.`, {...s, id: `st-${s.name}`, kind: 'station'});
    }
    if (/^(fuse|battery)-/.test(show)) {
        const i = M.issues.find((x) => x.key === show);
        if (!i) return null;
        const gs = M.generators.filter((g) => (i.circuit.circuits || [i.circuit.id]).includes(g.circuit));
        const pts = [...i.machines.map((x) => x.xy), ...gs.map((g) => g.xy)];
        return pts.length ? mk(i.machines.map((x) => x.id), pts, `${i.title} on circuit ${i.circuit.id}: ${plural(i.machines.length, 'machine', 'machines')} on it.`) : null;
    }
    if (show.startsWith('plugin:')) {
        const i = M.issues.find((x) => x.key === show);
        return i?.machines.length ? mk(i.machines.map((x) => x.id), i.machines.map((x) => x.xy), `${i.title}: ${plural(i.machines.length, 'machine', 'machines')}.`) : null;
    }
    if (show.startsWith('doc-')) {
        const d = M.doctor.find((x) => 'doc-' + x.key === show);
        if (!d) return null;
        const pts = M.docPoints(d);
        return pts.length ? mk(d.machines.map((x) => x.id), pts, `${d.title}: ${d.areaName}, ${d.where}.`) : null;
    }
    const train = show.startsWith('train-') ? M.trains.find((t) => `train-${t.id}` === show) : null;
    if (train) return mk([train.id], [train.xy], `${trainWhere(train)}.`, {...train, kind: 'train'});
    const pre = show.match(/^(np|starved|area)[-:](.+)$/);
    if (pre) {
        const a = M.areaById[pre[2]];
        if (!a) return null;
        const ms = pre[1] === 'np' ? M.machinesOf(a.id, 'unpowered') : M.machinesOf(a.id);
        const c = [(a.box[0] + a.box[2]) / 2, (a.box[1] + a.box[3]) / 2];
        return mk(ms.map((x) => x.id), ms.length ? ms.map((x) => x.xy) : [c], pre[1] === 'np' ? `${plural(ms.length, 'machine', 'machines')} without power in ${a.name}.` : `${a.name}: ${plural(ms.length, 'machine', 'machines')}.`, {
            ...a,
            id: `area-${a.id}`,
            areaId: a.id,
            kind: 'area'
        });
    }
    if (show.startsWith('short-')) {
        const name = show.slice(6);
        const ms = M.machines.filter((x) => x.recipe === name);
        return ms.length ? mk(ms.map((x) => x.id), ms.map((x) => x.xy), `${name} is made here by ${plural(ms.length, 'machine', 'machines')}.`) : null;
    }
    return null;
}

const STATE_NAMES = {
    producing: 'Producing',
    blocked: 'Backed up',
    idle: 'Idle',
    unpowered: 'No power',
    paused: 'Paused',
    off: 'Off'
};
const flip = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/* Filter checkboxes: ticked = shown. The saved lists hold what is hidden, so new types and states show by default. */

/* All / None next to a group title: one click shows or hides the whole group. */
function AllNone({onAll, onNone, label}) {
    return (
        <span className="allnone"><Button size="small" type="text" onClick={onAll}
                                          aria-label={`Show all ${label}`}>All</Button><span aria-hidden="true">|</span><Button
            size="small" type="text" onClick={onNone} aria-label={`Hide all ${label}`}>None</Button></span>
    );
}

function ShownList({options, hidden, onChange, render, title}) {
    const keys = options.map((o) => o[0]);
    return (
        <Flex vertical gap={2} className="fltlist">
            {title != null ? <Flex justify="space-between" align="center" style={{marginBottom: 2}}>
                <div className="ktitle" style={{margin: 0}}>{title}</div>
                <AllNone label={String(title).toLowerCase()}
                         onAll={() => onChange(hidden.filter((h) => !keys.includes(h)))}
                         onNone={() => onChange([...new Set([...hidden, ...keys])])}/></Flex> : null}
            {options.map(([v, label, n]) => (
                <Checkbox key={v} checked={!hidden.includes(v)}
                          onChange={() => onChange(flip(hidden, v))}>{render ? render(v, label) : label}{n != null ?
                    <span className="sub"> {n}</span> : null}</Checkbox>
            ))}
        </Flex>
    );
}

/** The online player (else any) nearest to a point, with the distance in metres. */
function nearestPlayer(xy, players) {
    const online = players.filter((p) => p.online);
    let best = null;
    for (const p of online.length ? online : players) {
        const d = Math.hypot(p.xy[0] - xy[0], p.xy[1] - xy[1]);
        if (!best || d < best.d) best = {p, d};
    }
    return best;
}

/** The nearest collectible of a kind to a point that is not looted, leaving out the ids in `skip`. */
function nearestCollect(list, type, xy, skip) {
    let best = null;
    let bd = Infinity;
    for (const c of list) {
        if (c.type !== type || c.looted || skip.has(c.id)) continue;
        const d = Math.hypot(c.xy[0] - xy[0], c.xy[1] - xy[1]);
        if (d < bd) {
            bd = d;
            best = c;
        }
    }
    return best;
}

function countBy(list, key) {
    const m = new Map();
    for (const o of list) m.set(o[key], (m.get(o[key]) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([v, n]) => [v, v, n]);
}

function scaleBar(scale) {
    const step = [10, 25, 50, 100, 250, 500, 1000, 2000, 5000].find((s) => s * scale >= 70) || 5000;
    return {px: step * scale, label: step >= 1000 ? `${step / 1000} km` : `${step} m`};
}

/** The scale bar. `setRef.current(scale)` redraws it alone. */
function ScaleBar({initial, setRef}) {
    const [scale, setScale] = useState(initial);
    useEffect(() => {
        setRef.current = setScale;
        return () => {
            setRef.current = null;
        };
    }, [setRef]);
    const sb = scaleBar(scale);
    return <>
        <div className="bar" style={{width: sb.px}}/>
        <span>{sb.label}</span>
    </>;
}

const NONE = new Set(); // one empty set: a new one per render would draw the map again

export default function MapPage({go}) {
    const screens = Grid.useBreakpoint();
    const narrow = !screens.lg;
    const {live, status, limited} = useCompanion();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const st = useStaticLayers();
    const S = useMemo(() => prepStatic(st), [st]);
    const [layers, setLayers] = useStore('sc-map-layers', LAYERS0);
    // Pipes and hypertubes are new: a layer list saved before they existed gets them once.
    useEffect(() => {
        if (localStorage.getItem('sc-map-layers-v') !== '5') {
            localStorage.setItem('sc-map-layers-v', '5');
            setLayers([...new Set([...layers, 'pipes', 'hypertubes', 'extractors', 'areaboxes', 'drawings'])]);
        } // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const [mode, setMode] = useStore('sc-map-bg', 'dark');
    const [onlyProblems, setOnlyProblems] = useStore('sc-map-only-problems', false);
    const [view3dOn, setView3d] = useStore('sc-map-3d', false);
    const [fltRaw, setFlt] = useStore('sc-map-filters', FILTERS0);
    const flt = useMemo(() => mergeFilters(fltRaw), [fltRaw]);
    const [savedView, setSavedView] = useStore('sc-map-view', null);
    const viewSave = useRef(0);
    const viewNow = useRef(null);
    viewNow.current = savedView;
    const saveView = (v) => {
        const n = {cx: Math.round(v.cx), cy: Math.round(v.cy), scale: +v.scale.toFixed(5)};
        const o = viewNow.current;
        if (o?.cx !== n.cx || o.cy !== n.cy || o.scale !== n.scale) setSavedView(n);
    };
    const [pickedAt, setPicked] = useState(null);
    // Floors of a factory shown on the map (the rest is dimmed); kept while you pick machines inside that factory.
    const [floorPick, setFloorPick] = useState({area: null, ids: []});
    useEffect(() => {
        if (floorPick.area == null) return;
        if (!pickedAt || (pickedAt.kind === 'area' && pickedAt.areaId !== floorPick.area)) setFloorPick({area: null, ids: []});
    }, [pickedAt, floorPick.area]);
    const floorIds = useMemo(() => {
        const a = floorPick.area != null ? M.areaById[floorPick.area] : null;
        if (!a || !floorPick.ids.length) return null;
        return new Set((a.levels || []).filter((f) => floorPick.ids.includes(f.id)).flatMap((f) => f.ids));
    }, [floorPick, M]);
    const scaleEl = useRef(null); // the scale bar follows the zoom by itself: rendering the whole page on every step made zooming stutter
    const hoverEl = useRef(null); // the cursor readout is written straight to the DOM: a React render per mouse move made dragging slow
    const [anchorEl, setAnchorEl] = useState(null); // the pin form, pinned to its map point by the canvas
    const [q, setQ] = useState('');
    const bg = useWorldBg(mode);
    const nodeIcons = useNodeIcons();
    const [detail] = useMapDetail();
    const [iconArea, setIconArea] = useState(null); // the area whose icon window is open
    const canvas = useRef(null);
    const initialShow = useMemo(() => {
        const qs = window.location.hash.split('?')[1] || '';
        return new URLSearchParams(qs).get('show');
    }, []);
    const [target, setTarget] = useState(() => showTarget(initialShow, M));
    const targetApplied = useRef(false);
    const L = useMemo(() => new Set(layers), [layers]);
    const {message: msg} = AntApp.useApp();
    const world = worldKey(status) || 'default';
    const [pins, setPins] = usePins(world);
    const CATS = useCategories(world);
    const [areaIcons, setAreaIcon] = useAreaIcons(world);
    const N = useNetworks(world);
    const [manageNets, setManageNets] = useState(false);
    const machinePts = useMemo(() => [...M.machines, ...M.generators, ...M.extractors, ...M.storage].map((x) => x.xy), [M]);
    const netCtx = useMemo(() => ({machines: machinePts, switches: M.switches}), [machinePts, M.switches]);
    const resolvedNets = useMemo(() => resolveNetworks(S, N.nets, netCtx), [S, N.nets, netCtx]);
    // Editing a network by hand: its lines are a set you add to and remove from; Done saves it as a custom network.
    const [edit, setEdit] = useState(null); // { id, name, color, layer, lines: Set, flags, original }
    const [newNet, setNewNet] = useState(false);
    const editLines = useMemo(() => (edit ? [...edit.lines].map((id) => S.lineById?.get(id)).filter(Boolean) : []), [edit, S]);
    const netDraw = useMemo(() => {
        const shown = resolvedNets.filter((n) => !N.hidden.includes(n.id) && n.id !== edit?.id);
        return edit && editLines.length ? [...shown, {
            id: edit.id,
            name: edit.name,
            color: edit.color,
            layer: edit.layer,
            lines: editLines,
            at: [0, 0]
        }] : shown;
    }, [resolvedNets, N.hidden, edit, editLines]);
    const editToggle = (l) => setEdit((e) => {
        if (!e || l.layer !== e.layer) return e;
        const n = new Set(e.lines);
        if (n.has(l.id)) n.delete(l.id); else n.add(l.id);
        return {...e, lines: n};
    });
    const editBox = (box, remove) => setEdit((e) => {
        if (!e) return e;
        const n = new Set(e.lines);
        for (const l of linesInBox(S, e.layer, box)) {
            if (remove) n.delete(l.id); else n.add(l.id);
        }
        return {...e, lines: n};
    });
    const finishEdit = () => {
        if (!edit.lines.size) {
            msg.warning('Pick at least one line, or cancel.');
            return;
        }
        N.save({
            id: edit.id,
            name: edit.name,
            color: edit.color,
            layer: edit.layer,
            custom: true,
            lines: [...edit.lines],
            seeds: editLines.slice(0, 6).map((l) => l.id), ...(edit.flags || {})
        });
        setEdit(null);
    };
    useEffect(() => {
        if (!edit) return undefined;
        const f = (e) => {
            if (e.key === 'Escape') setEdit(null);
        };
        window.addEventListener('keydown', f);
        return () => window.removeEventListener('keydown', f);
    }, [edit]);
    const [manageCats, setManageCats] = useState(false);
    // Predicted speed (the factory simulator): friends on a shared link do not have it.
    const view3d = !limited && view3dOn; // the 3D view needs the prediction (the newest save), which friends on a shared link do not get
    const flowLayer = !limited && layers.includes('flow');
    const flowOn = flowLayer || view3d;
    const flow = useFlow(flowOn, M, world);
    const picked = useMemo(() => samePick(flow.F, livePick(M, pickedAt, st ? S : null)), [flow.F, M, pickedAt, st, S]);
    useEffect(() => {
        if (pickedAt && !livePick(M, pickedAt, st ? S : null)) setPicked(null); // taken down, collected or resolved: its card closes
    }, [M, pickedAt, st, S]);
    const flowUnit = flow.F && ['machine', 'extractor', 'generator'].includes(picked?.kind) ? flow.F.unitById.get(picked.id) ?? null : null;
    const flowWay = useMemo(() => {
        if (!flow.F || !picked) return null;
        return picked.kind === 'flowcause' ? wayOfGroup(flow.F, picked.group) : wayOfMachine(flow.F, picked.id);
    }, [flow.F, picked]);
    const setFlowOn = (on) => {
        setLayers(on ? [...layers, 'flow'] : layers.filter((l) => l !== 'flow'));
        if (!on && (picked?.kind === 'flowcause' || picked?.flow != null)) setPicked(null);
    };
    const beside = screens.sm ? {left: 372, right: 52} : {}; // the detail card floats at the left (styles.css .mapfloat), the zoom buttons at the right
    const pickCause = (group) => {
        if (picked?.id === group.key) {
            setPicked(null);
            return;
        }
        setPicked({id: group.key, kind: 'flowcause', xy: flow.F.causes[group.list[0]].xy, group});
        canvas.current?.flyTo(pointsOf(flow.F, wayOfGroup(flow.F, group)), 30, beside);
    };
    const pickUnit = (u) => {
        const way = wayOfMachine(flow.F, u.id);
        setPicked(u.o);
        canvas.current?.flyTo(way ? [u.xy, ...pointsOf(flow.F, way)] : [u.xy], 20, beside);
    };
    // Areas of hidden categories are left off the map; the labels carry the category name.
    const areaHidden = useMemo(() => new Set([...M.areas.map((a) => areaKey(a.id)), ...pins.filter((p) => p.box && !p.shape).map((p) => p.id)].filter((k) => CATS.isHidden(k))), [M.areas, pins, CATS.hiddenList, CATS.cats, CATS.of]); // eslint-disable-line react-hooks/exhaustive-deps
    const areaCats = useMemo(() => new Map([...M.areas.map((a) => areaKey(a.id)), ...pins.filter((p) => p.box && !p.shape).map((p) => p.id)].map((k) => [k, CATS.catOf(k)?.name]).filter(([, n]) => n)), [M.areas, pins, CATS.cats, CATS.of]); // eslint-disable-line react-hooks/exhaustive-deps
    const [placing, setPlacing] = useState(null); // null, 'new' or the id of the pin being moved
    const [pinForm, setPinForm] = useState(null); // { pin, editing } while the form is open
    const ctxAt = useRef(null);
    const fileIn = useRef(null);
    const pinUndo = usePinUndo();
    // Work tasks linked to pins and areas (the Work page's own tasks; a pin task has `pin`, an area task `area`).
    const [userTasks, setUserTasks] = useStore('sc-work-user', []);
    const [doneMap, setDoneMap] = useStore('sc-work-done', {});
    const [workProjects] = useStore('sc-work-projects', []);
    const pinTasks = useMemo(() => pinTaskCounts(userTasks, doneMap), [userTasks, doneMap]);
    const toggleDone = (k) => {
        const n = {...doneMap};
        if (n[k]) delete n[k]; else n[k] = Date.now();
        setDoneMap(n);
    };
    const addTask = (text, link) => setUserTasks([...userTasks, {
        key: `u-${Date.now()}`,
        text,
        phase: 'own',
        project: link.area ? (workProjects.find((p) => (p.areas || []).includes(link.area))?.id ?? 'none') : 'none',
        area: link.area || null,
        pins: link.pin ? [link.pin] : []
    }]);
    const [pinRings, setPinRings] = useState(() => new Set()); // pins ringed by View pins on map (all pins of one task)
    const [linkTitle, setLinkTitle] = useState('');
    const [linkTask, setLinkTask] = useState(null); // key of a Work task that gets the next pin placed (View on map from Work: "Add pin on map")
    const pickedPin = picked?.kind === 'pin' ? pins.find((p) => p.id === picked.id) : null;

    useEffect(() => {
        if (!placing) return undefined;
        const f = (e) => {
            if (e.key === 'Escape') setPlacing(null);
        };
        window.addEventListener('keydown', f);
        return () => window.removeEventListener('keydown', f);
    }, [placing]);
    // Placing and picking lines work on the 2D map only.
    useEffect(() => {
        if (view3d && (placing || edit)) setView3d(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view3d, placing, edit]);
    const showPins = () => {
        if (!layers.includes('pins')) setLayers([...layers, 'pins']);
    };
    const startPin = (x, y) => {
        setPlacing(null);
        setPinForm({pin: {x, y, title: linkTask ? linkTitle : ''}, editing: false});
    };
    const [areaStart, setAreaStart] = useState(null); // first corner of an area or drawing being placed (two clicks)
    useEffect(() => {
        if (placing !== 'area' && placing !== 'areabox' && !String(placing).startsWith('shape:')) setAreaStart(null);
    }, [placing]);
    // Edit area: the area whose new box is being drawn, and the anchor of the last edit (to keep its card open once the
    // areas are worked out again, since an area's id follows its size).
    const [boxFor, setBoxFor] = useState(null); // { anchor, name }
    const [areaAnchor, setAreaAnchor] = useState(null);
    useEffect(() => {
        if (!areaAnchor) return;
        const a = M.areas.find((x) => x.edited && Math.hypot(x.edited.x - areaAnchor.x, x.edited.y - areaAnchor.y) <= 100);
        if (a) {
            setPicked((p) => (p?.kind === 'area' ? {...p, areaId: a.id, id: a.id} : p));
            setAreaAnchor(null);
        }
    }, [M.areas, areaAnchor]);
    const showDrawings = () => {
        if (!layers.includes('drawings')) setLayers([...layers, 'drawings']);
    };
    const startShape = (id) => {
        setPlacing(`shape:${id}`);
        msg.info({
            key: 'shape-draw',
            content: id === 'text' ? 'Click where the text box goes (Esc to cancel)' : `Click the start of the ${SHAPE_NAMES[id].toLowerCase()} (Esc to cancel)`
        });
    };
    const onPlace = (x, y) => {
        if (String(placing).startsWith('shape:')) {
            const shape = placing.slice(6);
            showDrawings();
            if (shape === 'text') {
                setPlacing(null);
                setPinForm({pin: {x, y, shape, title: '', size: 'm', color: C.text}, editing: false});
                return;
            }
            if (!areaStart) {
                setAreaStart([x, y]);
                msg.info({
                    key: 'shape-draw',
                    content: `Click the ${shape === 'line' || shape === 'arrow' ? 'end' : 'opposite corner'} (Esc to cancel)`
                });
                return;
            }
            const box = [areaStart[0], areaStart[1], x, y];
            setPlacing(null);
            setPinForm({
                pin: {x: areaStart[0], y: areaStart[1], box, shape, title: '', color: C.text},
                editing: false
            });
            return;
        }
        if (placing === 'areabox' && boxFor) {
            if (!areaStart) {
                setAreaStart([x, y]);
                msg.info({key: 'area-draw', content: 'Click the opposite corner (Esc to cancel)'});
                return;
            }
            const box = [areaStart[0], areaStart[1], x, y].map((v) => Math.round(v * 100)); // metres to cm
            setPlacing(null);
            msg.destroy('area-draw');
            postAreaEdit({...boxFor.anchor, name: boxFor.name, box})
                .then(() => {
                    setAreaAnchor(boxFor.anchor);
                    msg.success('New box saved.');
                })
                .catch((e) => msg.error(`Could not change the area: ${e.message}.`));
            return;
        }
        if (placing === 'area') {
            if (!areaStart) {
                setAreaStart([x, y]);
                msg.info({key: 'area-draw', content: 'Click the opposite corner of the area (Esc to cancel)'});
                return;
            }
            const box = [Math.min(areaStart[0], x), Math.min(areaStart[1], y), Math.max(areaStart[0], x), Math.max(areaStart[1], y)];
            setPlacing(null);
            setPinForm({
                pin: {x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, box, kind: 'Area', title: ''},
                editing: false
            });
            return;
        }
        if (placing && placing !== 'new') {
            setPins((l) => l.map((p) => (p.id === placing ? {...p, x, y} : p)));
            setPlacing(null);
            showPins();
            return;
        }
        startPin(x, y);
    };
    const savePin = (v) => {
        const f = pinForm;
        setPinForm(null);
        if (f.editing) {
            setPins((l) => l.map((p) => (p.id === f.pin.id ? {...p, ...v} : p)));
            return;
        }
        const pin = {
            id: newPinId(),
            x: f.pin.x,
            y: f.pin.y, ...(f.pin.box ? {box: f.pin.box} : {}), ...v, ...(f.pin.shape ? {
                shape: f.pin.shape,
                kind: 'Drawing'
            } : f.pin.box ? {kind: 'Area'} : {}),
            created: Date.now()
        };
        if (linkTask) {
            setUserTasks(userTasks.map((t) => (t.key === linkTask ? {
                ...t,
                pins: [...pinsOf(t), pin.id],
                pin: undefined
            } : t)));
            setLinkTask(null);
        }
        setPins((l) => [...l, pin]);
        showPins();
        setPicked({id: pin.id, kind: 'pin', xy: [pin.x, pin.y]});
    };
    const resizePin = (id, box) => setPins((l) => l.map((p) => (p.id === id ? {
        ...p,
        box, ...(p.shape === 'line' || p.shape === 'arrow' ? {x: box[0], y: box[1]} : {
            x: (box[0] + box[2]) / 2,
            y: (box[1] + box[3]) / 2
        })
    } : p)));
    const deletePin = (pin) => {
        const at = pins.findIndex((p) => p.id === pin.id);
        setPins((l) => l.filter((p) => p.id !== pin.id));
        setPicked(null);
        pinUndo(pin, () => setPins((l) => (l.some((p) => p.id === pin.id) ? l : [...l.slice(0, at), pin, ...l.slice(at)])));
    };
    const importPins = (file) => {
        if (!file) return;
        file.text().then((t) => {
            const {pins: got, skipped} = parsePinsFile(t);
            setPins((l) => mergePins(l, got));
            showPins();
            msg.success(`Imported ${got.length} ${got.length === 1 ? 'pin' : 'pins'}${skipped ? `, skipped ${skipped} without a title or position` : ''}.`);
        }).catch((e) => msg.error(`Could not import pins: ${e instanceof SyntaxError ? 'not a JSON file.' : e.message}`));
    };
    const toggleLayer = (v) => setLayers(layers.includes(v) ? layers.filter((x) => x !== v) : [...layers, v]);
    const layerCtx = (v, l) => withContext([{
        key: 't',
        icon: layers.includes(v) ? <EyeInvisibleOutlined/> : <EyeOutlined/>,
        label: `${layers.includes(v) ? 'Hide' : 'Show'} ${l.toLowerCase()}`
    }], () => toggleLayer(v));
    const canEdit = canWriteBoard(); // false on a view-only link: nothing that adds or changes pins, drawings or networks
    const pinCtx = !canEdit ? undefined : withContext([
        {key: 'add', icon: <PushpinOutlined/>, label: placing ? 'Stop placing' : 'Add a pin'},
        {type: 'divider'},
        {key: 'export', label: 'Export pins', icon: <DownloadOutlined/>, disabled: !pins.length},
        {key: 'import', label: 'Import pins', icon: <UploadOutlined/>},
    ], (key) => {
        if (key === 'add') setPlacing(placing ? null : 'new'); else if (key === 'export') downloadPins(pins, world); else fileIn.current?.click();
    });
    const player0 = M.players.find((p) => p.online) || M.players[0];
    const zoomCtx = withContext([
        {key: 'in', icon: <ZoomInOutlined/>, label: 'Zoom in'},
        {key: 'out', icon: <ZoomOutOutlined/>, label: 'Zoom out'},
        {key: 'whole', icon: <ExpandOutlined/>, label: 'Whole map'},
        {key: 'player', icon: <UserOutlined/>, label: 'Go to player', disabled: !player0},
    ], (key) => {
        const c = canvas.current;
        if (!c) return;
        if (key === 'in') c.zoom(1.5); else if (key === 'out') c.zoom(1 / 1.5); else if (key === 'whole') c.whole(); else if (player0) c.flyTo([player0.xy], 60);
    });
    const pinMenu = {
        items: [
            {key: 'area', label: 'Add area', icon: <Tabler name="map-2"/>},
            {
                key: 'shape',
                label: 'Add shape',
                icon: <Tabler name="shape"/>,
                children: ['rect', 'ellipse', 'line', 'arrow'].map((k) => ({key: `shape:${k}`, label: SHAPE_NAMES[k]}))
            },
            {key: 'shape:text', label: 'Add text box', icon: <Tabler name="text-size"/>},
            {type: 'divider'},
            {key: 'export', label: 'Export pins', icon: <DownloadOutlined/>, disabled: !pins.length},
            {key: 'import', label: 'Import pins', icon: <UploadOutlined/>},
        ], onClick: ({key}) => {
            if (key.startsWith('shape:')) startShape(key.slice(6)); else if (key === 'area') {
                setPlacing('area');
                msg.info({key: 'area-draw', content: 'Click one corner of the area (Esc to cancel)'});
            } else if (key === 'export') downloadPins(pins, world); else fileIn.current?.click();
        }
    };

    const problemIds = useMemo(() => problemIdsOf(M), [M]);

    // Show on map: the target may arrive after the first render (live data comes by SSE), so it is looked up until the
    // data is there, then the view flies to it once.
    useEffect(() => {
        if (targetApplied.current) return;
        const t = target || (initialShow && M.machines.length ? showTarget(initialShow, M) : null);
        if (!t || !canvas.current) return;
        if (!target) setTarget(t);
        targetApplied.current = true;
        // Vehicles are off by default, so a vehicle shown from elsewhere turns its layer on.
        if (initialShow?.startsWith('vehicle') && !layers.includes('vehicles')) setLayers([...layers, 'vehicles']);
        canvas.current.flyTo(t.pts, 60);
        if (t.pick) setPicked(t.pick);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [M, target]);

    // Show on map from Progression: collect:<kind> turns that kind on and flies to the nearest one, collect:all the layer.
    const collectShownOnce = useRef(false);
    useEffect(() => {
        if (collectShownOnce.current || !initialShow?.startsWith('collect:') || !canvas.current || !S.collect.length) return;
        collectShownOnce.current = true;
        const type = initialShow.slice(8);
        if (type === 'all') showLayer('collect');
        else onFind(`col:${type}`);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [S]);

    useEffect(() => {
        if (!placing && !pinForm) setLinkTask(null);
    }, [placing, pinForm]);
    // Show on map from Work: a pin of a task (pin:<id>), or "add a pin for this task" (newpin:<task key>).
    const pinShown = useRef(false);
    useEffect(() => {
        if (pinShown.current || !initialShow) return;
        if (canWriteBoard() && initialShow.startsWith('newpin:')) {
            pinShown.current = true;
            setLinkTask(initialShow.slice(7));
            setLinkTitle(new URLSearchParams(window.location.hash.split('?')[1] || '').get('title') || '');
            setPlacing('new');
            msg.info({key: 'pin-for-task', content: 'Click the map where the pin for this task goes (Esc to cancel)'});
            return;
        }
        if (initialShow.startsWith('taskpins:')) {
            if (!canvas.current) return;
            const t = userTasks.find((x) => x.key === initialShow.slice(9));
            const ps = pins.filter((p) => hasPin(t, p.id));
            if (!ps.length) return;
            pinShown.current = true;
            showPins();
            setPinRings(new Set(ps.map((p) => p.id)));
            canvas.current.flyTo(ps.map((p) => [p.x, p.y]), 40);
            if (ps.length === 1) setPicked({id: ps[0].id, kind: 'pin', xy: [ps[0].x, ps[0].y]});
            msg.info({
                key: 'task-pins',
                content: `Showing ${ps.length === 1 ? 'the pin' : `all ${ps.length} pins`} of this task.`
            });
            return;
        }
        if (!initialShow.startsWith('pin:') || !canvas.current) return;
        const p = pins.find((x) => x.id === initialShow.slice(4));
        if (!p) return;
        pinShown.current = true;
        showPins();
        canvas.current.flyTo([[p.x, p.y]], 40);
        setPicked({id: p.id, kind: 'pin', xy: [p.x, p.y]});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pins, M]);

    const searchOpts = useMemo(() => [
        ...(pins.length ? [{
            label: 'Pins',
            options: pins.filter((p) => p.title).map((p) => ({
                value: `pin:${p.id}`,
                label: `${p.title} (${p.kind.toLowerCase()} pin)`,
                search: `${p.title} ${p.note}`
            }))
        }] : []),
        {label: 'Areas', options: M.areas.map((a) => ({value: `area:${a.id}`, label: a.name}))},
        ...(S.collect.length ? [{
            label: 'Collectibles',
            options: COLLECT_KINDS.filter((k) => S.collect.some((c) => c.type === k && !c.looted)).map((k) => ({
                value: `col:${k}`,
                label: `Nearest ${COLLECT[k].name}${k === 'dropPod' ? ', not looted' : ''}`,
                search: `${COLLECT[k].name} ${COLLECT[k].short} collectible`
            }))
        }] : []),
        {
            label: 'Trains and stations',
            options: [...M.trains.map((t) => ({
                value: `train:${t.id}`,
                label: t.to ? `${t.name} to ${t.to}` : t.name
            })), ...M.stations.map((s) => ({value: `station:${s.name}`, label: `${s.name} station`}))]
        },
        {
            label: 'Machines', options: Object.values(M.machines.reduce((acc, m) => {
                const key = `${m.name}|${m.area}`;
                acc[key] = acc[key] || {
                    value: `m:${m.id}`,
                    label: `${m.name}, ${m.area ? M.areaName(m.area) : 'outside any area'}`
                };
                return acc;
            }, {}))
        },
    ], [M, S, pins]);
    const onFind = (v) => {
        setQ('');
        const c = canvas.current;
        if (!c) return;
        if (v.startsWith('col:')) {
            const type = v.slice(4);
            showLayer('collect');
            if (flt.collect.kind.includes(type)) setCollect({kind: flt.collect.kind.filter((k) => k !== type)});
            collectTrail.current = new Set();
            goCollect(nearestCollect(S.collect, type, player0?.xy || [0, 0], collectTrail.current));
            return;
        }
        if (v.startsWith('pin:')) {
            const p = pins.find((x) => x.id === v.slice(4));
            if (p) {
                showPins();
                c.flyTo([[p.x, p.y]], 40);
                setPicked({id: p.id, kind: 'pin', xy: [p.x, p.y]});
            }
        } else if (v.startsWith('area:')) {
            const a = M.areaById[v.slice(5)];
            const ms = M.machinesOf(a.id);
            const cen = [(a.box[0] + a.box[2]) / 2, (a.box[1] + a.box[3]) / 2];
            c.flyTo(ms.length ? ms.map((m) => m.xy) : [cen], 30);
            setPicked({...a, id: `area-${a.id}`, areaId: a.id, kind: 'area'});
        } else if (v.startsWith('train:')) {
            const t = M.trains.find((x) => x.id === v.slice(6));
            c.flyTo([t.xy], 50);
            setPicked({...t, kind: 'train'});
        } else if (v.startsWith('station:')) {
            const s = M.stations.find((x) => x.name === v.slice(8));
            c.flyTo([s.xy], 50);
            setPicked({...s, id: `st-${s.name}`, kind: 'station'});
        } else {
            const m = M.machines.find((x) => x.id === v.slice(2));
            c.flyTo([m.xy], 20);
            setPicked({...m, kind: 'machine'});
        }
    };

    const setNodes = (patch) => setFlt({...flt, nodes: {...flt.nodes, ...patch}});
    const setUnit = (k, patch) => setFlt({...flt, [k]: {...flt[k], ...patch}});
    const onlyResource = (type) => {
        setNodes({res: [...new Set([...Object.keys(RES), ...S.nodes.map((n) => n.type)])].filter((r) => r !== type)});
        showLayer('nodes');
        setPicked(null);
    };
    const showLayer = (v) => {
        if (!layers.includes(v)) setLayers([...layers, v]);
    };
    // Collectibles: Next nearest walks to the nearest one not yet visited since the last search.
    const collectTrail = useRef(new Set());
    const goCollect = (c) => {
        if (!c) {
            msg.info({key: 'collect', content: 'No more of these on the map'});
            return;
        }
        collectTrail.current.add(c.id);
        canvas.current?.flyTo([c.xy], 60);
        setPicked(c);
    };
    const nextCollect = (o) => {
        collectTrail.current.add(o.id);
        goCollect(nearestCollect(S.collect, o.type, o.xy, collectTrail.current));
    };
    const setCollect = (patch) => setFlt({...flt, collect: {...flt.collect, ...patch}});
    const onlyCollect = (type) => {
        setCollect({kind: COLLECT_KINDS.filter((k) => k !== type)});
        showLayer('collect');
    };
    const collectCounts = useMemo(() => COLLECT_KINDS.filter((k) => S.collect.some((c) => c.type === k))
        .map((k) => [k, COLLECT[k].short, S.collect.filter((c) => c.type === k && !c.looted).length]), [S]);
    const nodeCounts = useMemo(() => countBy(S.nodes, 'type').filter(([r]) => RES[r] || true), [S]);
    const nodesPresent = useMemo(() => new Set(S.nodes.map((n) => n.type)), [S]);
    const hasHydro = HYDRO_NODES.some((n) => nodesPresent.has(n));
    const fltN = nodeResChanges(flt.nodes.res, nodesPresent) + flt.nodes.purity.length + (flt.nodes.miner !== 'all' ? 1 : 0);
    const unitCounts = useMemo(() => Object.fromEntries([['machines', M.machines], ['generators', M.generators], ['extractors', M.extractors]]
        .map(([k, list]) => [k, {state: countBy(list, 'state'), name: countBy(list, 'name')}])), [M]);
    const filterItems = [
        {
            key: 'nodes',
            label: <Flex gap={8} align="center">Resource nodes{fltN ?
                <Badge count={fltN} color={C.text3}/> : null}</Flex>,
            children: (
                <Flex vertical gap={10}>
                    <ShownList title="Resource" options={nodeCounts} hidden={flt.nodes.res}
                               onChange={(res) => setNodes({res})} render={(v) => <span><span className="nodedot"
                                                                                              style={{background: RES[v] || C.text3}}/>{v}</span>}/>
                    <div><ShownList title="Purity" options={PURITIES.map((p) => [p, p])} hidden={flt.nodes.purity}
                                    onChange={(purity) => setNodes({purity})}/></div>
                    <div>
                        <div className="ktitle" style={{marginBottom: 4}}>Miner</div>
                        <Segmented size="small" block value={flt.nodes.miner} onChange={(miner) => setNodes({miner})}
                                   options={[{value: 'all', label: 'All'}, {
                                       value: 'free',
                                       label: 'Free'
                                   }, {value: 'used', label: 'With miner'}]}/></div>
                </Flex>)
        },
        {
            key: 'collect',
            label: <Flex gap={8} align="center">Collectibles{collectFilterCount(flt.collect) ?
                <Badge count={collectFilterCount(flt.collect)} color={C.text3}/> : null}</Flex>,
            children: S.collect.length ? (
                <Flex vertical gap={10}>
                    <ShownList title="Kind" options={collectCounts} hidden={flt.collect.kind}
                               onChange={(kind) => setCollect({kind})}
                               render={(v, label) => <span className="collectopt"><CollectIcon type={v}/>{label}</span>}/>
                    <div>
                        <div className="ktitle" style={{marginBottom: 4}}>Drop pods</div>
                        <Segmented size="small" block value={flt.collect.pods} onChange={(pods) => setCollect({pods})}
                                   options={[{value: 'open', label: 'Not looted'}, {value: 'all', label: 'All'}]}/></div>
                </Flex>) : <div className="sub">None in this data. Collectibles come from the running game.</div>
        },
        ...[['machines', 'Machines'], ['generators', 'Generators'], ['extractors', 'Extractors']].map(([k, label]) => {
            const n = flt[k].state.length + flt[k].type.length;
            return {
                key: k,
                label: <Flex gap={8} align="center">{label}{n ? <Badge count={n} color={C.text3}/> : null}</Flex>,
                children: (
                    <Flex vertical gap={10}>
                        <div><ShownList title="State"
                                        options={unitCounts[k].state.map(([v, , c]) => [v, STATE_NAMES[v] || v, c])}
                                        hidden={flt[k].state} onChange={(state) => setUnit(k, {state})}/></div>
                        <div><ShownList title="Type" options={unitCounts[k].name} hidden={flt[k].type}
                                        onChange={(type) => setUnit(k, {type})}/></div>
                    </Flex>)
            };
        }),
    ];
    const anyFilter = filtersActive(flt, nodesPresent);
    const layerPanel = (
        <Flex vertical gap={12}>
            <Flex gap={8}><Button size="small" onClick={() => setLayers(LAYERS0)}>Reset layers</Button><Button
                size="small" disabled={!anyFilter} onClick={() => setFlt(FILTERS0)}>Reset filters</Button></Flex>
            {limited ? null : <FlowSwitch on={flowLayer} onChange={setFlowOn} flow={flow} onCauses={() => setPanelTab('causes')}/>}
            {LAYER_GROUPS.map(([g, opts]) => (
                <div key={g}><Flex justify="space-between" align="center" style={{marginBottom: 6}}>
                    <div className="ktitle">{g}</div>
                    <AllNone label={g.toLowerCase()}
                             onAll={() => setLayers([...new Set([...layers, ...opts.map(([o]) => o)])])}
                             onNone={() => setLayers(layers.filter((x) => !opts.some(([o]) => o === x)))}/></Flex>
                    <Checkbox.Group value={layers}
                                    onChange={(v) => setLayers([...layers.filter((x) => !opts.some(([o]) => o === x)), ...v.filter((x) => opts.some(([o]) => o === x))])}>
                        <Flex vertical gap={4}>{opts.map(([v, l]) => <div key={v} onContextMenu={layerCtx(v, l)}>
                            <Checkbox value={v} id={`layer-${v}`}>{l}</Checkbox></div>)}</Flex>
                    </Checkbox.Group>
                </div>
            ))}
            <div><Flex justify="space-between" align="center" style={{marginBottom: 6}}>
                <div className="ktitle">Area categories</div>
                <span className="allnone"><Button size="small" type="text"
                                                  onClick={() => CATS.setHidden([])}>All</Button><span
                    aria-hidden="true">|</span><Button size="small" type="text"
                                                       onClick={() => CATS.setHidden([NO_CAT, ...CATS.cats.map((c) => c.id)])}>None</Button>{canWriteBoard() ? <><span
                    aria-hidden="true">|</span><Button size="small" type="text"
                                                       onClick={() => setManageCats(true)}>Manage</Button></> : null}</span></Flex>
                <Flex vertical
                      gap={4}>{[...CATS.cats.map((c) => [c.id, c.name, CATS.count(c.id)]), [NO_CAT, 'Uncategorised', M.areas.length + pins.filter((p) => p.box && !p.shape).length - Object.keys(CATS.of).filter((k) => CATS.catOf(k)).length]].map(([id, label, n]) => (
                    <Checkbox key={id} checked={!CATS.hiddenList.includes(id)}
                              onChange={() => CATS.setHidden(CATS.hiddenList.includes(id) ? CATS.hiddenList.filter((h) => h !== id) : [...CATS.hiddenList, id])}>{label}
                        <span className="sub">{n}</span></Checkbox>
                ))}</Flex></div>
            <div><Flex justify="space-between" align="center" style={{marginBottom: 6}}>
                <div className="ktitle">Networks</div>
                <span className="allnone">{canWriteBoard() ? <><Button size="small" type="text"
                                                  onClick={() => setNewNet(true)}>New</Button><span
                    aria-hidden="true">|</span></> : null}<Button size="small" type="text"
                                                       onClick={() => N.setHidden([])}>All</Button><span
                    aria-hidden="true">|</span><Button size="small" type="text"
                                                       onClick={() => N.setHidden(N.nets.map((n) => n.id))}>None</Button>{canWriteBoard() ? <><span
                    aria-hidden="true">|</span><Button size="small" type="text"
                                                       onClick={() => setManageNets(true)}>Manage</Button></> : null}</span></Flex>
                {N.nets.length ? <Flex vertical gap={4}>{N.nets.map((n) => (
                        <Checkbox key={n.id} checked={!N.hidden.includes(n.id)}
                                  onChange={() => N.setHidden(N.hidden.includes(n.id) ? N.hidden.filter((h) => h !== n.id) : [...N.hidden, n.id])}>
                            <span className="linedot"
                                  style={{background: n.color}}/>{n.name || `${NET_LAYERS[n.layer]} network`}
                        </Checkbox>))}</Flex> :
                    <div className="sub" style={{marginLeft: 0}}>{canWriteBoard() ? 'Click a line on the map to colour its network.' : 'No coloured networks.'}</div>}
            </div>
            <div>
                <div className="ktitle" style={{marginBottom: 2}}>Filters</div>
                <Collapse ghost size="small" items={filterItems} className="fltcollapse"/></div>
        </Flex>
    );
    // The key and the layers sit in a panel docked beside the map, so nothing floats over the factories. It starts open
    // on a wide window, closed on a narrow one.
    const [panelOpen, setPanelOpen] = useStore('sc-map-panel', null);
    const [panelTab, setPanelTab] = useStore('sc-map-tab', 'key');
    const tab = panelTab === 'causes' && !flowOn ? 'layers' : panelTab;
    const showPanel = panelOpen ?? !!screens.lg;
    const keyPanel = (
        <Flex vertical gap={8}>
            {flowOn ? <><FlowKey/><Divider style={{margin: '2px 0'}}/></> : null}
            {[['producing', 'Producing'], ['blocked', 'Backed up'], ['idle', 'Idle'], ['red', 'No power †'], ['moving', 'Train moving'], ['docked', 'Train docked'], ['hatch', 'Train stopped §'], ['derailed', 'Train derailed ‡'], ['supply', 'Short on input'], ['merged', 'Merged at this zoom']].filter(([k]) => !flowOn || ['moving', 'docked', 'hatch', 'derailed', 'merged'].includes(k)).map(([s, l]) =>
                <Flex key={s} align="center" gap={8}><KeyMark sev={s}/>
                    {s === 'red' ? <Tooltip title="No power: the machine's circuit is not supplying it."><span tabIndex={0}>{l}</span></Tooltip>
                        : s === 'hatch' ? <Tooltip title="Train stopped: it is not moving and not docked."><span tabIndex={0}>{l}</span></Tooltip>
                            : s === 'derailed' ? <Tooltip title="Train derailed: it left the track and needs your help."><span tabIndex={0}>{l}</span></Tooltip>
                                : l}</Flex>)}
            {flowOn ? null : <Flex align="center" gap={8}><span className="keycount" aria-hidden="true">3</span>Number of problems in an
                area</Flex>}
            <Divider style={{margin: '2px 0'}}/>
            <div className="ktitle">Lines</div>
            <Flex align="center" gap={8}><KeyMark sev="pipe"/>Pipeline</Flex><Flex align="center" gap={8}><KeyMark
            sev="tube"/>Hypertube</Flex>
            <Divider style={{margin: '2px 0'}}/>
            <div className="ktitle">Resource nodes</div>
            <div className="nodekey">{nodesHere(Object.keys(RES), nodesPresent).map((n) => <span key={n}><ResIcon n={n}/>{n}</span>)}</div>
            <KeyGroup title="Node shape"
                      items={[['solid', 'Solid'], ['liquid', 'Liquid'], ['gas', 'Gas'], ['geyser', hasHydro ? 'Geyser, hydro' : 'Geyser']]}/>
            <KeyGroup title="Purity and miner"
                      items={[['impure', 'Impure'], ['normal', 'Normal'], ['pure', 'Pure'], ['miner', 'Miner built']]}/>
            <Divider style={{margin: '2px 0'}}/>
            <div className="ktitle">Collectibles</div>
            <div className="keygrid">{COLLECT_KINDS.map((k) => <Flex key={k} align="center" gap={6}><CollectIcon
                type={k}/>{COLLECT[k].name}</Flex>)}<Flex align="center" gap={6}><CollectIcon type="dropPod"
                                                                                           looted/>Drop pod, looted</Flex></div>
            <Divider style={{margin: '2px 0'}}/>
            <KeyGroup title="Extractors" items={[['xminer', 'Miner'], ['xpump', 'Pump, well']]}/>
            <KeyGroup title="Power"
                      items={[['pole', 'Pole'], ['outlet', 'Wall outlet'], ['tower', 'Tower'], ['low', 'Power line'], ['high', 'Tower line']]}/>
            <Divider style={{margin: '2px 0'}}/>
            <div className="ktitle">Your pins</div>
            <div className="nodekey">{PIN_KINDS.map((k) => <Flex key={k} align="center" gap={6}><PinGlyph kind={k}/>{k}
            </Flex>)}</div>
        </Flex>
    );
    const toolbar = (
        <Flex className="mapbar" gap={8} wrap align="center">
            <AutoComplete value={q} onChange={setQ} options={searchOpts} onSelect={onFind}
                          style={{width: narrow ? '100%' : 360}}
                          filterOption={(input, o) => o.label && String(o.search ?? o.label).toLowerCase().includes(input.toLowerCase())}
                          popupMatchSelectWidth={320}>
                <Input prefix={<SearchOutlined style={{color: C.text3}}/>}
                       aria-label="Find an area, machine, train, station or pin"
                       placeholder="Find an area, machine, train, station or pin" allowClear/>
            </AutoComplete>
            {canEdit ? <><Tooltip
                title={placing ? 'Click the map to place the pin (Esc to cancel)' : 'Add a pin: click the button, then the map'}>
                <Button icon={<PushpinOutlined/>} aria-pressed={!!placing} type={placing ? 'primary' : 'default'}
                        onContextMenu={pinCtx}
                        onClick={() => setPlacing(placing ? null : 'new')}>{placing ? 'Click the map' : 'Pin'}</Button>
            </Tooltip>
            <Dropdown menu={pinMenu} trigger={['click']} placement="bottomLeft">
                <Button icon={<Tabler name="shape" size={14}/>} onContextMenu={pinCtx}>Draw / Area <DownOutlined style={{fontSize: 10}}/></Button>
            </Dropdown></> : null}
            <input ref={fileIn} type="file" accept="application/json,.json" hidden onChange={(e) => {
                importPins(e.target.files?.[0]);
                e.target.value = '';
            }} aria-label="Import pins file"/>
            <Flex className="mapbar-end" gap={8}>
                <Tooltip>
                    <span onContextMenu={withContext([{
                        key: 't',
                        icon: onlyProblems ? <EyeOutlined/> : <EyeInvisibleOutlined/>,
                        label: onlyProblems ? 'Show everything' : 'Problems only'
                    }], () => setOnlyProblems(!onlyProblems))}>
                        <Segmented id="only-problems" value={onlyProblems ? 'problems' : 'all'} aria-label="What the map shows"
                                   onChange={(v) => setOnlyProblems(v === 'problems')}
                                   options={[{value: 'all', label: 'All'}, {value: 'problems', label: 'Problems only'}]}/>
                    </span>
                </Tooltip>
                {limited ? null : <Segmented id="map-view" value={view3d ? '3d' : '2d'} aria-label="Map view"
                                           onChange={(v) => setView3d(v === '3d')}
                                           options={[{value: '2d', label: '2D'}, {value: '3d', label: '3D', disabled: !!(placing || edit)}]}/>}
                <Button icon={showPanel ? <RightOutlined/> : <LeftOutlined/>} aria-expanded={showPanel}
                        onClick={() => setPanelOpen(!showPanel)}
                        onContextMenu={withContext([{key: 'reset', icon: <UndoOutlined/>, label: 'Reset layers'}],
                            () => setLayers(LAYERS0))}>{showPanel ? 'Hide panel' : <>Key and layers{anyFilter ?
                    <Badge dot color={C.text} offset={[4, -8]}/> : null}</>}</Button>
            </Flex>
        </Flex>
    );
    const sidePanel = showPanel ? (
        <aside className="mapside" aria-label="Key and layers">
            <div className="mapside-tabs">
                <PageTabs label="Map panel tab" value={tab} onChange={setPanelTab}
                          items={[{value: 'key', label: 'Key'}, {
                               value: 'layers',
                               label: <>Layers{anyFilter ? <Badge dot color={C.text} offset={[4, -8]}/> : null}</>
                           }, ...(flowOn ? [{value: 'causes', label: 'Causes'}] : [])]}/>
            </div>
            <div className="mapside-body">{tab === 'layers' ? layerPanel : tab === 'causes' ? <FlowCauses flow={flow} M={M} picked={picked?.id} onPick={pickCause}/> : keyPanel}</div>
        </aside>
    ) : null;
    const player = M.players.find((p) => p.online) || M.players[0];
    // Follow mode also keeps up between two snapshots (moves.js).
    const followRef = useRef(null);
    // Follow mode: the view stays centred on the player at the current zoom until you drag the map or switch it off.
    const [follow, setFollow] = useState(false);
    const px = player?.xy?.[0];
    const py = player?.xy?.[1];
    useEffect(() => {
        if (follow && px != null) canvas.current?.centerOn([px, py]);
    }, [follow, px, py]);
    followRef.current = follow && player ? {id: player.id, name: player.name} : null;
    useEffect(() => onMoves(() => {
        const now = followRef.current && moved([followRef.current], 'players')[0]?.xy;
        if (now) canvas.current?.centerOn(now);
    }), []);
    useEffect(() => {
        if (follow && px == null) setFollow(false);
    }, [follow, px]);
    // Zoom in from a card: far enough that a badge splits apart; an area's box fills the view.
    const zoomOn = (o, box) => {
        const c = canvas.current;
        if (!c) return;
        if (box) {
            c.flyTo(box, 20);
            return;
        }
        const want = o.kind === 'problem' ? Math.max(c.view().scale, detail.detailFrom * 1.1)
            : Math.max(c.view().scale * 2.2, detail.machinesFrom * 1.1);
        c.zoomTo(o.xy, want);
        if (o.kind !== 'problem') setPicked(null); // the badge is gone at the new zoom
    };
    const showProblem = (q) => {
        const c = canvas.current;
        if (!c) return;
        c.zoomTo(q.xy, Math.max(c.view().scale, detail.detailFrom * 1.1));
        if (!q.unit) {
            setPicked({id: `pm-${q.key}`, kind: 'problem', xy: q.xy, problem: q});
            return;
        }
        setPicked({...q.unit, kind: q.ref});
    };
    // While a line's card is open its whole network is lit (the same orange selection look as the doctor's lines).
    const hiNet = useMemo(() => {
        if (picked?.kind !== 'line' || picked.flow != null || !NET_LAYERS[picked.layer]) return null;
        const mine = resolvedNets.find((n) => n.lines.some((l) => l.id === picked.id));
        return new Set((mine ? mine.lines : networkOf(S, picked.layer, picked.id, optOf(null, netCtx))).map((l) => l.id));
    }, [picked, S, resolvedNets, netCtx]);
    const info = pickedPin ? (
        <PinInfo pin={pickedPin} onClose={() => setPicked(null)}
                 onEdit={() => setPinForm({pin: pickedPin, editing: true})}
                 onMove={() => {
                     setPlacing(pickedPin.id);
                     msg.info({key: 'pin-move', content: 'Click the map where the pin goes (Esc to cancel)'});
                 }} onDelete={() => deletePin(pickedPin)}
                 tasks={<>{pickedPin.box && !pickedPin.shape ?
                     <CategoryPick areaKey={pickedPin.id} C={CATS}/> : null}<TaskBlock
                     tasks={userTasks.filter((t) => hasPin(t, pickedPin.id))} done={doneMap} toggle={toggleDone}
                     from={`pin:${pickedPin.id}`} onCreate={(text) => addTask(text, {pin: pickedPin.id})}/></>}/>
    ) : picked?.kind === 'flowcause' ? (flow.F ?
        <FlowCauseCard key={picked.id} F={flow.F} M={M} group={picked.group} cell={cellOf(...picked.xy)} onPick={pickUnit} onClose={() => setPicked(null)}/> : null
    ) : picked && picked.kind !== 'pin' ?
        <MapInfo limited={limited} o={picked} M={M} S={S} onClose={() => setPicked(null)} onOnly={onlyResource} onOnlyCollect={onlyCollect}
                 onNext={nextCollect} onZoom={zoomOn}
                 onProblem={showProblem} onIcon={() => setIconArea(M.areaById[picked.areaId])}
                 floors={picked.kind === 'area' ? <FloorsPanel areas={[M.areaById[picked.areaId] || {}]} onError={msg.error}
                                                               ids={() => (floorPick.area === picked.areaId ? floorPick.ids : [])}
                                                               setIds={(a, ids) => setFloorPick({area: picked.areaId, ids})}/> : null} onPick={(m) => {
            setPicked({...m, kind: 'machine'});
            canvas.current?.flyTo([m.xy], 20);
        }} go={go}
                 flow={flowUnit ? <FlowBlock key={flowUnit.id} F={flow.F} M={M} unit={flowUnit} way={flowWay} onPick={pickUnit}/> : null}
                 flowCause={flowUnit?.p?.cause != null}
                 tasks={picked.kind === 'line' && picked.flow == null && NET_LAYERS[picked.layer] ?
                     <NetworkBlock key={picked.id} S={S} line={picked} ctx={netCtx} N={N} resolved={resolvedNets}
                                   onEdit={(e) => {
                                       setPicked(null);
                                       setEdit(e);
                                   }}/> : picked.kind === 'area' ? <>{M.areaById[picked.areaId] && !limited ?
                         <AreaEditBlock key={picked.areaId} area={M.areaById[picked.areaId]} message={msg}
                                        onSaved={(anchor) => setAreaAnchor(anchor)}
                                        onDrawBox={(anchor, name) => {
                                            setBoxFor({anchor, name});
                                            setPlacing('areabox');
                                            msg.info({key: 'area-draw', content: 'Click one corner of the new box (Esc to cancel)'});
                                        }}/> : null}<CategoryPick areaKey={areaKey(picked.areaId)}
                                                                                   C={CATS}/><TaskBlock
                         tasks={userTasks.filter((t) => t.area === picked.areaId)} done={doneMap} toggle={toggleDone}
                         from={`area:${picked.areaId}`}
                         onCreate={(text) => addTask(text, {area: picked.areaId})}/></> : null}/> : null;

    return (
        <div className="mapwrap">
            {toolbar}
            {edit ? (
                <Alert type="info" showIcon={false} title={<Flex align="center" justify="space-between" wrap gap={8}>
                    <span><b>Editing {edit.name ? `"${edit.name}"` : `a ${NET_LAYERS[edit.layer].toLowerCase()} network`}</b>, <span
                        className="num">{edit.lines.size}</span> lines. Click a line to add or remove it, drag a box to add, Shift-drag to remove, Alt-drag to pan.</span>
                    <Flex gap={8}><Button size="small" type="primary" onClick={finishEdit}>Done</Button><Button
                        size="small" onClick={() => setEdit(null)}>Cancel</Button></Flex></Flex>}/>
            ) : null}
            {target ?
                <Alert type="info" showIcon={false} title={target.text} closable={{'aria-label': 'Stop highlighting'}}
                       onClose={() => setTarget(null)}/> : null}
            {bg.state === 'missing' ? <Alert type="warning" showIcon={false} title="World map missing"
                                             description="Run the Satiscope installer again with the world map ticked."/> : null}
            {/* The detail card and the pin form float over the map, so the canvas keeps its size when they open. */}
            <div className="mapstage">
                <div className={`mapview${info ? ' withinfo' : ''}`}>
                    {view3d ? (
                        <div className="bigmapwrap">
                            {flow.F ? (
                                <Suspense fallback={<div className="pageload" role="status" aria-label="Loading the 3D view"><Skeleton active/></div>}>
                                    <View3D ref={canvas} F={flow.F} M={M} flowWay={flowWay} floorIds={floorIds} ringIds={target ? target.ids : null}
                                            selId={picked?.id} onlyProblems={onlyProblems} onPick={setPicked} initialView={savedView}
                                            onView={saveView} onFail={() => {
                                                setView3d(false);
                                                msg.warning({key: 'no-3d', content: 'The 3D view needs WebGL, which is off on this PC.'});
                                            }}/>
                                </Suspense>
                            ) : flow.state === 'error' ? (
                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`The 3D view reads the newest save. ${flow.error ?? ''}`}/>
                            ) : (
                                <div role="status" aria-label="Reading the newest save"><Skeleton active/></div>
                            )}
                        </div>
                    ) : (
                    <Dropdown trigger={['contextMenu']} menu={{
                        items: canEdit ? [{key: 'pin', label: 'Add pin here', icon: <PushpinOutlined/>}] : [],
                        onClick: () => ctxAt.current && startPin(...ctxAt.current)
                    }}>
                        <div className="bigmapwrap">
                            <MapCanvas ref={canvas} M={M} S={S} filters={flt} initialView={savedView} layers={L}
                                       nets={netDraw}
                                       edit={edit ? {layer: edit.layer, onLine: editToggle, onBox: editBox} : null}
                                       onResizePin={resizePin} hiLines={hiNet} flow={flow.F} flowWay={flowWay} icons={nodeIcons} areaHidden={areaHidden}
                                       areaCats={areaCats} detail={detail} areaIcons={areaIcons} pins={pins} pinTasks={pinTasks} pinRings={pinRings}
                                       placing={placing} previewFrom={areaStart && placing !== 'shape:line' && placing !== 'shape:arrow' ? areaStart : null}
                                onPlace={onPlace} onContext={(x, y) => {
                                ctxAt.current = [x, y];
                            }} onlyProblems={onlyProblems} problemIds={problemIds} bg={bg} mode={mode}
                                       ringIds={target ? target.ids : NONE} floorIds={floorIds} selId={picked?.id} onPick={setPicked}
                                       onUserPan={() => setFollow(false)}
                                       onView={(v) => {
                                           scaleEl.current?.(v.scale);
                                           clearTimeout(viewSave.current);
                                           viewSave.current = setTimeout(() => saveView(v), 500);
                                       }}
                                       anchor={pinForm ? {el: anchorEl, xy: [pinForm.pin.x, pinForm.pin.y]} : null}
                                       onHover={(x, y) => {
                                           if (hoverEl.current) hoverEl.current.textContent = x == null ? '' : `${cellOf(x, y)} · ${fmt(x)} m, ${fmt(y)} m`;
                                       }}/>
                        </div>
                    </Dropdown>
                    )}
                    <Space.Compact orientation="vertical" className="mapzoom">
                        <Tooltip title="Zoom in" placement="left"><Button icon={<PlusOutlined/>} aria-label="Zoom in"
                                                                          onContextMenu={zoomCtx}
                                                                          onClick={() => canvas.current?.zoom(1.5)}/></Tooltip>
                        <Tooltip title="Zoom out" placement="left"><Button icon={<MinusOutlined/>} aria-label="Zoom out"
                                                                           onContextMenu={zoomCtx}
                                                                           onClick={() => canvas.current?.zoom(1 / 1.5)}/></Tooltip>
                        <Tooltip title="Whole map" placement="left"><Button icon={<ExpandOutlined/>}
                                                                            aria-label="Whole map"
                                                                            onContextMenu={zoomCtx}
                                                                            onClick={() => canvas.current?.whole()}/></Tooltip>
                        <Tooltip title={player ? `Go to ${player.name}` : 'No player'} placement="left"><Button
                            icon={<UserOutlined/>} aria-label="Go to player" disabled={!player} onContextMenu={zoomCtx}
                            onClick={() => player && canvas.current?.flyTo([player.xy], 60)}/></Tooltip>
                        <Tooltip title={follow ? 'Stop following' : 'Follow player'} placement="left"><Button
                            icon={<AimOutlined/>} aria-label="Follow player" aria-pressed={follow}
                            type={follow ? 'primary' : 'default'} disabled={!player} onContextMenu={zoomCtx}
                            onClick={() => setFollow((f) => !f)}/></Tooltip>
                    </Space.Compact>
                    {view3d ? null : <div className="mapbg" onContextMenu={withContext([
                        {key: 'colour', icon: <EyeOutlined/>, label: 'Colour map', disabled: mode === 'colour'},
                        {key: 'dark', icon: <EyeInvisibleOutlined/>, label: 'Dark map', disabled: mode === 'dark'},
                    ], setMode)}><Segmented size="small" value={mode} onChange={setMode}
                                            options={[{value: 'colour', label: 'Colour map'}, {
                                                value: 'dark',
                                                label: 'Dark map'
                                            }]} aria-label="Map background"/></div>}
                    {view3d ? null : <div className="mapscale" aria-hidden="true">
                        <ScaleBar initial={savedView?.scale || 0.1} setRef={scaleEl}/>
                        <span className="sub" ref={hoverEl}/></div>}
                    {/* Always mounted so a screen reader announces the card when a marker is picked. */}
                    <div role="status" aria-label="Selected on the map">{info ? <div className="mapfloat">{info}</div> : null}</div>
                    <NewNetwork open={newNet} onClose={() => setNewNet(false)} onStart={({layer, name}) => {
                        setNewNet(false);
                        setPicked(null);
                        setEdit({
                            id: newNetId(),
                            name,
                            color: DRAW_COLORS[3][1],
                            layer,
                            lines: new Set(),
                            flags: {},
                            original: null
                        });
                        showLayer(layer);
                    }}/>
                    <ManageNetworks open={manageNets} onClose={() => setManageNets(false)} N={N} S={S} ctx={netCtx} message={msg} resolved={resolvedNets}
                                    flyTo={(n) => canvas.current?.flyTo([n.at], 25)}/>
                    <AreaIconModal area={iconArea} open={!!iconArea} onClose={() => setIconArea(null)} list={areaIcons}
                                   onSave={setAreaIcon} images={nodeIcons}/>
                    <ManageCategories open={manageCats} onClose={() => setManageCats(false)} C={CATS} message={msg}/>
                    {pinForm ? (
                        <div className="mapanchor" ref={setAnchorEl}>
                            {pinForm.pin.shape ? <DrawForm pin={pinForm.pin} editing={pinForm.editing} onSave={savePin}
                                                           onCancel={() => setPinForm(null)}/>
                                : <PinForm pin={pinForm.pin} editing={pinForm.editing} onSave={savePin}
                                           onCancel={() => setPinForm(null)}/>}
                        </div>
                    ) : null}
                </div>
                {sidePanel}
            </div>
        </div>
    );
}
