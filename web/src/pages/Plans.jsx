// Plans from Satisfactory Tools: import an .sft export and compare each target with what the factory makes now.
import {useEffect, useRef, useState} from 'react';
import {App, Button, Card, Empty, Flex, Table, Typography} from 'antd';
import {useStore} from '../store.js';
import {canWriteBoard} from '../boardstore.js';
import {fmt} from '../common.jsx';

const TOOLS = 'https://www.satisfactorytools.com/';

/* The saved files are the source; the comparison is asked again every 30 s so it follows the factory. */
function useCompared(files) {
    const [plans, setPlans] = useState([]);
    const [error, setError] = useState(null);
    useEffect(() => {
        let dead = false;
        const run = async () => {
            const out = [];
            for (const f of files) {
                const r = await fetch('/api/plans/import', {
                    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({text: f.text}),
                }).then((x) => x.json().then((b) => ({ok: x.ok, b}))).catch(() => null);
                if (!r?.ok) { if (!dead) setError(r?.b?.error ?? 'Could not read the plan.'); continue; }
                for (const p of r.b.plans) out.push({...p, file: f.name});
            }
            if (!dead) { setPlans(out); if (out.length || !files.length) setError(null); }
        };
        run();
        const t = setInterval(run, 30000);
        return () => { dead = true; clearInterval(t); };
    }, [files]);
    return {plans, error};
}

const columns = [
    {title: 'Item', dataIndex: 'name', key: 'name'},
    {title: 'Target', key: 'target', align: 'right', width: 110, render: (_, t) => <span className="num">{fmt(t.perMin)} /min</span>},
    {title: 'Making now', key: 'made', align: 'right', width: 120, render: (_, t) => <span className="num">{fmt(t.made)}</span>},
    {title: 'Left after use', key: 'net', align: 'right', width: 130, render: (_, t) => <span className="num">{fmt(t.net)}</span>},
    {title: 'Status', key: 'gap', width: 150, render: (_, t) => (t.state === 'met' ? 'Met' : <span className="num">Short {fmt(t.gap)} /min</span>)},
];

export default function Plans() {
    const {message} = App.useApp();
    const [files, setFiles] = useStore('sc-res-plans', []);
    const [tasks, setTasks] = useStore('sc-work-user', []);
    const canEdit = canWriteBoard();
    const pick = useRef(null);
    const {plans, error} = useCompared(files);

    const load = async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        const text = await f.text();
        const r = await fetch('/api/plans/import', {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({text}),
        }).then((x) => x.json().then((b) => ({ok: x.ok, b}))).catch(() => null);
        if (!r?.ok) return message.error(r?.b?.error ?? 'Could not read the file.');
        setFiles([...files.filter((x) => x.name !== f.name), {name: f.name, text}]);
    };

    const key = (p, t) => `plan:${p.name}:${t.item}`;
    const addGaps = (p) => {
        const add = p.targets.filter((t) => t.gap > 0 && !tasks.some((x) => x.key === key(p, t)));
        if (!add.length) return;
        setTasks([...tasks, ...add.map((t) => ({key: key(p, t), text: `−${fmt(t.gap)}/min ${t.name}, plan ${p.name}`, phase: 'fix', project: 'none', area: null}))]);
    };

    return (
        <Flex vertical gap={16}>
            <Flex justify="space-between" align="center" wrap gap={8}>
                <span className="sub">{files.length ? `${files.map((f) => f.name).join(', ')} · compared with the factory now` : 'Plans made in Satisfactory Tools, compared with what the factory makes.'}</span>
                <Flex gap={12} align="center">
                    <Button onClick={() => pick.current?.click()}>Import .sft file</Button>
                    {files.length ? <Button onClick={() => setFiles([])}>Remove plans</Button> : null}
                    <Typography.Link href={TOOLS} target="_blank" rel="noopener noreferrer">Plan in Satisfactory Tools</Typography.Link>
                    <input ref={pick} type="file" accept=".sft,text/plain" hidden onChange={load}/>
                </Flex>
            </Flex>
            {error ? <Typography.Text type="warning">{error}</Typography.Text> : null}
            {!plans.length && !error ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No plans. In Satisfactory Tools, export your production lines to a file, then import it here."/> : null}
            {plans.map((p) => (
                <Card key={`${p.file}:${p.name}`} size="small" title={p.name}
                      extra={<span className="sub num">{p.met} of {p.targets.length} targets met</span>}>
                    <Table size="small" pagination={false} rowKey="item" columns={columns} dataSource={p.targets}/>
                    {p.otherTargets ? <div className="sub" style={{marginTop: 8}}>{p.otherTargets} target{p.otherTargets > 1 ? 's' : ''} without a per-minute item rate not compared.</div> : null}
                    {canEdit && p.targets.some((t) => t.gap > 0) ? (
                        <Button style={{marginTop: 12}} onClick={() => addGaps(p)}
                                disabled={p.targets.filter((t) => t.gap > 0).every((t) => tasks.some((x) => x.key === key(p, t)))}>Add gaps to Work</Button>
                    ) : null}
                </Card>
            ))}
        </Flex>
    );
}
