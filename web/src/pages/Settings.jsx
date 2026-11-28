import { useEffect, useState } from 'react';
import { App as AntApp, Button, Card, Flex, InputNumber, Switch, Typography } from 'antd';

// Settings the companion saves for you. For now: how long saved history is kept (src/history.js).
// Alert options live in the old map's Settings sheet until they are ported.
export default function Settings() {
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
    <div className="stack">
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
    </div>
  );
}
