// Map drawings: rectangles, ellipses, lines, arrows and text boxes. They live in the pins store (sc-pins-<world>) as pins with
// a `shape`, so they export, import and take tasks like any pin, but they have their own Drawings layer.
//   shape: 'rect' | 'ellipse' | 'line' | 'arrow' | 'text'
//   box: [x0, y0, x1, y1] in metres (a line or arrow keeps its start and end in this order); x, y: the point the card anchors to
//   title: the name on a plate (text boxes: the text itself); color, dash, fill, size ('s' | 'm' | 'l', text boxes)
import {useState} from 'react';
import {Button, Card, Flex, Form, Input, Segmented} from 'antd';
import {CheckOutlined, CloseOutlined} from '@ant-design/icons';
import {withContext} from '../contextmenu.jsx';
import {textStays} from './zoom.js';
import {C} from '../theme.js';

/* Five muted colours that are not the attention orange or the problem red, plus the app's white. */
export const DRAW_COLORS = [['White', C.text], ['Grey', C.text3], ['Blue', '#8fa8c8'], ['Yellow', '#e3c04d'], ['Green', '#2f9e6a']];
export const SHAPE_NAMES = {rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', text: 'Text box'};
const FONT = {s: 12, m: 15, l: 19};
const measure = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;

const colorOf = (p) => (DRAW_COLORS.some(([, c]) => c === p.color) ? p.color : C.text);

function plate(ctx, text, x, y, col, size) {
    ctx.font = `500 ${size}px Roboto, sans-serif`;
    ctx.textBaseline = 'middle';
    const lines = text.split('\n');
    const lh = size + 5;
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14;
    const h = lines.length * lh + 6;
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = C.ground;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 4);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (col) {
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = col;
        ctx.stroke();
    }
    ctx.fillStyle = C.text;
    lines.forEach((l, i) => ctx.fillText(l, x + 7, y + 3 + lh * i + lh / 2));
    return [w, h];
}

/** The resize handles of a selected rectangle, ellipse, line or arrow, in screen px: four corners, or the two ends. */
export function handlesOf(p, sx, sy) {
    if (!p.box || !p.shape || p.shape === 'text') return [];
    const [x0, y0, x1, y1] = p.box;
    if (p.shape === 'line' || p.shape === 'arrow') return [[sx(x0), sy(y0)], [sx(x1), sy(y1)]];
    return [[sx(x0), sy(y0)], [sx(x1), sy(y0)], [sx(x1), sy(y1)], [sx(x0), sy(y1)]];
}

/** The new box when handle `i` of `p` is dragged to world position (wx, wy). */
export function resizedBox(p, i, wx, wy) {
    const b = [...p.box];
    if (p.shape === 'line' || p.shape === 'arrow') {
        if (i === 0) {
            b[0] = wx;
            b[1] = wy;
        } else {
            b[2] = wx;
            b[3] = wy;
        }
        return b;
    }
    b[i === 0 || i === 3 ? 0 : 2] = wx;
    b[i === 0 || i === 1 ? 1 : 3] = wy;
    return b;
}

