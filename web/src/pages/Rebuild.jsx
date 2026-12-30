// Rebuild an area (#/rebuild?show=<area id>, opened from the area's card on the Map): your own machine counts, clocks and
// floors, an automatic layout, a balance check and the comparison with the factory as built. No planner or solver: the
// counts are yours. The plan is kept per world in sc-rebuild; nothing changes in the game.
import {Suspense, lazy, useEffect, useMemo, useState} from 'react';
import {App as AntApp, Button, Card, Empty, Flex, InputNumber, Modal, Segmented, Select, Table} from 'antd';
import PageTabs from '../pagetabs.jsx';
import {CheckOutlined, DeleteOutlined, DownloadOutlined, LeftOutlined, PlusOutlined, WarningFilled} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {buildModel, plural} from '../model.jsx';
import {Figs} from '../parts.jsx';
import {useStore} from '../store.js';
import {asBuiltPlan, balanceOf, exportOf, fixFor, keyOf, layoutOf, linesAsBuilt, machineCount, outputOf, perMin, powerOf, taskText, withFloors} from '../rebuild.js';
import {BuiltView, TopView} from '../rebuildview.jsx';

const Layout3D = lazy(() => import('../rebuild3d.jsx')); // three.js

const num = (v) => Math.round(v * 10) / 10;
const signed = (v) => (num(v) > 0 ? `+${num(v)}` : num(v) < 0 ? `−${-num(v)}` : '0');
const areaInHash = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('show');
const size = (w, d) => `${Math.round(w)} × ${Math.round(d)} m`;

/* Recipes you can add: the game's own (when installed) and everything running anywhere in the world. */
function useRecipes(factories) {
    const [docs, setDocs] = useState([]);
    useEffect(() => {
        fetch('/api/recipes').then((r) => (r.ok ? r.json() : null)).then((d) => setDocs(d?.recipes ?? [])).catch(() => {});
    }, []);
    return useMemo(() => {
        const all = new Map(docs.map((r) => [keyOf(r.building, r.recipe), {...r, key: keyOf(r.building, r.recipe)}]));
        for (const l of linesAsBuilt(factories)) all.set(l.key, l);
        return [...all.values()].sort((a, b) => a.recipe.localeCompare(b.recipe));
    }, [docs, factories]);
}

