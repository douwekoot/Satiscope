// Rail block on a shared page: whose factory it is, what you may do, and how the data arrives. Collapsed rail: the icon,
// with the same text in a tooltip.
import {Tooltip} from 'antd';
import {ShareAltOutlined} from '@ant-design/icons';
import {useCompanion} from './companion.jsx';
import {C} from './theme.js';

export default function GuestNote({collapsed}) {
    const c = useCompanion();
    if (!c.guest) return null;
    const world = c.status?.health?.world;
    const lines = [
        c.guest.scope === 'board' ? 'You can edit Work' : 'View only',
        c.polling ? 'Updates every 3 s' : !c.connected ? 'Connecting' : null,
    ].filter(Boolean);
    const title = world || 'Shared factory';
    return (
        <Tooltip title={collapsed ? [title, ...lines].join(', ') : null} placement="right">
            <div className="guestnote" role="note" aria-label="Shared with you" tabIndex={collapsed ? 0 : undefined}
                 style={{display: 'flex', gap: 10, alignItems: 'flex-start', justifyContent: collapsed ? 'center' : 'flex-start', padding: collapsed ? '10px 0' : '10px 16px', borderTop: `1px solid ${C.border}`, color: C.text2, fontSize: 12}}>
                <ShareAltOutlined aria-hidden="true" style={{fontSize: 14, marginTop: 2}}/>
                {collapsed ? null : (
                    <div style={{minWidth: 0}}>
                        <div style={{color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{title}</div>
                        {lines.map((l) => <div key={l}>{l}</div>)}
                    </div>
                )}
            </div>
        </Tooltip>
    );
}
