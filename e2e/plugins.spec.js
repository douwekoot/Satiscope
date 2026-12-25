// Plugins on their own companion (SATISCOPE_PLUGINS_DIR = e2e/plugins): turning one on in Settings, and a page that tries to
// get more than it may. Which plugins are on is the companion's state.
import {test, expect} from '@playwright/test';

test.describe.configure({mode: 'serial'});

test('a plugin page is turned on in Settings and stays inside its frame', async ({page, request, baseURL}) => {
    const off = () => request.post('/api/plugins/leaky-page', {data: {enabled: false}, headers: {Origin: new URL(baseURL).origin}});
    await off();
    const outside = [];
    await page.route(/leak\.example\.com/, (route) => {
        outside.push(route.request().url());
        return route.fulfill({contentType: 'text/html', body: 'left'});
    });
    await page.addInitScript(() => localStorage.setItem('sc-settings-section', 'plugins'));
    await page.goto('/#/settings');
    await page.getByRole('switch', {name: 'Turn Leaky page on'}).click();
    const dialog = page.getByRole('dialog', {name: 'Turn on Leaky page?'});
    await expect(dialog).toContainText('not on the curated list');
    await expect(dialog).toContainText('Read status, alerts and tips');
    await dialog.getByRole('button', {name: 'Turn on'}).click();
    await page.getByRole('button', {name: 'Open page'}).click();
    await expect(page.getByRole('heading', {name: 'Leaky page', level: 1})).toBeVisible();

    const frame = page.frameLocator('iframe[title="Leaky page"]');
    await expect(frame.locator('#status')).toHaveText('status demo');
    await expect(frame.locator('#live')).toHaveText('Needs the read:live permission');
    await expect(frame.locator('#direct')).toHaveText('direct refused');
    const blocked = page.waitForEvent('console', (m) => /frame-src/.test(m.text()));
    await frame.locator('#leave').click();
    await blocked;
    expect(outside).toEqual([]);
    await off();
});

test('plugin problems join the Problems list, after the factory\'s own, and leave when the plugin is turned off', async ({page, request, baseURL}) => {
    const set = async (data) => expect((await request.post('/api/plugins/problem-maker', {data, headers: {Origin: new URL(baseURL).origin}})).ok()).toBe(true);
    await set({enabled: false});
    await page.setViewportSize({width: 1440, height: 1000});
    await page.goto('/#/dashboard');
    const rows = page.locator('.pglist tbody tr.ant-table-row');
    const count = page.locator('.pglist .ant-card-head-title .num');
    await expect(rows.first()).toBeVisible();
    const before = Number(await count.textContent());
    await set({granted: ['read:live', 'problems:raise'], enabled: true});
    await expect(count).toHaveText(String(before + 5), {timeout: 25000}); // seven reported, five kept
    await expect(rows.first()).not.toContainText('Test problem');
    await expect(rows.last()).toContainText('2 more from Problem maker');
    const first = rows.filter({hasText: 'Test problem 1'});
    await expect(first).toContainText('Problem maker');

    await first.click();
    const detail = page.locator('.pgdetail');
    await expect(detail).toContainText('Do thing 1.');
    await expect(detail.getByRole('button', {name: 'Show test problem 1 on the map'})).toBeVisible();
    await expect(detail.locator('tbody tr.ant-table-row')).toHaveCount(2);
    await detail.getByRole('button', {name: 'Mark fixed'}).click();
    await expect(first).toHaveCount(0);
    await expect(count).toHaveText(String(before + 4));

    // Restarting the plugin empties its list for a moment; what was marked fixed stays marked.
    await set({enabled: false});
    await expect(count).toHaveText(String(before), {timeout: 3000}); // at once, not with the next poll
    await set({enabled: true});
    await expect(count).toHaveText(String(before + 4), {timeout: 25000});
    await expect(page.getByRole('button', {name: '1 hidden'})).toBeVisible();
    await page.goto('/#/map?show=' + encodeURIComponent('plugin:problem-maker:p1'));
    await expect(page.getByText('Test problem 1: 2 machines.')).toBeVisible();
    await set({enabled: false});
});
