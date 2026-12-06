// The Server page on the made-up dedicated server of --demo (src/demoserver.js). No real server is ever asked anything.
import {test, expect} from '@playwright/test';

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
    await rail.getByRole('menuitem', {name: 'Performance'}).click();
    await expect(page.getByText('Server load by week')).toBeVisible();
    // graphs stay small
    const box = await page.locator('svg.sv-chart').boundingBox();
    expect(box.height).toBeLessThanOrEqual(160);
    await rail.getByRole('menuitem', {name: 'Saves'}).click();
    await expect(page.getByText('Before coal power').first()).toBeVisible();
    await page.locator('.ant-segmented-item', {hasText: 'Factory'}).click();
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
