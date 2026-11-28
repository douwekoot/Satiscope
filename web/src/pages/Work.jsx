// Work: one ordered to-do list. Rule-based suggestions from the live factory (src/areas.js tasks) next to your own
// tasks, grouped into projects and phases. Check-offs, projects, phases and your tasks live in localStorage.
import { useMemo, useState } from 'react';
import {
  Button, Card, Checkbox, Drawer, Descriptions, Dropdown, Empty, Flex, Form, Grid, Input, List, Menu, Modal, Segmented, Select, Space, Tag, Tooltip, Typography,
} from 'antd';
import {
  AimOutlined, ArrowDownOutlined, ArrowUpOutlined, ControlOutlined, DeleteOutlined, EditOutlined, EllipsisOutlined, EyeInvisibleOutlined, EyeOutlined, PlusOutlined, RightOutlined, UnorderedListOutlined,
} from '@ant-design/icons';
import { C } from '../theme.js';
import { useCompanion } from '../companion.jsx';
import { buildModel } from '../model.jsx';
import { Mark, fmt } from '../common.jsx';
import { useStore } from '../store.js';

const PHASE_LABEL = { own: 'Your tasks', power: 'Power circuits', floors: 'Clear floors and storage', stock: 'Outposts', local: 'Local parts', ore: 'Miners', fix: 'Fix factories' };
const PHASE_ORDER = ['own', 'fix', 'power', 'floors', 'stock', 'local', 'ore'];

/* Impact, rule-based: machines without power first, then machines starved, then MW at stake, then machines to remove. */
const impactOf = (a, t) => {
  if (/without power/.test(t.text)) return { score: 1000 + (a.counts?.unpowered || 0), label: `${a.counts?.unpowered || ''} without power`.trim(), sev: 'red' };
  if (t.phase === 'fix') return { score: 500 + (a.starved || 0) * 10 + (100 - (a.pct || 0)), label: `${a.starved} starved, ${a.pct}% productive`, sev: 'orange' };
  if (t.phase === 'power') return { score: 100 + (a.peakMw || 0) / 10, label: `${fmt(a.peakMw)} MW peak`, sev: null };
  return { score: 10 + a.machines, label: `${a.machines} machine${a.machines === 1 ? '' : 's'}`, sev: null };
};

