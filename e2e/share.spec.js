// Sharing on the demo data: the host turns it on, a friend opens an invite link in a second browser and sees the app
// without the host-only pages. The companion here is its own (port 8193, share listener 8194), since sharing is state.
import {test, expect, request as pw} from '@playwright/test';

// A page that keeps polling can still be in a route handler as it closes; that would fail a test that passed.
test.afterEach(({page}) => page.unrouteAll({behavior: 'ignoreErrors'}));

test.describe.configure({mode: 'serial'});

const SHARE = 'http://127.0.0.1:8194';
let api; // the host's own calls, with the app's Origin
const host = (path, data) => api.post(path, {data});

test.beforeAll(async ({baseURL}) => {
    api = await pw.newContext({baseURL, extraHTTPHeaders: {Origin: new URL(baseURL).origin}});
    expect((await host('/api/share/start', {})).ok()).toBeTruthy();
    expect((await host('/api/share/address', {url: SHARE})).ok()).toBeTruthy();
});

test.afterAll(async () => {
    await host('/api/share/stop', {});
    await api.dispose();
});

// fetch from inside the page: the Secure cookie rides along in the browser, which the test's own request client would not send over http
const code = (page, path) => page.evaluate(async (p) => (await fetch(p)).status, path);

const invite = async (name, scope) => (await (await host('/api/share/invite', {name, scope, days: 1})).json()).link;

