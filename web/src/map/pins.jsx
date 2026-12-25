// Map pins: the player's own marks on the Map tab (a title, a note and a kind), per world, in localStorage
// `sc-pins-<world>` (no server write). The canvas draws them (drawPins), this file holds the store, the glyphs, the
// add/edit form, the detail card and export/import.
import {useMemo} from 'react';
import {App as AntApp, Button, Card, Flex, Form, Input, Popconfirm, Select, Tag} from 'antd';
import {AimOutlined, CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {C} from '../theme.js';
import {fmt} from '../common.jsx';
import {cellOf} from './MapCanvas.jsx';
import {tablerPaths} from '../tabler.jsx';
import {canWriteBoard} from '../boardstore.js';
import {readStore, useStore} from '../store.js';
import {plateShown} from './zoom.js';

export const PIN_KINDS = ['Note', 'To build', 'Resource', 'Danger', 'Base'];
const SHAPE_IDS = ['rect', 'ellipse', 'line', 'arrow', 'text']; // map drawings (map/draw.jsx) are pins with a `shape`
const KINDS_ALL = [...PIN_KINDS, 'Area', 'Drawing']; // Area is a pin with a box (`box: [x0, y0, x1, y1]`, metres), drawn as a rectangle
const pinsKey = (world) => `sc-pins-${world || 'default'}`;

/* Head shapes in unit coordinates; the shape and a Tabler glyph tell the kind apart, not only the colour.
   Pins are the only light, large marks on the map (the game's own markers stay small and grey). Danger is orange (attention). */
const SHAPES = {
    'To build': [[-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85]],
    Resource: [[0, -1.25], [1.25, 0], [0, 1.25], [-1.25, 0]],
    Danger: [[0, -1.3], [1.25, 1], [-1.25, 1]],
    Base: [[0, -1.25], [1.15, -0.2], [1.15, 1], [-1.15, 1], [-1.15, -0.2]],
};
const ICON = {Note: 'notes', 'To build': 'hammer', Resource: 'diamond', Danger: 'alert-triangle', Base: 'home'};
const fillOf = (kind) => (kind === 'Danger' ? C.orange : C.text);
export const PIN_HEAD = 14; // px: the head sits this far above the point the pin marks
const HEAD_R = 10;
const paths = {};
const pathOf = (kind) => paths[kind] ??= tablerPaths(ICON[kind] || ICON.Note).map((d) => new Path2D(d));

/** One pin glyph on a canvas: a stem down to the point, a light head shaped by kind with its icon inside. */
function glyph(ctx, kind, x, y, tasks) {
    if (kind === 'Area') kind = 'Base';
    const hy = y - PIN_HEAD;
    const fill = fillOf(kind);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, hy);
    ctx.lineCap = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = C.ground;
    ctx.stroke();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = fill;
    ctx.stroke();
    ctx.beginPath();
    const pts = SHAPES[kind];
    if (pts) {
        pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * HEAD_R, hy + py * HEAD_R) : ctx.moveTo(x + px * HEAD_R, hy + py * HEAD_R)));
        ctx.closePath();
    } else ctx.arc(x, hy, HEAD_R, 0, 6.2832);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = C.ground;
    ctx.stroke();
    ctx.save();
    ctx.translate(x - 6.5, hy - 6.5 + (kind === 'Danger' ? 1.5 : 0));
    ctx.scale(13 / 24, 13 / 24);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = C.ink;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const p of pathOf(kind)) ctx.stroke(p);
    ctx.restore();
    if (tasks) { // a small number badge: open tasks linked to this pin
        ctx.beginPath();
        ctx.arc(x + 9, hy - 9, 6.5, 0, 6.2832);
        ctx.fillStyle = C.ground;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = C.text;
        ctx.stroke();
        ctx.fillStyle = C.text;
        ctx.font = '700 10px Roboto, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(Math.min(tasks, 9)), x + 9, hy - 8.5);
        ctx.textAlign = 'start';
    }
}

/** Draws the pins in view; the title sits on a dark plate unless `quiet` (zoomed out), where only the selected or ringed pin keeps it. sx/sy map metres to screen px. tasks: { [pinId]: open task count }. */
export function drawPins(ctx, pins, {sx, sy, inView, scale, sel, ring, tasks = {}, rings, quiet}) {
    for (const p of pins) {
        if (p.box) {
            drawAreaPin(ctx, p, {sx, sy, sel, ring, tasks, rings, quiet});
            continue;
        }
        if (!inView([p.x, p.y])) continue;
        const x = sx(p.x);
        const y = sy(p.y);
        glyph(ctx, p.kind, x, y, tasks[p.id]);
        if ((scale > 0.15 && !quiet) || sel === p.id || rings?.has(p.id)) {
            ctx.font = '500 12px Roboto, sans-serif';
            ctx.textBaseline = 'middle';
            const w = ctx.measureText(p.title).width;
            ctx.globalAlpha = 0.92;
            ctx.fillStyle = C.ground;
            ctx.beginPath();
            ctx.roundRect(x + 14, y - PIN_HEAD - 9, w + 10, 18, 3);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.fillStyle = C.text;
            ctx.fillText(p.title, x + 19, y - PIN_HEAD);
        }
        if (sel === p.id || rings?.has(p.id)) ring(x, y - PIN_HEAD, 15, C.orange, 2.5);
    }
}

