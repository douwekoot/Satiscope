// Small parts shared by the pages: number format, state marks, the resizable two-column Split and the map crop.
import {Children, useEffect, useState} from 'react';
import {Splitter, Tooltip} from 'antd';
import {
    CheckCircleFilled,
    ClockCircleOutlined,
    CloseCircleFilled,
    ExclamationCircleFilled,
    MinusCircleOutlined,
    PauseCircleFilled,
    PauseOutlined,
    StopFilled,
    WarningFilled,
} from '@ant-design/icons';
import {C} from './theme.js';
import {useStaticLayers} from './companion.jsx';

export const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', {
    maximumFractionDigits: d,
    minimumFractionDigits: d
});

/* A grey filled square: a docked train, as the map draws it. */
const DockedIcon = ({style, ...p}) => (
    <svg viewBox="0 0 14 14" width="1em" height="1em"
         style={{...style, display: 'inline-block', verticalAlign: '-0.125em'}} {...p}>
        <rect x="2" y="2" width="10" height="10" fill="currentColor"/>
    </svg>
);

/* Status icons: shape differs per state, not only colour. Red only for no power and derailed. */
const MARKS = {
    red: [WarningFilled, C.red, 'No power'],
    derailed: [CloseCircleFilled, C.red, 'Derailed'],
    hatch: [StopFilled, C.orange, 'Stopped'],
    orange: [ExclamationCircleFilled, C.orange, 'Needs attention'],
    producing: [CheckCircleFilled, C.text2, 'Producing'],
    blocked: [PauseCircleFilled, C.text3, 'Backed up'],
    idle: [MinusCircleOutlined, C.text3, 'Idle'],
    docked: [DockedIcon, C.text3, 'Docked'],
    stale: [ClockCircleOutlined, C.text3, 'Unchanged'],
    paused: [PauseOutlined, C.text3, 'Paused'],
    grey: [MinusCircleOutlined, C.text3, 'None'],
};
/* Red states: no power (†) and derailed (‡). Everything else that needs attention is orange. */
export const isRed = (sev) => sev === 'red' || sev === 'derailed';

export function Mark({sev, size = 12, title}) {
    const [Icon, color, label] = MARKS[sev] || [MinusCircleOutlined, C.text3, sev];
    return <Icon style={{color, fontSize: size + 2, flex: 'none'}} aria-label={title || label} role="img"/>;
}

const REF_TIPS = {
    '†': "No power: the machine's circuit is not supplying it.",
    '§': 'Train stopped: it is not moving and not docked.',
    '‡': 'Train derailed: it left the track and needs your help.'
};

export const RefMark = ({m, sev}) => (m ?
    <Tooltip title={REF_TIPS[m]}>
        <span className="ref" tabIndex={0} style={{color: isRed(sev) ? C.red : C.orange}}>{m}</span>
    </Tooltip> : null);

/* The lead of every detail panel (Dashboard, Trains, Map): the place, "What to do" with its rule (red for no power and
   derailed, else orange), then the facts as label-over-value pairs. s: { where, rule, ruleSev, sev, items, note }. */
export function DetailLead({s}) {
    const sev = s.ruleSev || s.sev;
    const col = isRed(sev) ? C.red : sev === 'blocked' ? C.line : C.orange;
    return (
        <div className="dlead">
            {s.where ? <div className="dwhere">{s.where}</div> : null}
            {s.rule ? <div className="dact" style={{borderLeftColor: col}}>
                <div className="ktitle">What to do</div>
                <div className="dacttext">{s.rule}</div>
            </div> : null}
            {s.items?.length ? <div className="facts">{s.items.map((it) => <div key={it.key} className="fact">
                <div className="ktitle">{it.label === 'Circuit'
                    ? <Tooltip title="Machines joined by power lines share one circuit."><span tabIndex={0}>{it.label}</span></Tooltip>
                    : it.label}</div>
                <div>{it.children}</div>
            </div>)}</div> : null}
            {s.note ? <div className="sub">{s.note}</div> : null}
        </div>
    );
}