test('a friend opens the link and sees the app without Settings or Server', async ({browser}) => {
    const link = await invite('Kim', 'read');
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const refused = [];
    page.on('response', (r) => r.status() === 429 && refused.push(new URL(r.url()).pathname));
    await page.goto(link);
    await expect(page.getByRole('note', {name: 'Shared with you'})).toBeVisible({timeout: 15000});
    await expect(page.getByText('Live', {exact: true})).toHaveCount(0);
    await expect(page.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Settings'})).toHaveCount(0);
    await expect(page.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Multiplayer'})).toHaveCount(0);
    await expect(page.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Work'})).toBeVisible();
    await page.goto(`${SHARE}/#/settings`);
    await expect(page.getByRole('heading', {name: 'Dashboard', level: 1})).toBeVisible();
    await page.goto(`${SHARE}/#/mp`);
    await expect(page.getByRole('heading', {name: 'Dashboard', level: 1})).toBeVisible();
    for (const name of ['Overview', 'Map', 'Power', 'Transport', 'Resources']) {
        await page.locator('.ant-layout-sider .ant-menu-item', {hasText: name}).click();
        await expect(page.getByRole('heading', {name, exact: true, level: 1})).toBeVisible();
    }
    await page.goto(`${SHARE}/#/flow`);
    await expect(page.getByRole('button', {name: /^Copper Ingot, /})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Show on map'})).toHaveCount(0);
    await page.waitForLoadState('networkidle', {timeout: 3000}).catch(() => {});
    expect(refused).toEqual([]);
    // the host-only calls are not there
    for (const p of ['/api/settings', '/api/refresh', '/api/backups']) expect(await code(page, p)).toBe(404);
    expect(errors).toEqual([]);
    await ctx.close();
});

test('the board is one list: a friend with the board scope and the host see each other', async ({browser}) => {
    const link = await invite('Mara', 'board');
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(link);
    await expect(page.getByText('You can edit Work')).toBeVisible({timeout: 15000});
    const task = {key: 'e2e-1', text: 'Pour the pad'};
    const w = await page.evaluate(async (t) => {
        const r = await fetch('/api/board', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({set: {'sc-work-user': {rev: 0, value: [t]}}})});
        return r.status;
    }, task);
    expect(w).toBe(200);
    const seen = await (await api.get('/api/board')).json();
    expect(seen.keys['sc-work-user'].value).toEqual([task]);
    // a read-only friend cannot write
    const ro = await browser.newContext();
    const rp = await ro.newPage();
    await rp.goto(await invite('Read', 'read'));
    await expect(rp.getByRole('note', {name: 'Shared with you'})).toBeVisible({timeout: 15000});
    const status = await rp.evaluate(async () => (await fetch('/api/board', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({set: {'sc-work-user': {rev: 1, value: []}}})})).status);
    expect(status).toBe(403);
    await ro.close();
    await ctx.close();
    await host('/api/board', {set: {'sc-work-user': {rev: 1, value: []}}}); // leave the board empty
});

test('revoking ends a friend at once', async ({browser}) => {
    const created = await (await host('/api/share/invite', {name: 'Gone', scope: 'read', days: 1})).json();
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(created.link);
    await expect(page.getByRole('note', {name: 'Shared with you'})).toBeVisible({timeout: 15000});
    expect(await code(page, '/api/status')).toBe(200);
    expect((await host('/api/share/revoke', {id: created.id})).ok()).toBeTruthy();
    expect(await code(page, '/api/status')).toBe(401);
    await ctx.close();
});

test('a friend can get a link without an end date', async ({page}) => {
    await page.goto('/#/mp');
    await page.getByRole('button', {name: 'Add friend'}).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('textbox').fill('Forever');
    await dlg.locator('.ant-select').click();
    await page.locator('.ant-select-item-option', {hasText: 'No end date'}).click();
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/no-end-date-form.png`});
    await dlg.getByRole('button', {name: 'Create link'}).click();
    await expect(dlg.getByLabel('Friend link')).toHaveValue(/#t=/);
    await dlg.getByRole('button', {name: 'Done'}).click();
    const row = page.getByRole('row', {name: /Forever/});
    await expect(row).toContainText('No end date');
    if (process.env.SHOTS) await page.locator('.mplist').last().screenshot({path: `${process.env.SHOTS}/no-end-date-list.png`});
    await row.getByRole('button', {name: 'Actions for Forever'}).click();
    await page.getByRole('menuitem', {name: 'Revoke'}).click();
    await expect(row).toHaveCount(0);
});

test('a friend whose link was revoked sees This link no longer works, without Try again', async ({browser}) => {
    const created = await (await host('/api/share/invite', {name: 'Revoked', scope: 'read', days: 1})).json();
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(created.link);
    await expect(page.getByRole('note', {name: 'Shared with you'})).toBeVisible({timeout: 15000});
    expect((await host('/api/share/revoke', {id: created.id})).ok()).toBeTruthy();
    await expect(page.getByRole('heading', {name: 'This link no longer works', level: 1})).toBeVisible({timeout: 15000});
    await expect(page.getByText('Ask the host for a new link.')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Try again'})).toHaveCount(0);
    await ctx.close();
});

test('a view-only friend sees Work without edit controls; a board friend keeps them', async ({browser}) => {
    const task = {key: 'e2e-ro', text: 'Check iron line', phase: 'own', project: 'none', area: null};
    const before = await (await api.get('/api/board')).json();
    const rev = before.keys?.['sc-work-user']?.rev ?? 0;
    expect((await host('/api/board', {set: {'sc-work-user': {rev, value: [task]}}})).ok()).toBeTruthy();

    // View-only friend: no edit controls on Work, Simple mode Work, Doctor, or Resources
    const roCtx = await browser.newContext();
    const ro = await roCtx.newPage();
    await ro.goto(await invite('Viewer', 'read'));
    await expect(ro.getByRole('note', {name: 'Shared with you'})).toBeVisible({timeout: 15000});

    await ro.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Work'}).click();
    await expect(ro.getByRole('heading', {name: 'Work', exact: true, level: 1})).toBeVisible();
    await expect(ro.getByText('Check iron line')).toBeVisible();
    await expect(ro.getByLabel('Add a task')).toHaveCount(0);
    await expect(ro.getByRole('button', {name: /New/})).toHaveCount(0);
    await expect(ro.getByRole('button', {name: 'Import'})).toHaveCount(0);
    await expect(ro.getByRole('button', {name: 'Export'})).toBeVisible();
    await expect(ro.getByRole('button', {name: 'Add task'})).toHaveCount(0);
    await expect(ro.getByLabel('Done: Check iron line')).toHaveCount(0);

    // Row "…" menu has Open details only (no Mark done, Move, Rename, Delete)
    await ro.getByLabel('Actions for Check iron line').click();
    await expect(ro.getByRole('menuitem', {name: 'Open details'})).toBeVisible();
    for (const label of ['Mark done', 'Move to phase', 'Move to project', 'Rename', 'Delete task']) {
        await expect(ro.getByRole('menuitem', {name: label})).toHaveCount(0);
    }
    await ro.getByRole('menuitem', {name: 'Open details'}).click();
    const dlg = ro.getByRole('dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByLabel('Task done')).toHaveCount(0);
    await expect(dlg.getByPlaceholder('Add a subtask')).toHaveCount(0);
    await expect(dlg.getByRole('button', {name: /Add pin on map/i})).toHaveCount(0);
    await ro.keyboard.press('Escape');

    // Doctor: no Add to Work button or fix checkboxes
    await ro.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Doctor'}).click();
    await expect(ro.getByRole('heading', {name: 'Doctor', exact: true, level: 1})).toBeVisible();
    await expect(ro.getByRole('button', {name: 'Add to Work'})).toHaveCount(0);
    await expect(ro.locator('.dfix .ant-checkbox-input')).toHaveCount(0);

    // Resources: no Add to Work button
    await ro.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Resources'}).click();
    await expect(ro.getByRole('heading', {name: 'Resources', exact: true, level: 1})).toBeVisible();
    await expect(ro.getByRole('button', {name: 'Add to Work'})).toHaveCount(0);

    // Simple mode Work: no checkbox on task rows
    await ro.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Dashboard'}).click();
    await expect(ro.getByRole('heading', {name: 'Dashboard', exact: true, level: 1})).toBeVisible();
    await ro.getByRole('button', {name: 'Simple'}).click();
    const sw = ro.getByRole('complementary', {name: 'Work list'});
    await expect(sw).toBeVisible();
    await expect(sw.getByText('Check iron line')).toBeVisible();
    await expect(sw.locator('.ant-checkbox-input')).toHaveCount(0);
    await roCtx.close();

    // View and edit Work friend: keeps edit controls on Work
    const rwCtx = await browser.newContext();
    const rw = await rwCtx.newPage();
    await rw.goto(await invite('Editor', 'board'));
    await expect(rw.getByText('You can edit Work')).toBeVisible({timeout: 15000});
    await rw.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Work'}).click();
    await expect(rw.getByRole('heading', {name: 'Work', exact: true, level: 1})).toBeVisible();
    await expect(rw.getByLabel('Add a task')).toBeVisible();
    await expect(rw.getByRole('button', {name: /New/})).toBeVisible();
    await expect(rw.getByRole('button', {name: 'Import'})).toBeVisible();
    await expect(rw.getByLabel('Done: Check iron line')).toBeVisible();
    await rwCtx.close();

    // Clean up board
    const after = await (await api.get('/api/board')).json();
    await host('/api/board', {set: {'sc-work-user': {rev: after.keys?.['sc-work-user']?.rev ?? 0, value: []}}});
});

test('the host sees the Sharing card with the friends on the Multiplayer page, not in Settings', async ({page}) => {
    await page.goto('/#/mp');
    await expect(page.getByRole('switch', {name: 'Share with friends'})).toBeChecked();
    await expect(page.locator('.sharebanner')).toHaveCount(0); // the page itself says it
    await page.goto('/#/dashboard');
    await expect(page.locator('.sharebanner')).toContainText(/Shar(ing|e)/);
    await page.goto('/#/settings');
    await expect(page.getByRole('menuitem', {name: 'Backups'})).toBeVisible();
    await expect(page.getByRole('menuitem', {name: 'Sharing'})).toHaveCount(0);
    if (process.env.SHOTS) {
        await page.setViewportSize({width: 1440, height: 900});
        for (const p of ['dashboard', 'map', 'settings']) {
            await page.goto(`/#/${p}`);
            await expect(page.locator('.sharebanner')).toBeVisible();
            await page.waitForTimeout(1500);
            await page.screenshot({path: `${process.env.SHOTS}/banner-${p}.png`});
        }
    }
});