const plateWidth = (ctx, p, tasks) => {
    ctx.font = '500 12px Roboto, sans-serif';
    return ctx.measureText(p.title + (tasks?.[p.id] ? `  ${tasks[p.id]}` : '')).width;
};

/** An area you drew: a dashed rectangle with its name on a plate at the top left corner. */
function drawAreaPin(ctx, p, {sx, sy, sel, ring, tasks, rings, quiet}) {
    const x0 = sx(p.box[0]);
    const y0 = sy(p.box[1]);
    const x1 = sx(p.box[2]);
    const y1 = sy(p.box[3]);
    const on = sel === p.id || rings?.has(p.id);
    ctx.save();
    ctx.setLineDash([8, 4]);
    if (on) {
        ctx.fillStyle = 'rgba(255,111,0,0.10)';
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    ctx.lineWidth = on ? 2.4 : 1.6;
    ctx.strokeStyle = on ? C.orange : C.text;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    ctx.restore();
    const w = plateWidth(ctx, p, tasks);
    ctx.textBaseline = 'middle';
    const n = tasks?.[p.id] ? `  ${tasks[p.id]}` : '';
    // A plate wider than its box covers whatever is around the box: zoomed out it waits until it fits (or the area is picked).
    if (!plateShown(w, x1 - x0, {on, quiet})) return;
    ctx.fillStyle = C.ground;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.roundRect(x0, y0 - 18, w + 10, 18, 3);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.text;
    ctx.fillText(p.title + n, x0 + 5, y0 - 9);
}

/** Does a click at screen (px, py) hit this area pin: its name plate (when drawn) or a 6 px band around its edge. `on`: picked or ringed. */
export function hitAreaPin(ctx, p, px, py, {sx, sy, on, quiet, tasks}) {
    const x0 = sx(p.box[0]);
    const y0 = sy(p.box[1]);
    const x1 = sx(p.box[2]);
    const y1 = sy(p.box[3]);
    const w = plateWidth(ctx, p, tasks);
    const inPlate = px >= x0 && px <= x0 + w + 10 && py >= y0 - 18 && py <= y0 && plateShown(w, x1 - x0, {on, quiet});
    const inOuter = px >= x0 - 6 && px <= x1 + 6 && py >= y0 - 6 && py <= y1 + 6;
    const inInner = px > x0 + 6 && px < x1 - 6 && py > y0 + 6 && py < y1 - 6;
    return inPlate || (inOuter && !inInner);
}

/** The same glyph as SVG, for the key, the form and the detail card. */
export function PinGlyph({kind, size = 18}) {
    if (kind === 'Drawing') return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
                                        style={{flex: 'none', display: 'block'}}>
        <ellipse cx="12" cy="12" rx="9" ry="6" fill="none" stroke={C.text} strokeWidth="2"/>
    </svg>;
    if (kind === 'Area') return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
                                     style={{flex: 'none', display: 'block'}}>
        <rect x="3" y="5" width="18" height="14" fill="none" stroke={C.text} strokeWidth="2" strokeDasharray="4 2.5"/>
    </svg>;
    const pts = SHAPES[kind];
    const fill = fillOf(kind);
    const head = pts ?
        <polygon points={pts.map(([x, y]) => `${12 + x * 9},${12 + y * 9}`).join(' ')} fill={fill} stroke={C.ground}
                 strokeWidth="1.6" strokeLinejoin="round"/>
        : <circle cx="12" cy="12" r="9" fill={fill} stroke={C.ground} strokeWidth="1.6"/>;
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
             style={{flex: 'none', display: 'block'}}>{head}
            <g transform={`translate(5.5 ${kind === 'Danger' ? 6.5 : 5.5}) scale(${13 / 24})`} fill="none"
               stroke={C.ink} strokeWidth="2.4" strokeLinecap="round"
               strokeLinejoin="round">{tablerPaths(ICON[kind] || ICON.Note).map((d, i) => <path key={i} d={d}/>)}</g>
        </svg>
    );
}

