// Right-click menu for the whole app: an Ant Dropdown opened at the pointer in place of the browser's own menu.
// Elements add their own actions with withContext(items, onSelect) on onContextMenu: the groups of every element
// under the pointer are listed innermost first (a task, then its phase). Only when none is under the pointer does
// the menu show the app-wide items: Refresh data, Copy link to this page, Go to. The browser menu stays on text fields, selected text, the map canvas and with
// Shift held.
import {useEffect, useMemo, useRef, useState} from 'react';
import {App as AntApp, Dropdown} from 'antd';
import {AppstoreOutlined, LinkOutlined, ReloadOutlined} from '@ant-design/icons';

const KEEP_NATIVE = 'input, textarea, select, [contenteditable="true"], canvas, .ant-dropdown, .ant-select-dropdown, .ant-modal, .ant-drawer';

/* onContextMenu handler for an element: items are Ant menu items, onSelect(key) gets the item's own key. React runs
   this before the document listener below, so the groups are collected on the native event. */
export const withContext = (items, onSelect) => (e) => {
    const ev = e.nativeEvent;
    (ev.__scGroups ||= []).push({items, onSelect});
};

const prefixKeys = (items, p) => items.map((it) => (it.type === 'divider' ? it : {
    ...it,
    key: p + it.key, ...(it.children ? {children: prefixKeys(it.children, p)} : {})
}));

export default function AppContextMenu({page, pages, go, refresh}) {
    const {message} = AntApp.useApp();
    const [at, setAt] = useState(null); // { x, y, groups } while open
    const groupsRef = useRef([]);

    useEffect(() => {
        const open = (e) => {
            if (e.shiftKey || e.target.closest?.(KEEP_NATIVE) || window.getSelection()?.toString()) {
                setAt(null);
                return;
            }
            e.preventDefault();
            setAt({x: e.clientX, y: e.clientY, groups: e.__scGroups || []});
        };
        const close = () => setAt(null);
        document.addEventListener('contextmenu', open);
        window.addEventListener('blur', close);
        window.addEventListener('resize', close);
        window.addEventListener('scroll', close, true);
        return () => {
            document.removeEventListener('contextmenu', open);
            window.removeEventListener('blur', close);
            window.removeEventListener('resize', close);
            window.removeEventListener('scroll', close, true);
        };
    }, []);

    const groups = at?.groups ?? groupsRef.current;
    if (at) groupsRef.current = at.groups;
    // An element with its own options gets only those; the app-wide items show on plain background.
    const own = groups.flatMap((g, i) => [...(i ? [{type: 'divider'}] : []), ...prefixKeys(g.items.filter((x) => x), `g${i}:`)]);
    const items = useMemo(() => own.length ? own : [
        {key: 'refresh', icon: <ReloadOutlined/>, label: 'Refresh data'},
        {key: 'link', icon: <LinkOutlined/>, label: 'Copy link to this page'},
        {type: 'divider'},
        {
            key: 'goto',
            icon: <AppstoreOutlined/>,
            label: 'Go to',
            children: pages.map((p) => ({key: `go:${p.key}`, icon: p.icon, label: p.label, disabled: p.key === page}))
        },
    ], [groups, pages, page]);

    const onClick = async ({key}) => {
        setAt(null);
        const m = key.match(/^g(\d+):(.*)$/);
        if (m) {
            groups[+m[1]]?.onSelect(m[2]);
            return;
        }
        if (key === 'refresh') refresh?.();
        else if (key === 'link') {
            try {
                await navigator.clipboard.writeText(window.location.href);
                message.success('Link copied.');
            } catch {
                message.error('Could not copy the link.');
            }
        } else if (key.startsWith('go:')) go(key.slice(3));
    };

    return (
        <Dropdown open={!!at} onOpenChange={(o) => {
            if (!o) setAt(null);
        }} trigger={['contextMenu']} placement="bottomLeft" destroyOnHidden
                  menu={{items, onClick, selectable: false}}>
            <span aria-hidden="true" style={{
                position: 'fixed',
                left: at?.x ?? -10,
                top: at?.y ?? -10,
                width: 1,
                height: 1,
                pointerEvents: 'none'
            }}/>
        </Dropdown>
    );
}