/* Two columns side by side. From bp px up they sit in an antd Splitter (drag the bar, double-click it to reset);
   narrower they stack. Sizes survive page changes. */
const SPLIT_SIZES = {};

export function Split({id, cls, bp, init, min, on = true, children}) {
    const [w, setW] = useState(window.innerWidth);
    const [pct, setPct] = useState(SPLIT_SIZES[id] ?? init);
    useEffect(() => {
        const f = () => setW(window.innerWidth);
        window.addEventListener('resize', f);
        return () => window.removeEventListener('resize', f);
    }, []);
    const kids = Children.toArray(children);
    if (!on || w < bp || kids.length < 2) return <div className={cls}>{kids}</div>;
    const set = (v) => {
        SPLIT_SIZES[id] = v;
        setPct(v);
    };
    return (
        <div className={`${cls}-sp`} onDoubleClick={(e) => {
            if (e.target.closest?.('.ant-splitter-bar')) set(init);
        }}>
            <Splitter onResize={(z) => {
                if (z[0] + z[1] > 0) set(Math.round((z[0] / (z[0] + z[1])) * 1000) / 10);
            }}>
                <Splitter.Panel size={`${pct}%`} min={`${min}%`} max={`${100 - min}%`}>
                    <div style={{paddingRight: 8}}>{kids[0]}</div>
                </Splitter.Panel>
                <Splitter.Panel>
                    <div style={{paddingLeft: 8}}>{kids[1]}</div>
                </Splitter.Panel>
            </Splitter>
        </div>
    );
}

/* A crop of the map around some points (metres): static layers near them, then machines, storage, trains. */
export function PowerMeter({power, compact}) {
    const p = power;
    const pct = p.cap > 0 ? Math.min(100, (p.used / p.cap) * 100) : 0;
    const peak = p.cap > 0 ? Math.min(100, (p.peak / p.cap) * 100) : 0; // beyond capacity the marker stops at the end of the track
    return (
        <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={p.cap} aria-valuenow={p.used}
             aria-valuetext={`Consumption ${fmt(p.used)} MW of ${fmt(p.cap)} MW capacity, max consumption ${fmt(p.peak)} MW`}>
            <div className="track">
                <div className="fill" style={{width: `${pct}%`}}/>
                <div className="peak" style={{left: `calc(${peak}% - ${peak >= 100 ? 2 : 0}px)`}}/>
            </div>
            {compact ? null : (
                <>
                    <div className="scale">
                        <span>0</span>
                        <span>Capacity {fmt(p.cap)} MW</span>
                    </div>
                    {/* Own row under the scale so the label never meets Capacity; it sits left of its marker when the marker is far right. */}
                    <div className="scale" style={{marginTop: 0, height: 18}}>
                        <span
                            className="peaklabel"
                            style={peak > 50
                                ? {right: `${Math.max(0, 100 - Math.min(peak, 100))}%`, transform: 'none'}
                                : {left: `${peak}%`, transform: 'none'}}
                        >
                            Max consumption {fmt(p.peak)} MW
                        </span>
                    </div>
                </>
            )}
        </div>
    );
}

export function cropBox(pts, pad = 20) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad,
        y1 = Math.max(...ys) + pad;
    const w = Math.max(x1 - x0, 80);
    const h = Math.max(y1 - y0, 40);
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const ww = Math.max(w, h * 2.2);
    const hh = ww / 2.2;
    return [cx - ww / 2, cy - hh / 2, ww, hh];
}

/* "17:25" today, "29 Nov, 17:25" otherwise. */
export function seenAt(t) {
    const d = new Date(t);
    const time = d.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
    return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], {
        day: 'numeric',
        month: 'short'
    })}, ${time}`;
}
