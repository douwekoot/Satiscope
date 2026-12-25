// AWESOME Sink: points, coupons and the time to the next coupon. Data: live.sink (src/sink.js, FRM getResourceSink).
import {useMemo} from 'react';
import {Card, Empty, Flex, Progress} from 'antd';
import {useCompanion} from '../companion.jsx';
import {TimeChart} from '../chart.jsx';
import {seenAt} from '../common.jsx';
import {C} from '../theme.js';
import {Figs, useFill} from '../parts.jsx';

const fmt = (n) => Number(n).toLocaleString('en-US');
export function eta(min) {
    if (min == null) return '—';
    if (min < 1) return 'under 1 min';
    return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`;
}

export default function Sink() {
    const s = useCompanion().live?.sink;
    const [box, room] = useFill();
    const chart = useMemo(() => {
        const ser = s?.series ?? [];
        return ser.length >= 2 ? {t: ser.map((x) => x[0]), v: ser.map((x) => x[1]), from: ser[0][0], to: ser.at(-1)[0]} : null;
    }, [s]);
    if (!s) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No AWESOME Sink data"/></Card>;
    return (
        <div className="pgfill">
            <Figs items={[
                {k: 'n', label: 'Next coupon in', value: eta(s.etaMin), sub: `${fmt(s.toNext)} points to go`},
                {k: 'p', label: 'Points per minute', value: s.perMin == null ? '—' : fmt(s.perMin), sub: s.asOf ? `As of ${seenAt(s.asOf)}` : undefined},
                {k: 'c', label: 'Coupons', value: fmt(s.coupons)},
                {k: 't', label: 'Total points', value: fmt(s.total)},
            ]}/>
            <Card size="small" title="Next coupon" extra={<span className="num sub">{s.percent}%</span>}>
                <Flex vertical gap={8}>
                    <Progress percent={s.percent} showInfo={false} strokeColor={C.tealLit} railColor={C.border} strokeLinecap="butt" size={{height: 12}} aria-label="Next coupon"/>
                    {s.dropPct != null ? <div className="dact" style={{borderLeftColor: C.orange}}>
                        <div className="dacttext">Points per minute fell by {s.dropPct}% in the last 5 minutes. Check that the Sinks are fed.</div>
                    </div> : null}
                </Flex>
            </Card>
            <Card size="small" title="Points per minute" className="pgchart">
                <div className="pgchart-b" ref={box}>
                    <TimeChart id="sink-rate" label="Points per minute over the last 10 minutes" height={Math.max(150, Math.min(340, room))} labels={false}
                               t={chart?.t ?? []} from={chart?.from ?? 0} to={chart?.to ?? 1} gapMs={60000} unit=" /min" digits={0}
                               series={[{key: 'p', label: 'Points per minute', values: chart?.v ?? [], color: '#5bb5c8', line: 'solid'}]}
                               emptyText="Collecting points"/>
                </div>
            </Card>
        </div>
    );
}
