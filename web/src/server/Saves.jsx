// Server Saves tab: the saves on the server and on this PC, load and restore actions, and the backups to this PC.
import {useState} from 'react';
import {Button, Card, Dropdown, Flex, Segmented, Table, Tag} from 'antd';
import {EllipsisOutlined} from '@ant-design/icons';
import {Tabler} from '../tabler.jsx';
import {bytes, inTime, isAway, playtime, useAct, when} from './shared.jsx';

const PAGE = 12;

function SaveTable({s, ask}) {
    const act = useAct();
    const [where, setWhere] = useState('All');
    const rows = (s.saves ?? []).filter((r) => where === 'All' || (where === 'On the server' ? r.server : r.pc));
    const away = isAway(s) || !!s.op;
    return (
        <Card
            size="small"
            title="Saves"
            className="sv-min0"
            styles={{body: {padding: 0}}}
            extra={(
                <Flex gap={8} align="center" wrap>
                    <Segmented size="small" value={where} onChange={setWhere} options={['All', 'On the server', 'On this PC']}/>
                    <Button size="small" icon={<Tabler name="upload"/>} disabled={away} onClick={() => ask('upload')}>Upload</Button>
                </Flex>
            )}
        >
            <Table
                size="small"
                pagination={rows.length > PAGE ? {pageSize: PAGE, size: 'small', hideOnSinglePage: true, style: {paddingInline: 12}} : false}
                rowKey="key"
                scroll={{x: 760}}
                dataSource={rows}
                columns={[
                    {
                        title: 'Save',
                        dataIndex: 'name',
                        render: (v, r) => (
                            <>
                                {v}
                                {r.auto ? <span className="sub"> · Autosave</span> : null}
                                {r.session !== s.state?.session ? <span className="sub"> · {r.session}</span> : null}
                            </>
                        ),
                    },
                    {title: 'Saved', align: 'right', className: 'num', width: 130, render: (_, r) => when(r.time)},
                    {title: 'Playtime', align: 'right', className: 'num', width: 90, render: (_, r) => playtime(r.playSeconds)},
                    {
                        title: 'Where',
                        width: 170,
                        render: (_, r) => (
                            <Flex gap={4}>
                                {r.server ? <Tag>Server</Tag> : null}
                                {r.pc ? <Tag>This PC</Tag> : null}
                            </Flex>
                        ),
                    },
                    {
                        title: <span className="vh">Actions</span>,
                        width: 140,
                        align: 'right',
                        render: (_, r) => (
                            <Flex gap={4} justify="flex-end">
                                {r.server
                                    ? <Button size="small" disabled={away} onClick={() => ask('load', r)}>Load</Button>
                                    : <Button size="small" disabled={away} onClick={() => ask('restore', r)}>Restore</Button>}
                                <Dropdown
                                    trigger={['click']}
                                    menu={{
                                        items: [
                                            {
                                                key: 'keep',
                                                label: 'Keep a copy on this PC',
                                                disabled: r.pc || !r.server || away,
                                                onClick: () => act('keep', {key: r.key}, 'Copied to this PC'),
                                            },
                                            {
                                                key: 'autoload',
                                                label: 'Load this world when the server starts',
                                                disabled: !r.server || away || r.session === s.state?.autoLoad,
                                                onClick: () => act('autoload', {key: r.key}, `${r.session} loads when the server starts`),
                                            },
                                            {
                                                key: 'delete',
                                                label: 'Delete from the server…',
                                                danger: true,
                                                disabled: !r.server || away,
                                                onClick: () => ask('delete', r),
                                            },
                                        ],
                                    }}
                                >
                                    <Button size="small" type="text" icon={<EllipsisOutlined/>} aria-label={`More for ${r.name}, ${when(r.time)}`}/>
                                </Dropdown>
                            </Flex>
                        ),
                    },
                ]}
            />
        </Card>
    );
}

function Backups({s, openSettings}) {
    const act = useAct();
    const backup = s.backup ?? {};
    const rows = [
        ['Every', backup.enabled ? `${backup.intervalMin} min` : 'Off'],
        ['Next', !backup.enabled ? '—' : isAway(s) ? 'Waiting for the server' : inTime(backup.nextAt)],
        ['Kept', backup.count != null && backup.keep != null ? `${backup.count} of ${backup.keep}` : '—'],
        ['Space used', backup.bytes ? bytes(backup.bytes) : 'None'],
    ];
    return (
        <Card size="small" title="Backups to this PC" extra={<Button size="small" type="text" onClick={openSettings}>Change</Button>}>
            <dl className="sv-kv">
                {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}
            </dl>
            {backup.error && <div className="sub sv-gap">{backup.error}</div>}
            <Flex gap={8} className="sv-gap">
                <Button size="small" disabled={isAway(s) || !!s.op} loading={s.op?.kind === 'backup'} onClick={() => act('backup', {}, 'Backed up to this PC')}>Back up now</Button>
                {backup.canOpen && <Button size="small" type="text" onClick={() => act('folder')}>Open folder</Button>}
            </Flex>
        </Card>
    );
}

export default function SavesTab({s, ask, openSettings}) {
    return (
        <div className="sv-cols">
            <SaveTable s={s} ask={ask}/>
            <Backups s={s} openSettings={openSettings}/>
        </div>
    );
}