test('the host copies the link for everyone: the plain address, when it can have no lasting link', async ({page, context}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/#/mp');
    await page.getByRole('button', {name: 'Copy link for everyone'}).click();
    await expect(page.getByText('Link copied')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SHARE);
    await expect(page.getByRole('button', {name: 'Actions for the link for everyone'})).toHaveCount(0);
});

test('the host replaces the lasting link for everyone', async ({page, context}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const info = {...await (await api.get('/api/share')).json(), lastingGuestLink: true};
    const asked = [];
    await page.route(/\/api\/share(\?|$)/, (r) => r.fulfill({json: info}));
    await page.route('**/api/share/tunnel', (r) => r.fulfill({json: info}));
    await page.route(/\/api\/share\/(link|rotate)$/, (r) => {
        const what = new URL(r.request().url()).pathname.split('/').at(-1);
        asked.push([what, r.request().postDataJSON().id]);
        return r.fulfill({json: {id: 'everyone', link: `https://satiscope.app/join/#t=${what}`, info}});
    });
    await page.goto('/#/mp');
    await page.getByRole('button', {name: 'Copy link for everyone'}).click();
    await expect(page.getByText('Link copied')).toBeVisible();
    await page.getByRole('button', {name: 'Actions for the link for everyone'}).click();
    await page.getByRole('menuitem', {name: 'Make new link'}).click();
    await expect(page.getByText('New link copied. The old one no longer works.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://satiscope.app/join/#t=rotate');
    expect(asked).toEqual([['link', 'everyone'], ['rotate', 'everyone']]);
});

test('the Sharing card installs and removes the tunnel program through the demo API', async ({page}) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const tunnelCalls = [];
    // Keep tunnel.found false so the test does not depend on whether cloudflared is on PATH on this PC.
    const notFound = async (route) => {
        const res = await route.fetch();
        const json = await res.json();
        await route.fulfill({response: res, json: {...json, address: null, addressFromTunnel: false, tunnel: {...(json.tunnel || {}), found: false, state: 'notfound'}}});
    };
    await page.route(/\/api\/share(\?|$)/, notFound);
    await page.route('**/api/share/tunnel', (route) => {
        const {action} = route.request().postDataJSON();
        tunnelCalls.push(action);
        if (action === 'check') return notFound(route);
        return route.fulfill({status: 409, json: {error: 'Not started in this test'}});
    });

    await page.goto('/#/dashboard');
    await page.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Multiplayer'}).click();
    await expect(page.getByRole('heading', {name: 'Multiplayer', exact: true, level: 1})).toBeVisible();
    await expect(page.getByText('Not installed')).toBeVisible();
    await page.getByRole('button', {name: 'Change'}).click(); // sharing works without it
    await page.getByRole('radio', {name: 'Your own tunnel'}).click();
    await expect(page.getByLabel('Address of your own tunnel')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', {name: 'Cancel'}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    tunnelCalls.length = 0;
    await page.getByRole('button', {name: 'Install Cloudflare Tunnel'}).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText('2026.1.0');
    await expect(dlg).toContainText('55 MB');
    await expect(dlg).toContainText('github.com/cloudflare/cloudflared');
    await dlg.getByRole('button', {name: 'Install'}).click();

    await expect(page.getByRole('button', {name: 'Start tunnel'})).toBeVisible();
    await expect(page.getByText('Not installed')).toHaveCount(0);
    await expect.poll(() => tunnelCalls).toEqual(['check', 'start']); // sharing is on, so the tunnel starts by itself

    await page.getByRole('button', {name: 'Change'}).click();
    await page.getByRole('dialog', {name: 'Tunnel'}).getByRole('button', {name: 'Remove'}).click();
    const rmDlg = page.getByRole('dialog', {name: 'Remove Cloudflare Tunnel?'});
    await rmDlg.getByRole('button', {name: 'Remove'}).click();
    await expect(page.getByText('Not installed')).toBeVisible();
    expect(errors).toEqual([]);
});

test('the Sharing card shows downloading progress, failed error text, self-installed cloudflared and unsupported state', async ({page}) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const basePlugin = {
        id: 'cloudflared',
        name: 'Cloudflare Tunnel',
        description: 'Gives friends an address for your shared factory, using Cloudflare’s cloudflared program.',
        supported: true,
        installed: null,
        latest: null,
        busy: null,
        progress: null,
        error: null,
        source: 'https://github.com/cloudflare/cloudflared',
    };
    const baseShare = {
        on: true, port: 8094, address: null, addressFromTunnel: false, offAt: null,
        options: {port: 8094, autoOffHours: 4, showInventory: false, expiryDays: 7},
        tunnel: {state: 'notfound', found: false, url: null, message: null},
        discord: {set: false, lastError: null},
        invites: [],
    };

    // 1. Downloading progress polling -> installed -> calls POST /api/share/tunnel {action:'check'}
    let pluginState = {...basePlugin};
    let polls = 0;
    let tunnelCheckedAfterInstall = false;
    await page.route(/\/api\/share(\?|$)/, (r) => r.fulfill({json: baseShare}));
    await page.route('**/api/share/tunnel', (r) => {
        const body = r.request().postDataJSON?.() || {};
        if (body.action === 'check' && pluginState.installed) tunnelCheckedAfterInstall = true;
        return r.fulfill({json: {...baseShare, tunnel: pluginState.installed ? {state: 'stopped', found: true, url: null, message: null} : baseShare.tunnel}});
    });
    await page.route('**/api/system/cloudflared', (r) => {
        if (pluginState.busy === 'downloading') {
            polls += 1;
            if (polls === 1) pluginState = {...pluginState, progress: 0.75};
            else pluginState = {...pluginState, busy: null, progress: null, installed: {version: '2026.2.0', size: 60000000}};
        }
        return r.fulfill({json: pluginState});
    });
    await page.route('**/api/system/cloudflared/check', (r) => {
        pluginState = {...pluginState, latest: {version: '2026.2.0', size: 60000000}, error: null};
        return r.fulfill({json: pluginState});
    });
    await page.route('**/api/system/cloudflared/install', (r) => {
        pluginState = {...pluginState, busy: 'downloading', progress: 0.25, error: null};
        return r.fulfill({json: pluginState});
    });

    await page.goto('/#/mp');
    await expect(page.getByText('Not installed')).toBeVisible();
    await page.getByRole('button', {name: 'Install Cloudflare Tunnel'}).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText('2026.2.0');
    await expect(dlg).toContainText('60 MB');
    await expect(dlg).toContainText('github.com/cloudflare/cloudflared');
    await dlg.getByRole('button', {name: 'Install'}).click();

    await expect(page.getByText(/Downloading Cloudflare Tunnel/)).toBeVisible();
    await expect(page.getByRole('button', {name: 'Start tunnel'})).toBeVisible({timeout: 10000});
    expect(tunnelCheckedAfterInstall).toBe(true);

    // 2. Failed download shows error text and keeps the install button
    await page.unrouteAll({behavior: 'ignoreErrors'});
    let failState = {...basePlugin};
    await page.route(/\/api\/share(\?|$)/, (r) => r.fulfill({json: baseShare}));
    await page.route('**/api/share/tunnel', (r) => r.fulfill({json: baseShare}));
    await page.route('**/api/system/cloudflared', (r) => {
        if (failState.busy === 'downloading') {
            failState = {...failState, busy: null, progress: null, error: 'The download does not match the release checksum'};
        }
        return r.fulfill({json: failState});
    });
    await page.route('**/api/system/cloudflared/check', (r) => {
        failState = {...failState, latest: {version: '2026.2.0', size: 60000000}, error: null};
        return r.fulfill({json: failState});
    });
    await page.route('**/api/system/cloudflared/install', (r) => {
        failState = {...failState, busy: 'downloading', progress: 0.5, error: null};
        return r.fulfill({json: failState});
    });

    await page.reload();
    await expect(page.getByText('Not installed')).toBeVisible();
    await page.getByRole('button', {name: 'Install Cloudflare Tunnel'}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'Install'}).click();
    await expect(page.getByRole('alert')).toContainText('The download does not match the release checksum', {timeout: 10000});
    await expect(page.getByRole('button', {name: 'Install Cloudflare Tunnel'})).toBeVisible();

    // 3. supported=false hides the install button and leaves the guide
    await page.unrouteAll({behavior: 'ignoreErrors'});
    await page.route(/\/api\/share(\?|$)/, (r) => r.fulfill({json: baseShare}));
    await page.route('**/api/share/tunnel', (r) => r.fulfill({json: baseShare}));
    await page.route('**/api/system/cloudflared', (r) => r.fulfill({json: {...basePlugin, supported: false}}));

    await page.reload();
    await expect(page.getByText('Not installed')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Install Cloudflare Tunnel'})).toHaveCount(0);
    await expect(page.getByRole('link', {name: 'Setup guide'})).toBeVisible();

    // 4. Self-installed cloudflared (tunnel.found=true, installed=null) satisfies the prerequisite with no Remove button
    await page.unrouteAll({behavior: 'ignoreErrors'});
    await page.route(/\/api\/share(\?|$)/, (r) => r.fulfill({json: {...baseShare, tunnel: {state: 'stopped', found: true, url: null, message: null}}}));
    await page.route('**/api/system/cloudflared', (r) => r.fulfill({json: basePlugin}));

    await page.reload();
    await expect(page.getByRole('button', {name: 'Start tunnel'})).toBeVisible();
    await page.getByRole('button', {name: 'Change'}).click();
    await expect(page.getByRole('radio', {name: 'Cloudflare Tunnel'})).toBeChecked();
    await expect(page.getByRole('button', {name: 'Remove'})).toHaveCount(0); // nothing of ours to remove
    expect(errors).toEqual([]);
});

