// Floors of a factory (area.levels, src/levels.js): pick one to see only it on the map, or press Select and tick
// several, like the Dashboard's Select. The rest of the map is dimmed. A floor is renamed in place; the name is
// saved on the companion per world (POST /api/floors/name) and follows the floor by where it sits.
import {useEffect, useState} from 'react';
import {Button, Flex, Input, Table, Typography} from 'antd';
import {Tabler} from '../tabler.jsx';
import {useStore} from '../store.js';
import {useCompanion} from '../companion.jsx';

const {Text} = Typography;
const floorName = (f) => f.name || `Floor ${f.number}`;
const height = (f) => (f.z1 === f.z0 ? `${f.z0} m` : `${f.z0} to ${f.z1} m`);

async function saveName(f, name) {
    const r = await fetch('/api/floors/name', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({x: f.x, y: f.y, z: f.z0 * 100, name})
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not save the name');
}

/** ids: the floors shown on the map (empty = all); setIds changes them. */
export function FloorsBlock({area, ids, setIds, onError, scrollY = 264}) {
    const floors = area.levels || [];
    const [selecting, setSelecting] = useState(false);
    const [renaming, setRenaming] = useState(null);
    useEffect(() => setSelecting(false), [area.id]);
    if (floors.length < 2) return null;
    const rows = [...floors].reverse(); // top floor first, like the building
    const pick = (id) => setIds(selecting ? (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]) : (ids.length === 1 && ids[0] === id ? [] : [id]));
    const rename = async (f, value) => {
        setRenaming(null);
        const name = value.trim();
        if (name === floorName(f)) return;
        try {
            await saveName(f, name);
        } catch (e) {
            onError?.(e.message);
        }
    };
    const limited = !!useCompanion()?.limited; // names are saved on the host's PC, which friends cannot do
    const columns = [
        {
            key: 'n', title: 'Floor', render: (_, f) => renaming === f.id
                ? <Input size="small" autoFocus defaultValue={floorName(f)} maxLength={60} aria-label="Floor name" onFocus={(e) => e.target.select()}
                         onClick={(e) => e.stopPropagation()} onBlur={(e) => rename(f, e.target.value)}
                         onPressEnter={(e) => e.target.blur()}
                         onKeyDown={(e) => {
                             e.stopPropagation();
                             if (e.key === 'Escape') setRenaming(null);
                         }}/>
                : <Flex align="baseline" gap={8} style={{minWidth: 0}}><Text ellipsis={{tooltip: floorName(f)}} style={{minWidth: 0}}>{floorName(f)}</Text><span className="sub" style={{marginLeft: 0, flex: 'none'}}>{height(f)}</span></Flex>
        },
        {
            key: 'm', title: 'Machines', align: 'right', width: 80, render: (_, f) => <span className="num">{f.machines}</span>
        },
        {key: 's', title: 'Storage', align: 'right', width: 68, render: (_, f) => <span className="num">{f.storage}</span>},
        ...(limited ? [] : [{
            key: 'x', width: 32, render: (_, f) => <Button type="text" size="small" aria-label={`Rename ${floorName(f)}`}
                                                           icon={<Tabler name="pencil" size={14}/>}
                                                           onClick={(e) => {
                                                               e.stopPropagation();
                                                               setRenaming(f.id);
                                                           }}/>
        }]),
    ];
    return (
        <div className="dlist">
            <Flex align="center" justify="space-between">
                <div className="ktitle"><Tabler name="stack-2" size={14}/> Floors <b className="num">{floors.length}</b></div>
                <Flex gap={4}>
                    {ids.length > 0 && !selecting ? <Button size="small" type="text" onClick={() => setIds([])}>Show all</Button> : null}
                    {selecting ? <Button size="small" type="primary" onClick={() => setSelecting(false)}>Done</Button>
                        : <Button size="small" icon={<Tabler name="checks" size={14}/>} onClick={() => setSelecting(true)}>Select</Button>}
                </Flex>
            </Flex>
            <Table size="small" tableLayout="fixed" pagination={false} rowKey="id" columns={columns} dataSource={rows} scroll={scrollY ? {y: scrollY} : undefined}
                   rowClassName={(f) => (ids.includes(f.id) ? 'floor-on' : '')}
                   rowSelection={selecting ? {selectedRowKeys: ids, onChange: setIds, columnWidth: 32} : undefined}
                   onRow={(f) => ({
                       tabIndex: 0,
                       onClick: (e) => {
                           if (!e.target.closest('.ant-table-selection-column')) pick(f.id);
                       },
                       onKeyDown: (e) => {
                           if (e.target.closest('input, button')) return;
                           if (e.key === 'Enter' || e.key === ' ') {
                               e.preventDefault();
                               pick(f.id);
                           }
                       },
                       style: {cursor: 'pointer'}
                   })}/>
            {selecting ? <div className="sub" style={{marginTop: 4}}>{ids.length} of {floors.length} selected</div> : null}
        </div>
    );
}

/** The floors list attached to the right edge of a detail window or card (position: absolute; left: 100%, so the parent
 must be positioned). Hide folds it into a thin tab; the choice is remembered (sc-floors-open). areas: the areas with
 floors; ids(a) / setIds(a, ids): the picked floors of an area. */
export function FloorsPanel({areas, ids, setIds, onError}) {
    const [open, setOpen] = useStore('sc-floors-open', typeof window === 'undefined' || window.innerWidth >= 1500);
    const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1500);
    useEffect(() => {
        const f = () => setNarrow(window.innerWidth < 1500);
        window.addEventListener('resize', f);
        return () => window.removeEventListener('resize', f);
    }, []);
    const list = areas.filter((a) => a?.levels?.length > 1);
    const count = list.reduce((n, a) => n + a.levels.length, 0);
    if (!count) return null;
    if (narrow) {
        return (
            <div className="floorspanel-inline">
                <Flex align="center" justify="space-between" style={{marginBottom: open ? 8 : 0}}>
                    <Button size="small" type="text" icon={<Tabler name="stack-2" size={14}/>}
                            aria-expanded={open} onClick={() => setOpen(!open)}>
                        Floors <span className="num sub">{count}</span> {open ? '▾' : '▸'}
                    </Button>
                </Flex>
                {open ? (
                    <div className="fpbody-inline">
                        {list.map((a) => (
                            <div key={a.id}>
                                {list.length > 1 ? <div className="sub">{a.name}</div> : null}
                                <FloorsBlock area={a} ids={ids(a)} setIds={(v) => setIds(a, v)} onError={onError} scrollY={220}/>
                            </div>
                        ))}
                    </div>
                ) : null}
            </div>
        );
    }
    if (!open) return <button type="button" className="floorstab" onClick={() => setOpen(true)}>Floors {count}</button>;
    return (
        <aside className="floorspanel" aria-label="Floors">
            <Flex justify="flex-end" className="fphead">
                <Button size="small" type="text" icon={<Tabler name="chevron-left" size={14}/>} onClick={() => setOpen(false)}>Hide</Button>
            </Flex>
            <div className="fpbody">
                {list.map((a) => (
                    <div key={a.id}>
                        {list.length > 1 ? <div className="sub">{a.name}</div> : null}
                        <FloorsBlock area={a} ids={ids(a)} setIds={(v) => setIds(a, v)} onError={onError} scrollY={null}/>
                    </div>
                ))}
            </div>
        </aside>
    );
}
