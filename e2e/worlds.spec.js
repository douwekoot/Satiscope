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

const FRIENDS = [
    {id: 'aaaaaaaaaaaaaaaa', name: 'Kim world', host: 'quiet-river.trycloudflare.com', addedAt: Date.now() - 864e5, state: null},
    {id: 'bbbbbbbbbbbbbbbb', name: 'Desert base', host: 'pc.tail1234.ts.net', addedAt: Date.now() - 5 * 864e5, state: null},
    {id: 'cccccccccccccccc', name: 'Old factory', host: 'last-week.trycloudflare.com', addedAt: Date.now() - 9 * 864e5, state: null},
];

test('factories friends share are in the switcher and the Worlds window, with whether they can be opened', async ({page, context}) => {
    let items = FRIENDS;
    const states = ['open', 'closed', 'gone'];
    const asked = [];
    await context.route('**/api/friend-factories**', (r) => {
        const p = new URL(r.request().url()).pathname.split('/').at(-1);
        if (p !== 'friend-factories') asked.push(p);
        if (p === 'remove') items = items.filter((f) => f.id !== r.request().postDataJSON().id);
        if (p === 'open') return r.fulfill({json: {id: items[0].id, name: items[0].name, state: 'open', url: 'https://quiet-river.trycloudflare.com/join#t=x'}});
        return r.fulfill({json: {items: items.map((f) => ({...f, state: p === 'friend-factories' ? null : states[FRIENDS.findIndex((x) => x.id === f.id)]}))}});
    });
    await context.route('https://quiet-river.trycloudflare.com/**', (r) => r.fulfill({contentType: 'text/html', body: 'friend'}));
    await page.goto('/');
    await page.getByRole('button', {name: /Switch world$/}).click();
    const menu = page.getByRole('menu').filter({hasText: 'Shared with you'});
    await expect(menu.getByRole('menuitem', {name: 'Kim world Shared now'})).toBeVisible();
    await expect(menu.getByRole('menuitem', {name: 'Desert base Not shared right now'})).toHaveAttribute('aria-disabled', 'true');
    await expect(menu.getByRole('menuitem', {name: 'Old factory Link no longer works'})).toHaveAttribute('aria-disabled', 'true');
    const tab = context.waitForEvent('page');
    await menu.getByRole('menuitem', {name: 'Kim world Shared now'}).click();
    await expect(await tab).toHaveURL(/^https:\/\/quiet-river\.trycloudflare\.com\/join/);

    await page.bringToFront();
    await page.getByRole('button', {name: /Switch world$/}).click();
    await page.getByRole('menuitem', {name: 'All worlds…'}).click();
    await page.getByRole('button', {name: 'Remove Old factory'}).click();
    await page.getByRole('dialog', {name: 'Remove Old factory?'}).getByRole('button', {name: 'Remove'}).click();
    await expect(page.getByRole('button', {name: 'Remove Old factory'})).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Open Desert base'})).toBeDisabled();
    expect(asked).toContain('open');
});

test('in the app: the question before a shared factory is added, and the title bar while one is open', async ({browser, baseURL}) => {
    const ctx = await browser.newContext({baseURL, userAgent: 'Mozilla/5.0 Chrome/140.0.0.0 Electron/45.5.0 Safari/537.36'});
    const page = await ctx.newPage();
    const answers = [];
    await ctx.route('**/__window/**', (r) => {
        answers.push(new URL(r.request().url()).pathname);
        return r.fulfill({status: 204}); // no new page, as when electron/main.cjs cancels it
    });
    // What pushShared() in electron/main.cjs runs in the page.
    const push = (s) => page.evaluate((x) => {
        window.satiscopeShared = x;
        window.dispatchEvent(new Event('satiscope-shared'));
    }, {view: null, ask: null, notice: null, ...s});
    await page.goto('/');
    await expect(page.getByRole('heading', {name: 'Dashboard', level: 1})).toBeVisible();
    const ask = {id: 'aaaaaaaaaaaaaaaa', host: 'quiet-river.trycloudflare.com'};
    await push({ask});
    const box = page.getByRole('dialog', {name: 'Add this shared factory?'});
    await expect(box).toContainText(ask.host);
    if (process.env.SHOTS) {
        await page.setViewportSize({width: 720, height: 600});
        await page.screenshot({path: `${process.env.SHOTS}/ask-720.png`});
    }
    await box.getByRole('button', {name: 'Cancel'}).click();
    await box.getByRole('button', {name: 'Add and open'}).click();
    await expect.poll(() => answers).toEqual(['/__window/dismiss', `/__window/addshared/${ask.id}`]);
    await expect(box.getByRole('button', {name: 'Cancel'})).toBeDisabled();

    await push({view: {...ask, name: '<img src=x> base'}});
    await expect(box).toBeHidden();
    const bar = page.locator('#titlebar');
    await expect(bar).toContainText('<img src=x> base');
    await expect(bar).toContainText(ask.host);
    await expect(page.locator('#root')).toBeHidden();
    await bar.getByRole('button', {name: 'Back to your factory'}).click();
    await expect.poll(() => answers.at(-1)).toBe('/__window/leave');

    await push({notice: {message: 'Kim world is not shared right now', detail: 'Later.'}});
    await expect(page.locator('#root')).toBeVisible();
    await expect(bar.getByRole('button', {name: 'Back to your factory'})).toBeHidden();
    await page.getByRole('dialog', {name: 'Kim world is not shared right now'}).getByRole('button', {name: 'Close'}).last().click();
    await expect.poll(() => answers.at(-1)).toBe('/__window/dismiss');
    await ctx.close();
});