test('one switch turns sharing and the tunnel on and off', async ({page}) => {
    const off = {...await (await api.get('/api/share')).json(), on: false, address: null, addressFromTunnel: false, tunnel: {state: 'stopped', found: true, url: null, message: null}};
    const on = {...off, on: true, address: 'https://a-b.trycloudflare.com', addressFromTunnel: true, tunnel: {state: 'running', found: true, url: 'https://a-b.trycloudflare.com', message: null}};
    let now = off;
    const asked = [];
    await page.route(/\/api\/share(\?|$)/, (r) => r.fulfill({json: now}));
    await page.route('**/api/share/tunnel', (r) => r.fulfill({json: now}));
    await page.route(/\/api\/share\/(start|stop)$/, (r) => {
        const what = new URL(r.request().url()).pathname.split('/').at(-1);
        asked.push([what, r.request().postDataJSON()]);
        now = what === 'start' ? on : off;
        return r.fulfill({json: now});
    });
    await page.goto('/#/mp');
    const sw = page.getByRole('switch', {name: 'Share with friends'});
    await expect(sw).not.toBeChecked();
    await expect(page.getByRole('button', {name: 'Add friend'})).toBeDisabled();
    await sw.click();
    await expect(page.getByRole('button', {name: 'Copy link for everyone'})).toBeEnabled();
    await expect(page.getByRole('button', {name: 'Add friend'})).toBeEnabled();
    await sw.click();
    await expect(sw).not.toBeChecked();
    expect(asked).toEqual([['start', {tunnel: true, world: off.world}], ['stop', {world: off.world}]]);
});

