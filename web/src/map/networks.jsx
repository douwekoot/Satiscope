// Connected networks of lines (power lines, belts, pipes, rails, hypertubes): which lines belong together, and the colours and
// names you give them. A network is found from the lines' end points: two lines are joined when their ends are close
// (splitters, junctions, lifts, track and tube pieces, poles). With "Through machines" lines that end at the same machine
// are joined too, which for belts and pipes usually means a whole factory.
// Saved per world in localStorage `sc-nets-<world>`: [{ id, name, color, layer, seeds: [lineId], through }], hidden ones in
// `sc-nets-hidden-<world>`. A saved network follows the lines by position, so new pieces built onto it take its colour.
import {useState} from 'react';
import {App as AntApp, Button, ColorPicker, Flex, Input, List, Modal, Popconfirm, Select, Space, Switch, Typography} from 'antd';
import {DeleteOutlined, EditOutlined} from '@ant-design/icons';
import {readStore, useStore} from '../store.js';
import {revertChanges} from '../undomerge.js';
import {DRAW_COLORS} from './draw.jsx';
import {NET_LAYERS, isReservedNetColor, networkOf, optOf, safeNetColor, partSeeds} from './netcore.js';
import {canWriteBoard} from '../boardstore.js';

export {NET_LAYERS, isReservedNetColor, linesInBox, networkOf, optOf, resolveNetworks, safeNetColor} from './netcore.js';

export function useNetworks(world) {
    const w = world || 'default';
    const [nets, setNets] = useStore(`sc-nets-${w}`, []);
    const [hidden, setHidden] = useStore(`sc-nets-hidden-${w}`, []);
    const list = Array.isArray(nets) ? nets : [];
    return {
        nets: list, hidden, setHidden,
        save: (net) => setNets(list.some((n) => n.id === net.id) ? list.map((n) => (n.id === net.id ? net : n)) : [...list, net]),
        /** Returns its undo, which keeps what changed since. */
        remove: (id) => {
            const after = list.filter((n) => n.id !== id);
            setNets(after);
            setHidden(hidden.filter((h) => h !== id));
            return () => setNets(revertChanges(list, after, readStore(`sc-nets-${w}`, after)));
        },
        // One write: save the target and drop the merged network (two writes would each start from the old list).
        replace: (net, dropId) => setNets(list.filter((n) => n.id !== dropId || dropId === net.id).map((n) => (n.id === net.id ? net : n))
            .concat(list.some((n) => n.id === net.id) ? [] : [net])),
    };
}

/** Fold one network into another saved network (same kind of line); the merged one, if saved on its own, is removed.
 An automatic target stays automatic: it takes seeds from every part of the added lines, so all parts keep growing as you build.
 A custom target (lines picked by hand) takes the added lines. Returns the saved target. */
export function mergeInto(N, {S, ctx}, target, targetLines, addLines, mergedId = null) {
    const add = addLines.map((l) => l.id ?? l);
    if (!target.custom) {
        const next = {...target, seeds: [...new Set([...(target.seeds || []), ...partSeeds(S, target.layer, addLines, optOf(target, ctx))])]};
        N.replace(next, mergedId);
        return next;
    }
    const ids = new Set([...targetLines.map((l) => l.id ?? l), ...add]);
    const next = {...target, custom: true, lines: [...ids]};
    N.replace(next, mergedId);
    return next;
}

