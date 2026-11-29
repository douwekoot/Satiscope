// Work: one ordered to-do list. Rule-based suggestions from the live factory (src/areas.js tasks) next to your own
// tasks, grouped into projects and phases. Check-offs, projects, phases and your tasks live in localStorage.
// Each phase has its own "Add task" line. A task moves by dragging it onto another phase or onto a project on the
// left, or through the "…" menu on its row (keyboard and touch); every move can be undone.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  App as AntApp, Button, Card, Checkbox, Drawer, Descriptions, Dropdown, Empty, Flex, Form, Grid, Input, List, Menu, Modal, Segmented, Select, Space, Tag, Tooltip, Typography,
} from 'antd';
import {
  AimOutlined, ArrowDownOutlined, ArrowUpOutlined, ControlOutlined, DeleteOutlined, EditOutlined, EllipsisOutlined, EyeInvisibleOutlined, EyeOutlined, PlusOutlined, RightOutlined, UnorderedListOutlined,
} from '@ant-design/icons';
import { C } from '../theme.js';
import { useCompanion } from '../companion.jsx';
import { buildModel } from '../model.jsx';
import { Mark, fmt } from '../common.jsx';
import { useStore } from '../store.js';

// "own" is the phase of your tasks that sit in no phase.
const PHASE_LABEL = { own: 'No phase', power: 'Power circuits', floors: 'Clear floors and storage', stock: 'Outposts', local: 'Local parts', ore: 'Miners', fix: 'Fix factories' };
const PHASE_ORDER = ['own', 'fix', 'power', 'floors', 'stock', 'local', 'ore'];

/* Impact, rule-based: machines without power first, then machines starved, then MW at stake, then machines to remove. */
const impactOf = (a, t) => {
  if (/without power/.test(t.text)) return { score: 1000 + (a.counts?.unpowered || 0), label: `${a.counts?.unpowered || ''} without power`.trim(), sev: 'red' };
  if (t.phase === 'fix') return { score: 500 + (a.starved || 0) * 10 + (100 - (a.pct || 0)), label: `${a.starved} starved, ${a.pct}% productive`, sev: 'orange' };
  if (t.phase === 'power') return { score: 100 + (a.peakMw || 0) / 10, label: `${fmt(a.peakMw)} MW peak`, sev: null };
  return { score: 10 + a.machines, label: `${a.machines} machine${a.machines === 1 ? '' : 's'}`, sev: null };
};

function TaskDrawer({ t, extra, setExtra, projects, phaseId, phaseChoices, onPhase, projectId, onProject, onClose, done, toggle, go }) {
  const [draft, setDraft] = useState('');
  const x = extra[t.key] || {};
  const put = (patch) => setExtra({ ...extra, [t.key]: { ...x, ...patch } });
  const subs = x.subs || [];
  const addSub = () => { if (draft.trim()) { put({ subs: [...subs, { id: Date.now(), text: draft.trim(), done: false }] }); setDraft(''); } };
  return (
    <Drawer open onClose={onClose} width={560} title={t.area ? t.area.name : 'Task'}
      extra={t.area ? <Button size="small" type="primary" icon={<AimOutlined />} onClick={() => go('map', `area:${t.area.id}`)}>Show on map</Button> : null}>
      <Flex vertical gap={20}>
        <Flex gap={12} align="flex-start">
          <Checkbox checked={!!done[t.key]} onChange={() => toggle(t.key)} aria-label="Task done" style={{ marginTop: 3 }} />
          <span style={{ fontSize: 15 }}>{t.text}</span>
        </Flex>
        <Descriptions size="small" column={1} items={[
          { key: 'p', label: 'Phase', children: (
            <Select size="small" style={{ width: 220 }} value={phaseId} onChange={onPhase} options={phaseChoices} aria-label="Phase" />
          ) },
          ...(t.impact ? [{ key: 'r', label: 'Why', children: <Flex align="center" gap={6}>{t.impact.sev ? <Mark sev={t.impact.sev} size={10} /> : null}{t.impact.label}</Flex> }] : []),
          { key: 's', label: 'From', children: t.rule ? <Flex align="center" gap={6}><ControlOutlined style={{ color: C.text3 }} />Suggested by a fixed rule</Flex> : 'Added by you' },
          { key: 'j', label: 'Project', children: (
            <Select size="small" style={{ width: 220 }} value={projectId} onChange={onProject} aria-label="Project"
              options={[...(t.rule ? [{ value: 'rules', label: 'Suggested' }] : []), ...projects.map((p) => ({ value: p.id, label: p.name })), { value: 'none', label: 'Uncategorized' }]} />
          ) },
        ]} />
        <div>
          <Flex justify="space-between" align="center" className="taskgroup"><b>Subtasks</b><Typography.Text type="secondary" className="num" style={{ fontSize: 12 }}>{subs.filter((s) => s.done).length} of {subs.length} done</Typography.Text></Flex>
          <List size="small" dataSource={subs} locale={{ emptyText: 'No subtasks yet.' }} renderItem={(st) => (
            <List.Item className={st.done ? 'taskdone' : ''}
              actions={[<Button key="d" size="small" type="text" icon={<DeleteOutlined />} aria-label={`Remove ${st.text}`} onClick={() => put({ subs: subs.filter((y) => y.id !== st.id) })} />]}>
              <Checkbox checked={st.done} onChange={() => put({ subs: subs.map((y) => (y.id === st.id ? { ...y, done: !y.done } : y)) })}><span className="tasktext">{st.text}</span></Checkbox>
            </List.Item>
          )} />
          <Space.Compact block style={{ marginTop: 8 }}>
            <Input placeholder="Add a subtask" value={draft} onChange={(e) => setDraft(e.target.value)} onPressEnter={addSub} />
            <Button disabled={!draft.trim()} onClick={addSub}>Add</Button>
          </Space.Compact>
        </div>
      </Flex>
    </Drawer>
  );
}

