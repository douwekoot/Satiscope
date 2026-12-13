// Tasks on the Map tab: the block under a pin's or an area's details card. It lists the Work tasks linked to the pin or
// area (tick one off, open it in Work), and creates a task in place, so you never leave the map. Tasks are the Work
// page's own tasks (localStorage `sc-work-user`): a pin task carries `pin`, an area task carries `area`.
import {useState} from 'react';
import {Button, Checkbox, Flex, Input, List, Space} from 'antd';
import {ArrowRightOutlined, CheckOutlined, CloseOutlined} from '@ant-design/icons';
import {Tabler} from '../tabler.jsx';
import {pinsOf} from '../links.js';
import {canWriteBoard} from '../boardstore.js';
import {C} from '../theme.js';

/** { [pinId]: open task count } for the pin badge. */
export const pinTaskCounts = (userTasks, done) => {
    const n = {};
    for (const t of userTasks) if (!done[t.key]) for (const id of pinsOf(t)) n[id] = (n[id] || 0) + 1;
    return n;
};

/** Hash that opens a task in Work, with a way back to the map (`from` is the map's own show target). */
export const workLink = (taskKey, from) => `#/work?show=${encodeURIComponent(`task:${taskKey}`)}${from ? `&from=${encodeURIComponent(from)}` : ''}`;

export function TaskBlock({tasks, done, toggle, from, onCreate}) {
    const canEdit = canWriteBoard();
    const [adding, setAdding] = useState(false);
    const [text, setText] = useState('');
    const save = () => {
        const v = text.trim();
        if (!v) return;
        onCreate(v);
        setText('');
        setAdding(false);
    };
    return (
        <div className="dlist taskblock">
            <div className="ktitle">Tasks <b className="num">{tasks.length}</b></div>
            {tasks.length ? (
                <List size="small" dataSource={tasks} renderItem={(t) => (
                    <List.Item key={t.key} className={`mrow${done[t.key] ? ' taskdone' : ''}`}>
                        <Flex align="center" gap={8} style={{width: '100%', minWidth: 0}}>
                            {canEdit ? <Checkbox checked={!!done[t.key]} onChange={() => toggle(t.key)}
                                                 aria-label={`Done: ${t.text}`}/>
                                : done[t.key] ? <CheckOutlined style={{color: C.text3, fontSize: 12}} aria-hidden="true"/> : null}
                            <span style={{flex: 1, minWidth: 0, overflowWrap: 'anywhere'}}>{t.text}</span>
                            <Button size="small" type="link" onClick={() => {
                                window.location.hash = workLink(t.key, from).slice(1);
                            }}>Work <ArrowRightOutlined/></Button>
                        </Flex>
                    </List.Item>
                )}/>
            ) : <div className="sub" style={{marginLeft: 0}}>No tasks linked yet.</div>}
            {!canEdit ? null : adding ? (
                <Space.Compact block style={{marginTop: 8}} onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                        e.stopPropagation();
                        setAdding(false);
                    }
                }}>
                    <Input autoFocus maxLength={200} placeholder="What needs doing" value={text}
                           onChange={(e) => setText(e.target.value)} onPressEnter={save} aria-label="New task"/>
                    <Button onClick={save} disabled={!text.trim()}>Save</Button>
                    <Button aria-label="Cancel" icon={<CloseOutlined/>} onClick={() => {
                        setAdding(false);
                        setText('');
                    }}/>
                </Space.Compact>
            ) : <Button size="small" style={{marginTop: 8}} icon={<Tabler name="clipboard-plus"/>}
                        onClick={() => setAdding(true)}>Create task</Button>}
        </div>
    );
}
