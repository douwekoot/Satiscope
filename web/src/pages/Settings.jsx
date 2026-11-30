// Settings: saved history, forecast thresholds (src/history.js) and save backups (src/backups.js). Options go through POST /api/settings;
// the backups list comes from GET /api/backups and "Back up now" posts /api/backups/now.
// Alert options (src/alerts.js) go through the same endpoint. Every change saves at once.
import { useCallback, useEffect, useState } from 'react';
import { App as AntApp, Button, Card, Empty, Flex, Input, InputNumber, Popconfirm, Select, Switch, Table, Typography } from 'antd';
import { BellOutlined, SaveOutlined, SyncOutlined } from '@ant-design/icons';
import { useCompanion } from '../companion.jsx';
import { useStore } from '../store.js';
import { SNOOZE_DEFAULT, SNOOZE_OPTIONS } from '../doctorstate.jsx';
import { withContext } from '../contextmenu.jsx';

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || `${r.status}`); return d; });

/* Errors say what failed and what to try: the companion is local, so "not running" is the usual cause. */
const NO_ANSWER = 'The companion did not answer. Check that it is still running, then try again.';
const mb = (n) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
const when = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/* Autosave: every change posts at once. `key` is the settings section; the answer replaces it. */
function useSection(key) {
  const { message } = AntApp.useApp();
  const [data, setData] = useState(null); // { [key], defaults, saved }
  useEffect(() => {
    fetch('/api/settings').then((r) => r.json()).then(setData)
      .catch(() => message.error(`Could not read the settings. ${NO_ANSWER}`));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (patch) => {
    try {
      const body = await post('/api/settings', { [key]: patch });
      setData(body);
      message.success({ key: `set-${key}`, content: body.saved ? 'Saved' : 'Applied until the companion stops' });
      return true;
    } catch (e) {
      message.error({ key: `set-${key}`, content: e.message ? `Not saved: ${e.message}.` : `Not saved. ${NO_ANSWER}` });
      return false;
    }
  };
  return { data, save };
}

/* A whole-number field that saves on blur or Enter. An empty or out-of-range entry shows an error and is not saved. */
function NumField({ id, label, value, min, max, suffix, disabled, error, onCommit }) {
  const [v, setV] = useState(value);
  const [touched, setTouched] = useState(false);
  useEffect(() => { setV(value); setTouched(false); }, [value]);
  const own = v === null || v === undefined || v === '' ? 'Enter a number.'
    : !Number.isInteger(v) || v < min || v > max ? `Enter a whole number from ${min} to ${max}.` : null;
  const shown = error || (touched ? own : null);
  const commit = () => {
    setTouched(true);
    if (!own && v !== value) onCommit(v);
  };
  return (
    <Flex align="flex-start" justify="space-between" gap={16}>
      <label htmlFor={id} style={{ paddingTop: 4 }}>{label}</label>
      <Flex vertical align="flex-end" gap={4}>
        <InputNumber id={id} precision={0} suffix={suffix} value={v} disabled={disabled} status={shown ? 'error' : undefined}
          onChange={(x) => { setV(x); setTouched(false); }} onBlur={commit} onPressEnter={commit} />
        {shown ? <Typography.Text type="danger" role="alert">{shown}</Typography.Text> : null}
      </Flex>
    </Flex>
  );
}

function HistoryCard() {
  const { data, save } = useSection('history');
  if (!data) return <Card size="small" loading />;
  if (!data.history) return <Card size="small" title="History"><Typography.Text type="secondary">Saved history is not available in this companion.</Typography.Text></Card>;

  const d = data.defaults.history;
  const h = data.history;

  return (
    <Card size="small" title="History">
      <Flex vertical gap={16}>
        <Flex align="center" justify="space-between" gap={16}>
          <label htmlFor="hist-on">Save history</label>
          <Popconfirm title="Turn history off?" description="This deletes every stored sample. It cannot be undone." okText="Turn off and delete" okButtonProps={{ danger: true }} cancelText="Keep history"
            disabled={!h.enabled} onConfirm={() => save({ enabled: false, retentionDays: h.retentionDays })}>
            <Switch id="hist-on" checked={h.enabled} onChange={h.enabled ? undefined : (enabled) => save({ enabled, retentionDays: h.retentionDays })} />
          </Popconfirm>
        </Flex>
        <NumField id="hist-days" label="Keep for (days)" min={1} max={3650} value={h.retentionDays} disabled={!h.enabled}
          onCommit={(retentionDays) => save({ enabled: h.enabled, retentionDays })} />
        <Flex gap={8}>
          <Button onClick={() => save({ enabled: d.enabled, retentionDays: d.retentionDays })}>Reset to recommended</Button>
        </Flex>
      </Flex>
    </Card>
  );
}

function ForecastCard() {
  const { data, save } = useSection('forecast');
  const [errs, setErrs] = useState({});
  if (!data) return <Card size="small" loading />;
  if (!data.forecast) return <Card size="small" title="Power forecast"><Typography.Text type="secondary">The forecast is not available in this companion.</Typography.Text></Card>;

  const d = data.defaults.forecast;
  const f = data.forecast;
  const commit = (key) => async (v) => {
    const next = { ...f, [key]: v };
    if (next.warnMinutes > next.watchMinutes) {
      setErrs(key === 'watchMinutes' ? { watchMinutes: 'Watch must not be shorter than warn.' } : { warnMinutes: 'Warn must not be longer than watch.' });
      return;
    }
    setErrs({});
    await save(next);
  };
  const num = (id, label, key, min, max) => (
    <NumField id={id} label={label} suffix="min" min={min} max={max} value={f[key]} error={errs[key]} onCommit={commit(key)} />
  );

  return (
    <Card size="small" title="Power forecast">
      <Flex vertical gap={16}>
        {num('fc-window', 'Trend window', 'windowMin', 10, 1440)}
        {num('fc-watch', 'Watch when the limit is within', 'watchMinutes', 1, 10080)}
        {num('fc-warn', 'Warn when the limit is within', 'warnMinutes', 1, 10080)}
        <Flex gap={8}>
          <Button aria-label="Reset forecast to recommended" onClick={async () => { setErrs({}); await save(d); }}>Reset to recommended</Button>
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
    .catch(() => setErr(NO_ANSWER)), []);
  useEffect(() => { load(); }, [load]);

  const change = async (patch) => {
    setInfo((old) => ({ ...old, ...patch }));
    try {
      const d = await post('/api/settings', { backups: patch });
      setInfo((old) => ({ ...old, ...d.backups, dir: old?.dir }));
      if (d.error) message.warning(d.error);
    } catch (e) {
      message.error(`Not saved: ${e.message}.`);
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
      onContextMenu={withContext([{ key: 'now', icon: <SaveOutlined />, label: 'Back up now', disabled: busy || !info || !!info.problem }], () => now())}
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
      {err ? <Typography.Text type="secondary">Could not load the backups. {err}</Typography.Text> : null}
      {info?.problem ? <Typography.Paragraph type="secondary">{info.problem}.</Typography.Paragraph> : null}
      <Table size="small" rowKey={(b) => `${b.save}/${b.file}`} loading={!info && !err} dataSource={info?.items || []}
        pagination={{ pageSize: 10, hideOnSinglePage: true }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No backups yet" /> }}
        columns={[
          { title: 'Save', dataIndex: 'save' },
          { title: 'Saved', dataIndex: 'time', render: (t) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{when(t)}</span>, sorter: (a, b) => a.time - b.time, defaultSortOrder: 'descend' },
          { title: 'Size', dataIndex: 'size', align: 'right', render: (n) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{mb(n)}</span> },
        ]} />
      {info?.dir ? <div className="sub foot">Folder: <Typography.Text copyable={{ text: info.dir }} className="num">{info.dir}</Typography.Text></div> : null}
    </Card>
  );
}

const ALERT_KINDS = [
  ['fuse', 'Fuse tripped'],
  ['batteryLow', 'Batteries running low'],
  ['batteryEmpty', 'Batteries empty'],
  ['derailed', 'Train derailed'],
  ['storageFull', 'Storage just filled up'],
];
const QUIET_DEFAULT = ['23:00', '07:00'];

function AlertsCard() {
  const { data, save } = useSection('alerts');
  const a = data?.alerts;
  const [quiet, setQuiet] = useState(QUIET_DEFAULT);
  const [quietErr, setQuietErr] = useState(null);
  useEffect(() => {
    if (a?.quietHours) setQuiet(a.quietHours.split('-').map((t) => t.padStart(5, '0')));
    setQuietErr(null);
  }, [a?.quietHours]);
  if (!data) return <Card size="small" loading />;
  if (!a) return <Card size="small" title="Alerts"><Typography.Text type="secondary">This companion has no alerts.</Typography.Text></Card>;

  const off = !a.enabled;
  const row = (id, label, key) => (
    <Flex align="center" justify="space-between" gap={16} key={key}>
      <label htmlFor={id}>{label}</label>
      <Switch id={id} checked={!!a[key]} disabled={key !== 'enabled' && off} onChange={(v) => save({ [key]: v })} />
    </Flex>
  );
  const commitQuiet = () => {
    if (!quiet[0] || !quiet[1]) { setQuietErr('Enter both times.'); return; }
    setQuietErr(null);
    const value = `${quiet[0]}-${quiet[1]}`;
    if (value !== a.quietHours) save({ quietHours: value });
  };
  const time = (i, label) => (
    <Input type="time" aria-label={label} value={quiet[i]} style={{ width: 110 }} disabled={off || !a.quietHours}
      status={quietErr ? 'error' : undefined}
      onChange={(e) => setQuiet(quiet.map((t, j) => (j === i ? e.target.value : t)))} onBlur={commitQuiet} onPressEnter={commitQuiet} />
  );

  return (
    <Card size="small" title={<Flex align="center" gap={8}><BellOutlined aria-hidden="true" />Alerts</Flex>}>
      <Flex vertical gap={16}>
        {row('al-enabled', 'Show alerts', 'enabled')}
        {ALERT_KINDS.map(([k, l]) => row(`al-${k}`, l, k))}
        <NumField id="al-battery" label="Batteries low when empty within" suffix="min" min={1} max={120} value={a.batteryMinutes} disabled={off}
          onCommit={(batteryMinutes) => save({ batteryMinutes })} />
        <NumField id="al-remind" label="Remind every (0 = once)" suffix="min" min={0} max={1440} value={a.remindMin} disabled={off}
          onCommit={(remindMin) => save({ remindMin })} />
        <Flex align="flex-start" justify="space-between" gap={16}>
          <Flex align="center" gap={8} style={{ paddingTop: 4 }}>
            <Switch id="al-quiet" checked={!!a.quietHours} disabled={off}
              onChange={(v) => save({ quietHours: v ? `${quiet[0] || QUIET_DEFAULT[0]}-${quiet[1] || QUIET_DEFAULT[1]}` : null })} />
            <label htmlFor="al-quiet">Quiet hours</label>
          </Flex>
          <Flex vertical align="flex-end" gap={4}>
            <Flex align="center" gap={8}>{time(0, 'Quiet from')}<span>to</span>{time(1, 'Quiet until')}</Flex>
            {quietErr ? <Typography.Text type="danger" role="alert">{quietErr}</Typography.Text> : null}
          </Flex>
        </Flex>
        <Flex gap={8}>
          <Button aria-label="Reset alerts to recommended" onClick={() => save({ ...data.defaults.alerts })}>Reset to recommended</Button>
        </Flex>
      </Flex>
    </Card>
  );
}

/* Updates: look for a newer version on GitHub Releases (src/updater.js). Installing works only in the installed app. */
function UpdatesCard() {
  const { message } = AntApp.useApp();
  const { update } = useCompanion();
  const { data, save } = useSection('updates');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(null); // 'check' | 'install' | 'token'
  if (!update || !data?.updates) return null; // not offered (demo) or still loading
  const o = data.updates;

  const run = async (kind, fn, ok) => {
    setBusy(kind);
    try { await fn(); if (ok) message.success(ok); } catch (e) { message.error(e.message ? `${e.message}.` : NO_ANSWER); } finally { setBusy(null); }
  };
  const saveToken = () => run('token', async () => { await post('/api/update/token', { token }); setToken(''); await post('/api/update/check', {}); }, 'Token saved');
  const working = ['downloading', 'installing'].includes(update.busy);
  const status = update.busy === 'checking' ? 'Checking for updates.'
    : update.busy === 'downloading' ? 'Downloading the update.'
      : update.busy === 'installing' ? 'Installing. Satiscope restarts when it is done.'
        : update.error ? update.error
          : update.available ? `Version ${update.latest.version} is available.`
            : update.checkedAt ? `Up to date. Checked ${when(update.checkedAt)}.` : 'Not checked yet.';

  return (
    <Card size="small" title="Updates">
      <Flex vertical gap={16}>
        <Flex align="center" justify="space-between" gap={16}>
          <label htmlFor="upd-on">Look for updates</label>
          <Switch id="upd-on" checked={o.enabled} onChange={(enabled) => save({ enabled })} />
        </Flex>
        <Flex align="center" justify="space-between" gap={16}>
          <label htmlFor="upd-auto">Install updates without asking</label>
          <Switch id="upd-auto" checked={o.auto} disabled={!o.enabled || !update.canInstall} onChange={(auto) => save({ auto })} />
        </Flex>
        <div>
          <div>Version <span className="num">{update.current}</span></div>
          <Typography.Text type={update.error ? 'danger' : 'secondary'} role={update.error ? 'alert' : undefined}>{status}</Typography.Text>
        </div>
        <Flex gap={8} wrap>
          <Button icon={<SyncOutlined />} loading={busy === 'check' || update.busy === 'checking'} onClick={() => run('check', () => post('/api/update/check', {}))}>Check now</Button>
          {update.available ? (update.canInstall
            ? <Button loading={busy === 'install' || working} onClick={() => run('install', () => post('/api/update/install', {}))}>Install {update.latest.version}</Button>
            : <Button href={update.latest.url} target="_blank">Open release page</Button>) : null}
        </Flex>
        <Flex vertical gap={8}>
          <label htmlFor="upd-token">GitHub token (read-only)</label>
          <Flex gap={8}>
            <Input.Password id="upd-token" value={token} autoComplete="off" placeholder={update.tokenSet ? 'A token is stored' : 'For a private repo'}
              onChange={(e) => setToken(e.target.value)} onPressEnter={() => token && saveToken()} />
            <Button disabled={!token} loading={busy === 'token'} onClick={saveToken}>Save token</Button>
            <Button disabled={!update.tokenSet || busy === 'token'} onClick={() => run('token', () => post('/api/update/token', { token: null }), 'Token removed')}>Remove</Button>
          </Flex>
        </Flex>
      </Flex>
    </Card>
  );
}

export default function Settings() {
  return (
    <div className="stack settings">
      <div className="setgrid">
        <HistoryCard />
        <ForecastCard />
        <DoctorCard />
        <AlertsCard />
        <UpdatesCard />
      </div>
      <BackupsCard />
    </div>
  );
}
