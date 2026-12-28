// Work: one ordered to-do list. Rule-based suggestions from the live factory (src/areas.js tasks) next to your own
// tasks, grouped into projects and phases. Check-offs, projects, phases and your tasks live in localStorage.
// Each phase has its own "Add task" line. A task moves by dragging it onto another phase or onto a project on the
// left, or through the "…" menu on its row (keyboard and touch); every move can be undone.
import {worldKey} from '../worldscope.js';
import {useEffect, useMemo, useRef, useState} from 'react';
import {
    App as AntApp,
    Button,
    Card,
    Checkbox,
    Descriptions,
    Dropdown,
    Empty,
    Flex,
    Form,
    Grid,
    Input,
    List,
    Menu,
    Modal,
    Segmented,
    Select,
    Space,
    Switch,
    Tag,
    Tooltip,
    Typography,
} from 'antd';
import {
    AimOutlined,
    UserOutlined,
    ArrowDownOutlined,
    ArrowUpOutlined,
    ControlOutlined,
    MedicineBoxOutlined,
    CheckOutlined,
    DeleteOutlined,
    DownloadOutlined,
    EditOutlined,
    EllipsisOutlined,
    EyeInvisibleOutlined,
    EyeOutlined,
    HolderOutlined,
    PlusOutlined,
    RightOutlined,
    UploadOutlined,
    UnorderedListOutlined,
} from '@ant-design/icons';
import {C} from '../theme.js';
import {useCompanion} from '../companion.jsx';
import {boardRefuses, canWriteBoard} from '../boardstore.js';
import {MAX_USER} from '../../../src/boardlimits.js';
import {usePins} from '../map/pins.jsx';
import {pinsOf} from '../links.js';
import {areaKey, useCategories} from '../map/cats.jsx';
import {Tabler} from '../tabler.jsx';
import {buildModel} from '../model.jsx';
import {Mark, fmt} from '../common.jsx';
import {useStore} from '../store.js';
import {revertChanges} from '../undomerge.js';
import {PHASE_LABEL, PHASE_ORDER, headOf} from '../shared.js';
import {withContext} from '../contextmenu.jsx';
import {EXTENSION, exportWork, mergeWork, parseWork} from '../workfile.js';
import {ItemIcon} from '../itemicon.jsx';

/* Impact, rule-based: machines without power first, then machines starved, then MW at stake, then machines to remove. */
const impactOf = (a, t) => {
    if (/without power/.test(t.text)) return {
        score: 1000 + (a.counts?.unpowered || 0),
        label: `${a.counts?.unpowered || ''} without power`.trim(),
        sev: 'red'
    };
    if (t.phase === 'fix') return {
        score: 500 + (a.starved || 0) * 10 + (100 - (a.pct || 0)),
        label: `${a.starved} starved, ${a.pct}% productive`,
        sev: 'orange'
    };
    if (t.phase === 'power') return {score: 100 + (a.peakMw || 0) / 10, label: a.peakMw ? `${fmt(a.peakMw)} MW peak` : null, sev: null};
    return {score: 10 + a.machines, label: `${a.machines} machine${a.machines === 1 ? '' : 's'}`, sev: null};
};

/* The row shows only the verb and the object of a rule sentence ("Retire 3 Coal Generators"); the full sentence is in the details. */

function TaskDrawer({
                        t,
                        extra,
                        setExtra,
                        projects,
                        phaseId,
                        phaseChoices,
                        onPhase,
                        projectId,
                        onProject,
                        onClose,
                        done,
                        toggle,
                        go,
                        pin,
                        back,
                        canEdit,
                        people
                    }) {
    const [draft, setDraft] = useState('');
    const x = extra[t.key] || {};
    const put = (patch) => setExtra({...extra, [t.key]: {...x, ...patch}});
    const subs = x.subs || [];
    const addSub = () => {
        if (draft.trim()) {
            put({subs: [...subs, {id: Date.now(), text: draft.trim(), done: false}]});
            setDraft('');
        }
    };
    const projectLabel = projectId === 'rules' ? 'Suggested' : projectId === 'none' ? 'Uncategorised' : projects.find((p) => p.id === projectId)?.name || projectId;
    const phaseLabel = phaseChoices.find((o) => o.value === phaseId)?.label || phaseId;
    return (
        <Modal open onCancel={onClose} footer={null} centered width={560} title={t.area ? t.area.name : 'Task'}>
            <Flex vertical gap={20}>
                {back || t.area || pin.length || (canEdit && !t.rule) ? <Flex gap={8} wrap>
                    {back ? <Button size="small" onClick={back}>Back</Button> : null}
                    {t.area ? <Button size="small" icon={<AimOutlined/>} onClick={() => go('map', `area:${t.area.id}`)}>View
                        on map</Button> : null}
                    {pin.length ? <Button size="small" icon={<AimOutlined/>}
                                          onClick={() => go('map', `taskpins:${t.key}`)}>{pin.length === 1 ? 'View pin on map' : `View ${pin.length} pins on map`}</Button> : null}
                    {canEdit && !t.rule ? <Button size="small" icon={<Tabler name="map-pin"/>} onClick={() => {
                        window.location.hash = `/map?show=${encodeURIComponent(`newpin:${t.key}`)}&title=${encodeURIComponent(t.text)}`;
                    }}>{pin.length ? 'Add another pin' : 'Add pin on map'}</Button> : null}
                </Flex> : null}
                <Flex gap={12} align="flex-start">
                    {canEdit ? <Checkbox checked={!!done[t.key]} onChange={() => toggle(t.key)} aria-label="Task done"
                                         style={{marginTop: 3}}/> : null}
                    <Flex vertical gap={6}>
                        <span style={{fontSize: 15}}>{t.text}</span>
                        {!canEdit && done[t.key] ? <Tag style={{margin: 0, alignSelf: 'flex-start'}}
                                                        icon={<CheckOutlined/>}>Done</Tag> : null}
                        {t.rule ? <Tag className="ruletag" style={{margin: 0, alignSelf: 'flex-start'}}
                                       icon={<ControlOutlined/>}>Suggested</Tag> : null}
                        {t.doctor ? <Tag className="ruletag" style={{margin: 0, alignSelf: 'flex-start'}}
                                         icon={<MedicineBoxOutlined/>}>Doctor</Tag> : null}
                    </Flex>
                </Flex>
                <Descriptions size="small" column={1} items={[
                    ...(!canEdit || (t.rule && phaseChoices.length < 2) ? [{
                        key: 'p', label: 'Phase', children: phaseLabel
                    }] : [{
                        key: 'p', label: 'Phase', children: (
                            <Select size="small" style={{width: 220}} value={phaseId} onChange={onPhase}
                                    options={phaseChoices} aria-label="Phase"/>
                        )
                    }]),
                    ...(people.length && (canEdit || x.who) ? [{
                        key: 'w', label: 'Assigned to', children: canEdit ? (
                            <Select size="small" style={{width: 220}} value={x.who || ''} aria-label="Assigned to"
                                    onChange={(v) => put({who: v || undefined})}
                                    options={[{value: '', label: 'Nobody'}, ...people.map((p) => ({value: p, label: p}))]}/>
                        ) : x.who
                    }] : []),
                    ...(t.impact ? [{
                        key: 'r',
                        label: 'Why',
                        children: <Flex align="center" gap={6}>{t.impact.sev ?
                            <Mark sev={t.impact.sev} size={10}/> : null}{t.impact.label}</Flex>
                    }] : []),
                    ...(t.needs?.length ? [{
                        key: 'n',
                        label: 'Needs',
                        children: (
                            <Flex wrap gap={4}>
                                {t.needs.map((n) => (
                                    <Tag key={n.name} style={{margin: 0}}>
                                        <ItemIcon name={n.name}/>{n.name}{n.perMin != null ? <span className="num"> · {n.perMin}/min</span> : null}
                                    </Tag>
                                ))}
                            </Flex>
                        )
                    }] : []),
                    {
                        key: 's',
                        label: 'From',
                        children: t.rule ?
                            <Flex align="center" gap={6}><ControlOutlined style={{color: C.text3}}/>Suggested by a fixed
                                rule</Flex> : t.doctor ?
                                <Flex align="center" gap={6}><MedicineBoxOutlined style={{color: C.text3}}/>Added from
                                    the Doctor</Flex> : 'Added by you'
                    },
                    {
                        key: 'j', label: 'Project', children: canEdit ? (
                            <Select size="small" style={{width: 220}} value={projectId} onChange={onProject}
                                    aria-label="Project"
                                    options={[...(t.rule ? [{
                                        value: 'rules',
                                        label: 'Suggested'
                                    }] : []), ...projects.map((p) => ({value: p.id, label: p.name})), {
                                        value: 'none',
                                        label: 'Uncategorised'
                                    }]}/>
                        ) : projectLabel
                    },
                ]}/>
                {t.rule ? null : <div>
                    <Flex justify="space-between" align="center" className="taskgroup"><b>Subtasks</b><Typography.Text
                        type="secondary" className="num"
                        style={{fontSize: 12}}>{subs.filter((s) => s.done).length} of {subs.length} done</Typography.Text></Flex>
                    <List size="small" dataSource={subs} locale={{emptyText: 'No subtasks yet.'}} renderItem={(st) => (
                        <List.Item className={st.done ? 'taskdone' : ''}
                                   actions={canEdit ? [<Button key="d" size="small" type="text" icon={<DeleteOutlined/>}
                                                     aria-label={`Remove ${st.text}`}
                                                     onClick={() => put({subs: subs.filter((y) => y.id !== st.id)})}/>] : undefined}>
                            {canEdit ? (
                                <Checkbox checked={st.done} onChange={() => put({
                                    subs: subs.map((y) => (y.id === st.id ? {
                                        ...y,
                                        done: !y.done
                                    } : y))
                                })}><span className="tasktext">{st.text}</span></Checkbox>
                            ) : (
                                <Flex align="center" gap={8}>
                                    {st.done ? <CheckOutlined style={{color: C.text3, fontSize: 12}} aria-hidden="true"/> : null}
                                    <span className="tasktext">{st.text}</span>
                                </Flex>
                            )}
                        </List.Item>
                    )}/>
                    {canEdit ? (
                        <Space.Compact block style={{marginTop: 8}}>
                            <Input placeholder="Add a subtask" value={draft} onChange={(e) => setDraft(e.target.value)}
                                   onPressEnter={addSub}/>
                            <Button disabled={!draft.trim()} onClick={addSub}>Add</Button>
                        </Space.Compact>
                    ) : null}
                </div>}
            </Flex>
        </Modal>
    );
}

