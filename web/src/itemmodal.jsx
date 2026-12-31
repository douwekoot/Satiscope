// The item window: made, used and held now, made and used over time, and where it all is (GET /api/resources).
import {useEffect, useState} from 'react';
import {Button, Flex, Modal} from 'antd';
import {ExperimentOutlined, InfoCircleOutlined} from '@ant-design/icons';
import {withContext} from './contextmenu.jsx';
import {fmt} from './common.jsx';
import {useCompanion} from './companion.jsx';
import {ItemIcon} from './itemicon.jsx';
import ItemHistory from './itemhistory.jsx';
import {useWhere} from './usewhere.js';
import {WhereBlock, whereRowsOf} from './whereblock.jsx';

const rate = (n) => `${fmt(n, 1).replace(/\.0$/, '')} /min`;

/* Right-click on anything that is an item: its window, or Resources. `extra` = [{key, icon, label, run}]. */
export const itemMenu = (name, {open, go}, extra = []) => withContext([
    {key: 'open', icon: <InfoCircleOutlined/>, label: 'Open details'},
    {key: 'res', icon: <ExperimentOutlined/>, label: 'Open in Resources'},
    ...extra,
], (key) => {
    if (key === 'open') open({name});
    else if (key === 'res') go('resources', `item:${name}`);
    else extra.find((x) => x.key === key)?.run();
});

/* A row or bar that opens the item window, by click or keyboard. */
export const itemRow = (name, act) => ({
    role: 'button', tabIndex: 0, onClick: () => act.open({name}), onContextMenu: itemMenu(name, act),
    onKeyDown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            act.open({name});
        }
    },
});

/* `item` = {name, title, note} or null. `title` heads the window when it is not the item's own name (a recipe). */
export default function ItemModal({item, go, onClose}) {
    const name = item?.name;
    const [book, setBook] = useState(null);
    const {updatedAt} = useCompanion();
    useEffect(() => setBook(null), [name]);
    useEffect(() => {
        if (!name) return undefined;
        let on = true;
        fetch('/api/resources').then((r) => (r.ok ? r.json() : false)).catch(() => false).then((x) => on && setBook(x));
        return () => { on = false; };
    }, [name, updatedAt]);
    const where = useWhere(name, book);
    const now = book?.items?.find((r) => r.name === name);
    const rows = whereRowsOf(where);
    const facts = now ? [['Made', rate(now.made)], ['Used', rate(now.used)], ['In containers', fmt(now.stock)]] : [];

    return (
        <Modal open={!!item} onCancel={onClose} width={640} destroyOnHidden
               title={name ? <><ItemIcon name={name}/>{item.title ?? name}</> : null}
               footer={<Flex justify="flex-end" gap={8}>
                   <Button type="text" onClick={onClose}>Close</Button>
                   <Button type="primary" onClick={() => go('resources', `item:${name}`)}>Open in Resources</Button>
               </Flex>}>
            {name ? (
                <Flex vertical gap={16}>
                    {item.note ? <span className="sub">{item.note}</span> : null}
                    {facts.length ? (
                        <Flex gap={32} wrap>
                            {facts.map(([k, v]) => <div key={k}><div className="sub">{k}</div><div className="num" style={{fontSize: 18}}>{v}</div></div>)}
                        </Flex>
                    ) : book === null ? null : <span className="sub">Your factory does not make, use or store {name} yet.</span>}
                    <ItemHistory name={name}/>
                    <WhereBlock rows={rows} go={go}/>
                </Flex>
            ) : null}
        </Modal>
    );
}
