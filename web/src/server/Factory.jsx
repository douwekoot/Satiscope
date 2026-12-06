// Server Factory tab: the newest save read in the background, its machine counts and per-item rates, and a way to open that world on the Dashboard.
import {useEffect, useState} from 'react';
import {App as AntApp, Button, Card, Empty, Flex, Spin, Table} from 'antd';
import {getServer, isAway, when} from './shared.jsx';
import {postWorld} from '../worlds.jsx';

const STATS = ['Machines', 'Producing', 'Idle', 'Generators', 'Full storage'];

export default function FactoryTab({s, go}) {
    const {message} = AntApp.useApp();
    const [opening, setOpening] = useState(false);
    const f = s.factory ?? {};

    useEffect(() => {
        getServer('factory').catch(() => {});
    }, [s.state?.session, s.saves?.[0]?.key]);

    const open = async () => {
        setOpening(true);
        try {
            await postWorld('view', {world: f.session});
            go('dashboard');
        } catch (e) {
            message.error(`Could not open the world: ${e.message}.`);
            setOpening(false);
        }
    };

    const ready = f.status === 'ready' || (f.status === 'reading' && typeof f.machines === 'number');
    const values = {Machines: f.machines, Producing: f.producing, Idle: f.idle, Generators: f.generators, 'Full storage': f.fullStorage};

    let body;
    if (ready) {
        body = (
            <>
                <Flex className="sv-strip" wrap>
                    {STATS.map((label) => (
                        <div className="sv-cell sv-grow" key={label}>
                            <div className="ktitle">{label}</div>
                            <div className="num">{values[label]}</div>
                        </div>
                    ))}
                </Flex>
                <Table
                    size="small"
                    pagination={false}
                    rowKey="item"
                    dataSource={f.items ?? []}
                    columns={[
                        {title: 'Item', dataIndex: 'item'},
                        {title: 'Production', dataIndex: 'made', align: 'right', className: 'num', render: (v) => `${Math.round(v).toLocaleString('en-US')} /min`},
                        {title: 'Consumption', dataIndex: 'used', align: 'right', className: 'num', render: (v) => `${Math.round(v).toLocaleString('en-US')} /min`},
                    ]}
                />
                <div className="sub sv-foot">Estimated from the save of {when(f.time).toLowerCase()}</div>
            </>
        );
    } else if (f.status === 'error') {
        body = (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={f.error}>
                <Button size="small" onClick={() => getServer('factory').catch(() => {})}>Try again</Button>
            </Empty>
        );
    } else if (isAway(s)) {
        body = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Waiting for the server"/>;
    } else {
        body = (
            <Flex justify="center" align="center" gap={8} className="sv-foot">
                <Spin/>
                <span className="sub">Reading the newest save</span>
            </Flex>
        );
    }

    return (
        <Card
            size="small"
            title="Factory"
            className="sv-min0"
            styles={{body: {padding: 0}}}
            extra={<Button size="small" disabled={f.status !== 'ready'} loading={opening} onClick={open}>Open Dashboard</Button>}
        >
            {body}
        </Card>
    );
}
