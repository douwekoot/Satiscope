// The strip a friend sees under the page title: whose factory it is, what the link allows, and how the data arrives.
import {Flex, Tag} from 'antd';
import {useCompanion} from './companion.jsx';
import {C} from './theme.js';

export default function GuestBar() {
    const c = useCompanion();
    if (!c.guest) return null;
    const world = c.status?.health?.world;
    const can = c.guest.scope === 'board' ? 'view the factory and edit Work' : 'view the factory';
    const state = c.polling
        ? {label: 'Updates every 3 s', glyph: <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.5l4.5 9h-9z" fill="none" stroke="currentColor" strokeWidth="1.4"/></svg>}
        : c.connected
            ? {label: 'Live', glyph: <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.5" fill="currentColor"/></svg>}
            : {label: 'Connecting', glyph: <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>};
    return (
        <Flex align="center" gap={12} wrap style={{background: C.raised, border: `1px solid ${C.border}`, borderRadius: 4, padding: '6px 12px', margin: '0 0 12px', color: C.text2}}>
            <span style={{flex: 1, minWidth: 0}}>{world ? `${world}, shared by the host. ` : 'Shared by the host. '}You can {can}.</span>
            <Tag icon={state.glyph} bordered style={{display: 'inline-flex', alignItems: 'center', gap: 6, margin: 0}}>{state.label}</Tag>
        </Flex>
    );
}
