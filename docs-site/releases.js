// The Releases page, made from the published GitHub releases. The build writes them into the page, and the page asks
// GitHub again, so a version published after the last build shows up too.
// The notes come from GitHub as HTML that it has already cleaned.

export const API = 'https://api.github.com/repos/douwekoot/Satiscope/releases?per_page=100';
export const HEADERS = {Accept: 'application/vnd.github.html+json'};

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const date = (iso) => new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});

/** GitHub's answer as the list the page needs, newest first: published versions only. */
export const releases = (answer) => answer.filter((r) => !r.draft && r.published_at)
    .sort((a, b) => b.published_at.localeCompare(a.published_at))
    .map((r) => {
        const file = (end) => r.assets.find((a) => a.name.endsWith(end));
        const setup = file('.exe');
        return {
            id: r.tag_name.replace(/[^a-z0-9]+/gi, '-'),
            name: (r.name || r.tag_name).replace(/^Satiscope /, ''),
            test: r.prerelease,
            date: r.published_at,
            url: r.html_url,
            setup: setup && {url: setup.browser_download_url, mb: Math.round(setup.size / 1e6)},
            sum: file('.sha256')?.browser_download_url,
            notes: (r.body_html ?? '').replace(/<(\/?)h[1-6]\b[^>]*>/g, '<$1h3>'),
        };
    });

const sum = (s) => [...s].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) | 0, 0);

/** Changes when a version is added or edited. */
export const stamp = (list) => list.map((r) => [r.id, r.name, +r.test, r.setup?.url, sum(r.notes)].join(' ')).join('|');

export const html = (list) => {
    const latest = list.find((r) => !r.test);
    const main = latest ?? list[0];
    return list.map((r) => {
        const kind = r.test ? '' : r === latest ? ' latest' : ' prev';
        const get = r.setup && `<a class="get${r === main ? ' main' : ''}" href="${escape(r.setup.url)}"><span>Download for Windows</span> <span>${r.setup.mb} MB</span></a>`;
        const links = [
            r.sum && `<a href="${escape(r.sum)}">SHA-256 checksum</a>`,
            `<a href="${escape(r.url)}">View on GitHub</a>`,
        ].filter(Boolean);
        return `<section class="release${kind}" aria-labelledby="${r.id}"><div class="meta">
<div class="head"><h2 id="${r.id}">${escape(r.name)}</h2><a href="#${r.id}" aria-label="Link to ${escape(r.name)}"><span aria-hidden="true">#</span></a></div>
<p class="when"><time datetime="${escape(r.date)}">${date(r.date)}</time>${r.test ? ', pre-release' : ''}</p>
${get ? `${get}\n` : ''}<ul class="links">${links.map((l) => `<li>${l}</li>`).join('')}</ul></div>
<div class="notes">${r.notes}</div></section>`;
    }).join('\n');
};