test('the Multiplayer page follows the world menu, and every world has its own link', async ({page, context}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const first = (await (await api.get('/api/share')).json()).world;
    const pick = async (name) => {
        await page.getByRole('button', {name: /Switch world/}).click();
        await page.getByRole('menuitem', {name: new RegExp(name)}).click();
        await expect(page.getByRole('button', {name: new RegExp(`World: ${name}`)})).toBeVisible();
    };
    const copied = async () => {
        await page.evaluate(() => navigator.clipboard.writeText(''));
        await page.getByRole('button', {name: 'Copy link for everyone'}).click();
        let link = '';
        await expect.poll(async () => (link = await page.evaluate(() => navigator.clipboard.readText()))).toMatch(/^http/);
        return link;
    };
    const sw = page.getByRole('switch', {name: 'Share with friends'});
    const shot = (name) => (process.env.SHOTS ? page.screenshot({path: `${process.env.SHOTS}/${name}.png`}) : null);
    await host('/api/share/invite', {name: 'Only here', scope: 'read', days: 1});
    await page.setViewportSize({width: 1600, height: 800});
    try {
        await page.goto('/#/mp');
        await expect(page.getByText('Only here')).toBeVisible();
        expect(await copied()).toBe(SHARE);
        await shot('world-one');

        await pick('Test world');
        await expect(sw).not.toBeChecked();
        await expect(page.getByText('Only here')).toHaveCount(0);
        await expect(page.getByText('No friends yet.')).toBeVisible();
        await expect(page.locator('.sharebanner')).toContainText(`Sharing ${first}`); // it is still shared
        await shot('world-two-off');

        expect((await host('/api/share/start', {world: 'Test world'})).ok()).toBeTruthy();
        const {port} = await (await api.get('/api/share')).json();
        const mine = `http://localhost:${port}`;
        expect((await host('/api/share/address', {world: 'Test world', url: mine})).ok()).toBeTruthy();
        await page.reload();
        await expect(sw).toBeChecked();
        expect(await copied()).toBe(mine);
        await shot('world-two-on');
        const guest = await context.newPage();
        await guest.goto(mine);
        expect((await (await guest.request.get(`${mine}/api/live`)).json()).world).toBe('Test world');
        expect((await (await guest.request.get(`${SHARE}/api/live`)).json()).world).toBe(first);
        await guest.close();

        await page.goto('/#/dashboard');
        await expect(page.locator('.sharebanner')).toContainText('and Test world.');
        await shot('strip');
    } finally {
        await host('/api/share/stop', {world: 'Test world'});
        await host('/api/share/address', {world: 'Test world', url: null});
        await host('/api/worlds/view', {world: null});
    }
});

