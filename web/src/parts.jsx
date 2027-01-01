// Parts shared by the pages: the figure strip, one tile per machine, train or container, and the Dashboard's status band
// (the website's tile field with its pixel factory).
import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Tooltip} from 'antd';
import {withContext} from './contextmenu.jsx';

/* How many rows of a height fit in an element. */
export function useRows(rowH, extra = 0) {
    const ref = useRef(null);
    const [n, setN] = useState(6);
    useEffect(() => {
        const ro = new ResizeObserver(([e]) => setN(Math.max(3, Math.floor((e.contentRect.height - extra) / rowH))));
        ro.observe(ref.current);
        return () => ro.disconnect();
    }, []);
    return [ref, n];
}

/* True from 1500 px, where the tables have room for their extra columns. */
export function useWide() {
    const [w, setW] = useState(window.innerWidth);
    useEffect(() => {
        const f = () => setW(window.innerWidth);
        window.addEventListener('resize', f);
        return () => window.removeEventListener('resize', f);
    }, []);
    return w >= 1500;
}

/* One row of figures, the same on every page. items: {k, label, value, of, sub, on, onClick, menu}; menu = [items, onSelect]
   for the right click. With `fit` (items carry `icon`): each cell shows its icon beside the name. When the names do not
   fit on one line, the names move to tooltips and only the icons stay. When the icons do not fit either, the cells
   tighten and drop the "/ total" part, which the tooltip then carries. */
export function Figs({items, extra, fit}) {
    const box = useRef(null);
    const [mode, setMode] = useState('');
    const measure = useCallback(() => {
        const el = box.current;
        if (!el) return;
        // Lay the row out with every name on one line, before the browser paints, and see if it fits.
        el.classList.remove('figs-icons', 'figs-tight');
        el.classList.add('figs-measure');
        const over = () => el.scrollWidth > el.clientWidth;
        const icons = over();
        if (icons) el.classList.add('figs-icons');
        const tight = icons && over();
        if (tight) el.classList.add('figs-tight');
        el.classList.remove('figs-measure');
        setMode(tight ? 'tight' : icons ? 'icons' : '');
    }, []);
    useLayoutEffect(() => {
        if (fit) measure();
    });
    useEffect(() => {
        if (!fit || !box.current) return undefined;
        const ro = new ResizeObserver(measure);
        ro.observe(box.current);
        document.fonts?.ready.then(measure);
        return () => ro.disconnect();
    }, [fit, measure]);
    return (
        <div className={fit ? 'figs figs-fit' : 'figs'} ref={box}>
            {items.map((x) => {
                const T = x.onClick ? 'button' : 'div';
                const cell = (
                    <T key={x.k} type={x.onClick ? 'button' : undefined} className={`fig${x.on ? ' on' : ''}`} onClick={x.onClick} aria-pressed={x.onClick ? !!x.on : undefined}
                       onContextMenu={x.menu ? withContext(...x.menu) : undefined}>
                        {x.icon ? <span className="fig-i" aria-hidden="true">{x.icon}</span> : null}
                        <span className="fig-l">{x.label}</span>
                        <span className="fig-v num">{x.value}{x.of ? <small className={String(x.of).startsWith(' /') ? 'fig-total' : undefined}>{x.of}</small> : null}{x.sub ? <em>{x.sub}</em> : null}</span>
                    </T>
                );
                return fit ? <Tooltip key={x.k} title={mode ? <>{x.label}{mode === 'tight' ? <>: {x.value}{x.of}</> : null}{x.sub ? <><br/>{x.sub}</> : null}</> : null}>{cell}</Tooltip> : cell;
            })}
            {extra ? <div className="fig-x">{extra}</div> : null}
        </div>
    );
}

/* One tile per machine. Every state has its own shape as well as its colour. */
export const TILE = {
    unpowered: 'No power', attn: 'Needs attention', slow: 'Producing, needs attention', blocked: 'Backed up', idle: 'Idle', producing: 'Producing', full: 'Full', some: 'In use', stale: 'Unchanged 30+ min', empty: 'Empty',
    derailed: 'Derailed', moving: 'Moving', docked: 'Docked', stopped: 'Stopped', nofuel: 'Out of fuel',
};
const RANK = ['unpowered', 'derailed', 'stopped', 'nofuel', 'attn', 'slow', 'blocked', 'idle', 'docked', 'producing', 'moving', 'full', 'some', 'stale', 'empty'];
export function Tiles({list: given, size = 14, label}) {
    const all = given.map((x) => (TILE[x.st] ? x : {...x, st: 'idle'})); // paused and unconfigured machines
    // More than 20 machines: 20 tiles that keep the proportions, and every state that occurs keeps at least one.
    const by = RANK.map((k) => all.filter((x) => x.st === k)).filter((g) => g.length);
    const list = all.length <= 20 ? all : by.flatMap((g) => g.slice(0, Math.max(1, Math.round((g.length / all.length) * 20))));
    const s = [...list].sort((a, b) => RANK.indexOf(a.st) - RANK.indexOf(b.st));
    return (
        <span className="tiles" role="img" aria-label={label} style={{'--ts': `${size}px`}}>
            {s.map((x, i) => <Tooltip key={x.id ?? i} title={`${x.name}, ${TILE[x.st].toLowerCase()}`} mouseEnterDelay={0.2}><i className={`t-${x.st}`} style={x.fill != null ? {'--f': `${x.fill}%`} : undefined}/></Tooltip>)}
        </span>
    );
}
export const TileKey = ({states}) => (
    <span className="tilekey">{states.map((s) => <span key={s}><span className="tiles" style={{'--ts': '10px'}}><i className={`t-${s}`} style={{'--f': '50%'}}/></span>{TILE[s]}</span>)}</span>
);

