// The Server page on the made-up dedicated server of --demo (src/demoserver.js). No real server is ever asked anything.
import {test, expect} from '@playwright/test';

// A page that keeps polling can still be in a route handler as it closes; that would fail a test that passed.
test.afterEach(({page}) => page.unrouteAll({behavior: 'ignoreErrors'}));

test.describe.configure({mode: 'serial'}); // the connection is companion state

const watch = (page) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return errors;
};

test('the tabs sit under Server in the rail and above the page', async ({page}) => {
    const errors = watch(page);
    await page.goto('/#/server');
    await expect(page.getByRole('heading', {name: 'Server', exact: true, level: 1})).toBeVisible();
    await expect(page.getByText('Running', {exact: true}).first()).toBeVisible();
    await expect(page.getByText('Coming up')).toBeVisible();
    const rail = page.locator('.ant-layout-sider');
    await expect(page.getByRole('heading', {name: 'Status', exact: true, level: 2})).toBeVisible();
    await rail.getByRole('menuitem', {name: 'Performance'}).click();
    await expect(page.getByRole('heading', {name: 'Performance', exact: true, level: 2})).toBeVisible();
    await expect(page.getByText('Server load by week')).toBeVisible();
    // the graph is low and as wide as its card
    const box = await page.locator('.tchart svg').boundingBox();
    expect(box.height).toBeLessThanOrEqual(160);
    const card = await page.locator('.ant-card', {has: page.locator('.tchart')}).boundingBox();
    expect(box.width).toBeGreaterThan(card.width - 40);
    await rail.getByRole('menuitem', {name: 'Saves'}).click();
    await expect(page.getByText('Before coal power').first()).toBeVisible();
    await expect(page.locator('[aria-label="Server section"]')).toHaveCount(0);
    await rail.getByRole('menuitem', {name: 'Factory'}).click();
    await expect(page.getByText(/Estimated from the save of/)).toBeVisible();
    await rail.getByRole('menuitem', {name: 'Dashboard'}).click();
    await expect(rail.getByRole('menuitem', {name: 'Performance'})).toHaveCount(0);
    await rail.getByText('Server', {exact: true}).click();
    await expect(page.getByText('Coming up')).toBeVisible();
    await expect(rail.getByRole('menuitem', {name: 'Performance'})).toBeVisible();
    expect(errors).toEqual([]);
});

test('restart and load ask first', async ({page}) => {
    await page.goto('/#/server?show=saves');
    await page.getByRole('button', {name: 'Restart…'}).click();
    const restart = page.getByRole('dialog', {name: 'Restart the server'});
    await expect(restart.getByRole('button', {name: 'Restart', exact: true})).toBeDisabled();
    await expect(restart.getByText('Now. 2 players are disconnected.')).toBeVisible();
    await restart.getByRole('button', {name: 'Cancel'}).click();
    await expect(restart).toBeHidden();
    await page.getByRole('row', {name: /Before coal power/}).first().getByRole('button', {name: 'Load'}).click();
    const load = page.getByRole('dialog', {name: 'Load Before coal power?'});
    await expect(load.getByText(/2 players are disconnected/)).toBeVisible();
    await expect(load.getByRole('checkbox', {name: 'Save the current world first'})).toBeChecked();
    await load.getByRole('button', {name: 'Cancel'}).click();
    await expect(load).toBeHidden();
});

test('save now saves on the server, and settings show its options', async ({page}) => {
    await page.goto('/#/server?show=saves');
    await page.getByRole('button', {name: 'Save now'}).click();
    await expect(page.getByText('Saved on the server')).toBeVisible();
    await expect(page.getByRole('row', {name: /^Satiscope /}).first()).toBeVisible();
    await page.getByRole('button', {name: 'Server settings'}).click();
    const settings = page.getByRole('dialog', {name: 'Server settings'});
    await expect(settings.getByText('5 min', {exact: true})).toBeVisible();
    await expect(settings.getByText('192.168.1.20')).toBeVisible();
});

test('alerts when FRM is not detected on the server and offers install instructions', async ({page}) => {
    const errors = watch(page);
    await page.addInitScript(() => {
        const NativeES = window.EventSource;
        window.EventSource = class extends NativeES {
            addEventListener(type, fn, opts) {
                if (type !== 'server') return super.addEventListener(type, fn, opts);
                return super.addEventListener(type, (e) => {
                    const data = JSON.stringify({...JSON.parse(e.data), frm: false});
                    fn(new MessageEvent('server', {data}));
                }, opts);
            }
        };
    });
    await page.route('**/api/server', async (route) => {
        const res = await route.fetch();
        const json = await res.json();
        await route.fulfill({response: res, json: {...json, frm: false}});
    });
    await page.goto('/#/server');
    const alert = page.locator('.ant-alert');
    await expect(alert.getByText(/Ficsit Remote Monitoring was not detected on 192\.168\.1\.20:8080/)).toBeVisible();
    await alert.getByRole('button', {name: 'Install FRM'}).click();
    const modal = page.getByRole('dialog', {name: 'Install Ficsit Remote Monitoring'});
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('button', {name: 'Open Mod Manager'})).toBeVisible();
    await modal.getByRole('button', {name: 'Close'}).last().click();
    await expect(modal).toBeHidden();
    await alert.getByRole('button', {name: 'Snooze'}).click();
    await expect(alert).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a connection can be removed and set up again', async ({page}) => {
    const errors = watch(page);
    await page.goto('/#/server');
    const rail = page.locator('.ant-layout-sider');
    await page.getByRole('button', {name: 'Server settings'}).click();
    await page.getByRole('dialog', {name: 'Server settings'}).getByRole('button', {name: 'Remove'}).click();
    await page.getByRole('tooltip').getByRole('button', {name: 'Remove'}).click();
    await expect(rail.getByRole('menuitem', {name: 'Performance'})).toHaveCount(0);
    await page.getByLabel('Server address').fill('192.168.1.20');
    await page.getByRole('button', {name: 'Next'}).click();
    await page.getByLabel('Token', {exact: true}).fill('demo-token');
    await page.getByRole('button', {name: 'Next'}).click();
    await page.getByRole('button', {name: 'Trust and connect'}).click();
    await expect(page.getByText('Server connected')).toBeVisible();
    await expect(page.getByText('Coming up')).toBeVisible();
    await expect(rail.getByRole('menuitem', {name: 'Performance'})).toBeVisible();
    expect(errors).toEqual([]);
});

test('the Admin tab asks before turning on Advanced Game Settings', async ({page}) => {
    const errors = watch(page);
    let sent = 0;
    page.on('request', (r) => r.method() === 'POST' && r.url().includes('/api/server') && sent++);
    await page.goto('/#/server?show=admin');
    await expect(page.getByRole('button', {name: 'Rename'})).toBeDisabled();
    const card = page.locator('.ant-card', {has: page.getByText('Advanced Game Settings', {exact: true})});
    await card.getByRole('switch').first().click();
    await card.getByRole('button', {name: 'Apply 1 change'}).click();
    const state = await card.locator('.sub').first().innerText();
    if (state === 'Off for this world') {
        const ask = page.getByRole('dialog', {name: 'Turn on Advanced Game Settings?'});
        await ask.getByRole('button', {name: 'Cancel'}).click();
        await expect(ask).toBeHidden();
        expect(sent).toBe(0);
        await card.getByRole('button', {name: 'Cancel'}).click();
    }
    await expect(card.getByRole('button', {name: /^Apply/})).toHaveCount(0);
    expect(errors).toEqual([]);
});