/** A pin from outside (import, localStorage) or null when its shape is wrong. */
export function cleanPin(p) {
    if (!p || typeof p !== 'object') return null;
    const x = Number(p.x);
    const y = Number(p.y);
    if (typeof p.id !== 'string' || !p.id || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const shape = SHAPE_IDS.includes(p.shape) ? p.shape : null;
    const title = typeof p.title === 'string' ? p.title.trim().slice(0, shape === 'text' ? 500 : 120) : '';
    if (!title && !(shape && shape !== 'text')) return null; // a rectangle, ellipse, line or arrow may have no name
    return {
        id: p.id.slice(0, 64),
        x,
        y,
        title,
        note: typeof p.note === 'string' ? p.note.slice(0, 4000) : '',
        kind: shape ? 'Drawing' : p.box ? 'Area' : KINDS_ALL.includes(p.kind) ? p.kind : 'Note',
        ...(shape ? {
            shape,
            color: typeof p.color === 'string' ? p.color.slice(0, 9) : undefined,
            dash: !!p.dash,
            fill: !!p.fill,
            size: ['s', 'm', 'l'].includes(p.size) ? p.size : 'm'
        } : {}),
        ...(Array.isArray(p.box) && p.box.length === 4 && p.box.every((n) => Number.isFinite(Number(n))) ? {box: p.box.map(Number)} : {}),
        created: Number.isFinite(Number(p.created)) ? Number(p.created) : Date.now()
    };
}

const clean = (v) => (Array.isArray(v) ? v.map(cleanPin).filter(Boolean) : []);
const unsaved = new Map(); // storage full or blocked: the pins of this session

/** Pins of one world. setPins takes a list or a function of the stored list, and saves at once, also after the page is gone (Undo). */
export function usePins(world) {
    const key = pinsKey(world);
    const [stored, setStored] = useStore(key, []);
    const pins = useMemo(() => clean(stored), [stored]);
    const setPins = (f) => {
        const next = typeof f === 'function' ? f(unsaved.get(key) ?? clean(readStore(key, []))) : f;
        setStored(next);
        if (JSON.stringify(readStore(key, null)) === JSON.stringify(next)) unsaved.delete(key); else unsaved.set(key, next);
    };
    return [pins, setPins];
}

export const newPinId = () => `pin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Merge imported pins into the list by id (an imported pin replaces one with the same id). */
export function mergePins(list, incoming) {
    const byId = new Map(list.map((p) => [p.id, p]));
    for (const p of incoming) byId.set(p.id, p);
    return [...byId.values()];
}

/** Parse an export file: a list of pins, or { pins: [...] }. Returns { pins, skipped } or throws. */
export function parsePinsFile(text) {
    const j = JSON.parse(text);
    const raw = Array.isArray(j) ? j : Array.isArray(j?.pins) ? j.pins : null;
    if (!raw) throw new Error('No pins in this file.');
    const pins = raw.map(cleanPin).filter(Boolean);
    return {pins, skipped: raw.length - pins.length};
}

export function downloadPins(pins, world) {
    const blob = new Blob([JSON.stringify({
        app: 'Satiscope',
        type: 'pins',
        version: 1,
        world: world || 'default',
        pins
    }, null, 2)], {type: 'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `satiscope-pins-${String(world || 'default').replace(/[^\w-]+/g, '-').toLowerCase()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Add or edit form for a pin. Mount it only while open. */

/* The pin form: a card on the map next to the pin's point (MapPage places it through the canvas), not a dialog, so
   the map stays in view and keeps its size. Escape cancels. */
export function PinForm({pin, editing, onSave, onCancel}) {
    const [form] = Form.useForm();
    const save = () => form.validateFields().then((v) => onSave({
        title: v.title.trim(),
        note: v.note || '',
        ...(v.kind ? {kind: v.kind} : {}) // an area has no Kind field
    })).catch(() => {
    });
    return (
        <Card size="small" className="pinform" role="dialog" aria-label={editing ? 'Edit pin' : 'New pin'}
              title={pin.box ? (editing ? 'Edit area' : 'New area') : editing ? 'Edit pin' : 'New pin'}
              onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                      e.stopPropagation();
                      onCancel();
                  }
              }}
              onContextMenu={withContext([
                  {key: 'save', icon: <CheckOutlined/>, label: editing ? 'Save' : 'Add pin'},
                  {key: 'cancel', icon: <CloseOutlined/>, label: 'Cancel'},
              ], (key) => {
                  if (key === 'save') save(); else onCancel();
              })}
              extra={<Button size="small" type="text" aria-label="Cancel" icon={<CloseOutlined/>} onClick={onCancel}/>}
              actions={[<Flex key="a" justify="flex-end" gap={8} style={{paddingInline: 12}}><Button
                  onClick={onCancel}>Cancel</Button><Button type="primary"
                                                            onClick={save}>{editing ? 'Save' : 'Add pin'}</Button></Flex>]}>
            <div className="sub"
                 style={{marginBottom: 12, marginLeft: 0}}>{cellOf(pin.x, pin.y)} · {fmt(pin.x)} m, {fmt(pin.y)} m
            </div>
            <Form form={form} layout="vertical"
                  initialValues={{title: pin.title || '', note: pin.note || '', kind: pin.kind || 'Note'}}
                  onFinish={save}>
                <Form.Item name="title" label={pin.box ? 'Name' : 'Title'} rules={[{
                    required: true,
                    whitespace: true,
                    message: pin.box ? 'Give the area a name.' : 'Give the pin a title.'
                }]}>
                    <Input autoFocus maxLength={120} placeholder={pin.box ? 'Name of the area' : 'What is here'}
                           onPressEnter={save}/>
                </Form.Item>
                {pin.box ? null : <Form.Item name="kind" label="Kind">
                    <Select options={PIN_KINDS.map((k) => ({
                        value: k,
                        label: <Flex align="center" gap={8}><PinGlyph kind={k}/>{k}</Flex>
                    }))}/>
                </Form.Item>}
                <Form.Item name="note" label="Note" style={{marginBottom: 0}}>
                    <Input.TextArea autoSize={{minRows: 2, maxRows: 6}} maxLength={4000} placeholder="Optional"/>
                </Form.Item>
            </Form>
        </Card>
    );
}

