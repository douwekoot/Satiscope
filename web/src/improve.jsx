// Doctor > Improvements: the simulator's suggestions for the newest save (GET /api/suggest, src/flowsuggest.js). Worked
// out only while this view is open; the answer is kept until a newer save.
import {useEffect, useState} from 'react';
import {Button, Card, Empty, Flex, Skeleton, Table, Tooltip} from 'antd';
import {AimOutlined, CheckOutlined, PlusOutlined} from '@ant-design/icons';
import {useCompanion} from './companion.jsx';
import {Split, seenAt} from './common.jsx';
import {Figs, useWide} from './parts.jsx';
import {useStore} from './store.js';

const POLL_MS = 3000;
const pct = (v) => `+${Math.round(v * 1000) / 10}%`;
let cache = null; // { world, view }

export function useSuggest(world) {
    const {staticAt} = useCompanion();
    const [got, setGot] = useState(() => (cache?.world === world ? cache.view : null));
    const [error, setError] = useState(null);
    useEffect(() => {
        let live = true;
        let timer = null;
        const have = cache?.world === world ? cache.view : null;
        setGot(have);
        setError(null);
        const ask = () => fetch(`/api/suggest${have ? `?have=${have.saved}` : ''}`).then(async (r) => {
            const d = await r.json().catch(() => null);
            if (!live) return;
            if (!r.ok || !d) {
                if (!have) setError(d?.error || 'The simulator did not answer');
            } else if (d.running) timer = setTimeout(ask, POLL_MS);
            else if (!d.unchanged) {
                cache = {world, view: d};
                setGot(d);
            }
        }).catch(() => live && !have && setError('Satiscope did not answer'));
        ask();
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [world, staticAt]);
    return {view: got, error};
}

const taskKey = (s) => `imp:${[...s.steps.join('|')].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 0)}`;

function AddToWork({s}) {
    const [tasks, setTasks] = useStore('sc-work-user', []);
    const key = taskKey(s);
    const added = tasks.some((t) => t.key === key);
    return (
        <Button size="small" icon={added ? <CheckOutlined/> : <PlusOutlined/>} aria-pressed={added}
                onClick={() => setTasks(added ? tasks.filter((t) => t.key !== key)
                    : [...tasks, {key, text: `${s.steps.join(' ')}${s.area ? ` (${s.area})` : ''}`, phase: 'fix', project: 'none', area: null}])}>
            {added ? 'Task added' : 'Add to Work'}
        </Button>
    );
}

export default function Improvements({go}) {
    const wide = useWide();
    const {status} = useCompanion();
    const {view, error} = useSuggest(status?.health?.world ?? null);
    const [picked, setPicked] = useState(0);
    if (error) return <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={error}/></Card>;
    if (!view) {
        return (
            <Card size="small" title="Trying changes on the newest save. This can take a few minutes.">
                <Skeleton active/>
            </Card>
        );
    }
    const list = view.suggestions;
    const at = Math.min(picked, list.length - 1);
    const s = list[at];
    const together = view.plan.reduce((a, p) => a + p.share, 0);
    const left = list.length - view.plan.length;
    return (
        <>
            <Figs items={[
                {k: 'full', label: 'Full speed', value: view.base.full, of: ` of ${view.base.machines} machines`},
                ...(list.length ? [{k: 'best', label: 'Best change', value: pct(list[0].share), of: ' of the factory'}] : []),
                ...(view.plan.length > 1 ? [{k: 'all', label: 'Together', value: pct(together)}] : []),
                {k: 'save', label: 'From save', value: seenAt(view.saved)},
            ]}/>
            {!s ? <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={view.complete ? 'No change that helps was found.' : 'The search ran out of time before it found a change that helps.'}/></Card> : (
                <div className="pgsplit">
                    <Split id="improve" cls="pgtwo" bp={1100} init={50} min={28}>
                        <Card size="small" className="pglist">
                            <Table size="small" pagination={false} rowKey="k" dataSource={list.map((x, k) => ({...x, k}))}
                                   rowClassName={(x) => (x.k === at ? 'picked' : '')}
                                   onRow={(x) => ({
                                       tabIndex: 0, style: {cursor: 'pointer'}, onClick: () => setPicked(x.k),
                                       onKeyDown: (e) => {
                                           if (e.key === 'Enter' || e.key === ' ') {
                                               e.preventDefault();
                                               setPicked(x.k);
                                           }
                                       },
                                   })}
                                   columns={[
                                       {title: '#', key: 'n', width: 40, render: (_, x) => x.k + 1},
                                       {title: 'Change', dataIndex: 'title', ellipsis: true},
                                       {title: 'Gain', dataIndex: 'share', width: 76, align: 'right', render: (v) => <span className="num">{pct(v)}</span>},
                                       ...(wide ? [{title: 'Needs', dataIndex: 'needs', width: 170, ellipsis: true}] : []),
                                   ]}/>
                            <div className="sub" style={{padding: 8}}>
                                {view.plan.length > 1 ? `Best order: ${view.plan.map((p) => p.at + 1).join(', ')}. ` : ''}
                                {view.plan.length > 1 && left > 0 ? 'The others add nothing after these. ' : ''}
                                {view.complete ? '' : 'The search ran out of time, so there may be more.'}
                            </div>
                        </Card>
                        <Card size="small" className="detail pgdetail"
                              title={<Flex align="center" gap={8}>{s.title}{s.area ? <span className="sub">{s.area}</span> : null}</Flex>}
                              extra={<Flex gap={8}>
                                  <AddToWork s={s}/>
                                  {s.ids.length ? <Button size="small" type="primary" icon={<AimOutlined/>} onClick={() => go('map', `ids:${s.ids.join(',')}`)}>Show on map</Button> : null}
                              </Flex>}>
                            <ol style={{margin: 0, paddingLeft: 20}}>{s.steps.map((t, i) => <li key={i} style={{marginBottom: 6}}>{t}</li>)}</ol>
                            {s.or.map((o, i) => <div key={i} className="sub" style={{marginTop: 8}}>Or, for {pct(o.share)}: {o.steps.join(' ')}</div>)}
                            <dl className="inlinefacts" style={{marginTop: 14}}>
                                <div><dt>Gain now</dt><dd className="num">{pct(s.share)}</dd></div>
                                <div><dt>After 1 h</dt><dd className="num">{s.later == null ? 'Not checked' : pct(s.later)}</dd></div>
                                <div><dt>Power used</dt><dd className="num">{s.draw >= 0.5 ? `+${Math.round(s.draw)} MW` : 'No more'}</dd></div>
                                <div><dt>Machines</dt><dd className="num">{s.faster} faster{s.slower ? `, ${s.slower} slower` : ''}</dd></div>
                                <div><dt>Needs</dt><dd>{s.needs}</dd></div>
                            </dl>
                            <Tooltip title="Worked out from the save. Not yet compared with real rebuilds.">
                                <span className="sub" tabIndex={0}>Estimate</span>
                            </Tooltip>
                        </Card>
                    </Split>
                </div>
            )}
        </>
    );
}
