// Sharing on the demo data: the host turns it on, a friend opens an invite link in a second browser and sees the app
// without the host-only pages. The companion here is its own (port 8193, share listener 8194), since sharing is state.
import {test, expect, request as pw} from '@playwright/test';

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
    await page.goto(link);
    await expect(page.getByText(/shared by the host/i)).toBeVisible({timeout: 15000});
    await expect(page.getByText('Live', {exact: true})).toBeVisible();
    await expect(page.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Settings'})).toHaveCount(0);
    await expect(page.locator('.ant-layout-sider .ant-menu-item', {hasText: 'Work'})).toBeVisible();
    await page.goto(`${SHARE}/#/settings`);
    await expect(page.getByRole('heading', {name: 'Dashboard', level: 1})).toBeVisible();
    for (const name of ['Overview', 'Map', 'Power']) {
        await page.locator('.ant-layout-sider .ant-menu-item', {hasText: name}).click();
        await expect(page.getByRole('heading', {name, exact: true, level: 1})).toBeVisible();
    }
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
    await expect(page.getByText(/edit Work/)).toBeVisible({timeout: 15000});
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
    await expect(rp.getByText(/shared by the host/i)).toBeVisible({timeout: 15000});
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
    await expect(page.getByText(/shared by the host/i)).toBeVisible({timeout: 15000});
    expect(await code(page, '/api/status')).toBe(200);
    expect((await host('/api/share/revoke', {id: created.id})).ok()).toBeTruthy();
    expect(await code(page, '/api/status')).toBe(401);
    await ctx.close();
});

test('the host sees the Sharing card with the friends', async ({page}) => {
    await page.goto('/#/settings');
    await page.getByText('Sharing', {exact: true}).first().click();
    await expect(page.getByText('Share with friends')).toBeVisible();
});
