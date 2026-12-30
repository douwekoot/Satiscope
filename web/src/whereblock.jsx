// Where one item is held, made, used and mined, each row with its Show on map (Resources and the item window).
import {Button, Flex, Table, Typography} from 'antd';
import {AimOutlined} from '@ant-design/icons';

export function whereRowsOf(w) {
    if (!w) return [];
    const count = (n) => String(Math.round(n * 10) / 10).replace(/\.0$/, '');
    return [
        ...w.containers.map((c) => ({key: `c${c.id}`, kind: 'Holds', area: c.areaName, what: 'Container', amount: `${c.amount.toLocaleString('en-US')}`, ids: [c.id]})),
        ...w.makers.map((g, i) => ({key: `m${i}`, kind: 'Makes', area: g.areaName, what: `${g.count} × ${g.building}${g.recipe ? `, ${g.recipe}` : ''}`, amount: `${count(g.perMin)}/min`, ids: g.ids})),
        ...w.users.map((g, i) => ({key: `u${i}`, kind: 'Uses', area: g.areaName, what: `${g.count} × ${g.building}${g.recipe ? `, ${g.recipe}` : ''}`, amount: `${count(g.perMin)}/min`, ids: g.ids})),
        ...w.extractors.map((x) => ({key: `e${x.id}`, kind: 'Mines', area: x.areaName, what: 'Extractor', amount: `${count(x.perMin)}/min`, ids: [x.id]})),
    ];
}

export function WhereBlock({rows, go}) {
    const show = (ids) => go('map', `ids:${ids.join(',')}`);
    const num = (v) => <span className="num">{v}</span>;
    if (!rows.length) return null;
    return (
        <Flex vertical gap={8} style={{borderTop: '1px solid var(--border)', paddingTop: 12}}>
            <Flex align="center" justify="space-between" gap={8}>
                <Typography.Text strong>Where it is</Typography.Text>
                <Button size="small" icon={<AimOutlined/>}
                        onClick={() => show(rows.flatMap((r) => r.ids))}>Show all on map</Button>
            </Flex>
            <Table size="small" pagination={rows.length > 8 ? {pageSize: 8, size: 'small', showSizeChanger: false} : false}
                   rowKey="key" dataSource={rows} scroll={{x: 420}}
                   columns={[
                       {title: <span className="vh">Kind</span>, dataIndex: 'kind', width: 64},
                       {title: 'Area', dataIndex: 'area'},
                       {title: 'Where', dataIndex: 'what'},
                       {title: 'Amount', dataIndex: 'amount', align: 'right', render: (v) => num(v)},
                       {title: <span className="vh">Map</span>, key: 'go', width: 40, render: (_, r) => <Button type="text" size="small" aria-label="Show on map"
                                                                                     icon={<AimOutlined/>} onClick={() => show(r.ids)}/>},
                   ]}/>
        </Flex>
    );
}