test('while Cloudflare has not published the address the page waits instead of showing a link', async ({page}) => {
    const message = 'Waiting for Cloudflare to publish the address. This can take 20 minutes.';
    const info = {...await (await api.get('/api/share')).json(), on: true, address: null, addressFromTunnel: false, tunnel: {state: 'waiting', found: true, url: null, message}};
    await page.route(/\/api\/share(\?|$)/, (r) => r.fulfill({json: info}));
    await page.route('**/api/share/tunnel', (r) => r.fulfill({json: info}));
    await page.goto('/#/mp');
    await expect(page.locator('.shnode').nth(1)).toContainText('Waiting for Cloudflare, up to 20 min');
    await expect(page.locator('.shnode.lit')).toHaveCount(1);
    await expect(page.getByRole('button', {name: 'Copy link for everyone'})).toBeDisabled();
    await expect(page.getByRole('button', {name: 'Start tunnel'})).toHaveCount(0); // a new address starts the wait over
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/waiting.png`});
});

test('the address alone opens the factory read-only, and the host can make it editable', async ({browser}) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(SHARE);
    await expect(page.getByText('Some features only work with a friend link')).toBeVisible({timeout: 15000});
    await page.getByRole('button', {name: 'View factory'}).click();
    await expect(page.getByRole('note', {name: 'Shared with you'})).toContainText('View only');
    await page.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Map'}).click();
    await expect(page.getByRole('heading', {name: 'Map', exact: true, level: 1})).toBeVisible();
    await expect(page.locator('button', {hasText: /^Pin$/})).toHaveCount(0);
    expect((await host('/api/share/guests', {access: 'board'})).ok()).toBeTruthy();
    await page.reload();
    await expect(page.getByRole('note', {name: 'Shared with you'})).toContainText('You can edit Work', {timeout: 15000});
    await expect(page.locator('button', {hasText: /^Pin$/})).toBeVisible();
    expect((await host('/api/share/guests', {access: 'read'})).ok()).toBeTruthy();
    expect(errors).toEqual([]);
    await ctx.close();
});

// Last: it turns sharing off, so no test after it can use the share port.
test('a friend sees Sharing stopped with Try again when the host turns sharing off', async ({browser}) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(await invite('Stopped', 'read'));
    await expect(page.getByRole('note', {name: 'Shared with you'})).toBeVisible({timeout: 15000});
    expect((await host('/api/share/stop', {})).ok()).toBeTruthy();
    await expect(page.getByRole('heading', {name: 'Sharing stopped', level: 1})).toBeVisible({timeout: 15000});
    await expect(page.getByText('World', {exact: true})).toBeVisible();
    await expect(page.getByText('Last updated')).toBeVisible();
    await page.getByRole('button', {name: 'Try again'}).click();
    await expect(page.getByRole('heading', {name: 'Sharing stopped', level: 1})).toBeVisible();
    // Sharing is on again: the page comes back without a click.
    expect((await host('/api/share/start', {})).ok()).toBeTruthy();
    await expect(page.getByRole('note', {name: 'Shared with you'})).toBeVisible({timeout: 15000});
    await ctx.close();
});

test('a link from satiscope.app offers the app once, on top of the factory', async ({browser}) => {
    const link = await invite('Offer', 'read');
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${link}&h=${'b'.repeat(22)}&app=1`);
    const box = page.getByRole('dialog', {name: 'Open this factory in the Satiscope app?'});
    await expect(box).toBeVisible({timeout: 15000});
    await expect(page.getByRole('note', {name: 'Shared with you'})).toBeAttached(); // the factory is open behind it
    await expect(box.getByRole('link', {name: 'Open in app'})).toHaveAttribute('href', new RegExp(`^satiscope://join#h=b{22}&to=127\\.0\\.0\\.1:8194&t=${link.split('#t=')[1]}$`));
    await expect(box.getByRole('link', {name: 'Download Satiscope'})).toBeVisible();
    await box.getByRole('button', {name: 'Stay in browser'}).click();
    await expect(box).toBeHidden();
    await page.reload();
    await expect(page.getByRole('note', {name: 'Shared with you'})).toBeVisible({timeout: 15000});
    await expect(box).toHaveCount(0);
    await ctx.close();
});

test('the Multiplayer page never shows the tunnel address', async ({page}) => {
    let up = true;
    await page.route(/\/api\/share(\?|$)/, async (r) => {
        const info = await (await r.fetch()).json();
        const url = up ? 'https://quiet-river.trycloudflare.com' : null;
        return r.fulfill({json: {...info, on: true, address: url, lastingGuestLink: up, tunnel: {found: true, state: up ? 'running' : 'stopped', url, message: null}}});
    });
    await page.goto('/#/mp');
    const copy = page.getByRole('button', {name: 'Copy link for everyone'});
    await expect(copy).toBeEnabled();
    await expect(page.getByText('trycloudflare.com')).toHaveCount(0);
    const card = page.locator('.mpgrid > .ant-card').first();
    if (process.env.SHOTS) await card.screenshot({path: `${process.env.SHOTS}/link-on.png`});
    up = false;
    await page.reload();
    await expect(page.getByRole('button', {name: 'Start tunnel'})).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('Stopped');
    await expect(copy).toBeDisabled();
    if (process.env.SHOTS) await card.screenshot({path: `${process.env.SHOTS}/link-off.png`});
});
