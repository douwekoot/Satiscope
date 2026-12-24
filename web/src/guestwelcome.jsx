// First visit by the address alone (no invite link): what this page can do, then the factory.
import {Button} from 'antd';
import {C} from './theme.js';
import logoUrl from '../logo.svg';

export default function GuestWelcome({world, scope, onOpen}) {
    const edit = scope === 'board';
    return (
        <main style={{minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: C.ground}}>
            <section aria-labelledby="guest-welcome" style={{
                width: '100%', maxWidth: 440, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6,
                padding: 24, display: 'flex', flexDirection: 'column', gap: 16,
            }}>
                <div style={{display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 600, color: C.text}}>
                    <img src={logoUrl} width="24" height="24" alt=""/>
                    <span>Satiscope</span>
                </div>
                <h1 id="guest-welcome" style={{margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text}}>{world || 'Shared factory'}</h1>
                <p style={{margin: 0, color: C.text2}}>
                    {edit ? 'You can view the factory and edit Work. Your changes are signed Guest.' : 'You can view the factory. Nothing can be changed.'}
                </p>
                <p style={{margin: 0, color: C.text2}}>
                    Some features only work with a friend link from the host, such as {edit ? 'your own name on changes' : 'editing Work'} and seeing what players carry.
                </p>
                <div style={{display: 'flex', justifyContent: 'flex-end'}}>
                    <Button type="primary" onClick={onOpen}>View factory</Button>
                </div>
            </section>
        </main>
    );
}
