// Drones, trucks and other vehicles: state words, fuel, what to do and the stops of one vehicle, used by Transport and the
// Map. Data: live.vehicles (src/vehicles.js); their stops come from live.dronePorts and live.truckStations.
import {Flex, Tag} from 'antd';

/* [mark, label] per state: filled circle moving, hollow square docked, hatched triangle stuck, orange square no fuel. */
export const VSTATE = {
    stuck: ['hatch', 'Stuck'],
    nofuel: ['orange', 'No fuel'],
    docked: ['docked', 'Docked'],
    idle: ['docked', 'Parked'],
    moving: ['producing', 'Moving'],
};
const WHAT = {
    stuck: 'Not moving with Autopilot on and no dock. Check for a blocked path near its next stop.',
    nofuel: 'Out of fuel. Load fuel into it or add a supply at its stop.',
};

export const isDrone = (v) => v.type === 'Drone';

export function duration(ms) {
    if (ms == null) return '—';
    const s = Math.round(ms / 1000);
    return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
}

export const fuelText = (v) => (v.state === 'nofuel' ? (isDrone(v) ? 'Port empty' : 'Empty') : v.fuelPct != null ? `${v.fuelName} ${v.fuelPct}%` : '—');
const perMin = (n) => (n ? ` (${n}/min)` : '');
/* A drone port's fuel as "Batteries · 184 (4.2/min)", or Empty when the slot holds none. */
export const portFuel = (p) => (p.fuelAmount > 0 ? `${p.fuelName ?? 'Fuel'} · ${p.fuelAmount.toLocaleString('en-US')}${perMin(p.fuelPerMin)}` : p.fuelName ? `${p.fuelName} · 0` : 'Empty');

/* What to do for a vehicle without fuel: a drone burns the fuel of its home port. */
export const whatToDo = (v, port) => {
    if (v.state === 'nofuel' && isDrone(v) && v.home) return `Home port is out of ${port?.fuelName ?? 'fuel'}. Supply fuel to ${v.home} to resume flights.`;
    return WHAT[v.state] ?? null;
};

/* The ports a drone flies between, or the stations a truck stops at, with the fuel each one holds. */
export function StopList({v, M}) {
    const drone = isDrone(v);
    const rows = drone
        ? [['Home', v.home], ['Paired', v.stops?.[1]]].filter(([, n]) => n).map(([role, name]) => {
            const p = M.dronePorts.find((x) => x.name === name);
            return {key: role, role, name, next: v.nextName === name, sub: p ? `${p.inPerMin}/min in · ${p.outPerMin}/min out` : null,
                fuel: p ? portFuel(p) : '—', low: p ? p.fuelAmount === 0 : false};
        })
        : (v.stops || []).map((name, i) => {
            const s = M.truckStations.find((x) => x.name === name);
            return {key: `${i}-${name}`, role: s?.mode === 'load' ? 'Load' : s?.mode === 'unload' ? 'Unload' : null, name, next: v.next === i,
                sub: s?.status || null, fuel: s ? (s.fuelAmount > 0 ? `${s.fuelName} ${s.fuelAmount.toLocaleString('en-US')}` : 'No fuel supply') : '—', low: false};
        });
    if (!rows.length) return null;
    return (
        <div style={{marginTop: 16}}>
            <div className="ktitle">{drone ? 'Ports and fuel' : 'Stops and station fuel'}</div>
            <Flex vertical gap={4} style={{marginTop: 4}}>
                {rows.map((r) => (
                    <Flex key={r.key} justify="space-between" align="center" gap={12}
                          style={{border: '1px solid var(--border)', padding: '6px 10px', borderLeft: r.next ? '3px solid var(--teal)' : undefined}}>
                        <div style={{minWidth: 0}}>
                            <div style={{fontWeight: 500}}>{r.role ? `${r.role}: ` : ''}{r.name} {r.next ? <Tag variant="outlined" style={{margin: 0}}>Next</Tag> : null}</div>
                            {r.sub ? <div className="sub">{r.sub}</div> : null}
                        </div>
                        <span className="num" style={{color: r.low ? 'var(--orange)' : 'var(--text2)', textAlign: 'right'}}>{r.fuel}</span>
                    </Flex>
                ))}
            </Flex>
        </div>
    );
}
