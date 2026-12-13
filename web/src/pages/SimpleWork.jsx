// The Work column of Simple mode: your open tasks beside the map. What it shows (project, grouping) is set from its
// Filter button and remembered (sc-simple-work); done and suggested follow the Work page's own switches.
import {useMemo} from 'react';
import {Button, Checkbox, Empty, Flex, Popover, Segmented, Select, Switch, Typography} from 'antd';
import {AimOutlined, CheckOutlined, CloseOutlined, EyeOutlined, FilterOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {useStore} from '../store.js';
import {useWorkList, workGroups} from '../workdata.js';
import {canWriteBoard} from '../boardstore.js';
import {headOf} from '../shared.js';
import {C} from '../theme.js';

export const WORK0 = {open: null, scope: 'all', group: 'phase'};

export default function SimpleWork({M, open, onClose}) {
    const [opt, setOpt] = useStore('sc-simple-work', WORK0);
    const [showDone, setShowDone] = useStore('sc-work-show-done', false);
    const [showSug, setShowSug] = useStore('sc-work-show-suggested', false);
    const W = useWorkList(M);
    const canEdit = canWriteBoard();
    // A remembered project that was deleted since falls back to All tasks.
    const scope = ['all', 'none', 'rules'].includes(opt.scope) || W.projects.some((p) => p.id === opt.scope) ? opt.scope : 'all';
    const group = scope !== 'all' && opt.group === 'project' ? 'phase' : opt.group;
    const {groups, open: openN} = useMemo(() => workGroups(W, M, {scope, group, showDone, showSug}),
        [W.all, W.done, W.projects, W.phaseMap, M, scope, group, showDone, showSug]); // eslint-disable-line react-hooks/exhaustive-deps
    const set = (patch) => setOpt({...WORK0, ...opt, ...patch});

    const filter = (
        <Flex vertical gap={12} style={{width: 240}}>
            <Flex vertical gap={4}>
                <span className="ktitle">Project</span>
                <Select size="small" value={scope} onChange={(v) => set({scope: v})} aria-label="Project"
                        options={[{value: 'all', label: 'All tasks'}, ...W.projects.map((p) => ({
                            value: p.id,
                            label: p.name
                        })),
                            {value: 'none', label: 'Uncategorised'}, {value: 'rules', label: 'Suggested'}]}/>
            </Flex>
            <Flex vertical gap={4}>
                <span className="ktitle">Group by</span>
                <Segmented size="small" block value={group} onChange={(v) => set({group: v})}
                           options={[{value: 'phase', label: 'Phase'}, {
                               value: 'area',
                               label: 'Area'
                           }, ...(scope === 'all' ? [{value: 'project', label: 'Project'}] : [])]}/>
            </Flex>
            <Flex align="center" gap={8}><Switch size="small" checked={showDone} onChange={setShowDone}
                                                 aria-label="Show done"/><span>Show done</span></Flex>
            {scope === 'all' ? <Flex align="center" gap={8}><Switch size="small" checked={showSug} onChange={setShowSug}
                                                                    aria-label="Show suggested"/><span>Show suggested</span></Flex> : null}
        </Flex>
    );

    const ctx = (t) => [[
        ...(canEdit ? [{key: 'done', icon: <CheckOutlined/>, label: W.done[t.key] ? 'Mark not done' : 'Mark done'}] : []),
        {key: 'work', icon: <EyeOutlined/>, label: 'Open in Work'},
        ...(t.area ? [{key: 'map', icon: <AimOutlined/>, label: 'Show on map'}] : []),
    ], (k) => (k === 'done' ? W.toggle(t.key) : k === 'map' ? open('map', `area:${t.area.id}`) : open('work', `task:${t.key}`))];

    return (
        <aside className="simplecell simple-work" aria-label="Work list">
            <Flex align="center" justify="space-between" className="simplehead">
                <Flex align="baseline" gap={8}><b>Work</b><span className="sub num">{openN} open</span></Flex>
                <Flex gap={4}>
                    <Popover trigger="click" placement="bottomRight" content={filter}>
                        <Button size="small" type="text" icon={<FilterOutlined/>} aria-label="Filter the work list"/>
                    </Popover>
                    <Button size="small" type="text" icon={<CloseOutlined/>} aria-label="Hide the work list"
                            onClick={onClose}/>
                </Flex>
            </Flex>
            <div className="simplework-list">
                {groups.length ? groups.map(([title, rows, id]) => (
                    <section key={id} aria-label={title}>
                        <Flex justify="space-between" className="simplework-group"><b>{title}</b><span
                            className="num">{rows.filter((t) => !W.done[t.key]).length} open</span></Flex>
                        {rows.map((t) => (
                            <div key={t.key} className={`simplework-row${W.done[t.key] ? ' taskdone' : ''}`}
                                 onContextMenu={withContext(...ctx(t))}>
                                {canEdit ? <Checkbox checked={!!W.done[t.key]} onChange={() => W.toggle(t.key)}
                                                     aria-label={`Done: ${t.text}`}/>
                                    : W.done[t.key] ? <CheckOutlined style={{color: C.text3, fontSize: 12}} aria-hidden="true"/> : null}
                                <button type="button" className="simplework-text" title={t.text}
                                        onClick={() => open('work', `task:${t.key}`)}>
                                    <span className="tasktext">{t.rule ? headOf(t.text) : t.text}</span>
                                    {group !== 'area' && t.area ? <span className="sub">{t.area.name}</span> : null}
                                </button>
                            </div>
                        ))}
                    </section>
                )) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={<Typography.Text type="secondary">Nothing open here.</Typography.Text>}/>}
            </div>
        </aside>
    );
}
