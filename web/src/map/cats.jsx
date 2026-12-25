// Area categories: names you create to sort areas (factory areas and the areas you draw). Per world, in localStorage
// `sc-cats-<world>` = { cats: [{ id, name }], of: { [areaKey]: catId } }. An area key is `a:<area id>` for a factory area
// and the pin id for an area you drew. Which categories are hidden on the map is `sc-cats-hidden-<world>`.
import {useState} from 'react';
import {Button, Flex, Input, List, Modal, Popconfirm, Select, Space, Typography} from 'antd';
import {DeleteOutlined, EditOutlined} from '@ant-design/icons';
import {readStore, useStore} from '../store.js';
import {revertChanges} from '../undomerge.js';
import {canWriteBoard} from '../boardstore.js';

export const NO_CAT = 'none';
export const areaKey = (areaId) => `a:${areaId}`;

export function useCategories(world) {
    const w = world || 'default';
    const [data, setData] = useStore(`sc-cats-${w}`, {cats: [], of: {}});
    const [hiddenList, setHiddenList] = useStore(`sc-cats-hidden-${w}`, []);
    const cats = Array.isArray(data?.cats) ? data.cats : [];
    const of = data?.of && typeof data.of === 'object' ? data.of : {};
    const save = (next) => setData({cats: next.cats ?? cats, of: next.of ?? of});
    const catOf = (key) => cats.find((c) => c.id === of[key]) || null;
    const uniqueName = (name) => {
        const n = name.trim().slice(0, 60);
        return n && !cats.some((c) => c.name.toLowerCase() === n.toLowerCase()) ? n : null;
    };
    return {
        cats, of, catOf, hiddenList, uniqueName,
        count: (id) => Object.values(of).filter((v) => v === id).length,
        isHidden: (key) => hiddenList.includes(of[key] && cats.some((c) => c.id === of[key]) ? of[key] : NO_CAT),
        setHidden: (list) => setHiddenList(list),
        setCat: (key, id) => {
            const o = {...of};
            if (id && id !== NO_CAT) o[key] = id; else delete o[key];
            save({of: o});
        },
        /** Creates a category; with `key` the area goes into it at once. Returns its id, or null when the name is empty or taken. */
        add: (name, key) => {
            const n = uniqueName(name);
            if (!n) return null;
            const id = `cat-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
            save({cats: [...cats, {id, name: n}], ...(key ? {of: {...of, [key]: id}} : {})});
            return id;
        },
        rename: (id, name) => {
            const n = uniqueName(name);
            if (!n) return false;
            save({cats: cats.map((c) => (c.id === id ? {...c, name: n} : c))});
            return true;
        },
        /** Returns its undo, which keeps what changed since. */
        remove: (id) => {
            const after = {
                cats: cats.filter((c) => c.id !== id),
                of: Object.fromEntries(Object.entries(of).filter(([, v]) => v !== id))
            };
            setData(after);
            setHiddenList(hiddenList.filter((h) => h !== id));
            return () => {
                const now = readStore(`sc-cats-${w}`, after);
                setData({cats: revertChanges(cats, after.cats, now.cats), of: revertChanges(of, after.of, now.of)});
            };
        },
    };
}

/** The category select on an area's card, with "New category…" that asks for a name in place. */
function CategoryPickEditor({areaKey: key, C}) {
    const [adding, setAdding] = useState(false);
    const [name, setName] = useState('');
    const cur = C.catOf(key);
    const create = () => {
        if (C.add(name, key)) {
            setName('');
            setAdding(false);
        }
    };
    return (
        <div className="dlist">
            <div className="ktitle">Category</div>
            {adding ? (
                <Space.Compact block onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                        e.stopPropagation();
                        setAdding(false);
                    }
                }}>
                    <Input autoFocus maxLength={60} placeholder="Name of the new category" value={name}
                           onChange={(e) => setName(e.target.value)} onPressEnter={create}
                           aria-label="New category name"/>
                    <Button onClick={create} disabled={!C.uniqueName(name)}>Add</Button>
                    <Button onClick={() => {
                        setAdding(false);
                        setName('');
                    }}>Cancel</Button>
                </Space.Compact>
            ) : (
                <Select style={{width: '100%'}} value={cur?.id ?? NO_CAT} aria-label="Category"
                        options={[{value: NO_CAT, label: 'Uncategorised'}, ...C.cats.map((c) => ({
                            value: c.id,
                            label: c.name
                        })), {value: '__new', label: '+ New category…'}]}
                        onChange={(v) => (v === '__new' ? setAdding(true) : C.setCat(key, v))}/>
            )}
        </div>
    );
}

/** The window that lists, renames, deletes and adds categories. */
export function ManageCategories({open, onClose, C, message}) {
    const [name, setName] = useState('');
    const [editing, setEditing] = useState(null); // { id, name }
    const add = () => {
        if (C.add(name)) setName(''); else message?.warning('Give it a name that is not used yet.');
    };
    const del = (c) => {
        const undo = C.remove(c.id);
        const mk = `cat-del-${c.id}`;
        message?.info({
            key: mk,
            duration: 6,
            content: <span><b>Category deleted.</b> {c.name} <Button size="small" type="link" onClick={() => {
                undo();
                message.destroy(mk);
            }}>Undo</Button></span>
        });
    };
    const save = () => {
        if (editing && C.rename(editing.id, editing.name)) setEditing(null); else message?.warning('Give it a name that is not used yet.');
    };
    return (
        <Modal open={open} onCancel={onClose} footer={null} centered title="Area categories" width={440}>
            <List size="small" dataSource={C.cats} locale={{emptyText: 'No categories yet.'}} renderItem={(c) => (
                <List.Item key={c.id} actions={editing?.id === c.id ? [
                    <Button key="s" size="small" onClick={save}>Save</Button>,
                    <Button key="c" size="small" onClick={() => setEditing(null)}>Cancel</Button>,
                ] : [
                    <Button key="r" size="small" icon={<EditOutlined/>}
                            onClick={() => setEditing({id: c.id, name: c.name})}>Rename</Button>,
                    <Popconfirm key="d" title={`Delete ${c.name}?`}
                                description={`Its ${C.count(c.id)} areas move to Uncategorised.`} okText="Delete"
                                cancelText="Keep" onConfirm={() => del(c)}>
                        <Button size="small" icon={<DeleteOutlined/>}>Delete</Button>
                    </Popconfirm>,
                ]}>
                    {editing?.id === c.id
                        ? <Input autoFocus value={editing.name} maxLength={60}
                                 onChange={(e) => setEditing({...editing, name: e.target.value})} onPressEnter={save}
                                 aria-label={`Rename ${c.name}`}/>
                        : <Flex gap={8} align="baseline"><b style={{fontWeight: 500}}>{c.name}</b><Typography.Text
                            type="secondary" style={{fontSize: 12}}>{C.count(c.id)} areas</Typography.Text></Flex>}
                </List.Item>
            )}/>
            <Typography.Text type="secondary" style={{fontSize: 12, display: 'block', margin: '8px 0'}}>Uncategorised
                holds every area without a category. It cannot be renamed or deleted.</Typography.Text>
            <Space.Compact block>
                <Input maxLength={60} placeholder="New category name" value={name}
                       onChange={(e) => setName(e.target.value)} onPressEnter={add} aria-label="New category name"/>
                <Button onClick={add} disabled={!name.trim()}>Add</Button>
            </Space.Compact>
        </Modal>
    );
}

/** Nothing to change on a view-only link. */
export function CategoryPick(props) {
    return canWriteBoard() ? <CategoryPickEditor {...props}/> : null;
}
