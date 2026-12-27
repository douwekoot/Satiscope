// What the docs pages do in the browser: search, the chapter being read, and tables that scroll.
// Everything else works without this file.
import {search, snippet} from './search.js';

const $ = (q) => document.querySelector(q);
const make = (tag, text = '', name = '') => Object.assign(document.createElement(tag), {textContent: text, className: name});

/* Search */
const dialog = $('#search');
const opener = $('.find');
const input = dialog.querySelector('input');
const list = dialog.querySelector('ul');
const status = dialog.querySelector('[role=status]');
let index = null;
let loading = null;

const load = () => loading ??= fetch(new URL('search.json', import.meta.url)).then((r) => {
    if (!r.ok) throw new Error(r.status);
    return r.json();
}).then((all) => {
    index = all;
}, () => {
    loading = null; // the next key tries again
});

async function show() {
    const query = input.value.trim();
    if (query && !index) await load();
    if (query !== input.value.trim()) return; // typed on while it loaded
    const found = query && index ? search(index, query) : [];
    list.replaceChildren(...found.map((e) => {
        const a = make('a');
        a.href = new URL(e.url, import.meta.url);
        const text = make('span', '', 'text');
        text.append(...snippet(e.text, query).map(([part, match]) => make(match ? 'mark' : 'span', part)));
        a.append(make('span', e.title, 'title'));
        if (e.title !== e.page) a.append(' ', make('span', e.page, 'page'));
        a.append(' ', text);
        const li = make('li');
        li.append(a);
        return li;
    }));
    list.scrollTop = 0;
    status.textContent = !query ? ''
        : !index ? 'The search could not load. Check your connection.'
            : found.length ? `${found.length} result${found.length === 1 ? '' : 's'}`
                : `Nothing found for “${query}”.`;
}

function open() {
    if (dialog.open) return;
    dialog.showModal();
    input.select();
    load().then(show);
}

opener.hidden = false;
opener.addEventListener('click', open);
input.addEventListener('input', show);
dialog.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await show();
    list.querySelector('a')?.click();
});
dialog.addEventListener('click', (e) => {
    // A click beside the panel, or on a result (which can be on this same page), closes it.
    if (e.target === dialog || (e.target.closest('li a') && !e.ctrlKey && !e.metaKey && !e.shiftKey)) dialog.close();
});
dialog.addEventListener('keydown', (e) => {
    const step = {ArrowDown: 1, ArrowUp: -1}[e.key];
    if (!step) return;
    const stops = [input, ...list.querySelectorAll('a')];
    const to = stops[stops.indexOf(document.activeElement) + step];
    if (!to) return;
    e.preventDefault();
    to.focus();
});
addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, [contenteditable]');
    if ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        open();
    }
});

/* A table is a stop for the Tab key only while it scrolls */
const tables = [...document.querySelectorAll('.table')];
const measure = () => tables.forEach((t) => t.scrollWidth > t.clientWidth ? t.setAttribute('tabindex', '0') : t.removeAttribute('tabindex'));
addEventListener('resize', measure);
document.fonts.ready.then(measure);

/* "On this page" marks the chapter being read */
let links, heads;
const collect = () => {
    links = [...document.querySelectorAll('.toc a')];
    heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
    links.forEach((a) => a.addEventListener('click', () => setTimeout(pick)));
};
let picked = null; // a clicked or linked chapter holds until the page scrolls on
const mark = () => {
    if (picked && Math.abs(scrollY - picked.y) > 2) picked = null;
    // The reading line sits under the bar and slides down over the last screenful, so short closing chapters get their turn.
    const max = document.documentElement.scrollHeight - innerHeight, zone = Math.min(max, innerHeight);
    const end = zone > 0 ? Math.max(0, 1 - (max - scrollY) / zone) : 0;
    const low = heads.length ? heads.at(-1).getBoundingClientRect().top + scrollY - max : 0; // where the last one stops
    const line = 120 + end * Math.max(0, low - 120);
    const at = picked ? picked.i : heads.findLastIndex((h) => h.getBoundingClientRect().top <= line);
    links.forEach((a, i) => i === at ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current'));
};
const pick = () => {
    const i = links.findIndex((a) => a.hash === location.hash);
    picked = i < 0 ? null : {i, y: scrollY};
    mark();
};
addEventListener('scroll', mark, {passive: true});
addEventListener('resize', mark);
addEventListener('hashchange', pick);
addEventListener('load', () => requestAnimationFrame(pick));
collect();

/* Releases: versions published since this page was built. Without an answer from GitHub the page stays as it was built. */
const main = document.querySelector('main[data-releases]');
if (main) {
    try {
        const {API, HEADERS, releases, stamp, html, toc} = await import('./releases.js');
        const r = await fetch(API, {headers: HEADERS, signal: AbortSignal.timeout(10000)});
        const list = r.ok ? releases(await r.json()) : [];
        if (list.length && stamp(list) !== main.dataset.releases) {
            main.querySelectorAll(':scope > :not(.band, .edit)').forEach((e) => e.remove());
            main.querySelector('.band').insertAdjacentHTML('afterend', html(list));
            document.querySelector('.toc ul').innerHTML = toc(list);
            document.querySelector('.toc').hidden = false;
            collect();
            document.getElementById(location.hash.slice(1))?.scrollIntoView();
            pick();
        }
    } catch { /* offline, or GitHub's limit of requests */
    }
}