/* Details windows for a project and a phase: centred pop-ups, like the task details. */
function TaskList({tasks, done}) {
    const open = tasks.filter((t) => !done[t.key]);
    return (
        <List size="small" dataSource={open.slice(0, 8)} locale={{emptyText: 'No open tasks.'}}
              footer={open.length > 8 ? <span className="sub">+ {open.length - 8} more</span> : null}
              renderItem={(t) => <List.Item><span className="tasktext">{t.text}</span></List.Item>}/>
    );
}

function ProjectDetails({p, tasks, done, phases, areaName, onClose, onRename, onDelete, canEdit}) {
    return (
        <Modal open onCancel={onClose} centered width={520} title={p.name}
               footer={p.system || !canEdit ? null : [
                   <Button key="r" icon={<EditOutlined/>} onClick={onRename}>Rename</Button>,
                   <Button key="d" danger icon={<DeleteOutlined/>} onClick={onDelete}>Delete project</Button>,
               ]}>
            <Flex vertical gap={16}>
                <Descriptions size="small" column={1} items={p.system ? [
                    {
                        key: 't',
                        label: 'Tasks',
                        children: `${tasks.filter((t) => !done[t.key]).length} open, ${tasks.filter((t) => done[t.key]).length} done`
                    },
                ] : [
                    {
                        key: 'a',
                        label: 'Areas',
                        children: (p.areas || []).length ? <Flex gap={6} wrap>{p.areas.map((id) => <Tag key={id}
                                                                                                        style={{margin: 0}}>{areaName(id)}</Tag>)}</Flex> : 'None'
                    },
                    {
                        key: 't',
                        label: 'Tasks',
                        children: `${tasks.filter((t) => !done[t.key]).length} open, ${tasks.filter((t) => done[t.key]).length} done`
                    },
                    {
                        key: 'p',
                        label: 'Phases',
                        children: phases.length ? phases.map((x) => x.label).join(', ') : 'None'
                    },
                ]}/>
                <TaskList tasks={tasks} done={done}/>
            </Flex>
        </Modal>
    );
}

function PhaseDetails({title, custom, project, tasks, done, onClose, onRename, onDelete, canEdit}) {
    return (
        <Modal open onCancel={onClose} centered width={520} title={title}
               footer={custom && canEdit ? [
                   <Button key="r" icon={<EditOutlined/>} onClick={onRename}>Rename</Button>,
                   <Button key="d" danger icon={<DeleteOutlined/>} onClick={onDelete}>Delete phase</Button>,
               ] : null}>
            <Flex vertical gap={16}>
                <Descriptions size="small" column={1} items={[
                    {
                        key: 'k',
                        label: 'From',
                        children: custom ? 'Added by you' :
                            <Flex align="center" gap={6}><ControlOutlined style={{color: C.text3}}/>A fixed rule
                                phase</Flex>
                    },
                    ...(custom && project ? [{key: 'j', label: 'Project', children: project.name}] : []),
                    {
                        key: 't',
                        label: 'Tasks',
                        children: `${tasks.filter((t) => !done[t.key]).length} open, ${tasks.filter((t) => done[t.key]).length} done`
                    },
                ]}/>
                <TaskList tasks={tasks} done={done}/>
            </Flex>
        </Modal>
    );
}

