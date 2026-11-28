// Settings: saved history, forecast thresholds (src/history.js) and save backups (src/backups.js). Options go through POST /api/settings;
// the backups list comes from GET /api/backups and "Back up now" posts /api/backups/now.
// Alert options live in the old map's Settings sheet until they are ported.
import { useCallback, useEffect, useState } from 'react';
import { App as AntApp, Button, Card, Empty, Flex, InputNumber, Switch, Table, Typography } from 'antd';
import { SaveOutlined } from '@ant-design/icons';

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || `${r.status}`); return d; });

const mb = (n) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
const when = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

function HistoryCard() {
  const { message } = AntApp.useApp();
  const [saved, setSaved] = useState(null); // { history, defaults: { history }, saved }
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => fetch('/api/settings').then((r) => r.json()).then((s) => { setSaved(s); setDraft(s.history); }).catch(() => message.error('Could not read the settings.'));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!saved) return <Card size="small" loading />;
  if (!saved.history) return <Card size="small" title="History"><Typography.Text type="secondary">Saved history is not available in this companion.</Typography.Text></Card>;

  const d = saved.defaults.history;
  const changed = JSON.stringify(draft) !== JSON.stringify(saved.history);
  const days = draft.enabled ? draft.retentionDays : 0;

  const save = async (history) => {
    setBusy(true);
    try {
      const res = await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ history }) });
      const body = await res.json();
      if (!res.ok) { message.error(body.error || 'Not saved.'); return; }
      setSaved(body); setDraft(body.history);
      message.success(body.saved ? 'Saved.' : 'Applied until the companion stops.');
    } catch { message.error('Not saved.'); } finally { setBusy(false); }
  };

  return (
      <Card size="small" title="History" extra={<span className="sub">Power, machines, storage and trains, sampled over time</span>}>
        <Flex vertical gap={16} style={{ maxWidth: 480 }}>
          <Flex align="center" justify="space-between" gap={16}>
            <label htmlFor="hist-on">Save history</label>
            <Switch id="hist-on" checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} />
          </Flex>
          <Flex align="center" justify="space-between" gap={16}>
            <label htmlFor="hist-days">Keep for (days)</label>
            <InputNumber id="hist-days" min={1} max={3650} precision={0} disabled={!draft.enabled}
              value={draft.retentionDays || d.retentionDays}
              onChange={(v) => v && setDraft({ ...draft, retentionDays: v })} />
          </Flex>
          <Typography.Text type="secondary">
            {days ? `Older samples are deleted after ${days} days. Recommended: ${d.retentionDays} days.` : 'Nothing is recorded. Turning history off deletes what is stored.'}
          </Typography.Text>
          <Flex gap={8}>
            <Button type="primary" disabled={!changed} loading={busy} onClick={() => save({ enabled: draft.enabled, retentionDays: draft.retentionDays || d.retentionDays })}>Save</Button>
            <Button disabled={busy} onClick={() => save({ enabled: d.enabled, retentionDays: d.retentionDays })}>Reset to recommended</Button>
          </Flex>
        </Flex>
      </Card>
  );
}

