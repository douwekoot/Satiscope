// Settings > Display > Animations (`sc-motion`): off while the window is not focused (default), always off, or always
// on. `no-motion` on <html> stops every CSS animation and transition (styles.css).
import {useEffect, useState} from 'react';
import {useStore} from './store.js';

export const MOTION0 = 'unfocused';
export const MOTION_OPTIONS = [
    {value: 'unfocused', label: 'Off when not focused'},
    {value: 'off', label: 'Always off'},
    {value: 'on', label: 'Always on'},
];

export const useMotion = () => useStore('sc-motion', MOTION0);

/** `overlay`: the minimap window never takes focus, so only "Always off" stops it. */
export function Motion({overlay}) {
    const [mode] = useMotion();
    const [focused, setFocused] = useState(() => document.hasFocus());
    useEffect(() => {
        let t = 0;
        // Checked a tick later: focus moving into an embedded frame also blurs the window.
        const check = () => {
            clearTimeout(t);
            t = setTimeout(() => setFocused(document.hasFocus()));
        };
        window.addEventListener('focus', check);
        window.addEventListener('blur', check);
        check();
        return () => {
            clearTimeout(t);
            window.removeEventListener('focus', check);
            window.removeEventListener('blur', check);
        };
    }, []);
    const still = mode === 'off' || (mode !== 'on' && !overlay && !focused);
    useEffect(() => {
        document.documentElement.classList.toggle('no-motion', still);
    }, [still]);
    return null;
}