/* "Add task" under a phase: a text button that opens an input. Enter adds and keeps it open for the next one. */
function PhaseAdd({onAdd, label}) {
    const [open, setOpen] = useState(false);
    const [text, setText] = useState('');
    const input = useRef(null);
    useEffect(() => {
        if (open) input.current?.focus();
    }, [open]);
    const add = () => {
        const v = text.trim();
        if (!v) return;
        onAdd(v);
        setText('');
    };
    if (!open) return <Button size="small" type="text" icon={<PlusOutlined/>} className="phaseadd"
                              onClick={() => setOpen(true)}>Add task</Button>;
    return (
        <Space.Compact size="small" block className="phaseadd-open">
            <Input ref={input} size="small" placeholder={`Add a task to ${label}`} value={text}
                   onChange={(e) => setText(e.target.value)} onPressEnter={add}
                   onKeyDown={(e) => {
                       if (e.key === 'Escape') {
                           setText('');
                           setOpen(false);
                       }
                   }} onBlur={() => {
                if (!text.trim()) setOpen(false);
            }} aria-label={`New task in ${label}`}/>
            <Button size="small" disabled={!text.trim()} onClick={add}>Add</Button>
        </Space.Compact>
    );
}

function NewProject({open, onClose, onSave, areas}) {
    const [form] = Form.useForm();
    return (
        <Modal open={open} title="New project" okText="Create" centered onCancel={onClose} destroyOnHidden
               onOk={() => form.validateFields().then((v) => {
                   onSave({id: `p-${Date.now()}`, name: v.name.trim(), areas: v.areas || []});
                   form.resetFields();
               })}>
            <Form form={form} layout="vertical" requiredMark={false}>
                <Form.Item name="name" label="Name"
                           rules={[{required: true, whitespace: true, message: 'Give the project a name.'}]}><Input
                    placeholder="For example: Copper expansion"/></Form.Item>
                <Form.Item name="areas" label="Areas" help="Suggested tasks in these areas join the project.">
                    <Select mode="multiple" placeholder="Pick areas"
                            options={areas.map((a) => ({value: a.id, label: a.name}))}/>
                </Form.Item>
            </Form>
        </Modal>
    );
}

