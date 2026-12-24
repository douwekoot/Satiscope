// Rebuild drawings, plain SVG: the floors stacked in isometric view, a floor seen from above, and the factory as built.
// The picked line is teal; machines are grey.
import {outputOf} from './rebuild.js';
import {C} from './theme.js';

const COS = Math.cos(Math.PI / 6);
const iso = (x, y, z) => [(x - y) * COS, (x + y) / 2 - z];
const pts = (a) => a.map((p) => iso(...p).join(',')).join(' ');
const GREY = {top: '#8a8a92', left: '#4a4a51', right: '#64646c'};
const TEAL = {top: '#4fa3b8', left: C.teal, right: '#2d7486'};
const FLAT = {on: '#2d7486', off: '#55555d', edge: '#c9c9ce'};
const gridLines = (size) => Array.from({length: Math.max(0, Math.ceil(size / 8) - 1)}, (_, i) => (i + 1) * 8);

function Box({x, y, z, w, d, h, top, left, right}) {
    return (
        <g stroke="#141416" strokeWidth={0.35} strokeLinejoin="round">
            <polygon points={pts([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]])} fill={left}/>
            <polygon points={pts([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]])} fill={right}/>
            <polygon points={pts([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]])} fill={top}/>
        </g>
    );
}

export function IsoView({layout, lines, picked, floor, onPick}) {
    const {floors, w, d} = layout;
    if (!floors.length) return null;
    const tall = Math.max(8, ...floors.flatMap((f) => f.rows.map((r) => r.h)));
    const gap = (w + d) * 0.28 + tall + 6;
    const top = (floors.length - 1) * gap + tall;
    const unit = Math.max(3.2, (w + d) * COS / 40); // text size that stays readable as the factory grows
    const left = -d * COS - unit * 16;
    const box = [left, -top - unit, w * COS - left + unit, (w + d) / 2 + top + unit * 3];
    const byKey = new Map(lines.map((l) => [l.key, l]));
    return (
        <svg viewBox={box.join(' ')} width="100%" height="100%" role="img" aria-label={`The rebuild on ${floors.length} floors`}>
            {floors.map((f, n) => {
                const z = n * gap;
                const [tx, ty] = iso(0, d, z);
                return (
                    <g key={f.floor} opacity={floor !== 'All' && floor !== f.floor ? 0.18 : 1}>
                        <Box x={0} y={0} z={z - 1.5} w={w} d={d} h={1.5} top="#2c2c31" left="#1f1f22" right="#242428"/>
                        {gridLines(w).map((x) => <polyline key={`x${x}`} points={pts([[x, 0, z], [x, d, z]])} stroke="#3a3a40" strokeWidth={0.2} fill="none"/>)}
                        {gridLines(d).map((y) => <polyline key={`y${y}`} points={pts([[0, y, z], [w, y, z]])} stroke="#3a3a40" strokeWidth={0.2} fill="none"/>)}
                        {f.rows.map((r) => (
                            <g key={r.key} onClick={() => onPick(r.key)} style={{cursor: 'pointer'}}>
                                {/* One manifold in (solid) and one out (dashed) per rank of machines. */}
                                {r.machines.filter((_, i) => i % r.per === 0).map((m, rank) => {
                                    const end = r.x + Math.min(r.per, r.count - rank * r.per) * (r.w + 2) - 2;
                                    return (
                                        <g key={rank} fill="none">
                                            <polyline points={pts([[r.x - 3, m.y - 2, z], [end, m.y - 2, z]])} stroke={C.text3} strokeWidth={0.8}/>
                                            <polyline points={pts([[r.x, m.y + r.d + 2, z], [end + 3, m.y + r.d + 2, z]])} stroke={C.text2} strokeWidth={0.8} strokeDasharray="2 1"/>
                                        </g>
                                    );
                                })}
                                {r.machines.map((m, i) => <Box key={i} x={m.x} y={m.y} z={z} w={r.w} d={r.d} h={r.h} {...(picked === r.key ? TEAL : GREY)}/>)}
                            </g>
                        ))}
                        <g textAnchor="end" fontSize={unit}>
                            <text x={tx - 3} y={ty - f.rows.length * unit * 1.3} fill={C.text}>Floor {f.floor}</text>
                            {f.rows.map((r, i) => (
                                <text key={r.key} x={tx - 3} y={ty - (f.rows.length - 1 - i) * unit * 1.3} fill={picked === r.key ? '#6fc3d9' : C.text3} fontSize={unit * 0.9}>
                                    {r.count} × {outputOf(byKey.get(r.key))}
                                </text>
                            ))}
                        </g>
                    </g>
                );
            })}
        </svg>
    );
}

function Sheet({w, d, label, children}) {
    return (
        <svg viewBox={`-2 -2 ${w + 4} ${d + 4}`} width="100%" height="100%" preserveAspectRatio="xMidYMin meet" role="img" aria-label={label}>
            {gridLines(w).map((x) => <line key={`x${x}`} x1={x} x2={x} y1={0} y2={d} stroke={C.border} strokeWidth={0.25}/>)}
            {gridLines(d).map((y) => <line key={`y${y}`} x1={0} x2={w} y1={y} y2={y} stroke={C.border} strokeWidth={0.25}/>)}
            {children}
        </svg>
    );
}

const Rect = ({x, y, w, d, on}) => <rect x={x} y={y} width={w} height={d} fill={on ? FLAT.on : FLAT.off} stroke={FLAT.edge} strokeWidth={0.3}/>;

/* The floors seen from above, side by side, all at one scale. */
export function TopView({layout, picked, floor, onPick}) {
    const shown = layout.floors.filter((f) => floor === 'All' || f.floor === floor);
    return (
        <div className="rbfloors">
            {shown.map((f) => (
                <div key={f.floor}>
                    <div className="sub">Floor {f.floor}</div>
                    <Sheet w={layout.w} d={layout.d} label={`Floor ${f.floor} seen from above`}>
                        {f.rows.map((r) => (
                            <g key={r.key} onClick={() => onPick(r.key)} style={{cursor: 'pointer'}}>
                                {r.machines.map((m, i) => <Rect key={i} x={m.x} y={m.y} w={r.w} d={r.d} on={picked === r.key}/>)}
                            </g>
                        ))}
                    </Sheet>
                </div>
            ))}
        </div>
    );
}

export function BuiltView({plan, picked, onPick}) {
    return (
        <Sheet w={Math.max(plan.w, 8)} d={Math.max(plan.d, 8)} label="The factory as built, seen from above">
            {plan.boxes.map((b, i) => (
                <g key={i} onClick={() => onPick(b.key)} style={{cursor: 'pointer'}}>
                    <Rect x={b.x} y={b.y} w={b.w} d={b.d} on={picked === b.key}/>
                </g>
            ))}
        </Sheet>
    );
}
