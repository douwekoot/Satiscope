// AWESOME Sink: points, coupons and the time to the next coupon. Data: live.sink (src/sink.js, FRM getResourceSink).
import {useMemo} from 'react';
import {Card, Empty, Flex, Progress, Statistic} from 'antd';
import {useCompanion} from '../companion.jsx';
import {TimeChart} from '../chart.jsx';
import {C} from '../theme.js';

const fmt = (n) => Number(n).toLocaleString('en-US');
export function eta(min) {
    if (min == null) return '—';
    if (min < 1) return 'under 1 min';
    return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`;
}

export default function Sink() {
    const {live} = useCompanion();
    const s = live?.sink;
    const chart = useMemo(() => {
        const ser = s?.series ?? [];
        return ser.length >= 2 ? {t: ser.map((x) => x[0]), v: ser.map((x) => x[1]), from: ser[0][0], to: ser.at(-1)[0]} : null;
    }, [s]);
    if (!s) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No AWESOME Sink data"/></Card>;
    return (
        <div className="stack">
            <Card size="small" className="topgrid" styles={{body: {padding: 0, display: 'flex', flexWrap: 'wrap'}}}>
                {[['Total points', fmt(s.total)], ['Coupons', fmt(s.coupons)],
                    ['Points per minute', s.perMin == null ? '—' : fmt(s.perMin)], ['Next coupon in', eta(s.etaMin)]].map(([t, v]) => (
                    <Card.Grid key={t} hoverable={false} style={{flex: '1 1 160px', width: 'auto', padding: '12px 16px'}}>
                        <Statistic title={t} value={v}/>
                    </Card.Grid>
                ))}
            </Card>
            <Card size="small" title="Next coupon">
                <Flex vertical gap={8}>
                    <span>{fmt(s.toNext)} points to go</span>
                    <Progress percent={s.percent} showInfo={false} strokeColor={C.text2} trailColor={C.border} size={{height: 8}}/>
                    <span className="sub">{s.percent}% of this coupon. The time is worked out from the points of the last {s.perMin == null ? 'few' : '10'} minutes.</span>
                    {s.dropPct != null ? <div className="dact" style={{borderLeftColor: C.orange}}>
                        <div className="dacttext">Points per minute fell by {s.dropPct}% in the last 5 minutes. Check that the Sinks are fed.</div>
                    </div> : null}
                </Flex>
            </Card>
            <Card size="small" title="Points per minute">
                <TimeChart id="sink-rate" label="Points per minute over the last 10 minutes" height={150}
                           t={chart?.t ?? []} from={chart?.from ?? 0} to={chart?.to ?? 1} gapMs={60000} unit=" /min" digits={0}
                           series={[{key: 'p', label: 'Points per minute', values: chart?.v ?? [], color: C.text2, line: 'solid'}]}
                           emptyText="Collecting points"/>
            </Card>
        </div>
    );
}
