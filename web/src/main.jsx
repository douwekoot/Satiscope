import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.jsx';
import logoUrl from '../logo.svg';
import {tablerPaths} from './tabler.jsx';
import './notitles.js';

createRoot(document.getElementById('root')).render(<StrictMode><App/></StrictMode>);

// Inside the desktop app the window has no frame (electron/main.cjs, frame: false): this bar is the title bar, with
// Satiscope's own minimise, maximise and close. They ask the app by navigating to /__window/<action>, which
// electron/main.cjs catches and cancels (no preload, no IPC). The bar drags the window; a double-click maximises.
if (/Electron\//.test(navigator.userAgent) && !window.location.hash.startsWith('#/overlay')) {
    document.documentElement.classList.add('electron');
    const bar = document.getElementById('titlebar');
    bar.hidden = false;
    const icon = (name) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${tablerPaths(name).map((d) => `<path d="${d}"/>`).join('')}</svg>`;
    bar.innerHTML = `<img src="${logoUrl}" width="16" height="16" alt=""/><span class="tbname">Satiscope</span>
        <button type="button" class="tbback" aria-keyshortcuts="Alt+ArrowLeft" hidden>${icon('arrow-left')}Back to your factory</button>
        <span class="tbshared" role="status"><b></b><span></span></span><span class="tbfill"></span>
        <div class="tbcaps">
            <button type="button" data-act="minimize" aria-label="Minimise">${icon('minus')}</button>
            <button type="button" data-act="maximize" aria-label="Maximise">${icon('square')}</button>
            <button type="button" data-act="close" class="tbclose" aria-label="Close">${icon('x')}</button>
        </div>`;
    const act = (a) => window.location.assign(`/__window/${a}`);
    bar.querySelectorAll('button[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
    bar.addEventListener('dblclick', (e) => {
        if (!e.target.closest('button')) act('maximize');
    });
    // A friend's factory lies over the app, below this bar (electron/sharedwin.cjs). The bar says whose it is and where
    // it comes from. Both are a stranger's words: text only, never HTML.
    const back = bar.querySelector('.tbback');
    const [sharedName, sharedHost] = bar.querySelector('.tbshared').children;
    back.addEventListener('click', () => act('leave'));
    const shared = () => {
        const view = window.satiscopeShared?.view;
        document.documentElement.classList.toggle('sharedopen', !!view);
        back.hidden = !view;
        sharedName.textContent = view?.name ?? '';
        sharedHost.textContent = view?.host ?? '';
    };
    window.addEventListener('satiscope-shared', shared);
    shared();
    // Maximised fills the work area: show the restore icon then.
    const maxBtn = bar.querySelector('[data-act="maximize"]');
    const sync = () => {
        const max = window.outerWidth >= screen.availWidth && window.outerHeight >= screen.availHeight;
        maxBtn.innerHTML = icon(max ? 'squares' : 'square');
        maxBtn.setAttribute('aria-label', max ? 'Restore' : 'Maximise');
    };
    window.addEventListener('resize', sync);
    sync();
}
