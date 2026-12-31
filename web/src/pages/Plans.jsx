// Plans from Satisfactory Tools: import an .sft export and compare each target with what the factory makes now.
import {useEffect, useRef, useState} from 'react';
import {App, Button, Card, Empty, Flex, Table, Typography} from 'antd';
import {useStore} from '../store.js';
import {canWriteBoard} from '../boardstore.js';
import {addTasks, isOpenTask} from '../addtasks.js';
import {fmt} from '../common.jsx';
import {planTaskKey} from '../resourcetext.js';
import {useCompanion} from '../companion.jsx';

const TOOLS = 'https://www.satisfactorytools.com/';

/* The companion reads the file; only the plans it found are kept, since a whole file can be large. */
const ask = (body) => fetch('/api/plans/import', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
}).then((x) => x.json().then((b) => ({ok: x.ok, b}))).catch(() => null);

/* The kept plans are the source; the comparison is asked again as the factory changes (at most every 5 s) and every 30 s. */
function useCompared(files, setFiles) {
    const [plans, setPlans] = useState([]);
    const [error, setError] = useState(null);
    const {updatedAt} = useCompanion();
    const again = useRef({run: null, at: 0});
    useEffect(() => {
        if (!updatedAt) return undefined;
        const wait = Math.max(0, 5000 - (Date.now() - again.current.at));
        if (!wait) {
            again.current.run?.();
            return undefined;
        }
        const id = setTimeout(() => again.current.run?.(), wait);
        return () => clearTimeout(id);
    }, [updatedAt]);
    useEffect(() => {
        let dead = false;
        const run = async () => {
            again.current.at = Date.now();
            const out = [];
            const kept = []; // a file kept whole by an older version becomes its plans
            for (const f of files) {
                const r = await ask(f.plans ? {plans: f.plans} : {text: f.text});
                kept.push(!f.plans && r?.ok && r.b.source ? {name: f.name, plans: r.b.source} : f);
                if (!r?.ok) { if (!dead) setError(r?.b?.error ?? 'Could not read the plan.'); continue; }
                for (const p of r.b.plans) out.push({...p, file: f.name});
            }
            if (!dead && kept.some((f, i) => f !== files[i])) setFiles(kept);
            if (!dead) { setPlans(out); if (out.length || !files.length) setError(null); }
        };
        again.current.run = run;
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
    const [done, setDone] = useStore('sc-work-done', {});
    const canEdit = canWriteBoard();
    const pick = useRef(null);
    const {plans, error} = useCompared(files, setFiles);

    const load = async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        const text = await f.text();
        const r = await ask({text});
        if (!r?.ok) return message.error(r?.b?.error ?? 'Could not read the file.');
        setFiles([...files.filter((x) => x.name !== f.name), {name: f.name, plans: r.b.source}]);
    };

    const key = (p, t) => planTaskKey(p, t.item, plans);
    const addGaps = (p) => {
        const add = p.targets.filter((t) => t.gap > 0);
        const next = addTasks(tasks, done, add.map((t) => ({key: key(p, t), text: `−${fmt(t.gap)}/min ${t.name}, plan ${p.name}`, phase: 'fix', project: 'none', area: null})));
        setTasks(next.tasks);
        setDone(next.done);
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
                <Card key={planTaskKey(p, '', plans)} size="small" title={p.name}
                      extra={<span className="sub num">{p.met} of {p.targets.length} targets met</span>}>
                    <Table size="small" pagination={false} rowKey="item" columns={columns} dataSource={p.targets}/>
                    {p.otherTargets ? <div className="sub" style={{marginTop: 8}}>{p.otherTargets} target{p.otherTargets > 1 ? 's' : ''} without a per-minute item rate not compared.</div> : null}
                    {canEdit && p.targets.some((t) => t.gap > 0) ? (
                        <Button style={{marginTop: 12}} onClick={() => addGaps(p)}
                                disabled={p.targets.filter((t) => t.gap > 0).every((t) => isOpenTask(tasks, done, key(p, t)))}>Add gaps to Work</Button>
                    ) : null}
                </Card>
            ))}
        </Flex>
    );
}
