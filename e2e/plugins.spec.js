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
