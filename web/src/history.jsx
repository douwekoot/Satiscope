// Saved history for the charts on Power and Overview: GET /api/history (docs/client-api.md), polled every 30 s.
// One range (1 h / 24 h / 7 d) is shared by every page and remembered as sc-history-range.
import {useCallback, useEffect, useState} from 'react';
import {Alert, Button, Empty, Segmented, Skeleton} from 'antd';
import {SettingOutlined} from '@ant-design/icons';
import {fmt} from './common.jsx';
import {useStore} from './store.js';

export const RANGES = {
    '1h': {ms: 3600e3, step: 60, label: '1 h'},
    '24h': {ms: 86400e3, step: 300, label: '24 h'},
    '7d': {ms: 7 * 86400e3, step: 1800, label: '7 d'}
};
// Metrics a companion started before they existed rejects (400): asked for again without them.
const NEWER = ['powerMaxMW'];
const METRICS = ['powerUsedMW', 'powerMaxMW', 'powerCapacityMW', 'batteryPct', 'fuseTripped', 'machinesTotal', 'machinesProducing', 'machinesBlocked',
    'machinesIdle', 'machinesUnpowered', 'storageFull', 'topItem', 'topItemNetPerMin'];
const POLL_MS = 30000;

const getHistory = async (from, to, step, metrics) => {
    const x = await fetch(`/api/history?from=${from}&to=${to}&step=${step}&metrics=${metrics.join(',')}`);
    if (x.status === 400 && metrics.some((m) => NEWER.includes(m))) return getHistory(from, to, step, metrics.filter((m) => !NEWER.includes(m)));
    return {status: x.status, body: x.ok ? await x.json() : null};
};

export function useRange() {
    const [range, setRange] = useStore('sc-history-range', '24h');
    return [RANGES[range] ? range : '24h', setRange];
}

export function RangePick({range, setRange}) {
    return <Segmented size="small" value={range} onChange={setRange} aria-label="Time range"
                      options={Object.entries(RANGES).map(([value, x]) => ({value, label: x.label}))}/>;
}

/* { state: 'loading' | 'off' | 'none' | 'error' | 'ok', info, data } */
export function useHistory(range) {
    const [res, setRes] = useState({state: 'loading'});
    const load = useCallback(async () => {
        const r = RANGES[range];
        const to = Date.now();
        const from = to - r.ms;
        try {
            const [info, hist] = await Promise.all([
                fetch('/api/history/info').then((x) => (x.ok ? x.json() : null)),
                getHistory(from, to, r.step, METRICS),
            ]);
            if (hist.status === 503) {
                setRes({state: 'none'});
                return;
            }
            if (!hist.body) {
                setRes({state: 'error'});
                return;
            }
            setRes({
                state: info && info.active === false && !hist.body.t.length ? 'off' : 'ok',
                info,
                data: {...hist.body, from, to}
            });
        } catch {
            setRes((old) => (old.state === 'ok' ? old : {state: 'error'}));
        }
    }, [range]);
    useEffect(() => {
        setRes((old) => (old.state === 'ok' ? old : {state: 'loading'}));
        load();
        const id = setInterval(load, POLL_MS);
        return () => clearInterval(id);
    }, [load]);
    return res;
}

/* What a chart card shows until there is something to draw; children render once there are samples. */
export function HistoryGate({res, range, go, children}) {
    const n = res.data?.t.length ?? 0;
    const empty = (text, extra) => <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text}>{extra}</Empty>;
    if (res.state === 'loading') return <Skeleton active paragraph={{rows: 4}}/>;
    if (res.state === 'none') return empty('Saved history is not available in this companion. It needs Node 22.13 or later.');
    if (res.state === 'off') return empty('History is off. Turn it on in Settings to record power, machines and storage over time.',
        <Button icon={<SettingOutlined/>} onClick={() => go('settings')}>Open Settings</Button>);
    if (res.state === 'error') return empty('Could not read the history. It tries again in 30 seconds.');
    if (!n) return empty(`Nothing recorded in the last ${RANGES[range].label}. History fills in while the game runs.`);
    const every = res.info?.sampleSeconds ? (res.info.sampleSeconds === 60 ? 'once a minute' : `every ${fmt(res.info.sampleSeconds)} s`) : null;
    return (
        <>
            {n < 3 ? <Alert type="info" showIcon={false} style={{marginBottom: 12}}
                            title={`Only ${n} ${n === 1 ? 'sample' : 'samples'} so far. The charts fill in as the game runs${every ? `, ${every}` : ''}.`}/> : null}
            {children}
        </>
    );
}

/* A jump of more than two buckets (or two samples) means the game was off or paused: break the line there. */
export const gapOf = (data, info) => Math.max(data.stepSeconds || 60, info?.sampleSeconds || 60) * 2500;
export const S = (key, label, values, color, line, marker, extra = {}) => ({
    key,
    label,
    values,
    color,
    line,
    marker, ...extra
});
export const lastOf = (arr) => {
    for (let i = (arr || []).length - 1; i >= 0; i--) if (arr[i] != null) return i;
    return -1;
};