export default function Work({go}) {
    const narrow = !Grid.useBreakpoint().md;
    const {modal, message} = AntApp.useApp();
    const {live, status} = useCompanion();
    const canEdit = canWriteBoard();
    const M = useMemo(() => buildModel(live, status), [live, status]);
    const [done, setDone] = useStore('sc-work-done', {});
    const [extra, setExtra] = useStore('sc-work-extra', {});
    const [projects, setProjects] = useStore('sc-work-projects', []);
    const [userTasks, setUserTasks] = useStore('sc-work-user', []);
    /* Custom phases belong to a project: { [projectId]: [{ id, label }] }. Rule phases stay fixed. */
    const [phaseMap, setPhaseMap] = useStore('sc-work-phases', {});
    const [newText, setNewText] = useState('');
    const [phaseModal, setPhaseModal] = useState(null);
    const [phaseForm] = Form.useForm();
    const [savedScope, setScope] = useStore('sc-work-scope', 'all');
    // A project that is not there (deleted, or the board of this world is still loading) shows All tasks; the choice stays.
    const scope = ['all', 'none', 'rules'].includes(savedScope) || projects.some((p) => p.id === savedScope) ? savedScope : 'all';
    const [group, setGroup] = useStore('sc-work-group', 'phase');
    useEffect(() => {
        if (scope !== 'all' && group === 'project') setGroup('phase');
    }, [scope, group]);
    const [showDone, setShowDone] = useStore('sc-work-show-done', false);
    const [who, setWho] = useState(null); // tasks of one person ('' = nobody's), null = everyone's
    const [showSug, setShowSug] = useStore('sc-work-show-suggested', true); // the rule-based suggestions, until switched off
    /* Undo puts back only what its own action changed, so what friends added on a shared board meanwhile stays. */
    const latest = useRef({});
    latest.current = {extra, userTasks, done, phaseMap, projects, scope};
    const undos = useRef([]);
    useEffect(() => {
        for (const u of undos.current) u.after ??= {...latest.current}; // the state right after the action's render
    });
    const makeUndo = (before) => {
        const u = {before, after: null};
        undos.current = [...undos.current.slice(-19), u];
        const setters = {extra: setExtra, userTasks: setUserTasks, done: setDone, phaseMap: setPhaseMap, projects: setProjects, scope: setScope};
        return () => {
            const after = u.after ?? latest.current;
            for (const f of Object.keys(before)) setters[f](revertChanges(before[f], after[f], latest.current[f]));
        };
    };
    // Opened from the Map ("Work →" under a pin or area): #/work?show=task:<key>&from=<map target>. Back returns there.
    const hashQ = useMemo(() => new URLSearchParams(window.location.hash.split('?')[1] || ''), []);
    const from = hashQ.get('from');
    const [openKey, setOpenKey] = useState(() => {
        const s = hashQ.get('show');
        return s && s.startsWith('task:') ? s.slice(5) : null;
    });
    const [pins] = usePins(worldKey(status) || 'default');
    const backToMap = from ? () => go('map', from) : null;
    const CATS = useCategories(worldKey(status) || 'default');
    // A task's area category: its area's, else that of the first pin of an area you drew.
    useEffect(() => {
        if (group === 'category' && !CATS.cats.length) setGroup('phase');
    }, [group, CATS.cats.length]); // eslint-disable-line react-hooks/exhaustive-deps
    const catIdOf = (t) => (t.area ? CATS.of[areaKey(t.area.id)] : pinsOf(t).map((id) => CATS.of[id]).find(Boolean)) || null;
    const [adding, setAdding] = useState(false);
    const [renameFor, setRenameFor] = useState(null); // { kind: 'task' | 'project', id } while the rename window is open
    const [renameForm] = Form.useForm();
    const [projectOpen, setProjectOpen] = useState(null); // project id shown in the details window
    const [phaseOpen, setPhaseOpen] = useState(null); // { id, title } of the phase shown in the details window
    const [drag, setDrag] = useState(null); // key of the task being dragged
    const [over, setOver] = useState(null); // 'ph:<id>' or 'pr:<id>' under the pointer while dragging

    const TASKS = useMemo(() => M.areas.flatMap((a) => (a.tasks || []).map((t, i) => ({
        area: a,
        rule: true, ...t,
        key: `${a.id}:${t.phase}:${t.key ?? i}`, // after the spread: t.key alone is only unique within its area
        impact: impactOf(a, t)
    })))
        .sort((x, y) => PHASE_ORDER.indexOf(x.phase) - PHASE_ORDER.indexOf(y.phase) || y.impact.score - x.impact.score), [M]);
    const ALL = useMemo(() => [...userTasks.map((t) => ({
        ...t,
        area: t.area ? M.areaById[t.area] : null
    })), ...TASKS], [userTasks, TASKS, M]);

    /* A task's project: your choice, else the project that lists its area, else Suggested (rules) or Uncategorised. */
    const projectOf = (t) => {
        const x = extra[t.key];
        if (x?.project) return x.project;
        if (t.rule) return projects.find((p) => (p.areas || []).includes(t.area.id))?.id ?? 'rules';
        return t.project || 'none';
    };
    const isProject = projects.some((p) => p.id === scope);
    const myPhases = isProject ? (phaseMap[scope] || []) : [];
    const setMy = (list) => setPhaseMap({...phaseMap, [scope]: list});
    /* Phases. Your own phases belong to one project. A rule task stays in its rule phase unless you put it in one of
       its project's own phases; your tasks can go in any phase, or in none ("own"). A phase that no longer applies (it
       was deleted, or the task changed project) falls back. */
    const customOf = (proj) => phaseMap[proj] || [];
    const isCustom = (proj, id) => customOf(proj).some((x) => x.id === id);
    const phaseOf = (t) => {
        const proj = projectOf(t);
        const p = extra[t.key]?.phase;
        if (p && isCustom(proj, p)) return p;
        if (t.rule) return t.phase;
        return PHASE_ORDER.includes(t.phase) || isCustom(proj, t.phase) ? t.phase : 'own';
    };
    const canPhase = (t, id) => isCustom(projectOf(t), id) || (t.rule ? id === t.phase : PHASE_ORDER.includes(id));
    const phaseChoices = (t) => [
        ...customOf(projectOf(t)).map((p) => ({value: p.id, label: p.label})),
        ...(t.rule ? [{
            value: t.phase,
            label: `${PHASE_LABEL[t.phase]} (its rule phase)`
        }] : PHASE_ORDER.map((p) => ({value: p, label: PHASE_LABEL[p]}))),
    ];
    /* The row menu's phases: this project's own phases, then No phase, then the rule phases, split by dividers. */
    const phaseMenu = (t) => {
        const item = (o) => ({key: `ph:${o.value}`, label: o.label, disabled: o.value === phaseOf(t)});
        const all = phaseChoices(t);
        const mine = all.filter((o) => isCustom(projectOf(t), o.value));
        const own = all.filter((o) => o.value === 'own');
        const rule = all.filter((o) => !mine.includes(o) && o.value !== 'own');
        return [mine, own, rule].filter((l) => l.length).flatMap((l, i) => [...(i ? [{type: 'divider'}] : []), ...l.map(item)]);
    };
    const projectChoices = (t) => [...(t.rule ? [{
        value: 'rules',
        label: 'Suggested'
    }] : []), ...projects.map((p) => ({value: p.id, label: p.name})), {value: 'none', label: 'Uncategorised'}];
    const canProject = (t, proj) => proj !== 'all' && proj !== projectOf(t) && (proj !== 'rules' || t.rule);
    /* Every move keeps the state before it, so the message can undo it. */
    const moved = (t, where) => {
        const undo = makeUndo({extra, userTasks});
        const mk = `move-${Date.now()}`;
        message.success({
            key: mk,
            duration: 6,
            content: <span>Moved to <b>{where}</b>. <Button size="small" type="link" onClick={() => {
                undo();
                message.destroy(mk);
            }}>Undo</Button></span>
        });
    };
    const setPhase = (t, id) => {
        if (!canPhase(t, id) || phaseOf(t) === id) return;
        moved(t, phaseName(id));
        const x = {...(extra[t.key] || {})};
        delete x.phase;
        if (t.rule) {
            if (isCustom(projectOf(t), id)) x.phase = id;
            setExtra({...extra, [t.key]: x});
            return;
        }
        setExtra({...extra, [t.key]: x});
        setUserTasks(userTasks.map((u) => (u.key === t.key ? {...u, phase: id} : u)));
    };
    const setProject = (t, proj) => {
        if (!canProject(t, proj)) return;
        moved(t, proj === 'none' ? 'Uncategorised' : proj === 'rules' ? 'Suggested' : projects.find((p) => p.id === proj)?.name || proj);
        setExtra({...extra, [t.key]: {...(extra[t.key] || {}), project: proj}});
    };
    const dragT = drag ? ALL.find((t) => t.key === drag) : null;
    /* Drop targets: a phase group or a project in the list on the left. */
    const dropOn = (target, ok, act) => (ok ? {
        onDragOver: (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (over !== target) setOver(target);
        },
        onDragLeave: (e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setOver((o) => (o === target ? null : o));
        },
        onDrop: (e) => {
            e.preventDefault();
            setOver(null);
            setDrag(null);
            act();
        },
    } : {});
    const phaseName = (id) => PHASE_LABEL[id] || (Object.values(phaseMap).flat().find((x) => x.id === id) || {}).label || id;
    const movePhase = (i, d) => {
        const l = [...myPhases];
        const j = i + d;
        if (j < 0 || j >= l.length) return;
        [l[i], l[j]] = [l[j], l[i]];
        setMy(l);
    };
    const savePhase = () => phaseForm.validateFields().then((v) => {
        const name = v.name.trim();
        if (phaseModal.id) setMy(myPhases.map((x) => (x.id === phaseModal.id ? {
            ...x,
            label: name
        } : x))); else setMy([...myPhases, {id: `ph-${Date.now()}`, label: name}]);
        setPhaseModal(null);
    });

    /* Rename and delete: your own tasks and projects. Rule tasks come from the game and cannot be renamed or deleted. */
    const saveRename = () => renameForm.validateFields().then((v) => {
        const name = v.name.trim();
        if (renameFor.kind === 'task') setUserTasks(userTasks.map((u) => (u.key === renameFor.id ? {
            ...u,
            text: name
        } : u)));
        else setProjects(projects.map((p) => (p.id === renameFor.id ? {...p, name} : p)));
        setRenameFor(null);
    });
    const askRename = (kind, id, name) => {
        renameForm.setFieldsValue({name});
        setRenameFor({kind, id});
    };
    const deleteTask = (t) => {
        const undo = makeUndo({userTasks, extra, done});
        setUserTasks(userTasks.filter((u) => u.key !== t.key));
        const e = {...extra};
        delete e[t.key];
        setExtra(e);
        const d = {...done};
        delete d[t.key];
        setDone(d);
        if (openKey === t.key) setOpenKey(null);
        const mk = `del-task-${Date.now()}`;
        message.info({
            key: mk, duration: 6,
            content: <span>Deleted “{t.text}”. <Button size="small" type="link" onClick={() => {
                undo();
                message.destroy(mk);
            }}>Undo</Button></span>,
        });
    };
    const deleteProject = (p) => {
        const undo = makeUndo({extra, userTasks, phaseMap, projects, scope});
        setExtra(Object.fromEntries(Object.entries(extra).map(([k, x]) => [k, x?.project === p.id ? (({
                                                                                                          project,
                                                                                                          ...rest
                                                                                                      }) => rest)(x) : x])));
        setUserTasks(userTasks.map((u) => (u.project === p.id ? {...u, project: 'none'} : u)));
        const ph = {...phaseMap};
        delete ph[p.id];
        setPhaseMap(ph);
        setProjects(projects.filter((x) => x.id !== p.id));
        if (scope === p.id) setScope('all');
        setProjectOpen(null);
        const mk = `del-proj-${Date.now()}`;
        message.info({
            key: mk, duration: 6,
            content: <span>Deleted project “{p.name}”. <Button size="small" type="link" onClick={() => {
                undo();
                message.destroy(mk);
            }}>Undo</Button></span>,
        });
    };
    const deletePhase = (pid, title) => {
        const undo = makeUndo({phaseMap});
        setMy(myPhases.filter((x) => x.id !== pid));
        const mk = `del-ph-${Date.now()}`;
        message.info({
            key: mk, duration: 6,
            content: <span>Deleted phase “{title}”. <Button size="small" type="link" onClick={() => {
                undo();
                message.destroy(mk);
            }}>Undo</Button></span>,
        });
    };
    /* Right-click on a project in the list on the left. */
    const projectCtx = (p) => [[
        {key: 'details', icon: <EyeOutlined/>, label: 'Open details'},
        ...(canEdit ? [
            {key: 'rename', icon: <EditOutlined/>, label: 'Rename'},
            {type: 'divider'},
            {key: 'delete', icon: <DeleteOutlined/>, label: 'Delete project'},
        ] : []),
    ], (key) => {
        if (key === 'details') setProjectOpen(p.id); else if (key === 'rename') askRename('project', p.id, p.name); else deleteProject(p);
    }];

    /* Work list files (.stsc, src/workfile.js, docs/work-list-format.md): export your projects and tasks, import by merging. */
    const fileInput = useRef(null);
    const exportList = () => {
        if (!userTasks.length && !projects.length) {
            message.info('Nothing to export');
            return;
        }
        const blob = new Blob([JSON.stringify(exportWork({
            projects,
            phaseMap,
            userTasks,
            extra,
            done
        }), null, 2)], {type: 'application/json'});
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `satiscope-work-${new Date().toISOString().slice(0, 10)}${EXTENSION}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        message.success('Work list exported.');
    };
    const importList = async (file) => {
        if (!file) return;
        if (file.size > 2_000_000) {
            message.error('That file is too large for a work list (over 2 MB).');
            return;
        }
        const res = parseWork(await file.text());
        if (!res.ok) {
            modal.error({
                title: `Could not import ${file.name}`, centered: true, width: 560, okText: 'Close',
                content: <Flex vertical gap={8}><span>Nothing imported. Fix these first:</span>
                    <ul style={{
                        margin: 0,
                        paddingLeft: 20,
                        maxHeight: 240,
                        overflow: 'auto'
                    }}>{res.errors.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}</ul>
                    {res.errors.length > 20 ? <span className="sub">+ {res.errors.length - 20} more</span> : null}
                </Flex>,
            });
            return;
        }
        const before = {projects, phaseMap, userTasks, extra, done};
        const undo = makeUndo(before);
        const {state, added} = mergeWork(before, res.data);
        if ([['sc-work-projects', state.projects], ['sc-work-phases', state.phaseMap], ['sc-work-user', state.userTasks], ['sc-work-extra', state.extra],
            ['sc-work-done', state.done]].some(([name, v]) => boardRefuses(name, v))) {
            message.error(state.userTasks.length > MAX_USER ? `Nothing imported: the Work board holds up to ${MAX_USER} tasks.` : 'Nothing imported: the list is too large for the Work board.');
            return;
        }
        setProjects(state.projects);
        setPhaseMap(state.phaseMap);
        setUserTasks(state.userTasks);
        setExtra(state.extra);
        setDone(state.done);
        const mk = `import-${Date.now()}`;
        message.success({
            key: mk, duration: 8,
            content:
                <span>{added.tasks ? `Added ${added.tasks} task${added.tasks === 1 ? '' : 's'}` : 'No new tasks'}{added.projects ? `, ${added.projects} project${added.projects === 1 ? '' : 's'}` : ''}{added.phases ? `, ${added.phases} phase${added.phases === 1 ? '' : 's'}` : ''}{added.skipped ? `. ${added.skipped} already there` : ''}. {added.tasks || added.projects || added.phases ?
                    <Button size="small" type="link" onClick={() => {
                        undo();
                        message.destroy(mk);
                    }}>Undo</Button> : null}</span>,
        });
    };
    const fileCtx = [[
        ...(canEdit ? [{key: 'import', icon: <UploadOutlined/>, label: 'Import work list'}] : []),
        {key: 'export', icon: <DownloadOutlined/>, label: 'Export work list'},
    ], (key) => (key === 'import' ? fileInput.current?.click() : exportList())];

    const toggle = (k) => {
        const n = {...done};
        if (n[k]) delete n[k]; else n[k] = Date.now();
        setDone(n);
    };
    const inAll = (t) => showSug || !t.rule;
    /* Who a task can go to: everyone the companion knows in this world, and anyone already named on a task. Alone and
       with nothing assigned, none of this shows. */
    const whoOf = (t) => extra[t.key]?.who || '';
    const assigned = [...new Set(ALL.map(whoOf).filter(Boolean))];
    const people = M.players.length > 1 || assigned.length
        ? [...new Set([...M.players.map((p) => p.name).filter(Boolean), ...assigned])].sort((a, b) => a.localeCompare(b)) : [];
    const whoShown = who === null || who === '' || people.includes(who) ? who : null;
    const scoped = ALL.filter((t) => (scope === 'all' ? inAll(t) : projectOf(t) === scope) && (whoShown === null || whoOf(t) === whoShown));
    const rows = scoped.filter((t) => showDone || !done[t.key]);
    const assign = (t, name) => setExtra({...extra, [t.key]: {...(extra[t.key] || {}), who: name || undefined}});
    const startTasks = scope === 'all' && !userTasks.length && !showSug
        ? TASKS.filter((t) => !done[t.key]).slice(0, 3)
        : [];
    const count = (id) => ALL.filter((t) => (id === 'all' ? inAll(t) : projectOf(t) === id) && !done[t.key]).length;
    const sugN = ALL.filter((t) => t.rule && !done[t.key]).length;
    const cur = scope === 'all' ? {name: 'All tasks'} : scope === 'none' ? {name: 'Uncategorised'} : scope === 'rules' ? {
        name: 'Suggested',
        rules: true
    } : projects.find((p) => p.id === scope) || {name: 'All tasks'};
    const newProject = scope === 'all' || scope === 'rules' ? 'none' : scope;
    const addTask = (text = newText.trim(), phase = 'own') => {
        if (!text) return;
        setUserTasks([...userTasks, {key: `u-${Date.now()}`, text, phase, project: newProject, area: null}]);
        if (phase === 'own') setNewText('');
    };
    const scopeItems = [{key: 'all', label: 'All tasks', n: count('all')}, ...projects.map((p) => ({
        key: p.id,
        label: p.name,
        n: count(p.id),
        areas: p.areas
    })), {key: 'none', label: 'Uncategorised', n: count('none')},
        {key: 'rules', label: 'Suggested', n: count('rules'), icon: <ControlOutlined/>, system: true}];

    const row = (t) => {
        const x = extra[t.key] || {};
        const subs = x.subs || [];
        return (
            <List.Item key={t.key}
                       tabIndex={0}
                       className={`taskrow${done[t.key] ? ' taskdone' : ''}${drag === t.key ? ' dragging' : ''}`}
                       {...(canEdit ? {
                           draggable: true,
                           onDragStart: (e) => {
                               e.dataTransfer.setData('text/plain', t.key);
                               e.dataTransfer.effectAllowed = 'move';
                               setDrag(t.key);
                           },
                           onDragEnd: () => {
                               setDrag(null);
                               setOver(null);
                           },
                       } : {})}
                       onClick={(e) => {
                           if (!e.target.closest('.ant-checkbox-wrapper, .taskmenu, .ant-dropdown')) setOpenKey(t.key);
                       }}
                       onKeyDown={(e) => {
                           if (e.target.closest('input, button, .ant-dropdown')) return;
                           if (e.key === 'Enter' || e.key === ' ') {
                               e.preventDefault();
                               setOpenKey(t.key);
                           }
                       }}
                       onContextMenu={withContext(taskCtx(t), (key) => taskPick(t, key))}
                       actions={[
                           <Dropdown key="m" trigger={['click']} menu={{
                               items: taskCtx(t),
                               onClick: ({key, domEvent}) => {
                                   domEvent.stopPropagation();
                                   taskPick(t, key);
                               },
                           }}>
                               <Button size="small" type="text" className="taskmenu" icon={<EllipsisOutlined/>}
                                       aria-label={`Actions for ${t.text}`} onClick={(e) => e.stopPropagation()}/>
                           </Dropdown>,
                           ...(narrow ? [] : [<RightOutlined key="r" style={{color: C.text3, fontSize: 12}}
                                                             aria-hidden="true"/>]),
                       ]}>
                <div className="taskrow-main">
                    <div className="taskrow-head">
                        {canEdit ? <span className="taskgrip" aria-hidden="true"><HolderOutlined/></span> : null}
                        {canEdit ? <Checkbox checked={!!done[t.key]} onChange={() => toggle(t.key)} aria-label={`Done: ${t.text}`}/>
                            : done[t.key] ? <CheckOutlined style={{color: C.text3, fontSize: 12}} aria-hidden="true"/> : null}
                        <span className="tasktext" title={t.text}
                              style={{
                                  flex: 1,
                                  minWidth: 0,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap'
                              }}>{t.rule ? headOf(t.text) : t.text}</span>
                    </div>
                    <div className="taskrow-meta">
                        {t.rule && scope !== 'rules' ?
                            <Tooltip title="Suggested by a fixed rule"><Tag className="ruletag" style={{margin: 0}}
                                                                            icon={
                                                                                <ControlOutlined/>}>Suggested</Tag></Tooltip> : null}
                        {t.doctor ? <Tooltip title="Added from the Doctor"><Tag className="ruletag" style={{margin: 0}}
                                                                                icon={
                                                                                    <MedicineBoxOutlined/>}>Doctor</Tag></Tooltip> : null}
                        {pinsOf(t).length ? <Tooltip title="Has a pin on the map"><Tag style={{margin: 0}}
                                                                                       icon={<Tabler name="map-pin"
                                                                                                     size={12} style={{verticalAlign: 'middle'}}/>}>{pinsOf(t).length > 1 ? `${pinsOf(t).length} pins` : 'Pin'}</Tag></Tooltip> : null}
                        {x.who ? <Tag style={{margin: 0}} icon={<UserOutlined/>}>{x.who}</Tag> : null}
                        {group !== 'area' && t.area ? <span>{t.area.name}</span> : null}
                        {group !== 'phase' ? <Tag style={{margin: 0}}>{phaseName(phaseOf(t))}</Tag> : null}
                        {t.impact ? <Flex align="center" gap={4}>{t.impact.sev ?
                            <Mark sev={t.impact.sev} size={10}/> : null}{t.impact.label}</Flex> : null}
                        {subs.length ? <Tag className="num" style={{margin: 0}} icon={
                                                                    <UnorderedListOutlined/>}>{subs.filter((y) => y.done).length}/{subs.length}</Tag> : null}
                    </div>
                </div>
            </List.Item>
        );
    };
    /* Right-click menus (src/contextmenu.jsx): the same actions as the row's and the phase's "…" menus, plus done and details. */
    const taskCtx = (t) => [
        ...(canEdit ? [{key: 'done', icon: <CheckOutlined/>, label: done[t.key] ? 'Mark not done' : 'Mark done'}] : []),
        {key: 'open', icon: <EyeOutlined/>, label: 'Open details'},
        ...(t.area ? [{key: 'map', icon: <AimOutlined/>, label: 'Show on map'}] : []),
        ...(canEdit ? [
            {type: 'divider'},
            ...(people.length ? [{
                key: 'who', label: 'Assign to',
                children: ['', ...people].map((p) => ({key: `who:${p}`, label: p || 'Nobody', disabled: p === whoOf(t)}))
            }] : []),
            {key: 'phase', label: 'Move to phase', children: phaseMenu(t)},
            {
                key: 'project',
                label: 'Move to project',
                children: projectChoices(t).map((o) => ({
                    key: `pr:${o.value}`,
                    label: o.label,
                    disabled: o.value === projectOf(t)
                }))
            },
            ...(t.rule ? [] : [{type: 'divider'}, {key: 'rename', icon: <EditOutlined/>, label: 'Rename'}, {
                key: 'delete',
                icon: <DeleteOutlined/>,
                label: 'Delete task'
            }]),
        ] : []),
    ];
    const taskPick = (t, key) => {
        if (key === 'done') toggle(t.key); else if (key === 'open') setOpenKey(t.key); else if (key === 'map') go('map', `area:${t.area.id}`);
        else if (key === 'rename') askRename('task', t.key, t.text); else if (key === 'delete') deleteTask(t);
        else if (key.startsWith('who:')) assign(t, key.slice(4));
        else if (key.startsWith('ph:')) setPhase(t, key.slice(3)); else if (key.startsWith('pr:')) setProject(t, key.slice(3));
    };
    const phaseCtx = (ci, pid, title) => [[
        {key: 'details', icon: <EyeOutlined/>, label: 'Open phase details'},
        ...(ci < 0 || !canEdit ? [] : [
            {type: 'divider'},
            {key: 'rename', icon: <EditOutlined/>, label: 'Rename phase'},
            {key: 'up', icon: <ArrowUpOutlined/>, label: 'Move phase up', disabled: ci === 0},
            {key: 'down', icon: <ArrowDownOutlined/>, label: 'Move phase down', disabled: ci === myPhases.length - 1},
            {type: 'divider'},
            {key: 'delete', icon: <DeleteOutlined/>, label: 'Delete phase'},
        ]),
    ], (key) => {
        if (key === 'details') setPhaseOpen({id: pid, title});
        else if (key === 'rename') {
            phaseForm.setFieldsValue({name: title});
            setPhaseModal({id: pid});
        } else if (key === 'up') movePhase(ci, -1); else if (key === 'down') movePhase(ci, 1);
        else deletePhase(pid, title);
    }];
    const groups = group === 'category'
        ? [...CATS.cats.map((c) => [c.name, rows.filter((t) => catIdOf(t) === c.id)]), ['No category', rows.filter((t) => !CATS.cats.some((c) => c.id === catIdOf(t)))]].filter(([, r]) => r.length)
        : group === 'area'
            ? [...M.areas.map((a) => [a.name, rows.filter((t) => t.area === a)]), ['No area', rows.filter((t) => !t.area)]].filter(([, r]) => r.length)
            : group === 'project' && scope === 'all'
                ? [
                    ...projects.map((p) => [p.name, rows.filter((t) => projectOf(t) === p.id)]),
                    ['Uncategorised', rows.filter((t) => projectOf(t) === 'none')],
                    ['Suggested', rows.filter((t) => projectOf(t) === 'rules')],
                ].filter(([, r]) => r.length)
                : [
                    // a project shows all its own phases (empty ones too, to add to); other views show the own phases that have tasks
                    // while done tasks are hidden, a phase whose tasks are all done goes too; a phase with no tasks at all stays
                    ...(isProject ? myPhases.filter((ph) => showDone || rows.some((t) => phaseOf(t) === ph.id) || !scoped.some((t) => phaseOf(t) === ph.id)) : Object.values(phaseMap).flat().filter((ph) => rows.some((t) => phaseOf(t) === ph.id)))
                        .map((ph) => [ph.label, rows.filter((t) => phaseOf(t) === ph.id), ph.id]),
                    // rule phases with tasks; "No phase" also while a task is dragged, so it can be dropped there
                    ...PHASE_ORDER.map((p) => [PHASE_LABEL[p], rows.filter((t) => phaseOf(t) === p), p])
                        .filter(([, r, p]) => r.length || (p === 'own' && dragT && !dragT.rule)),
                ];
    const openT = ALL.find((t) => t.key === openKey);
    const doneN = scoped.filter((t) => done[t.key]).length;

    const nav = narrow
        ? <Select aria-label="Project" value={scope} onChange={setScope} style={{width: '100%'}}
                  options={scopeItems.map((s) => ({value: s.key, label: `${s.label} (${s.n})`}))}/>
        : (
            <Card size="small" title="Projects" className="projnav"
                  extra={canEdit ? <Button size="small" type="text" icon={<PlusOutlined/>}
                                           onClick={() => setAdding(true)}>New</Button> : null}>
                <Menu mode="inline" selectedKeys={[scope]} onClick={(e) => setScope(e.key)}
                      style={{borderInlineEnd: 0, background: 'transparent'}}
                      items={scopeItems.flatMap((s) => [...(s.system ? [{type: 'divider'}] : []), {
                          key: s.key,
                          className: `${s.system ? 'sysitem' : ''}${over === `pr:${s.key}` ? ' dropon' : ''}`,
                          icon: s.icon,
                          label: <Flex justify="space-between"
                                       align="center" {...dropOn(`pr:${s.key}`, canEdit && dragT && canProject(dragT, s.key), () => setProject(dragT, s.key))}
                                       onContextMenu={projects.some((p) => p.id === s.key) ? withContext(...projectCtx(projects.find((p) => p.id === s.key)))
                                           : s.key === 'all' || s.key === 'none' || s.key === 'rules' ? withContext([{
                                               key: 'details',
                                               icon: <EyeOutlined/>,
                                               label: 'Open details'
                                           }], () => setProjectOpen(s.key)) : undefined}><span>{s.label}</span><span
                              className="num sub">{s.n}</span></Flex>,
                      }])}/>
            </Card>
        );

    return (
        <>
            {backToMap ? <Button type="text" onClick={backToMap}
                                 style={{alignSelf: 'flex-start', marginBottom: 8}}>Back to map</Button> : null}
            <div className="workgrid">
                {nav}
                <Card size="small" title={<Flex align="center" gap={8}><span>{cur.name}</span>{cur.areas?.length ?
                    <span className="sub">{cur.areas.map(M.areaName).join(', ')}</span> : null}
                    {isProject ? (() => {
                        const pr = projects.find((x) => x.id === scope);
                        return pr ? (
                            <Dropdown trigger={['click']} menu={{items: projectCtx(pr)[0], onClick: ({key}) => projectCtx(pr)[1](key)}}>
                                <Button size="small" type="text" icon={<EllipsisOutlined/>} aria-label={`Project actions for ${pr.name}`}/>
                            </Dropdown>
                        ) : null;
                    })() : null}
                </Flex>}
                      extra={scoped.length ? (
                          <Flex gap={12} align="center" wrap>
                              <Typography.Text type="secondary" className="num"
                                               style={{fontSize: 12}}>{doneN} of {scoped.length} done</Typography.Text>
                              <Segmented size="small" aria-label="Group tasks" value={group} onChange={setGroup}
                                         options={[{
                                             value: 'phase',
                                             label: 'By phase'
                                         }, {
                                             value: 'area',
                                             label: 'By area'
                                         }, ...(CATS.cats.length ? [{
                                             value: 'category',
                                             label: 'By category'
                                         }] : []), ...(scope === 'all' ? [{
                                             value: 'project',
                                             label: 'By project'
                                         }] : [])]}/>
                          </Flex>
                      ) : null}>
                    <Flex align="center" wrap gap={8} style={{marginBottom: 8}} onContextMenu={withContext(...fileCtx)}>
                        {!canEdit || cur.rules ? null : (
                            <Space.Compact size="small" block style={{flex: '1 1 240px', maxWidth: 420}}>
                                <Input size="small"
                                       aria-label="Add a task"
                                       placeholder={(cur.name) === 'All tasks' ? 'Add a task' : `Add a task to ${cur.name}`}
                                       value={newText} onChange={(e) => setNewText(e.target.value)}
                                       onPressEnter={() => addTask()}/>
                                <Button size="small" icon={<PlusOutlined/>} disabled={!newText.trim()}
                                        onClick={() => addTask()}>Add</Button>
                            </Space.Compact>
                        )}
                        {doneN || showDone ? <Button size="small" icon={showDone ? <EyeInvisibleOutlined/> : <EyeOutlined/>}
                                onClick={() => setShowDone(!showDone)} aria-pressed={showDone}>
                            {showDone ? 'Hide done' : 'Show done'} <span className="num"
                                                                         style={{color: C.text3}}>{doneN}</span>
                        </Button> : null}
                        {scope === 'all' ? <Flex align="center" gap={6}>
                            <Switch size="small" checked={showSug} onChange={setShowSug} aria-label="Show suggested"/>
                            <span>Show suggested <span className="num" style={{color: C.text3}}>{sugN}</span></span>
                        </Flex> : null}

                        {people.length ? <Select size="small" style={{width: 170}} aria-label="Assigned to"
                                                 value={whoShown === null ? '*' : whoShown}
                                                 onChange={(v) => setWho(v === '*' ? null : v)}
                                                 options={[{value: '*', label: 'Everyone’s tasks'}, ...people.map((p) => ({value: p, label: p})),
                                                     {value: '', label: 'Not assigned'}]}/> : null}

                        {canEdit && isProject && group === 'phase' ? <Button size="small" icon={<PlusOutlined/>} onClick={() => {
                            phaseForm.resetFields();
                            setPhaseModal({});
                        }}>Add phase</Button> : null}
                        {canEdit && narrow ? <Button size="small" icon={<PlusOutlined/>} onClick={() => setAdding(true)}>New
                            project</Button> : null}
                        {canEdit ? (
                            <Space.Compact size="small" style={{marginLeft: 'auto'}}>
                                <Button size="small" icon={<UploadOutlined/>}
                                        onClick={() => fileInput.current?.click()}>Import</Button>
                                <Button size="small" icon={<DownloadOutlined/>} onClick={exportList}>Export</Button>
                            </Space.Compact>
                        ) : (
                            <Button size="small" icon={<DownloadOutlined/>} onClick={exportList}
                                    style={{marginLeft: 'auto'}}>Export</Button>
                        )}
                        {canEdit ? (
                            <input ref={fileInput} type="file" accept={`${EXTENSION},.json,application/json`} hidden
                                   aria-label="Import a work list file"
                                   onChange={(e) => {
                                       importList(e.target.files?.[0]);
                                       e.target.value = '';
                                   }}/>
                        ) : null}
                    </Flex>
                    {startTasks.length ? <Card size="small" title="Start here"
                                               extra={<Flex align="center" gap={8}><span className="sub">Top 3 suggested</span>
                                                   {sugN > 3 ? <Button size="small" type="link" style={{paddingInline: 0, height: 'auto'}}
                                                                       onClick={() => setShowSug(true)}>Show all {sugN}</Button> : null}
                                               </Flex>} style={{marginBottom: 16}}>
                        <List size="small" dataSource={startTasks} renderItem={row}/>
                    </Card> : null}
                    {groups.length ? groups.map(([title, r, pid]) => {
                        const ci = myPhases.findIndex((x) => x.id === pid);
                        const target = `ph:${pid}`;
                        const canDrop = canEdit && group === 'phase' && pid && dragT && canPhase(dragT, pid) && phaseOf(dragT) !== pid;
                        return (
                            <div key={pid || title}
                                 className={`phasegroup${over === target ? ' dropon' : ''}${canDrop ? ' dropok' : ''}`} {...dropOn(target, canDrop, () => setPhase(dragT, pid))}
                                 onContextMenu={pid ? withContext(...phaseCtx(ci, pid, title)) : undefined}>
                                <Flex justify="space-between" align="center" className="taskgroup"><b>{title}</b>
                                    <Flex align="center" gap={8}>
                                        <Typography.Text type="secondary" className="num"
                                                         style={{fontSize: 12}}>{r.filter((t) => !done[t.key]).length} open</Typography.Text>
                                        {ci >= 0 && canEdit ? (
                                            <Dropdown trigger={['click']} menu={{
                                                items: phaseCtx(ci, pid, title)[0],
                                                onClick: ({key}) => phaseCtx(ci, pid, title)[1](key),
                                            }}>
                                                <Button size="small" type="text" icon={<EllipsisOutlined/>}
                                                        aria-label={`Phase actions for ${title}`}/>
                                            </Dropdown>
                                        ) : null}
                                    </Flex>
                                </Flex>
                                <List size="small" dataSource={r} renderItem={row}
                                      locale={{emptyText: pid === 'own' ? 'Drop a task here to remove its phase' : 'No tasks in this phase'}}/>
                                {canEdit && group === 'phase' && pid && !cur.rules ?
                                    <PhaseAdd label={title} onAdd={(text) => addTask(text, pid)}/> : null}
                            </div>
                        );
                    }) : startTasks.length ? null : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={scope === 'none' ? 'Every task belongs to a project.' : 'Nothing open here.'}/>}
                </Card>
                {openT ? <TaskDrawer key={openT.key} t={openT} extra={extra} setExtra={setExtra} projects={projects}
                                     phaseId={phaseOf(openT)} phaseChoices={phaseChoices(openT)}
                                     onPhase={(id) => setPhase(openT, id)}
                                     projectId={projectOf(openT)} onProject={(p) => setProject(openT, p)}
                                     onClose={() => setOpenKey(null)} done={done} toggle={toggle} go={go}
                                     pin={pinsOf(openT).map((id) => pins.find((p) => p.id === id)).filter(Boolean)}
                                     back={backToMap} canEdit={canEdit} people={people}/> : null}
                {projectOpen && (projects.some((p) => p.id === projectOpen) || ['all', 'none', 'rules'].includes(projectOpen)) ? (() => {
                    const p = projects.find((x) => x.id === projectOpen) || {
                        id: projectOpen,
                        name: projectOpen === 'all' ? 'All tasks' : projectOpen === 'none' ? 'Uncategorised' : 'Suggested',
                        system: true
                    };
                    return <ProjectDetails key={p.id} p={p}
                                           tasks={ALL.filter((t) => (p.id === 'all' ? inAll(t) : projectOf(t) === p.id))}
                                           done={done} phases={phaseMap[p.id] || []}
                                           areaName={M.areaName} onClose={() => setProjectOpen(null)}
                                           onRename={() => {
                                               setProjectOpen(null);
                                               askRename('project', p.id, p.name);
                                           }}
                                           onDelete={() => deleteProject(p)} canEdit={canEdit}/>;
                })() : null}
                {phaseOpen ? (() => {
                    const custom = Object.values(phaseMap).flat().some((x) => x.id === phaseOpen.id);
                    const project = projects.find((p) => (phaseMap[p.id] || []).some((x) => x.id === phaseOpen.id));
                    const ci = (phaseMap[project?.id] || []).findIndex((x) => x.id === phaseOpen.id);
                    return <PhaseDetails key={phaseOpen.id} title={phaseOpen.title}
                                         custom={custom && ci >= 0 && project?.id === scope} project={project}
                                         tasks={scoped.filter((t) => phaseOf(t) === phaseOpen.id)} done={done}
                                         onClose={() => setPhaseOpen(null)}
                                         onRename={() => {
                                             setPhaseOpen(null);
                                             phaseForm.setFieldsValue({name: phaseOpen.title});
                                             setPhaseModal({id: phaseOpen.id});
                                         }}
                                         onDelete={() => {
                                             setPhaseOpen(null);
                                             deletePhase(phaseOpen.id, phaseOpen.title);
                                         }} canEdit={canEdit}/>;
                })() : null}
                <Modal open={!!renameFor} title={renameFor?.kind === 'task' ? 'Rename task' : 'Rename project'}
                       okText="Save" centered
                       onCancel={() => setRenameFor(null)} onOk={saveRename} destroyOnHidden>
                    <Form form={renameForm} layout="vertical" requiredMark={false}>
                        <Form.Item name="name" label="Name"
                                   rules={[{required: true, whitespace: true, message: 'Give it a name.'}]}>
                            <Input onPressEnter={saveRename} autoFocus/>
                        </Form.Item>
                    </Form>
                </Modal>
                <Modal open={!!phaseModal} title={phaseModal?.id ? 'Rename phase' : 'Add phase'} centered
                       okText={phaseModal?.id ? 'Save' : 'Add'} onCancel={() => setPhaseModal(null)} onOk={savePhase}
                       destroyOnHidden>
                    <Form form={phaseForm} layout="vertical" requiredMark={false}>
                        <Form.Item name="name" label="Name"
                                   help="Phases belong to this project"
                                   rules={[{required: true, whitespace: true, message: 'Give the phase a name.'}]}>
                            <Input placeholder="For example: Foundations" onPressEnter={savePhase} autoFocus/>
                        </Form.Item>
                    </Form>
                </Modal>
                <NewProject open={adding} onClose={() => setAdding(false)} areas={M.areas} onSave={(p) => {
                    setProjects([...projects, p]);
                    setScope(p.id);
                    setAdding(false);
                }}/>
            </div>
        </>
    );
}
