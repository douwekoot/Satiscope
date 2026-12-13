// What a friend sees when the host's share stops answering (mock-up host-stopped): 'stopped' offers Try again,
// 'rejected' (a 401: revoked, expired or opened on a fourth device) does not, since the same cookie fails again.
import {Button} from 'antd';
import {C} from './theme.js';
import logoUrl from '../logo.svg';

const PLUG = ['M20 16l-4 4', 'M7 12l5 5l-1.5 1.5a3.536 3.536 0 1 1 -5 -5l1.5 -1.5z', 'M17 12l-5 -5l1.5 -1.5a3.536 3.536 0 1 1 5 5l-1.5 1.5z',
    'M3 21l2.5 -2.5', 'M18.5 5.5l2.5 -2.5', 'M10 11l-2 2', 'M13 14l-2 2', 'M16 16l4 4'];

const TEXT = {
    stopped: {title: 'Sharing stopped', body: 'The host turned sharing off, closed Satiscope, or the connection dropped.'},
    rejected: {title: 'This link no longer works', body: 'It expired, was revoked, or was opened on another device. Ask the host for a new link.'},
};

export default function GuestEnded({kind, world, updatedAt, onRetry, retrying}) {
    const t = TEXT[kind];
    const time = updatedAt ? new Date(updatedAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}) : null;
    const fact = {fontSize: 12, color: C.text3, marginBottom: 2};
    return (
        <main style={{minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: C.ground}}>
            <section aria-labelledby="guest-ended" style={{
                width: '100%', maxWidth: 440, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6,
                padding: 24, display: 'flex', flexDirection: 'column', gap: 16,
            }}>
                <div style={{display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 600, color: C.text}}>
                    <img src={logoUrl} width="24" height="24" alt=""/>
                    <span>Satiscope</span>
                </div>
                <div style={{display: 'flex', alignItems: 'center', gap: 10}}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.text3} strokeWidth="2" strokeLinecap="round"
                         strokeLinejoin="round" aria-hidden="true">{PLUG.map((d) => <path key={d} d={d}/>)}</svg>
                    <h1 id="guest-ended" style={{margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text}}>{t.title}</h1>
                </div>
                <p style={{margin: 0, color: C.text2}}>{t.body}</p>
                {kind === 'stopped' && (world || time) ? (
                    <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, padding: 12, background: C.raised, border: `1px solid ${C.border}`, borderRadius: 4}}>
                        {world ? <div><div style={fact}>World</div><div>{world}</div></div> : <div/>}
                        {time ? <div><div style={fact}>Last updated</div><div style={{fontVariantNumeric: 'tabular-nums'}}>{time}</div></div> : null}
                    </div>
                ) : null}
                {kind === 'stopped' ? (
                    <div style={{display: 'flex', justifyContent: 'flex-end'}}>
                        <Button type="primary" loading={retrying} onClick={onRetry}>Try again</Button>
                    </div>
                ) : null}
            </section>
        </main>
    );
}