/** The detail card of a selected pin. */
export function PinInfo({pin, onClose, onEdit, onMove, onDelete, tasks}) {
    const movable = !pin.box; // areas and drawings keep their shape: edit or delete and draw again
    return (
        <Card size="small" variant="borderless" className="mapinfo detail"
              title={<Flex align="center" gap={8}><PinGlyph kind={pin.kind}/>{pin.title}</Flex>}
              onContextMenu={withContext([
                  {key: 'edit', icon: <EditOutlined/>, label: 'Edit'},
                  ...(movable ? [{key: 'move', icon: <AimOutlined/>, label: 'Move'}] : []),
                  {key: 'delete', icon: <DeleteOutlined/>, label: 'Delete', danger: true},
                  {type: 'divider'},
                  {key: 'close', icon: <CloseOutlined/>, label: 'Close details'},
              ].filter((i) => canWriteBoard() || i.key === 'close'), (key) => ({edit: onEdit, move: onMove, delete: onDelete, close: onClose})[key]?.())}
              extra={<Button size="small" type="text" aria-label="Close details" icon={<CloseOutlined/>}
                             onClick={onClose}/>}>
            <div className="dlead">
                <div className="dwhere">
                    <Tag>{pin.shape ? 'Drawing' : pin.kind}</Tag>Your {pin.shape ? 'drawing' : pin.box ? 'area' : 'pin'} · {cellOf(pin.x, pin.y)}
                </div>
                {pin.note ? <div className="pinnote">{pin.note}</div> :
                    <div className="sub" style={{marginLeft: 0}}>No note.</div>}
                <div className="facts">
                    <div className="fact">
                        <div className="ktitle">Grid cell</div>
                        <div>{cellOf(pin.x, pin.y)}</div>
                    </div>
                    <div className="fact">
                        <div className="ktitle">Position</div>
                        <div>{fmt(pin.x)} m, {fmt(pin.y)} m</div>
                    </div>
                    <div className="fact">
                        <div className="ktitle">Created</div>
                        <div>{new Date(pin.created).toLocaleString()}</div>
                    </div>
                </div>
            </div>
            {tasks}
            {canWriteBoard() ? <Flex gap={8} wrap style={{marginTop: 12}}>
                <Button size="small" icon={<EditOutlined/>} onClick={onEdit}>Edit</Button>
                {movable ? <Button size="small" icon={<AimOutlined/>} onClick={onMove}>Move</Button> : null}
                <Popconfirm title="Delete this pin?" okText="Delete" cancelText="Keep" onConfirm={onDelete}>
                    <Button size="small" icon={<DeleteOutlined/>}>Delete</Button>
                </Popconfirm>
            </Flex> : null}
        </Card>
    );
}

/** Message with Undo after a pin is deleted (in-app feedback is a message, max 3). */
export function usePinUndo() {
    const {message: msg} = AntApp.useApp();
    return (pin, undo) => {
        const mk = `pin-del-${pin.id}`;
        msg.info({
            key: mk,
            duration: 6,
            content: <span><b>Pin deleted.</b> {pin.title} <Button size="small" type="link" onClick={() => {
                undo();
                msg.destroy(mk);
            }}>Undo</Button></span>
        });
    };
}