export const newNetId = () => `net-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// Any colour except reserved orange and red: Ant's ColorPicker with the five preset colours as swatches, saved as hex.
function Swatches({value, onChange}) {
    const {message} = AntApp.useApp();
    return (
        <ColorPicker value={safeNetColor(value)} disabledAlpha showText format="hex" aria-label="Colour"
                     presets={[{label: 'Presets', colors: DRAW_COLORS.map(([, c]) => c)}]}
                     onChangeComplete={(c) => {
                         const raw = c.toHexString();
                         if (isReservedNetColor(raw)) {
                             message.info({key: 'net-color', content: 'Orange and red are reserved for problems and selection.'});
                         }
                         onChange(safeNetColor(raw));
                     }}/>
    );
}

/** The Network block under a selected line: size, name, colour, the "Through ..." switches, Save, Edit lines by hand. */
function NetworkBlockEditor({S, line, ctx, N, resolved, onEdit}) {
    const layer = line.layer;
    const mine = resolved.find((n) => n.lines.some((l) => l.id === line.id));
    // Draft switches: nothing changes in the saved network until Save changes.
    const [f, setFlags] = useState({
        through: !!mine?.through,
        throughSwitches: !!mine?.throughSwitches,
        throughPriority: !!mine?.throughPriority
    });
    const changed = !!mine && ['through', 'throughSwitches', 'throughPriority'].some((k) => f[k] !== !!mine[k]);
    const custom = !!mine?.custom;
    // A saved network shows all its lines (a network you added another one to has more than the clicked part).
    const lines = mine && !changed ? mine.lines : networkOf(S, layer, line.id, optOf(f, ctx));
    const [name, setName] = useState(mine?.name || '');
    const [color, setColor] = useState(() => safeNetColor(mine?.color || DRAW_COLORS[3][1]));
    const word = NET_LAYERS[layer].toLowerCase();
    // Saved networks of the same kind this one can be added to (Add to another network).
    const others = resolved.filter((n) => n.layer === layer && n.id !== mine?.id);
    const hasSwitch = layer === 'cables' && ctx.switches.some((s) => !s.priority);
    const hasPriority = layer === 'cables' && ctx.switches.some((s) => s.priority);
    const seedsOf = (ls) => ls.slice(0, 6).map((l) => l.id);
    const base = (ls) => ({id: mine?.id || newNetId(), name: name.trim(), color, layer, seeds: mine?.seeds || seedsOf(ls), ...f});
    // New seeds from the clicked line under the new rule, so turning Through off shrinks the network again.
    const saveChanges = () => N.save(custom ? {...mine, name: name.trim(), color}
        : changed ? {...mine, name: name.trim(), color, ...f, seeds: seedsOf(lines)} : base(lines));
    const setFlag = (k, v) => setFlags({...f, [k]: v});
    const flag = (k, label) => <Flex align="center" gap={8}><Switch size="small" checked={f[k]} disabled={custom}
                                                                    onChange={(v) => setFlag(k, v)} aria-label={label}/><span>{label}</span></Flex>;
    return (
        <div className="dlist netblock">
            <div className="ktitle">Network <b
                className="num">{lines.length}</b> {lines.length === 1 ? 'line' : 'lines'}{custom ?
                <span className="sub"> · Custom</span> : null}</div>
            <div className="sub" style={{
                marginLeft: 0,
                marginBottom: 8
            }}>{custom ? 'The lines you picked.' : f.through ? 'Joined through machines.' : 'Joined where lines meet (splitters, junctions, lifts, poles).'} It
                lights up while this card is open.
            </div>
            <Flex vertical gap={10}>
                <Input value={name} maxLength={60} placeholder="Name this network (optional)"
                       onChange={(e) => setName(e.target.value)} aria-label="Network name"/>
                <Swatches value={color} onChange={setColor}/>
                {custom ? null : <>
                    {flag('through', 'Through machines')}
                    {hasSwitch ? flag('throughSwitches', 'Through power switches') : null}
                    {hasPriority ? flag('throughPriority', 'Through priority power switches') : null}
                </>}
                <Flex gap={8} wrap>
                    <Button size="small" type="primary" onClick={saveChanges}>{mine ? 'Save changes' : `Colour this ${word} network`}</Button>
                    <Button size="small" onClick={() => onEdit({
                        id: mine?.id || newNetId(),
                        name: name.trim(),
                        color,
                        layer,
                        lines: new Set(lines.map((l) => l.id)),
                        flags: f,
                        original: mine || null
                    })}>Edit lines by hand</Button>
                    {custom && mine.seeds?.length ?
                        <Button size="small" onClick={() => N.save({...mine, custom: false, lines: undefined})}>Back to
                            automatic</Button> : null}
                    {mine ? <Button size="small" onClick={() => N.remove(mine.id)}>Remove colour</Button> : null}
                </Flex>
                {others.length ? (
                    <Select size="small" placeholder={`Add to another ${word} network…`} value={null} aria-label="Add to another network"
                            options={others.map((n) => ({value: n.id, label: n.name || `${NET_LAYERS[n.layer]} network`}))}
                            onChange={(id) => {
                                const t = resolved.find((n) => n.id === id);
                                if (t) mergeInto(N, {S, ctx}, N.nets.find((n) => n.id === id) || t, t.lines, lines, mine?.id);
                            }}/>
                ) : null}
            </Flex>
        </div>
    );
}

/** Asks which kind of line and a name, then the map goes into editing mode with nothing picked yet. */
export function NewNetwork({open, onClose, onStart}) {
    const [layer, setLayer] = useState('pipes');
    const [name, setName] = useState('');
    const start = () => {
        onStart({layer, name: name.trim()});
        setName('');
    };
    return (
        <Modal open={open} onCancel={onClose} onOk={start} okText="Start picking lines" centered title="New network"
               destroyOnHidden>
            <Flex vertical gap={12}>
                <div>
                    <div className="ktitle">Kind of line</div>
                    <Select style={{width: '100%'}} value={layer} onChange={setLayer}
                            options={Object.entries(NET_LAYERS).map(([value, label]) => ({value, label}))}
                            aria-label="Kind of line"/></div>
                <div>
                    <div className="ktitle">Name (optional)</div>
                    <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onPressEnter={start}
                           aria-label="Network name"/></div>
                <Typography.Text type="secondary" style={{fontSize: 12}}>Then click lines to add them, or drag a box
                    around them. Shift-drag removes, Alt-drag moves the map.</Typography.Text>
            </Flex>
        </Modal>
    );
}

/** The window that lists networks: rename, recolour, delete. */
export function ManageNetworks({open, onClose, N, S, ctx, message, flyTo, resolved = []}) {
    const [edit, setEdit] = useState(null); // { id, name, color }
    const linesOf = (id) => resolved.find((r) => r.id === id)?.lines || [];
    const merge = (target, fromId) => {
        const from = N.nets.find((x) => x.id === fromId);
        mergeInto(N, {S, ctx}, target, linesOf(target.id), linesOf(fromId), fromId);
        message?.success?.(`${from?.name || 'Network'} added to ${target.name || 'this network'}.`);
    };
    const save = () => {
        const n = N.nets.find((x) => x.id === edit.id);
        if (n) N.save({...n, name: edit.name.trim(), color: edit.color});
        setEdit(null);
    };
    const del = (n) => {
        const undo = N.remove(n.id);
        const mk = `net-del-${n.id}`;
        message?.info({
            key: mk,
            duration: 6,
            content: <span><b>Network removed.</b> {n.name || NET_LAYERS[n.layer]} <Button size="small" type="link"
                                                                                           onClick={() => {
                                                                                               undo();
                                                                                               message.destroy(mk);
                                                                                           }}>Undo</Button></span>
        });
    };
    return (
        <Modal open={open} onCancel={onClose} footer={null} centered title="Networks" width={600}>
            <List size="small" dataSource={N.nets}
                  locale={{emptyText: 'No networks'}}
                  renderItem={(n) => (
                      <List.Item key={n.id} actions={edit?.id === n.id ? [<Button key="s" size="small"
                                                                                  onClick={save}>Save</Button>,
                          <Button key="c" size="small" onClick={() => setEdit(null)}>Cancel</Button>] : [
                          <Button key="f" size="small" onClick={() => {
                              flyTo?.(n);
                              onClose();
                          }}>Show</Button>,
                          <Button key="r" size="small" icon={<EditOutlined/>}
                                  onClick={() => setEdit({id: n.id, name: n.name, color: n.color})}>Edit</Button>,
                          <Popconfirm key="d" title="Remove this network?" description="Its lines look normal again."
                                      okText="Remove" cancelText="Keep" onConfirm={() => del(n)}><Button size="small"
                                                                                                         icon={
                                                                                                             <DeleteOutlined/>}>Remove</Button></Popconfirm>,
                      ]}>
                          {edit?.id === n.id ? (
                              <Flex vertical gap={8} style={{width: '100%'}}><Input autoFocus value={edit.name}
                                                                                    maxLength={60}
                                                                                    onChange={(e) => setEdit({
                                                                                        ...edit,
                                                                                        name: e.target.value
                                                                                    })} onPressEnter={save}
                                                                                    aria-label="Network name"/><Swatches
                                  value={edit.color} onChange={(color) => setEdit({...edit, color})}/></Flex>
                          ) : (
                              <Flex vertical gap={6} style={{minWidth: 0}}>
                                  <Flex align="center" gap={8}><span
                                      style={{width: 18, height: 4, borderRadius: 2, background: n.color, flex: 'none'}}/><b
                                      style={{fontWeight: 500}}>{n.name || `${NET_LAYERS[n.layer]} network`}</b><Typography.Text
                                      type="secondary"
                                      style={{fontSize: 12}}>{NET_LAYERS[n.layer]}{n.custom ? ' · Custom' : ''}</Typography.Text></Flex>
                                  {N.nets.some((x) => x.layer === n.layer && x.id !== n.id) ? (
                                      <Select size="small" value={null} placeholder="Add another network to this one" style={{width: 240}}
                                              aria-label={`Add another network to ${n.name || 'this network'}`}
                                              options={N.nets.filter((x) => x.layer === n.layer && x.id !== n.id).map((x) => ({
                                                  value: x.id,
                                                  label: x.name || `${NET_LAYERS[x.layer]} network`
                                              }))}
                                              onChange={(id) => merge(n, id)}/>
                                  ) : null}
                              </Flex>
                          )}
                      </List.Item>
                  )}/>
            <Space/>
        </Modal>
    );
}

/** Nothing to change on a view-only link. */
export function NetworkBlock(props) {
    return canWriteBoard() ? <NetworkBlockEditor {...props}/> : null;
}