const PAL = {
    orange: ['#ff6f00', '#ff6f00', '#ff6f00', '#ff7c14', '#f76a00', '#ff8a2b'],
    teal: ['#1f5b69', '#1f5b69', '#1f5b69', '#24636f', '#1b5361', '#2b6d7b'],
    grey: ['#28282c', '#28282c', '#28282c', '#2d2d32', '#242428', '#333338'],
};
const hash = (i, j) => { const n = Math.sin(i * 12.9 + j * 78.2) * 43758.5; return n - Math.floor(n); };

/* The website's tile field with its pixel factory, saying the one thing that matters now. The colour is the state:
   orange = something needs you, teal = running, grey = the game is off. Lit machines = share of machines producing.
   The factory moves only while something is lit: ore rides the belt, the miner drills, lit machines smoke. */
export function StatusBand({kind, title, sub, lit}) {
    const ref = useRef(null);
    const [w, setW] = useState(1600);
    useEffect(() => {
        const ro = new ResizeObserver(([e]) => setW(e.target.clientWidth));
        ro.observe(ref.current);
        return () => ro.disconnect();
    }, []);
    const H = 104;
    const T = 26;
    const cells = [];
    for (let j = 0; j < H / T; j++) {
        for (let i = 0; i < Math.ceil(w / T); i++) {
            const q = hash(i, j);
            const c = PAL[kind][Math.floor((i > (w / T) * 0.55 ? q : q * 0.72) * 6)];
            if (c !== PAL[kind][0]) cells.push(<rect key={`${i}-${j}`} x={i * T} y={j * T} width={T} height={T} fill={c}/>);
        }
    }
    const fg = kind === 'orange' ? '#1d1d1d' : kind === 'teal' ? '#0f2c33' : '#4a4a50';
    const win = {orange: '#ffd9b8', teal: '#bfe3ea', grey: '#28282c'}[kind];
    const ore = {orange: '#7a2f12', teal: '#5bb5c8', grey: '#3a3a40'}[kind];
    const by = H - 16;
    const moving = kind !== 'grey' && lit > 0;
    const sx = Math.max(w * 0.5, w - 700);
    const R = (x, y, a, b, f = fg, k = '') => <rect key={`${x}${y}${a}${k}`} x={x} y={y} width={a} height={b} fill={f}/>;
    const machines = [0, 1, 2, 3].map((n) => {
        const x = w - 360 + n * 82;
        const y = by - 58;
        const on = n < lit;
        return [R(x + 21, y + 46, 8, 14), R(x, y, 50, 46), R(x + 7, y - 10, 9, 10), R(x + 13, y + 14, 24, 17, on ? win : kind === 'orange' ? '#4a2a14' : fg === '#0f2c33' ? '#173f49' : '#28282c', 'w'),
            ...(on ? [[2, 16, 5, 0.6], [7, 22, 5, 0.35]].map(([dx, dy, s, o], k) => <rect key={`s${n}${dx}`} className="sb-smoke" style={{animationDelay: `${-(n * 0.4 + k * 0.8)}s`}} x={x + 7 + dx} y={y - dy - 2} width={s} height={s} fill={fg} opacity={o}/>) : [])];
    });
    return (
        <section ref={ref} className={`sband sband-${kind}${moving ? ' sband-on' : ''}`} aria-label="Status">
            <svg width={w} height={H} aria-hidden="true">
                {cells}
                {w > 1000 ? <>
                    {R(sx, by, w - sx, 6)}
                    {Array.from({length: Math.ceil((w - sx) / T)}, (_, i) => R(sx + i * T + 11, by + 6, 3, 12))}
                    {/* one spare piece under the miner, so the belt loops without a gap */}
                    {kind === 'grey' ? null : <g className="sb-ore">{Array.from({length: Math.ceil((w - sx - 30) / 26)}, (_, i) => R(sx + 30 + i * 26, by - 8, 8, 8, ore))}</g>}
                    <g className="sb-drill">{R(sx + 13, by - 40, 18, 20)}{R(sx + 4, by - 40, 36, 4)}</g>
                    {R(sx, by - 22, 44, 22)}
                    {machines}
                </> : null}
            </svg>
            <div className="sband-t">
                <h2>{title}</h2>
                <p>{sub}</p>
            </div>
        </section>
    );
}

/* The height left for an element, for charts that fill their card. */
export function useFill() {
    const ref = useRef(null);
    const [h, setH] = useState(240);
    useEffect(() => {
        if (!ref.current) return undefined;
        const ro = new ResizeObserver(([e]) => setH(Math.floor(e.contentRect.height)));
        ro.observe(ref.current);
        return () => ro.disconnect();
    }, []);
    return [ref, h];
}