export default function Rebuild({go}) {
    const {live, status} = useCompanion();
    const {message} = AntApp.useApp();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const [plans, setPlans] = useStore('sc-rebuild', {});
    const [tasks, setTasks] = useStore('sc-work-user', []);
    const [view, setView] = useState('Rebuild');
    const [shape, setShape] = useState('3D');
    const [floor, setFloor] = useState('All');
    const [picked, setPicked] = useState(null);
    const [adding, setAdding] = useState(false);
    const factories = live?.factories ?? [];
    const recipes = useRecipes(factories);
    const area = M.areaById[areaInHash()];
    const machines = useMemo(() => {
        const ids = new Set(M.machines.filter((x) => x.area === area?.id).map((x) => x.id));
        return (live?.factories ?? []).filter((f) => ids.has(f.id));
    }, [M, live, area?.id]);
    const built = useMemo(() => linesAsBuilt(machines), [machines]);

    if (!area || (!built.length && !plans[area?.id])) {
        return (
            <Card size="small">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={area ? `No machine in ${area.name} has a recipe.` : 'Pick an area on the Map and press Rebuild.'}>
                    <Button onClick={() => go('map')}>Open the Map</Button>
                </Empty>
            </Card>
        );
    }

    const lines = plans[area.id] ?? built;
    const save = (next) => setPlans({...plans, [area.id]: next});
    const set = (key, patch) => save(lines.map((l) => (l.key === key ? {...l, ...patch} : l)));
    const remove = (line) => {
        save(lines.filter((x) => x.key !== line.key));
        message.open({type: 'success', content: <span>{outputOf(line)} removed. <Button size="small" type="link" onClick={() => save(lines)}>Undo</Button></span>});
    };
    const startOver = () => {
        const {[area.id]: old, ...rest} = plans;
        setPlans(rest);
        if (old) message.open({type: 'success', content: <span>Back to as built. <Button size="small" type="link" onClick={() => setPlans({...rest, [area.id]: old})}>Undo</Button></span>});
    };

    const rows = balanceOf(lines, built);
    const shorts = rows.filter((r) => r.short);
    const fix = fixFor(lines, rows);
    const layout = layoutOf(lines);
    const plan = asBuiltPlan(machines);
    const floorsShown = floor === 'All' || layout.floors.some((f) => f.floor === floor) ? floor : 'All';
    const highest = Math.max(0, ...lines.map((l) => l.floor));
    const product = [...lines].sort((a, b) => b.floor - a.floor || perMin(a) - perMin(b))[0];
    const productItem = product ? outputOf(product) : null;
    const made = (ls) => num(ls.flatMap((l) => l.out.filter(([i]) => i === productItem).map(([, v]) => v * l.count * l.clock / 100)).reduce((a, b) => a + b, 0));
    const inRow = rows.filter((r) => r.comesIn).sort((a, b) => b.used - a.used)[0];
    const usedBuilt = inRow ? built.flatMap((l) => l.in.filter(([i]) => i === inRow.item).map(([, v]) => v * l.count * l.clock / 100)).reduce((a, b) => a + b, 0) : 0;
    const mw = powerOf(lines), mwBuilt = powerOf(built);
    const wasRows = balanceOf(built, built);

    const addToWork = () => {
        const mine = lines.filter((l) => l.count > 0).map((l) => ({key: `rb:${area.id}:${l.key}`, text: taskText(area.name, l), phase: 'fix', project: 'none', area: area.id}));
        setTasks([...tasks.filter((t) => !t.key.startsWith(`rb:${area.id}:`)), ...mine]);
        message.success(`${plural(mine.length, 'task', 'tasks')} on Work.`);
    };
    const download = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(exportOf(area.name, lines, built), null, 2)], {type: 'application/json'}));
        a.download = `rebuild-${area.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
    };
    const add = (key) => {
        const r = recipes.find((x) => x.key === key);
        const [line] = withFloors([{key: r.key, building: r.building, recipe: r.recipe, in: r.in, out: r.out, mw: r.mw, count: 1, clock: 100}]);
        const near = lines.find((l) => l.building === r.building);
        save([...lines, {...line, floor: near?.floor ?? highest + 1}]);
        setPicked(key);
        setAdding(false);
    };
    const pickedRow = (l) => (l.key === picked ? 'picked' : '');

    return (
        <Flex vertical gap={12} className="rebuild">
            <Flex align="center" gap={12} wrap>
                <Button icon={<LeftOutlined/>} onClick={() => go('map', `area:${area.id}`)}>Map</Button>
                <Select value={area.id} aria-label="Area" style={{minWidth: 200}} onChange={(id) => go('rebuild', id)}
                        options={M.areas.filter((a) => M.machines.some((x) => x.area === a.id)).map((a) => ({value: a.id, label: a.name}))}/>
                <PageTabs label="Rebuild view" value={view} onChange={setView} items={['Rebuild', 'Compare'].map((v) => ({value: v, label: v}))}/>
                <span style={{flex: 1}}/>
                <Button onClick={startOver} disabled={!plans[area.id]}>Start over from as built</Button>
                <Button icon={<DownloadOutlined/>} onClick={download}>Export</Button>
                <Button type="primary" icon={<PlusOutlined/>} onClick={addToWork}>Add to Work</Button>
            </Flex>
            <Figs items={[
                {k: 'bal', label: 'Balance', value: shorts.length
                    ? <span className="rbwarn"><WarningFilled/> {plural(shorts.length, 'item', 'items')} short</span> : <><CheckOutlined/> Holds</>,
                    sub: shorts.length ? `${signed(-shorts[0].missing)}/min ${shorts[0].item}` : null},
                ...(productItem ? [{k: 'out', label: productItem, value: `${made(lines)}/min`, sub: `as built ${made(built)}`}] : []),
                {k: 'n', label: 'Machines', value: machineCount(lines), sub: `as built ${machineCount(built)}`},
                {k: 'mw', label: 'Power at full use', value: mw == null ? 'Unknown' : `${Math.round(mw)} MW`, sub: mwBuilt == null ? null : `as built ${Math.round(mwBuilt)}`},
                {k: 'size', label: 'Footprint', value: size(layout.w, layout.d), sub: `as built ${size(plan.w, plan.d)}`},
                ...(inRow ? [{k: 'in', label: `${inRow.item} needed`, value: `${num(inRow.used)}/min`, sub: `as built ${num(usedBuilt)}`}] : []),
            ]}/>
            {view === 'Rebuild' ? (
                <div className="rbsplit">
                    <Flex vertical gap={12} className="rbleft">
                        <Card size="small" title="Lines" styles={{body: {padding: 0}}}
                              extra={<Button size="small" icon={<PlusOutlined/>} onClick={() => setAdding(true)}>Add line</Button>}>
                            <Table size="small" pagination={false} rowKey="key" dataSource={lines} rowClassName={pickedRow} scroll={{x: 'max-content'}}
                                   onRow={(l) => ({onClick: () => setPicked(l.key), onFocus: () => setPicked(l.key)})} columns={[
                                {title: 'Makes', key: 'item', render: (_, l) => <div>{outputOf(l)}<div className="sub">{l.building}{l.recipe !== outputOf(l) ? `, ${l.recipe}` : ''}</div></div>},
                                {title: 'Machines', width: 74, render: (_, l) => <InputNumber size="small" min={0} max={999} precision={0} value={l.count} style={{width: 58}}
                                                                                            aria-label={`${l.recipe} machines`} onChange={(v) => v != null && set(l.key, {count: v})}/>},
                                {title: 'Clock %', width: 74, render: (_, l) => <InputNumber size="small" min={1} max={250} value={num(l.clock)} style={{width: 58}}
                                                                                           aria-label={`${l.recipe} clock`} onChange={(v) => v && set(l.key, {clock: v})}/>},
                                {title: 'Per min', width: 58, align: 'right', render: (_, l) => <span className="num">{num(perMin(l))}</span>},
                                {title: 'Floor', width: 62, render: (_, l) => <Select size="small" value={l.floor} style={{width: 52}} aria-label={`${l.recipe} floor`}
                                                                                    onChange={(v) => set(l.key, {floor: v})}
                                                                                    options={Array.from({length: Math.min(12, highest + 1)}, (_, i) => ({value: i + 1, label: i + 1}))}/>},
                                {key: 'del', width: 32, render: (_, l) => <Button size="small" type="text" icon={<DeleteOutlined/>} aria-label={`Remove ${l.recipe}`}
                                                                                 onClick={() => remove(l)}/>},
                            ]}/>
                        </Card>
                        <Card size="small" title="Balance" styles={{body: {padding: 0}}}
                              extra={fix ? <Button size="small" onClick={() => set(fix.line.key, {count: fix.line.count + fix.extra})}>
                                  Add {fix.extra} {outputOf(fix.line)} {fix.line.building.toLowerCase()}{fix.extra > 1 ? 's' : ''}</Button> : null}>
                            <Table size="small" pagination={false} rowKey="item" dataSource={rows} columns={[
                                {title: 'Item', dataIndex: 'item'},
                                {title: 'Made', width: 64, align: 'right', render: (_, r) => <span className="num">{r.comesIn ? '' : num(r.made)}</span>},
                                {title: 'Used', width: 64, align: 'right', render: (_, r) => <span className="num">{r.used ? num(r.used) : ''}</span>},
                                {title: 'Left per min', width: 160, render: (_, r) => r.short ? <span className="num rbwarn"><WarningFilled/> {signed(-r.missing)} short</span>
                                    : r.comesIn || r.arrives > 0.5 ? <span className="sub">{num(r.arrives)} comes in</span>
                                        : <span className="num">{signed(r.net)}{r.wanted ? <span className="sub">  as built {signed(r.wanted)}</span> : null}</span>},
                            ]}/>
                        </Card>
                    </Flex>
                    <Card size="small" title="Layout" className="rblayout"
                          extra={<Flex gap={8}>
                              <Segmented size="small" value={floorsShown} onChange={setFloor} options={['All', ...layout.floors.map((f) => f.floor)]}/>
                              <Segmented size="small" options={['3D', 'Top']} value={shape} onChange={setShape}/>
                          </Flex>}>
                        {shape === '3D' ? <Suspense fallback={null}><Layout3D layout={layout} lines={lines} picked={picked} floor={floorsShown} onPick={setPicked}/></Suspense>
                            : <TopView layout={layout} picked={picked} floor={floorsShown} onPick={setPicked}/>}
                    </Card>
                </div>
            ) : (
                <>
                    <div className="rbcompare">
                        <Card size="small" title="As built" className="rblayout"><BuiltView plan={plan} picked={picked} onPick={setPicked}/></Card>
                        <Card size="small" title={`Rebuild, ${plural(layout.floors.length, 'floor', 'floors')} (seen from above)`} className="rblayout">
                            <TopView layout={layout} picked={picked} floor="All" onPick={setPicked}/>
                        </Card>
                    </div>
                    <Card size="small" styles={{body: {padding: 0}}}>
                        <Table size="small" pagination={false} rowKey="item" scroll={{x: 'max-content'}} dataSource={rows.filter((r) => !r.comesIn)} columns={[
                            {title: 'Item', dataIndex: 'item'},
                            {title: 'Made per min, as built', align: 'right', render: (_, r) => <span className="num">{num(wasRows.find((w) => w.item === r.item)?.made ?? 0)}</span>},
                            {title: 'Made per min, rebuild', align: 'right', render: (_, r) => <span className="num">{num(r.made)}</span>},
                            {title: 'Left over, as built', align: 'right', render: (_, r) => <Left row={wasRows.find((w) => w.item === r.item)}/>},
                            {title: 'Left over, rebuild', align: 'right', render: (_, r) => <Left row={r}/>},
                        ]}/>
                    </Card>
                </>
            )}
            <Modal open={adding} title="Add line" footer={null} onCancel={() => setAdding(false)} destroyOnHidden>
                <Select autoFocus defaultOpen showSearch style={{width: '100%'}} placeholder="Recipe" aria-label="Recipe" onChange={add}
                        optionFilterProp="label"
                        options={recipes.filter((r) => !lines.some((l) => l.key === r.key)).map((r) => ({value: r.key, label: `${r.recipe} (${r.building})`}))}/>
            </Modal>
        </Flex>
    );
}

function Left({row}) {
    if (!row) return <span className="num">0</span>;
    return row.short ? <span className="num rbwarn"><WarningFilled/> {signed(-row.missing)}</span> : <span className="num">{signed(row.net + row.arrives)}</span>;
}
