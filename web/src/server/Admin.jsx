// Server Admin tab: the server's name and the game's Advanced Game Settings.
import {useCallback, useEffect, useState} from 'react';
import {App as AntApp, Button, Card, Empty, Flex, Input, InputNumber, Skeleton, Switch} from 'antd';
import {getServer, isAway, useAct} from './shared.jsx';

/** "FG.GameRules.NoPower" reads "No power". */
export const settingLabel = (key) => {
    const words = key.split('.').pop().replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
};

const asBool = (v) => /^(true|false)$/i.test(String(v));
const asNumber = (v) => v !== '' && !Number.isNaN(Number(v));

function Name({s}) {
    const act = useAct();
    const [name, setName] = useState('');
    const off = isAway(s) || !!s.op || !name.trim();
    return (
        <Card size="small" title="Server name">
            <Flex gap={8}>
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={64} placeholder="New name" aria-label="New server name"/>
                <Button disabled={off} loading={s.op?.kind === 'rename'} onClick={() => act('rename', {name}, 'Server renamed').then((ok) => ok && setName(''))}>Rename</Button>
            </Flex>
        </Card>
    );
}

function Advanced({s}) {
    const act = useAct();
    const {modal} = AntApp.useApp();
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState(false);
    const [changed, setChanged] = useState({});
    const away = isAway(s);
    const load = useCallback(() => {
        setFailed(false);
        getServer('advanced').then((d) => {
            setData(d);
            setChanged({});
        }, () => setFailed(true));
    }, []);
    useEffect(() => {
        if (!away) load();
    }, [away, load]);

    const send = (enable) => act('advanced-apply', {settings: changed, confirm: true, ...(enable ? {enable: true} : {})}, 'Advanced Game Settings changed').then((ok) => ok && load());
    const apply = () => {
        if (data.enabled) return send(false);
        return modal.confirm({
            title: 'Turn on Advanced Game Settings?',
            content: 'This disables achievements in the loaded world. It cannot be turned off again.',
            okText: 'Turn on and apply', centered: true, onOk: () => send(true),
        });
    };
    const rows = Object.entries(data?.settings ?? {});
    const count = Object.keys(changed).length;
    let body = <Skeleton active paragraph={{rows: 3}}/>;
    if (away) body = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="The server is not reachable"/>;
    else if (failed) body = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="The settings could not be read"><Button size="small" onClick={load}>Try again</Button></Empty>;
    else if (data && !rows.length) body = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="The server lists no settings"/>;
    else if (data) {
        body = rows.map(([key, was]) => {
            const value = key in changed ? changed[key] : was;
            const set = (v) => setChanged((c) => {
                const next = {...c, [key]: v};
                if (String(v).toLowerCase() === String(was).toLowerCase()) delete next[key];
                return next;
            });
            const label = settingLabel(key);
            let control = <Input value={value} onChange={(e) => set(e.target.value)} aria-label={label} style={{width: 160}}/>;
            if (asBool(was)) control = <Switch size="small" checked={/^true$/i.test(String(value))} onChange={set} aria-label={label}/>;
            else if (asNumber(was)) control = <InputNumber value={Number(value)} onChange={(v) => set(v ?? was)} aria-label={label} style={{width: 160}}/>;
            return <Flex key={key} justify="space-between" align="center" gap={16} className="sv-row"><span>{label}</span>{control}</Flex>;
        });
    }
    return (
        <Card size="small" title="Advanced Game Settings"
              extra={data ? <span className="sub">{data.enabled ? 'On for this world' : 'Off for this world'}</span> : null}>
            {body}
            {count ? (
                <Flex justify="flex-end" gap={8} className="sv-gap">
                    <Button type="text" onClick={() => setChanged({})}>Cancel</Button>
                    <Button type="primary" disabled={away || !!s.op} loading={s.op?.kind === 'advanced'} onClick={apply}>Apply {count} {count === 1 ? 'change' : 'changes'}</Button>
                </Flex>
            ) : null}
        </Card>
    );
}

export default function AdminTab({s}) {
    return (
        <div className="sv-cols">
            <Advanced s={s}/>
            <Name s={s}/>
        </div>
    );
}