function ForecastCard() {
  const { message } = AntApp.useApp();
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/settings').then((r) => r.json()).then((s) => { setSaved(s); setDraft(s.forecast); })
      .catch(() => message.error('Could not read the settings.'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!saved) return <Card size="small" loading />;
  if (!saved.forecast) return <Card size="small" title="Power forecast"><Typography.Text type="secondary">The forecast is not available in this companion.</Typography.Text></Card>;

  const d = saved.defaults.forecast;
  const changed = JSON.stringify(draft) !== JSON.stringify(saved.forecast);
  const bad = draft.warnMinutes > draft.watchMinutes;

  const save = async (forecast) => {
    setBusy(true);
    try {
      const body = await post('/api/settings', { forecast });
      setSaved(body); setDraft(body.forecast);
      message.success(body.saved ? 'Saved.' : 'Applied until the companion stops.');
    } catch (e) { message.error(e.message || 'Not saved.'); } finally { setBusy(false); }
  };
  const num = (id, label, key, min, max) => (
    <Flex align="center" justify="space-between" gap={16}>
      <label htmlFor={id}>{label}</label>
      <InputNumber id={id} min={min} max={max} precision={0} suffix="min" value={draft[key]}
        onChange={(v) => v && setDraft({ ...draft, [key]: v })} />
    </Flex>
  );

  return (
    <Card size="small" title="Power forecast" extra={<span className="sub">When use is heading for the capacity limit</span>}>
      <Flex vertical gap={16} style={{ maxWidth: 480 }}>
        {num('fc-window', 'Trend window', 'windowMin', 10, 1440)}
        {num('fc-watch', 'Watch when the limit is within', 'watchMinutes', 1, 10080)}
        {num('fc-warn', 'Warn when the limit is within', 'warnMinutes', 1, 10080)}
        <Typography.Text type={bad ? 'danger' : 'secondary'}>
          {bad ? 'Warn must not be longer than watch.' : `Recommended: ${d.windowMin} min window, watch at ${d.watchMinutes} min, warn at ${d.warnMinutes} min.`}
        </Typography.Text>
        <Flex gap={8}>
          <Button type="primary" aria-label="Save forecast settings" disabled={!changed || bad} loading={busy} onClick={() => save(draft)}>Save</Button>
          <Button aria-label="Reset forecast to recommended" disabled={busy} onClick={() => save(d)}>Reset to recommended</Button>
        </Flex>
      </Flex>
    </Card>
  );
}

function BackupsCard() {
  const { message } = AntApp.useApp();
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => fetch('/api/backups').then((r) => r.json()).then((d) => { setInfo(d); setErr(null); })
    .catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const change = async (patch) => {
    setInfo((old) => ({ ...old, ...patch }));
    try {
      const d = await post('/api/settings', { backups: patch });
      setInfo((old) => ({ ...old, ...d.backups, dir: old?.dir }));
      if (d.error) message.warning(d.error);
    } catch (e) {
      message.error(`Not saved: ${e.message}`);
      load();
    }
  };

  const now = async () => {
    setBusy(true);
    try {
      const d = await post('/api/backups/now', {});
      setInfo(d);
      message.success(d.made.length ? `Backed up ${d.made.length === 1 ? '1 save' : `${d.made.length} saves`}` : 'No changes since the last backup');
    } catch (e) {
      message.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const off = !info || info.enabled === false;
  return (
    <Card size="small" title="Backups"
      extra={<Button icon={<SaveOutlined />} loading={busy} disabled={!info || !!info.problem} onClick={now}>Back up now</Button>}>
      <Flex wrap gap={24} align="center" style={{ marginBottom: 12 }}>
        <Flex align="center" gap={8}>
          <Switch checked={!off} disabled={!info} onChange={(v) => change({ enabled: v })} aria-label="Back up saves" />
          <span>Back up saves</span>
        </Flex>
        <Flex align="center" gap={8}>
          <span>Check every</span>
          <InputNumber min={5} max={1440} step={5} value={info?.intervalMin} disabled={off} suffix="min" style={{ width: 110 }}
            aria-label="Minutes between checks" onChange={(v) => Number.isInteger(v) && change({ intervalMin: v })} />
        </Flex>
        <Flex align="center" gap={8}>
          <span>Keep</span>
          <InputNumber min={1} max={500} value={info?.keep} disabled={off} style={{ width: 90 }}
            aria-label="Copies kept per save" onChange={(v) => Number.isInteger(v) && change({ keep: v })} />
          <span>copies per save</span>
        </Flex>
      </Flex>
      {err ? <Typography.Text type="secondary">Could not load the backups: {err}</Typography.Text> : null}
      {info?.problem ? <Typography.Paragraph type="secondary">{info.problem}.</Typography.Paragraph> : null}
      <Table size="small" rowKey={(b) => `${b.save}/${b.file}`} loading={!info && !err} dataSource={info?.items || []}
        pagination={{ pageSize: 10, hideOnSinglePage: true }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No backups yet" /> }}
        columns={[
          { title: 'Save', dataIndex: 'save' },
          { title: 'Saved', dataIndex: 'time', render: (t) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{when(t)}</span>, sorter: (a, b) => a.time - b.time, defaultSortOrder: 'descend' },
          { title: 'Size', dataIndex: 'size', align: 'right', render: (n) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{mb(n)}</span> },
        ]} />
      <div className="sub foot">
        {info?.dir ? <>Folder: <Typography.Text copyable={{ text: info.dir }} className="num">{info.dir}</Typography.Text>. </> : null}
        Only changed saves are copied. Restore: copy a backup back into your save folder while the game is closed.
      </div>
    </Card>
  );
}

export default function Settings() {
  return (
    <div className="stack">
      <HistoryCard />
      <ForecastCard />
      <BackupsCard />
    </div>
  );
}
