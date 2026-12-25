// One item's made and used per minute over the last hour, day or week (GET /api/history/items), for the whole world.
import {useEffect, useState} from 'react';
import {Flex, Segmented, Typography} from 'antd';
import {Legend, TimeChart} from './chart.jsx';
import {S} from './history.jsx';
import {C} from './theme.js';

const RANGES = {hour: {ms: 3600e3, step: 300}, day: {ms: 86400e3, step: 900}, week: {ms: 7 * 86400e3, step: 3600}};
const POLL_MS = 60000;

export default function ItemHistory({name}) {
    const [range, setRange] = useState('day');
    const [data, setData] = useState(null);
    const [hover, setHover] = useState(null);

    useEffect(() => {
        if (!name) return undefined;
        let on = true;
        setData(null);
        const load = () => {
            const {ms, step} = RANGES[range];
            const to = Date.now();
            const from = to - ms;
            fetch(`/api/history/items?item=${encodeURIComponent(name)}&from=${from}&to=${to}&step=${step}`)
                .then((r) => (r.ok ? r.json() : false))
                .catch(() => false)
                .then((x) => on && setData(x ? {...x, from, to} : false));
        };
        load();
        const id = setInterval(load, POLL_MS);
        return () => {
            on = false;
            clearInterval(id);
        };
    }, [name, range]);

    // No history here (switched off, a friend's view, an older companion): the block is left out.
    if (data === false) return null;
    const series = data ? [
        S('made', 'Made', data.made, C.text, 'solid', 'none', {unit: '/min'}),
        S('used', 'Used', data.used, C.text3, 'dashed', 'none', {unit: '/min'}),
    ] : [];
    return (
        <Flex vertical gap={8} style={{borderTop: '1px solid var(--border)', paddingTop: 12}}>
            <Flex justify="space-between" align="center" gap={8} wrap>
                <Typography.Text strong>Made and used, whole world</Typography.Text>
                <Segmented size="small" aria-label="History range" value={range} onChange={setRange}
                           options={[{value: 'hour', label: 'Hour'}, {value: 'day', label: 'Day'}, {value: 'week', label: 'Week'}]}/>
            </Flex>
            {series.length ? <Legend series={series}/> : null}
            <div style={{height: 160}}>
                {data ? (
                    <TimeChart id="item-history" label={`${name} made and used per minute`} t={data.t} series={series}
                               from={data.from} to={data.to} gapMs={data.stepSeconds * 2500} height={160} digits={1}
                               hover={hover} onHover={setHover} emptyText="Nothing recorded yet"/>
                ) : null}
            </div>
        </Flex>
    );
}
