// Saved history for the charts on Power and Overview: GET /api/history (docs/client-api.md), polled every 30 s.
// One range (1 h / 24 h / 7 d, or Custom: a from-to window of your own) is shared by every page and remembered as
// sc-history-range; the custom window is sc-history-custom ({ from, to } in ms).
import {useCallback, useEffect, useState} from 'react';
import {Alert, Button, DatePicker, Empty, Flex, Segmented, Skeleton} from 'antd';
import dayjs from 'dayjs';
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

export const CUSTOM = 'custom';
const DAY = 86400e3;
const fmtWhen = (t) => dayjs(t).format('D MMM HH:mm');

export function useRange() {
    const [range, setRange] = useStore('sc-history-range', '24h');
    return [RANGES[range] || range === CUSTOM ? range : '24h', setRange];
}

/** The window a range covers now: { from, to, step, label }. Custom: about 300 buckets over the window you picked. */
export function useWindow(range) {
    const [custom] = useStore('sc-history-custom', null);
    return windowOf(range, custom);
}

function windowOf(range, custom) {
    if (range === CUSTOM) {
        const to = custom?.to ?? Date.now();
        const from = custom?.from ?? to - DAY;
        const step = Math.max(60, Math.round((to - from) / 1000 / 300 / 60) * 60);
        return {from, to, step, label: `${fmtWhen(from)} to ${fmtWhen(to)}`, custom: true};
    }
    const r = RANGES[range];
    const to = Date.now();
    return {from: to - r.ms, to, step: r.step, label: `the last ${r.label}`, custom: false};
}

/* 1 h / 24 h / 7 d / Custom. Custom shows a from-to picker beside it, limited to the history that exists. */
export function RangePick({range, setRange}) {
    const [custom, setCustom] = useStore('sc-history-custom', null);
    const [oldest, setOldest] = useState(null);
    useEffect(() => {
        if (range !== CUSTOM) return;
        fetch('/api/history/info').then((x) => (x.ok ? x.json() : null)).then((i) => setOldest(i?.oldest ?? null)).catch(() => {
        });
    }, [range]);
    const pick = (v) => {
        // First time on Custom: start from the last 24 h, so the picker shows something sensible to change.
        if (v === CUSTOM && !custom) setCustom({from: Date.now() - DAY, to: Date.now()});
        setRange(v);
    };
    const value = custom ? [dayjs(custom.from), dayjs(custom.to)] : null;
    return (
        <Flex align="center" gap={8} wrap>
            {range === CUSTOM ? (
                <DatePicker.RangePicker size="small" showTime={{format: 'HH:mm'}} format="D MMM HH:mm" value={value}
                                        allowClear={false} aria-label="Custom time range"
                                        disabledDate={(d) => d.isAfter(dayjs(), 'day') || (oldest != null && d.isBefore(dayjs(oldest), 'day'))}
                                        onChange={(v) => v?.[0] && v?.[1] && setCustom({from: v[0].valueOf(), to: v[1].valueOf()})}/>
            ) : null}
            <Segmented size="small" value={range} onChange={pick} aria-label="Time range"
                       options={[...Object.entries(RANGES).map(([value, x]) => ({value, label: x.label})), {value: CUSTOM, label: 'Custom'}]}/>
        </Flex>
    );
}

/* { state: 'loading' | 'off' | 'none' | 'error' | 'ok', info, data } */
export function useHistory(range) {
    const [res, setRes] = useState({state: 'loading'});
    const [custom] = useStore('sc-history-custom', null);
    const load = useCallback(async () => {
        const w = windowOf(range, custom);
        const {from, to} = w;
        try {
            const [info, hist] = await Promise.all([
                fetch('/api/history/info').then((x) => (x.ok ? x.json() : null)),
                getHistory(from, to, w.step, METRICS),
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
    }, [range, custom?.from, custom?.to]);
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
    const w = useWindow(range);
    const n = res.data?.t.length ?? 0;
    const empty = (text, extra) => <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text}>{extra}</Empty>;
    if (res.state === 'loading') return <Skeleton active paragraph={{rows: 4}}/>;
    if (res.state === 'none') return empty('Saved history is not available (Node 22.13+ required)');
    if (res.state === 'off') return empty('History is off. Turn it on in Settings to record power, machines and storage over time.',
        <Button icon={<SettingOutlined/>} onClick={() => go('settings')}>Open Settings</Button>);
    if (res.state === 'error') return empty('History couldn\'t be read, retrying in 30 seconds');
    if (!n) return empty(w.custom ? `Nothing recorded from ${w.label}.` : `Nothing recorded in ${w.label}.`);
    const every = res.info?.sampleSeconds ? (res.info.sampleSeconds === 60 ? 'once a minute' : `every ${fmt(res.info.sampleSeconds)} s`) : null;
    return (
        <>
            {n < 3 ? <Alert type="info" showIcon={false} style={{marginBottom: 12}}
                            title={`Only ${n} ${n === 1 ? 'sample' : 'samples'} so far. The charts fill in as you play${every ? `, ${every}` : ''}.`}/> : null}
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