/* "Add task" under a phase: a text button that opens an input. Enter adds and keeps it open for the next one. */
function PhaseAdd({ onAdd, label }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const input = useRef(null);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  const add = () => { const v = text.trim(); if (!v) return; onAdd(v); setText(''); };
  if (!open) return <Button size="small" type="text" icon={<PlusOutlined />} className="phaseadd" onClick={() => setOpen(true)}>Add task</Button>;
  return (
    <Space.Compact size="small" block className="phaseadd-open">
      <Input ref={input} size="small" placeholder={`Add a task to ${label}`} value={text} onChange={(e) => setText(e.target.value)} onPressEnter={add}
        onKeyDown={(e) => { if (e.key === 'Escape') { setText(''); setOpen(false); } }} onBlur={() => { if (!text.trim()) setOpen(false); }} aria-label={`New task in ${label}`} />
      <Button size="small" disabled={!text.trim()} onClick={add}>Add</Button>
    </Space.Compact>
  );
}

function NewProject({ open, onClose, onSave, areas }) {
  const [form] = Form.useForm();
  return (
    <Modal open={open} title="New project" okText="Create" onCancel={onClose} destroyOnHidden
      onOk={() => form.validateFields().then((v) => { onSave({ id: `p-${Date.now()}`, name: v.name.trim(), areas: v.areas || [] }); form.resetFields(); })}>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, message: 'Give the project a name.' }]}><Input placeholder="For example: Copper expansion" /></Form.Item>
        <Form.Item name="areas" label="Areas" help="Suggested tasks in these areas join the project.">
          <Select mode="multiple" placeholder="Pick areas" options={areas.map((a) => ({ value: a.id, label: a.name }))} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export default function Work({ go }) {
  const narrow = !Grid.useBreakpoint().md;
  const { modal, message } = AntApp.useApp();
  const { live, status } = useCompanion();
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
  const [scope, setScope] = useState('all');
  const [group, setGroup] = useState('phase');
  const [showDone, setShowDone] = useState(false);
  const [openKey, setOpenKey] = useState(null);
  const [adding, setAdding] = useState(false);
  const [drag, setDrag] = useState(null); // key of the task being dragged
  const [over, setOver] = useState(null); // 'ph:<id>' or 'pr:<id>' under the pointer while dragging

  const TASKS = useMemo(() => M.areas.flatMap((a) => (a.tasks || []).map((t, i) => ({ key: `${a.id}:${t.phase}:${i}`, area: a, rule: true, ...t, impact: impactOf(a, t) })))
    .sort((x, y) => PHASE_ORDER.indexOf(x.phase) - PHASE_ORDER.indexOf(y.phase) || y.impact.score - x.impact.score), [M]);
  const ALL = useMemo(() => [...userTasks.map((t) => ({ ...t, area: t.area ? M.areaById[t.area] : null })), ...TASKS], [userTasks, TASKS, M]);

  /* A task's project: your choice, else the project that lists its area, else Suggested (rules) or Uncategorized. */
  const projectOf = (t) => {
    const x = extra[t.key]; if (x?.project) return x.project;
    if (t.rule) return projects.find((p) => (p.areas || []).includes(t.area.id))?.id ?? 'rules';
    return t.project || 'none';
  };
  const isProject = projects.some((p) => p.id === scope);
  const myPhases = isProject ? (phaseMap[scope] || []) : [];
  const setMy = (list) => setPhaseMap({ ...phaseMap, [scope]: list });
  /* Phases. Your own phases belong to one project. A rule task stays in its rule phase unless you put it in one of
     its project's own phases; your tasks can go in any phase, or in none ("own"). A phase that no longer applies (it
     was deleted, or the task changed project) falls back. */
  const customOf = (proj) => phaseMap[proj] || [];
  const isCustom = (proj, id) => customOf(proj).some((x) => x.id === id);
  const phaseOf = (t) => {
    const proj = projectOf(t); const p = extra[t.key]?.phase;
    if (p && isCustom(proj, p)) return p;
    if (t.rule) return t.phase;
    return PHASE_ORDER.includes(t.phase) || isCustom(proj, t.phase) ? t.phase : 'own';
  };
  const canPhase = (t, id) => isCustom(projectOf(t), id) || (t.rule ? id === t.phase : PHASE_ORDER.includes(id));
  const phaseChoices = (t) => [
    ...customOf(projectOf(t)).map((p) => ({ value: p.id, label: p.label })),
    ...(t.rule ? [{ value: t.phase, label: `${PHASE_LABEL[t.phase]} (its rule phase)` }] : PHASE_ORDER.map((p) => ({ value: p, label: PHASE_LABEL[p] }))),
  ];
  /* The row menu's phases: this project's own phases, then No phase, then the rule phases, split by dividers. */
  const phaseMenu = (t) => {
    const item = (o) => ({ key: `ph:${o.value}`, label: o.label, disabled: o.value === phaseOf(t) });
    const all = phaseChoices(t); const mine = all.filter((o) => isCustom(projectOf(t), o.value));
    const own = all.filter((o) => o.value === 'own'); const rule = all.filter((o) => !mine.includes(o) && o.value !== 'own');
    return [mine, own, rule].filter((l) => l.length).flatMap((l, i) => [...(i ? [{ type: 'divider' }] : []), ...l.map(item)]);
  };
  const projectChoices = (t) => [...(t.rule ? [{ value: 'rules', label: 'Suggested' }] : []), ...projects.map((p) => ({ value: p.id, label: p.name })), { value: 'none', label: 'Uncategorized' }];
  const canProject = (t, proj) => proj !== 'all' && proj !== projectOf(t) && (proj !== 'rules' || t.rule);
  /* Every move keeps the state before it, so the message can undo it. */
  const moved = (t, where) => {
    const before = { extra, userTasks }; const mk = `move-${Date.now()}`;
    message.success({ key: mk, duration: 6, content: <span>Moved to <b>{where}</b>. <Button size="small" type="link" onClick={() => { setExtra(before.extra); setUserTasks(before.userTasks); message.destroy(mk); }}>Undo</Button></span> });
  };
  const setPhase = (t, id) => {
    if (!canPhase(t, id) || phaseOf(t) === id) return;
    moved(t, phaseName(id));
    const x = { ...(extra[t.key] || {}) }; delete x.phase;
    if (t.rule) { if (isCustom(projectOf(t), id)) x.phase = id; setExtra({ ...extra, [t.key]: x }); return; }
    setExtra({ ...extra, [t.key]: x });
    setUserTasks(userTasks.map((u) => (u.key === t.key ? { ...u, phase: id } : u)));
  };
  const setProject = (t, proj) => {
    if (!canProject(t, proj)) return;
    moved(t, proj === 'none' ? 'Uncategorized' : proj === 'rules' ? 'Suggested' : projects.find((p) => p.id === proj)?.name || proj);
    setExtra({ ...extra, [t.key]: { ...(extra[t.key] || {}), project: proj } });
  };
  const dragT = drag ? ALL.find((t) => t.key === drag) : null;
  /* Drop targets: a phase group or a project in the list on the left. */
  const dropOn = (target, ok, act) => (ok ? {
    onDragOver: (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== target) setOver(target); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver((o) => (o === target ? null : o)); },
    onDrop: (e) => { e.preventDefault(); setOver(null); setDrag(null); act(); },
  } : {});
  const phaseName = (id) => PHASE_LABEL[id] || (Object.values(phaseMap).flat().find((x) => x.id === id) || {}).label || id;
  const movePhase = (i, d) => { const l = [...myPhases]; const j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; setMy(l); };
  const savePhase = () => phaseForm.validateFields().then((v) => {
    const name = v.name.trim();
    if (phaseModal.id) setMy(myPhases.map((x) => (x.id === phaseModal.id ? { ...x, label: name } : x))); else setMy([...myPhases, { id: `ph-${Date.now()}`, label: name }]);
    setPhaseModal(null);
  });

  const toggle = (k) => { const n = { ...done }; if (n[k]) delete n[k]; else n[k] = Date.now(); setDone(n); };
  const scoped = ALL.filter((t) => scope === 'all' || projectOf(t) === scope);
  const rows = scoped.filter((t) => showDone || !done[t.key]);
  const count = (id) => ALL.filter((t) => (id === 'all' || projectOf(t) === id) && !done[t.key]).length;
  const cur = scope === 'all' ? { name: 'All tasks' } : scope === 'none' ? { name: 'Uncategorized' } : scope === 'rules' ? { name: 'Suggested', rules: true } : projects.find((p) => p.id === scope) || { name: 'All tasks' };
  const newProject = scope === 'all' || scope === 'rules' ? 'none' : scope;
  const addTask = (text = newText.trim(), phase = 'own') => {
    if (!text) return;
    setUserTasks([...userTasks, { key: `u-${Date.now()}`, text, phase, project: newProject, area: null }]);
    if (phase === 'own') setNewText('');
  };
  const scopeItems = [{ key: 'all', label: 'All tasks', n: count('all') }, ...projects.map((p) => ({ key: p.id, label: p.name, n: count(p.id), areas: p.areas })), { key: 'none', label: 'Uncategorized', n: count('none') },
    { key: 'rules', label: 'Suggested', n: count('rules'), icon: <ControlOutlined />, system: true }];

  const row = (t) => {
    const x = extra[t.key] || {}; const subs = x.subs || [];
    return (
      <List.Item key={t.key} className={`taskrow${done[t.key] ? ' taskdone' : ''}${drag === t.key ? ' dragging' : ''}`}
        draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', t.key); e.dataTransfer.effectAllowed = 'move'; setDrag(t.key); }} onDragEnd={() => { setDrag(null); setOver(null); }}
        onClick={(e) => { if (!e.target.closest('.ant-checkbox-wrapper, .taskmenu, .ant-dropdown')) setOpenKey(t.key); }}
        actions={[
          <Dropdown key="m" trigger={['click']} menu={{
            items: [
              { key: 'phase', label: 'Move to phase', children: phaseMenu(t) },
              { key: 'project', label: 'Move to project', children: projectChoices(t).map((o) => ({ key: `pr:${o.value}`, label: o.label, disabled: o.value === projectOf(t) })) },
            ],
            onClick: ({ key, domEvent }) => { domEvent.stopPropagation(); if (key.startsWith('ph:')) setPhase(t, key.slice(3)); else if (key.startsWith('pr:')) setProject(t, key.slice(3)); },
          }}>
            <Button size="small" type="text" className="taskmenu" icon={<EllipsisOutlined />} aria-label={`Move ${t.text}`} onClick={(e) => e.stopPropagation()} />
          </Dropdown>,
          ...(narrow ? [] : [<RightOutlined key="r" style={{ color: C.text3, fontSize: 12 }} aria-hidden="true" />]),
        ]}>
        <Flex gap={12} align="flex-start" style={{ width: '100%' }}>
          <Checkbox checked={!!done[t.key]} onChange={() => toggle(t.key)} aria-label={`Done: ${t.text}`} style={{ marginTop: 2 }} />
          <Flex vertical gap={4} style={{ flex: 1, minWidth: 0 }}>
            <span className="tasktext">{t.text}</span>
            <Flex gap={8} wrap align="center" style={{ fontSize: 12, color: C.text3 }}>
              {t.rule && scope !== 'rules' ? <Tooltip title="Suggested by a fixed rule"><Tag className="ruletag" style={{ margin: 0 }} icon={<ControlOutlined />}>Rule</Tag></Tooltip> : null}
              {group !== 'area' && t.area ? <span>{t.area.name}</span> : null}
              {group !== 'phase' ? <Tag style={{ margin: 0 }}>{phaseName(phaseOf(t))}</Tag> : null}
              {t.impact ? <Flex align="center" gap={4}>{t.impact.sev ? <Mark sev={t.impact.sev} size={10} /> : null}{t.impact.label}</Flex> : null}
              {subs.length ? <Tag style={{ margin: 0 }} icon={<UnorderedListOutlined />}>{subs.filter((y) => y.done).length}/{subs.length}</Tag> : null}
            </Flex>
          </Flex>
        </Flex>
      </List.Item>
    );
  };
  const groups = group === 'area'
    ? [...M.areas.map((a) => [a.name, rows.filter((t) => t.area === a)]), ['No area', rows.filter((t) => !t.area)]].filter(([, r]) => r.length)
    : [
      // a project shows all its own phases (empty ones too, to add to); other views show the own phases that have tasks
      ...(isProject ? myPhases : Object.values(phaseMap).flat().filter((ph) => rows.some((t) => phaseOf(t) === ph.id)))
        .map((ph) => [ph.label, rows.filter((t) => phaseOf(t) === ph.id), ph.id]),
      // rule phases with tasks; "No phase" also while a task is dragged, so it can be dropped there
      ...PHASE_ORDER.map((p) => [PHASE_LABEL[p], rows.filter((t) => phaseOf(t) === p), p])
        .filter(([, r, p]) => r.length || (p === 'own' && dragT && !dragT.rule)),
    ];
  const openT = ALL.find((t) => t.key === openKey);
  const doneN = scoped.filter((t) => done[t.key]).length;

  const nav = narrow
    ? <Select value={scope} onChange={setScope} style={{ width: '100%' }} options={scopeItems.map((s) => ({ value: s.key, label: `${s.label} (${s.n})` }))} />
    : (
      <Card size="small" title="Projects" className="projnav" extra={<Button size="small" type="text" icon={<PlusOutlined />} onClick={() => setAdding(true)}>New</Button>}>
        <Menu mode="inline" selectedKeys={[scope]} onClick={(e) => setScope(e.key)} style={{ borderInlineEnd: 0, background: 'transparent' }}
          items={scopeItems.flatMap((s) => [...(s.system ? [{ type: 'divider' }] : []), {
            key: s.key, className: `${s.system ? 'sysitem' : ''}${over === `pr:${s.key}` ? ' dropon' : ''}`, icon: s.icon,
            label: <Flex justify="space-between" align="center" {...dropOn(`pr:${s.key}`, dragT && canProject(dragT, s.key), () => setProject(dragT, s.key))}><span>{s.label}</span><span className="num sub">{s.n}</span></Flex>,
          }])} />
      </Card>
    );

  return (
    <div className="workgrid">
      {nav}
      <Card size="small" title={<Flex align="center" gap={8}><span>{cur.name}</span>{cur.areas?.length ? <span className="sub">{cur.areas.map(M.areaName).join(', ')}</span> : null}</Flex>}
        extra={(
          <Flex gap={12} align="center" wrap>
            <Typography.Text type="secondary" className="num" style={{ fontSize: 12 }}>{doneN} of {scoped.length} done</Typography.Text>
            <Segmented size="small" value={group} onChange={setGroup} options={[{ value: 'phase', label: 'By phase' }, { value: 'area', label: 'By area' }]} />
          </Flex>
        )}>
        <Flex align="center" wrap gap={8} style={{ marginBottom: 8 }}>
          {cur.rules ? null : (
            <Space.Compact size="small" block style={{ flex: '1 1 240px', maxWidth: 420 }}>
              <Input size="small" placeholder={`Add a task to ${cur.name === 'All tasks' ? 'Uncategorized' : cur.name}`} value={newText} onChange={(e) => setNewText(e.target.value)} onPressEnter={() => addTask()} />
              <Button size="small" icon={<PlusOutlined />} disabled={!newText.trim()} onClick={() => addTask()}>Add</Button>
            </Space.Compact>
          )}
          <Button size="small" icon={showDone ? <EyeInvisibleOutlined /> : <EyeOutlined />} onClick={() => setShowDone(!showDone)} aria-pressed={showDone}>
            {showDone ? 'Hide done' : 'Show done'} <span className="num" style={{ color: C.text3 }}>{doneN}</span>
          </Button>
          {isProject && group === 'phase' ? <Button size="small" icon={<PlusOutlined />} onClick={() => { phaseForm.resetFields(); setPhaseModal({}); }}>Add phase</Button> : null}
          {narrow ? <Button size="small" icon={<PlusOutlined />} onClick={() => setAdding(true)}>New project</Button> : null}
        </Flex>
        {groups.length ? groups.map(([title, r, pid]) => {
          const ci = myPhases.findIndex((x) => x.id === pid);
          const target = `ph:${pid}`;
          const canDrop = group === 'phase' && pid && dragT && canPhase(dragT, pid) && phaseOf(dragT) !== pid;
          return (
            <div key={pid || title} className={`phasegroup${over === target ? ' dropon' : ''}${canDrop ? ' dropok' : ''}`} {...dropOn(target, canDrop, () => setPhase(dragT, pid))}>
              <Flex justify="space-between" align="center" className="taskgroup"><b>{title}</b>
                <Flex align="center" gap={8}>
                  <Typography.Text type="secondary" className="num" style={{ fontSize: 12 }}>{r.filter((t) => !done[t.key]).length} open</Typography.Text>
                  {ci >= 0 ? (
                    <Dropdown trigger={['click']} menu={{
                      items: [
                        { key: 'rename', icon: <EditOutlined />, label: 'Rename' },
                        { key: 'up', icon: <ArrowUpOutlined />, label: 'Move up', disabled: ci === 0 },
                        { key: 'down', icon: <ArrowDownOutlined />, label: 'Move down', disabled: ci === myPhases.length - 1 },
                        { type: 'divider' },
                        { key: 'delete', icon: <DeleteOutlined />, label: 'Delete phase', danger: true },
                      ],
                      onClick: ({ key }) => {
                        if (key === 'rename') { phaseForm.setFieldsValue({ name: title }); setPhaseModal({ id: pid }); }
                        else if (key === 'up') movePhase(ci, -1); else if (key === 'down') movePhase(ci, 1);
                        else {
                          modal.confirm({
                            title: `Delete the phase "${title}"?`, content: 'Its tasks stay in the project and go back to their own phase.',
                            okText: 'Delete phase', okButtonProps: { danger: true }, cancelText: 'Keep it',
                            onOk: () => setMy(myPhases.filter((x) => x.id !== pid)),
                          });
                        }
                      },
                    }}>
                      <Button size="small" type="text" icon={<EllipsisOutlined />} aria-label={`Phase actions for ${title}`} />
                    </Dropdown>
                  ) : null}
                </Flex>
              </Flex>
              <List size="small" dataSource={r} renderItem={row} locale={{ emptyText: pid === 'own' ? 'Drop a task here to take it out of its phase.' : 'No tasks in this phase yet. Add one, or drag a task here.' }} />
              {group === 'phase' && pid && !cur.rules ? <PhaseAdd label={title} onAdd={(text) => addTask(text, pid)} /> : null}
            </div>
          );
        }) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={scope === 'none' ? 'Every task belongs to a project.' : 'Nothing open here.'} />}
        <div className="sub foot">{cur.rules ? 'These come from fixed rules on the live factory. Move one into a project from its side panel.' : 'Tasks with the Rule tag come from fixed rules. Drag a task to another phase or onto a project on the left, or use its … menu. Click a task for its subtasks.'}</div>
      </Card>
      {openT ? <TaskDrawer key={openT.key} t={openT} extra={extra} setExtra={setExtra} projects={projects} phaseId={phaseOf(openT)} phaseChoices={phaseChoices(openT)} onPhase={(id) => setPhase(openT, id)}
        projectId={projectOf(openT)} onProject={(p) => setProject(openT, p)}
        onClose={() => setOpenKey(null)} done={done} toggle={toggle} go={go} /> : null}
      <Modal open={!!phaseModal} title={phaseModal?.id ? 'Rename phase' : 'Add phase'} okText={phaseModal?.id ? 'Save' : 'Add'} onCancel={() => setPhaseModal(null)} onOk={savePhase} destroyOnHidden>
        <Form form={phaseForm} layout="vertical" requiredMark={false}>
          <Form.Item name="name" label="Name" help="Phases belong to this project. Rule phases stay fixed." rules={[{ required: true, whitespace: true, message: 'Give the phase a name.' }]}>
            <Input placeholder="For example: Foundations" onPressEnter={savePhase} autoFocus />
          </Form.Item>
        </Form>
      </Modal>
      <NewProject open={adding} onClose={() => setAdding(false)} areas={M.areas} onSave={(p) => { setProjects([...projects, p]); setScope(p.id); setAdding(false); }} />
    </div>
  );
}
