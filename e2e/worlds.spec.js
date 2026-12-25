// World switching on the demo data: 'Demo world' is played, 'Fresh start' and 'Test world' are saves, 'Home server' is the
// made-up dedicated server's world and the joined game is a placeholder.
import {test, expect} from '@playwright/test';

test.describe.configure({mode: 'serial'}); // which world is shown is the companion's state

const follow = (request, baseURL) => request.post('/api/worlds/view', {data: {world: null}, headers: {Origin: new URL(baseURL).origin}});

test.afterEach(async ({request, baseURL}) => {
    await follow(request, baseURL);
});

const switcher = (page) => page.getByRole('button', {name: /Switch world/});

test('another world can be viewed and left again, with its own tasks', async ({page}) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/#/dashboard');
    await expect(switcher(page)).toHaveText('Demo world');
    await page.evaluate(() => localStorage.setItem('sc-hidden', JSON.stringify({kept: 1})));
    await switcher(page).click();
    await expect(page.getByRole('menuitem', {name: /Demo world.*Playing now/})).toBeVisible();
    await expect(page.getByRole('menuitem', {name: /Co-op factory/})).toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('menuitem', {name: /Test world/}).click();
    await expect(switcher(page)).toHaveText('Test world');
    await expect(page.getByRole('button', {name: 'Back to Demo world'})).toBeVisible();
    // every page draws a world shown from a save
    for (const name of ['Overview', 'Doctor', 'Map', 'Power', 'Transport', 'Resources', 'Work']) {
        await page.locator('.ant-layout-sider .ant-menu-item', {hasText: name}).click();
        await expect(page.getByRole('heading', {name, exact: true, level: 1})).toBeVisible();
        await page.waitForTimeout(600);
        await expect(page.getByRole('button', {name: 'Back to Demo world'})).toBeVisible();
    }
    expect(errors).toEqual([]);
    await page.getByRole('button', {name: 'Back to Demo world'}).click();
    await expect(switcher(page)).toHaveText('Demo world');
    expect(await page.evaluate(() => localStorage.getItem('sc-hidden'))).toContain('kept');
    expect(errors).toEqual([]);
});

test('the Worlds window lists every world and renames one', async ({page}) => {
    await page.goto('/#/dashboard');
    await switcher(page).click();
    await page.getByRole('menuitem', {name: 'All worlds…'}).click();
    const dialog = page.getByRole('dialog', {name: 'Worlds'});
    for (const name of ['Demo world', 'Fresh start', 'Test world', 'Home server', 'Co-op factory']) {
        await expect(dialog.getByText(name, {exact: true})).toBeVisible();
    }
    await dialog.getByRole('button', {name: 'More for Fresh start'}).click();
    await page.getByRole('menuitem', {name: 'Rename', exact: true}).click();
    const rename = page.getByRole('dialog', {name: 'Rename in Satiscope'});
    await rename.getByRole('textbox', {name: 'Name'}).fill('Second base');
    await rename.getByRole('button', {name: 'Rename'}).click();
    await expect(dialog.getByText('Second base', {exact: true})).toBeVisible();
    await dialog.getByRole('button', {name: 'View Second base'}).click();
    await expect(switcher(page)).toHaveText('Second base');
    await page.getByRole('button', {name: 'Back to Demo world'}).click();
    await expect(switcher(page)).toHaveText('Demo world');
    // put the name back for the next run against the same companion
    await page.request.post('/api/worlds/edit', {data: {world: 'Fresh start', label: ''}, headers: {Origin: new URL(page.url()).origin}});
});

test('the dedicated server world opens from the Server page', async ({page}) => {
    await page.goto('/#/server?show=factory');
    await expect(page.getByText(/Estimated from the save of/)).toBeVisible();
    await page.getByRole('button', {name: 'Open Dashboard'}).click();
    await expect(switcher(page)).toHaveText('Home server');
    await expect(page.getByRole('heading', {name: 'Dashboard', level: 1})).toBeVisible();
});