/** Draws one drawing. sx/sy map metres to screen px; `on` is selected or ringed (orange); `handles` draws the resize handles; `quiet` (zoomed out) leaves your labels out. */
export function drawShapePin(ctx, p, {sx, sy, on, handles, quiet}) {
    if (quiet && !on && p.shape === 'text' && !textStays(p)) return;
    const col = on ? C.orange : colorOf(p);
    const [a, b, c, d] = p.box ? [sx(p.box[0]), sy(p.box[1]), sx(p.box[2]), sy(p.box[3])] : [sx(p.x), sy(p.y), sx(p.x), sy(p.y)];
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(p.dash ? [8, 5] : []);
    ctx.lineWidth = on ? 2.6 : 1.9;
    ctx.strokeStyle = col;
    if (p.shape === 'rect' || p.shape === 'ellipse') {
        const x0 = Math.min(a, c);
        const y0 = Math.min(b, d);
        const w = Math.abs(c - a);
        const h = Math.abs(d - b);
        ctx.beginPath();
        if (p.shape === 'rect') ctx.rect(x0, y0, w, h); else ctx.ellipse(x0 + w / 2, y0 + h / 2, w / 2, h / 2, 0, 0, 6.2832);
        if (p.fill) {
            ctx.globalAlpha = 0.1;
            ctx.fillStyle = col;
            ctx.fill();
            ctx.globalAlpha = 1;
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (p.title && (!quiet || on)) plate(ctx, p.title, x0, y0 - 22, null, 12);
    } else if (p.shape === 'line' || p.shape === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(a, b);
        ctx.lineTo(c, d);
        ctx.stroke();
        ctx.setLineDash([]);
        if (p.shape === 'arrow') {
            const t = Math.atan2(d - b, c - a);
            ctx.beginPath();
            ctx.moveTo(c, d);
            ctx.lineTo(c - 12 * Math.cos(t - 0.45), d - 12 * Math.sin(t - 0.45));
            ctx.lineTo(c - 12 * Math.cos(t + 0.45), d - 12 * Math.sin(t + 0.45));
            ctx.closePath();
            ctx.fillStyle = col;
            ctx.fill();
        }
        if (p.title && (!quiet || on)) plate(ctx, p.title, (a + c) / 2 + 6, (b + d) / 2 - 22, null, 12);
    } else {
        const [w, h] = plate(ctx, p.title || 'Text', a, b, col, FONT[p.size] || 15);
        if (on) {
            ctx.strokeStyle = C.orange;
            ctx.lineWidth = 2.4;
            ctx.strokeRect(a - 3, b - 3, w + 6, h + 6);
        }
    }
    ctx.restore();
    if (handles) for (const [hx, hy] of handlesOf(p, sx, sy)) {
        ctx.fillStyle = C.text;
        ctx.strokeStyle = C.ground;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.rect(hx - 4.5, hy - 4.5, 9, 9);
        ctx.fill();
        ctx.stroke();
    }
}

/** Does a click at screen (px, py) hit this drawing: its outline (6 px band), its name plate, or the whole text box. */
export function hitShapePin(p, px, py, {sx, sy}, segDist) {
    const [a, b, c, d] = p.box ? [sx(p.box[0]), sy(p.box[1]), sx(p.box[2]), sy(p.box[3])] : [sx(p.x), sy(p.y), sx(p.x), sy(p.y)];
    if (p.shape === 'text') {
        measure.font = `500 ${FONT[p.size] || 15}px Roboto, sans-serif`;
        const lines = (p.title || 'Text').split('\n');
        const lh = (FONT[p.size] || 15) + 5;
        const w = Math.max(...lines.map((l) => measure.measureText(l).width)) + 14;
        return px >= a && px <= a + w && py >= b && py <= b + lines.length * lh + 6;
    }
    if (p.shape === 'line' || p.shape === 'arrow') return segDist(px, py, a, b, c, d) <= 6;
    const x0 = Math.min(a, c);
    const y0 = Math.min(b, d);
    const x1 = Math.max(a, c);
    const y1 = Math.max(b, d);
    if (p.shape === 'ellipse') {
        const rx = (x1 - x0) / 2 || 1;
        const ry = (y1 - y0) / 2 || 1;
        const dx = (px - x0 - rx) / rx;
        const dy = (py - y0 - ry) / ry;
        return Math.abs(Math.hypot(dx, dy) - 1) * Math.min(rx, ry) <= 6;
    }
    const outer = px >= x0 - 6 && px <= x1 + 6 && py >= y0 - 6 && py <= y1 + 6;
    const inner = px > x0 + 6 && px < x1 - 6 && py > y0 + 6 && py < y1 - 6;
    return outer && !inner;
}

/** Icon-ish preview of a colour swatch row. */
function Swatches({value, onChange}) {
    return (
        <Flex gap={8} role="radiogroup" aria-label="Colour">
            {DRAW_COLORS.map(([name, col]) => (
                <button key={col} type="button" role="radio" aria-checked={value === col} aria-label={name} title={name}
                        onClick={() => onChange(col)}
                        style={{
                            width: 24,
                            height: 24,
                            borderRadius: 4,
                            border: `1px solid ${C.line}`,
                            background: col,
                            cursor: 'pointer',
                            padding: 0,
                            outline: value === col ? `2px solid ${C.text}` : 'none',
                            outlineOffset: 2
                        }}/>
            ))}
        </Flex>
    );
}

/** The form for a new or edited drawing: a card on the map beside it, like the pin form. Mount it only while open. */
export function DrawForm({pin, editing, onSave, onCancel}) {
    const [form] = Form.useForm();
    const [color, setColor] = useState(colorOf(pin));
    const isText = pin.shape === 'text';
    const solid = pin.shape === 'rect' || pin.shape === 'ellipse';
    const save = () => form.validateFields().then((v) => onSave({
        title: (v.title || '').trim(),
        color,
        dash: v.dash === 'dashed',
        fill: v.fill === 'light',
        size: v.size || 'm',
        note: pin.note || ''
    })).catch(() => {
    });
    const name = SHAPE_NAMES[pin.shape] || 'Drawing';
    return (
        <Card size="small" className="pinform" role="dialog"
              aria-label={`${editing ? 'Edit' : 'New'} ${name.toLowerCase()}`}
              title={`${editing ? 'Edit' : 'New'} ${name.toLowerCase()}`}
              onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                      e.stopPropagation();
                      onCancel();
                  }
              }}
              onContextMenu={withContext([{key: 'save', icon: <CheckOutlined/>, label: 'Save'}, {
                  key: 'cancel',
                  icon: <CloseOutlined/>,
                  label: 'Cancel'
              }], (key) => {
                  if (key === 'save') save(); else onCancel();
              })}
              extra={<Button size="small" type="text" aria-label="Cancel" icon={<CloseOutlined/>} onClick={onCancel}/>}
              actions={[<Flex key="a" justify="flex-end" gap={8} style={{paddingInline: 12}}><Button
                  onClick={onCancel}>Cancel</Button><Button type="primary" onClick={save}>Save</Button></Flex>]}>
            <Form form={form} layout="vertical" initialValues={{
                title: pin.title || '',
                dash: pin.dash ? 'dashed' : 'solid',
                fill: pin.fill ? 'light' : 'none',
                size: pin.size || 'm'
            }}>
                {isText ? (
                    <Form.Item name="title" label="Text"
                               rules={[{required: true, whitespace: true, message: 'Write something.'}]}>
                        <Input.TextArea autoFocus autoSize={{minRows: 2, maxRows: 6}} maxLength={500}
                                        placeholder="What the box says"/>
                    </Form.Item>
                ) : (
                    <Form.Item name="title" label="Name (optional)"><Input autoFocus maxLength={80}
                                                                           placeholder="Shown on the drawing"
                                                                           onPressEnter={save}/></Form.Item>
                )}
                {isText ? <Form.Item name="size" label="Size"><Segmented
                    options={[{value: 's', label: 'Small'}, {value: 'm', label: 'Medium'}, {
                        value: 'l',
                        label: 'Large'
                    }]}/></Form.Item> : (
                    <>
                        <Form.Item name="dash" label="Line"><Segmented options={[{value: 'solid', label: 'Solid'}, {
                            value: 'dashed',
                            label: 'Dashed'
                        }]}/></Form.Item>
                        {solid ? <Form.Item name="fill" label="Fill"><Segmented
                            options={[{value: 'none', label: 'None'}, {
                                value: 'light',
                                label: 'Light'
                            }]}/></Form.Item> : null}
                    </>
                )}
                <Form.Item label="Colour" style={{marginBottom: 0}}><Swatches value={color}
                                                                              onChange={setColor}/></Form.Item>
            </Form>
        </Card>
    );
}
