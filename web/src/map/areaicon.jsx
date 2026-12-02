// Detail by zoom, the React side: the saved map settings (`sc-map-detail`, set on Settings), your area icons per world
// (`sc-area-icons-<world>`) and the window that edits one (opened from an area's card on the map).
import {useEffect, useMemo, useRef, useState} from 'react';
import {Button, ColorPicker, Flex, Input, Modal, Segmented, Tooltip} from 'antd';
import {useStore} from '../store.js';
import {DETAIL0, mergeDetail} from './zoom.js';
import {
    ICON_ASSETS,
    ICON_COLORS,
    ICON_KINDS,
    ICON_SYMBOLS,
    defaultIcon,
    drawAreaIcon,
    iconFor,
    initials,
    withIcon
} from './areaicons.js';
import {Tabler} from '../tabler.jsx';

export function useMapDetail() {
    const [saved, setSaved] = useStore('sc-map-detail', DETAIL0);
    const detail = useMemo(() => mergeDetail(saved), [saved]);
    return [detail, setSaved];
}

export function useAreaIcons(world) {
    const [list, setList] = useStore(`sc-area-icons-${world || 'default'}`, []);
    return [list, (area, icon) => setList(withIcon(list, area, icon))];
}

/* The icon as the map draws it. */
function Preview({icon, images, size}) {
    const ref = useRef(null);
    useEffect(() => {
        const cv = ref.current;
        const dpr = window.devicePixelRatio || 1;
        cv.width = (size + 4) * dpr;
        cv.height = (size + 4) * dpr;
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawAreaIcon(ctx, size / 2 + 2, size / 2 + 2, size, icon, images);
    });
    return <canvas ref={ref} aria-hidden="true" style={{width: size + 4, height: size + 4}}/>;
}

const Pick = ({on, label, onClick, children}) => (
    <Tooltip title={label}>
        <Button className="iconpick" aria-label={label} aria-pressed={on} onClick={onClick}>{children}</Button>
    </Tooltip>
);

function Colors({label, value, onChange}) {
    return (
        <div>
            <div className="ktitle">{label}</div>
            <Flex gap={8} wrap align="center">
                {ICON_COLORS.map((c) => <Button key={c} className="iconswatch" aria-label={`${label} ${c}`}
                                                aria-pressed={value.toLowerCase() === c} style={{background: c}}
                                                onClick={() => onChange(c)}/>)}
                <ColorPicker value={value} disabledAlpha aria-label={`${label}, custom`}
                             onChangeComplete={(c) => onChange(c.toHexString())}/>
            </Flex>
        </div>
    );
}

/* Which segment an icon belongs to: letters that are all digits are a number. */
const kindOf = (ic) => (ic.k === 'letters' && /^\d+$/.test(ic.v) ? 'number' : ic.k);

export function AreaIconModal({area, open, onClose, list, onSave, images}) {
    const [icon, setIcon] = useState(null);
    const [kind, setKind] = useState('letters');
    const [text, setText] = useState('');
    const load = (ic) => {
        setIcon(ic);
        setKind(kindOf(ic));
        setText(ic.k === 'letters' ? ic.v : '');
    };
    useEffect(() => {
        if (open && area) load(iconFor(list, area));
    }, [open, area?.id]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!area || !icon) return null;

    const patch = (p) => setIcon({...icon, ...p});
    const pickKind = (k) => {
        setKind(k);
        if (k === 'asset') patch({k, v: ICON_ASSETS.includes(icon.v) ? icon.v : ICON_ASSETS[0]});
        else if (k === 'symbol') patch({k, v: ICON_SYMBOLS.some(([s]) => s === icon.v) ? icon.v : ICON_SYMBOLS[0][0]});
        else {
            const v = k === 'number' ? '1' : initials(area.name);
            setText(v);
            patch({k: 'letters', v});
        }
    };
    const typed = (raw) => {
        const v = kind === 'number' ? raw.replace(/\D/g, '').slice(0, 3) : raw.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase();
        setText(v);
        if (v) patch({k: 'letters', v});
    };
    const save = () => {
        const d = defaultIcon(area);
        onSave(area, ['k', 'v', 'bg', 'fg'].every((x) => d[x] === icon[x]) ? null : icon);
        onClose();
    };

    return (
        <Modal open={open} onCancel={onClose} centered width={440} title={`Icon for ${area.name}`}
               footer={<Flex justify="flex-end" gap={8}>
                   <Button onClick={() => load(defaultIcon(area))} style={{marginRight: 'auto'}}>Reset to default</Button>
                   <Button type="text" onClick={onClose}>Cancel</Button>
                   <Button type="primary" onClick={save} disabled={kind !== 'asset' && kind !== 'symbol' && !text}>Save icon</Button>
               </Flex>}>
            <Flex vertical gap={16}>
                <Flex gap={16} align="center">
                    <Preview icon={icon} images={images} size={48}/>
                    <Preview icon={icon} images={images} size={30}/>
                </Flex>
                <Segmented block value={kind} onChange={pickKind} aria-label="Icon type"
                           options={ICON_KINDS.map(([value, label]) => ({value, label}))}/>
                {kind === 'asset' ? <Flex gap={8} wrap>{ICON_ASSETS.map((n) => <Pick key={n} label={n} on={icon.v === n}
                                                                                     onClick={() => patch({v: n})}>
                    {images?.get(n) ? <img src={images.get(n).src} alt="" width="22" height="22"/> : initials(n)}</Pick>)}
                </Flex> : null}
                {kind === 'symbol' ? <Flex gap={8} wrap>{ICON_SYMBOLS.map(([v, label]) => <Pick key={v} label={label}
                                                                                              on={icon.v === v}
                                                                                              onClick={() => patch({v})}>
                    <Tabler name={v} size={20}/></Pick>)}</Flex> : null}
                {kind === 'letters' || kind === 'number' ? <Input value={text} onChange={(e) => typed(e.target.value)}
                                                                  onPressEnter={() => text && save()}
                                                                  inputMode={kind === 'number' ? 'numeric' : 'text'}
                                                                  aria-label={kind === 'number' ? 'Number, up to 3 digits' : 'Letters, up to 2'}
                                                                  placeholder={kind === 'number' ? 'Up to 3 digits' : 'Up to 2 letters'}
                                                                  style={{width: 160}}/> : null}
                <Colors label="Background" value={icon.bg} onChange={(bg) => patch({bg})}/>
                <Colors label="Text and symbol" value={icon.fg} onChange={(fg) => patch({fg})}/>
            </Flex>
        </Modal>
    );
}