function TaskDrawer({ t, extra, setExtra, projects, phases, projectId, onClose, done, toggle, go }) {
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
            <Select size="small" style={{ width: 220 }} value={phases.some((p) => p.id === x.phase) ? x.phase : ''} onChange={(v) => put({ phase: v || undefined })}
              options={[{ value: '', label: PHASE_LABEL[t.phase] }, ...phases.map((p) => ({ value: p.id, label: p.label }))]} />
          ) },
          ...(t.impact ? [{ key: 'r', label: 'Why', children: <Flex align="center" gap={6}>{t.impact.sev ? <Mark sev={t.impact.sev} size={10} /> : null}{t.impact.label}</Flex> }] : []),
          { key: 's', label: 'From', children: t.rule ? <Flex align="center" gap={6}><ControlOutlined style={{ color: C.text3 }} />Suggested by a fixed rule</Flex> : 'Added by you' },
          { key: 'j', label: 'Project', children: (
            <Select size="small" style={{ width: 220 }} value={projectId} onChange={(v) => put({ project: v })}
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
  const phaseOf = (t) => { const p = extra[t.key]?.phase; return p && (phaseMap[projectOf(t)] || []).some((x) => x.id === p) ? p : t.phase; };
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
  const addTask = () => {
    const text = newText.trim(); if (!text) return;
    setUserTasks([...userTasks, { key: `u-${Date.now()}`, text, phase: 'own', project: scope === 'all' || scope === 'rules' ? 'none' : scope, area: null }]); setNewText('');
  };
  const scopeItems = [{ key: 'all', label: 'All tasks', n: count('all') }, ...projects.map((p) => ({ key: p.id, label: p.name, n: count(p.id), areas: p.areas })), { key: 'none', label: 'Uncategorized', n: count('none') },
    { key: 'rules', label: 'Suggested', n: count('rules'), icon: <ControlOutlined />, system: true }];

  const row = (t) => {
    const x = extra[t.key] || {}; const subs = x.subs || [];
    return (
      <List.Item key={t.key} className={`taskrow${done[t.key] ? ' taskdone' : ''}`} onClick={(e) => { if (!e.target.closest('.ant-checkbox-wrapper')) setOpenKey(t.key); }}
        actions={narrow ? [] : [<RightOutlined key="r" style={{ color: C.text3, fontSize: 12 }} aria-hidden="true" />]}>
        <Flex gap={12} align="flex-start" style={{ width: '100%' }}>
          <Checkbox checked={!!done[t.key]} onChange={() => toggle(t.key)} aria-label={`Done: ${t.text}`} style={{ marginTop: 2 }} />
          <Flex vertical gap={4} style={{ flex: 1, minWidth: 0 }}>
            <span className="tasktext">{t.text}</span>
            <Flex gap={8} wrap align="center" style={{ fontSize: 12, color: C.text3 }}>
              {t.rule ? <Tooltip title="Suggested by a fixed rule"><Tag className="ruletag" style={{ margin: 0 }} icon={<ControlOutlined />}>Rule</Tag></Tooltip> : null}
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
    : [...myPhases.map((ph) => [ph.label, rows.filter((t) => phaseOf(t) === ph.id), ph.id]), ...PHASE_ORDER.map((p) => [PHASE_LABEL[p], rows.filter((t) => phaseOf(t) === p), p]).filter(([, r]) => r.length)];
  const openT = ALL.find((t) => t.key === openKey);
  const doneN = scoped.filter((t) => done[t.key]).length;

  const nav = narrow
    ? <Select value={scope} onChange={setScope} style={{ width: '100%' }} options={scopeItems.map((s) => ({ value: s.key, label: `${s.label} (${s.n})` }))} />
    : (
      <Card size="small" title="Projects" className="projnav" extra={<Button size="small" type="text" icon={<PlusOutlined />} onClick={() => setAdding(true)}>New</Button>}>
        <Menu mode="inline" selectedKeys={[scope]} onClick={(e) => setScope(e.key)} style={{ borderInlineEnd: 0, background: 'transparent' }}
          items={scopeItems.flatMap((s) => [...(s.system ? [{ type: 'divider' }] : []), { key: s.key, className: s.system ? 'sysitem' : '', icon: s.icon, label: <Flex justify="space-between" align="center"><span>{s.label}</span><span className="num sub">{s.n}</span></Flex> }])} />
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
              <Input size="small" placeholder={`Add a task to ${cur.name === 'All tasks' ? 'Uncategorized' : cur.name}`} value={newText} onChange={(e) => setNewText(e.target.value)} onPressEnter={addTask} />
              <Button size="small" icon={<PlusOutlined />} disabled={!newText.trim()} onClick={addTask}>Add</Button>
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
          return (
            <div key={pid || title}>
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
                        else if (key === 'up') movePhase(ci, -1); else if (key === 'down') movePhase(ci, 1); else setMy(myPhases.filter((x) => x.id !== pid));
                      },
                    }}>
                      <Button size="small" type="text" icon={<EllipsisOutlined />} aria-label={`Phase actions for ${title}`} />
                    </Dropdown>
                  ) : null}
                </Flex>
              </Flex>
              <List size="small" dataSource={r} renderItem={row} locale={{ emptyText: 'No tasks in this phase yet. Open a task and pick this phase.' }} />
            </div>
          );
        }) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={scope === 'none' ? 'Every task belongs to a project.' : 'Nothing open here.'} />}
        <div className="sub foot">{cur.rules ? 'These come from fixed rules on the live factory. Move one into a project from its side panel.' : 'Tasks with the Rule tag come from fixed rules. Click any task for its subtasks.'}</div>
      </Card>
      {openT ? <TaskDrawer key={openT.key} t={openT} extra={extra} setExtra={setExtra} projects={projects} phases={phaseMap[projectOf(openT)] || []} projectId={projectOf(openT)}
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
