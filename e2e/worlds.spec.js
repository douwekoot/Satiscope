// World switching on the demo data: 'Demo world' is played, 'Fresh start' and 'Test world' are saves, 'Home server' is the
// made-up dedicated server's world and the joined game is a placeholder.
import {test, expect} from '@playwright/test';

test.describe.configure({mode: 'serial'}); // which world is shown is the companion's state

const follow = (request, baseURL) => request.post('/api/worlds/view', {data: {world: null}, headers: {Origin: new URL(baseURL).origin}});

test.afterEach(async ({request, baseURL}) => {
    await follow(request, baseURL);
});

const switcher = (page) => page.getByRole('button', {name: /Switch world/});
const backToDemo = async (page) => {
    await switcher(page).click();
    await page.getByRole('menuitem', {name: /Demo world/}).click();
};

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
    await expect(page.locator('.pagehead').getByRole('button', {name: /^Back to/})).toHaveCount(0); // the world menu is the way back
    // every page draws a world shown from a save
    for (const name of ['Overview', 'Doctor', 'Map', 'Power', 'Transport', 'Resources', 'Work']) {
        await page.locator('.ant-layout-sider .ant-menu-item', {hasText: name}).click();
        await expect(page.getByRole('heading', {name, exact: true, level: 1})).toBeVisible();
        await page.waitForTimeout(600);
        await expect(switcher(page)).toHaveText('Test world');
        // a save has problems and power figures: these pages say where, not that the mod is missing
        if (name === 'Overview') await expect(page.getByText(/Figures from your save are on the Power page/)).toBeVisible();
        if (name === 'Doctor') await expect(page.getByText(/Problems from your save are on the Dashboard/)).toBeVisible();
    }
    expect(errors).toEqual([]);
    await backToDemo(page);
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
    await backToDemo(page);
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

// Factories friends share with you. The companion that would fetch them is played here: its status, live and board answers
// are the demo's own, renamed to the shared world.
const KIM = 'shared:aaaaaaaaaaaaaaaa';
const LISTED = [
    {name: KIM, label: '<img src=x onerror=alert(1)> Kim', time: null, kind: 'shared', state: 'open'},
    {name: 'shared:bbbbbbbbbbbbbbbb', label: 'Desert base', time: null, kind: 'shared', state: 'closed'},
    {name: 'shared:cccccccccccccccc', label: 'Old factory', time: null, kind: 'shared', state: 'gone'},
];
const EXTRA = 'sc-work-user';

async function friends(page, scope = 'board') {
    const seen = {views: [], checks: 0, boards: [], fail: null, hold: null};
    let listed = LISTED;
    await page.addInitScript(() => {
        window.__f = {list: [], friend: null, last: {}};
        const add = EventSource.prototype.addEventListener;
        EventSource.prototype.addEventListener = function (name, fn) {
            const run = (d) => {
                const {list, friend} = window.__f;
                if (name === 'status' && d.world) {
                    d.world.list = [...d.world.list, ...list];
                    if (friend) {
                        Object.assign(d.world, {shown: friend.key, pick: friend.key, away: true, from: friend.state === 'open' ? 'live' : 'last', time: friend.state === 'open' ? Date.now() : Date.now() - 36e5, friend});
                        d.health = {...d.health, world: friend.key};
                        d.online = false; // the followed world is not on screen
                    }
                }
                if (name === 'live' && friend) d.world = friend.key;
                fn({data: JSON.stringify(d)});
            };
            if (name === 'status' || name === 'live') {
                window.__f[name] = () => window.__f.last[name] && run(JSON.parse(window.__f.last[name]));
                return add.call(this, name, (e) => {
                    window.__f.last[name] = e.data;
                    run(JSON.parse(e.data));
                });
            }
            return add.call(this, name, fn);
        };
    });
    const show = (friend) => page.evaluate(([list, fr]) => {
        Object.assign(window.__f, {list, friend: fr});
        window.__f.status();
        window.__f.live();
    }, [listed, friend]);
    seen.show = (state = 'open') => show({key: KIM, id: KIM.slice(7), scope, state});
    let shown = false;
    await page.route('**/api/worlds/view', async (r) => {
        const {world} = r.request().postDataJSON();
        seen.views.push(world);
        await seen.hold;
        if (seen.fail) return r.fulfill({status: 409, json: {error: seen.fail}});
        shown = world === KIM;
        await r.fulfill({json: {}});
        return (shown ? seen.show() : show(null)).catch(() => {}); // the page may be reloading
    });
    await page.route('**/api/board', async (r) => {
        if (r.request().method() === 'POST') {
            const body = r.request().postDataJSON();
            seen.boards.push(body);
            const keys = Object.fromEntries(Object.entries(body.set).map(([k, v]) => [k, {rev: v.rev + 1}]));
            return r.fulfill({json: {world: body.world, keys}});
        }
        return r.fulfill({json: shown
            ? {world: KIM, keys: {[EXTRA]: {rev: 3, value: [{id: 'u1', text: 'Task of my friend', project: 'default'}]}}}
            : {world: 'Demo world', keys: {}}});
    });
    await page.route('**/api/friend-factories**', (r) => {
        const p = new URL(r.request().url()).pathname.split('/').at(-1);
        if (p === 'status') seen.checks++;
        if (p === 'remove') listed = listed.filter((w) => w.name !== `shared:${r.request().postDataJSON().id}`);
        return r.fulfill({json: {items: listed.map((w) => ({id: w.name.slice(7), name: w.label, host: `${w.name.slice(7, 10)}.trycloudflare.com`, addedAt: Date.now() - 864e5, state: null}))}});
    });
    await page.goto('/#/dashboard');
    await page.waitForFunction(() => window.__f.last.status && window.__f.last.live);
    await show(null);
    return seen;
}

const shot = async (page, name) => {
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/${name}.png`});
};
const rail = (page, name) => page.locator('.ant-layout-sider .ant-menu-item', {hasText: name});

test('a factory a friend shares opens like a world of your own', async ({page}) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const seen = await friends(page);
    await switcher(page).click();
    const kim = page.getByRole('menuitem', {name: /Kim.*Shared now/});
    await expect(kim).toBeVisible();
    await expect(page.getByRole('menuitem', {name: /Desert base.*Not shared right now/})).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('menuitem', {name: /Old factory.*Link no longer works/})).toHaveAttribute('aria-disabled', 'true');
    expect(seen.checks).toBe(1);
    await shot(page, 'menu');

    // The companion's own sentence when it cannot be opened.
    seen.fail = 'Kim world is not shared right now';
    await kim.click();
    await expect(page.locator('.ant-message').getByText(`${seen.fail}.`, {exact: true})).toBeVisible();
    seen.fail = null;

    let go;
    seen.hold = new Promise((r) => (go = r));
    await switcher(page).click();
    await kim.click();
    await expect(page.locator('.ant-message').getByText(/^Opening .*Kim$/)).toBeVisible();
    go();
    await expect(switcher(page)).toHaveText(LISTED[0].label); // a friend's words are text, never HTML
    await expect(page.locator('.ant-message').getByText(/^Opening/)).toHaveCount(0);
    const line = page.locator('.status');
    await expect(line).toContainText('Shared by a friend');
    await expect(line).toContainText(/Kim, updated \d+ s ago/);
    await expect(line).not.toContainText('view only');
    await expect(page.getByText('Live from a friend')).toBeVisible();
    await expect(page.locator('.content').getByText('No power').first()).toBeVisible(); // their problems, not "Game not running"
    await shot(page, 'dashboard');

    for (const name of ['Overview', 'Doctor', 'Map', 'Power', 'Transport', 'Resources', 'AWESOME Sink', 'Work']) {
        await rail(page, name).click();
        await expect(page.getByRole('heading', {name, exact: true, level: 1})).toBeVisible();
        await page.waitForTimeout(400);
        await expect(page.locator('.content')).not.toContainText('shared:');
        await shot(page, `page-${name}`);
    }
    // What needs the friend's own PC is not there; your own pages are.
    await rail(page, 'Overview').click();
    await expect(page.getByRole('radio', {name: 'Flow'})).toBeAttached();
    await expect(page.getByRole('radio', {name: 'Recap'})).toHaveCount(0);
    await page.goto('/#/recap');
    await expect(page.getByRole('heading', {name: 'Dashboard', level: 1})).toBeVisible();
    await rail(page, 'Map').click();
    await expect(page.locator('#map-view')).toHaveCount(0);
    await rail(page, 'Settings').click();
    await expect(page.getByRole('heading', {name: 'Settings', level: 1})).toBeVisible();

    await seen.show('closed');
    await expect(line).toContainText(/Not shared right now.*Kim, /);
    await expect(line).not.toContainText('updated');
    await shot(page, 'closed');
    await seen.show('gone');
    await expect(line).toContainText('Link no longer works');
    await backToDemo(page);
    await expect(switcher(page)).toHaveText('Demo world');
    expect(seen.views).toEqual([KIM, KIM, null]);
    expect(errors).toEqual([]);
});

test('Work shows the friend\'s board, view only when they chose that, and an edit of your own still gets saved', async ({page}) => {
    const seen = await friends(page, 'read');
    await rail(page, 'Work').click();
    const add = page.getByPlaceholder(/^Add a task/).first();
    await add.fill('Mine, just before switching');
    await add.press('Enter');
    await switcher(page).click(); // within the 400 ms before an edit is sent
    await page.getByRole('menuitem', {name: /Kim/}).click();
    await expect(page.locator('.status')).toContainText('view only');
    await expect(page.getByText('Task of my friend')).toBeVisible();
    await expect(page.getByText('Mine, just before switching')).toHaveCount(0);
    await expect(page.getByPlaceholder(/^Add a task/)).toHaveCount(0);
    await shot(page, 'work-readonly');
    await expect.poll(() => seen.boards.length).toBeGreaterThan(0);
    await page.waitForTimeout(700);
    expect(seen.boards.map((b) => b.world)).toEqual(seen.boards.map(() => 'Demo world'));
    expect(JSON.stringify(seen.boards)).toContain('Mine, just before switching');
});

test('your own Work list in this browser never moves to a friend\'s board', async ({page}) => {
    const seen = await friends(page);
    await switcher(page).click();
    await page.getByRole('menuitem', {name: /Kim/}).click();
    await expect(page.locator('.status')).toContainText('Shared by a friend');
    await page.evaluate(([k, w]) => {
        localStorage.setItem(k, JSON.stringify([{id: 'l1', text: 'Local'}]));
        localStorage.setItem(`${k}::${encodeURIComponent(w)}`, JSON.stringify([{id: 'l2', text: 'Local too'}]));
    }, [EXTRA, KIM]);
    await rail(page, 'Work').click();
    const add = page.getByPlaceholder(/^Add a task/).first();
    await add.fill('For my friend');
    await add.press('Enter');
    await expect.poll(() => seen.boards.at(-1)?.world).toBe(KIM);
    expect(JSON.stringify(seen.boards)).toContain('Task of my friend');
    expect(JSON.stringify(seen.boards)).not.toContain('Local');
});

test('the Worlds window opens and removes shared factories', async ({page}) => {
    const seen = await friends(page);
    await page.evaluate((w) => localStorage.setItem(`sc-pins-${w}`, '[]'), 'shared:cccccccccccccccc');
    await switcher(page).click();
    await page.getByRole('menuitem', {name: 'All worlds…'}).click();
    const dialog = page.getByRole('dialog', {name: 'Worlds'});
    await expect(dialog.getByRole('button', {name: 'Open Desert base'})).toBeDisabled();
    await shot(page, 'worlds-window');
    await dialog.getByRole('button', {name: 'Remove Old factory'}).click();
    await page.getByRole('dialog', {name: 'Remove Old factory?'}).getByRole('button', {name: 'Remove'}).click();
    await expect(dialog.getByRole('button', {name: 'Remove Old factory'})).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('sc-pins-shared:cccccccccccccccc'))).toBeNull();
    await dialog.getByRole('button', {name: /^Open .*Kim$/}).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.status')).toContainText('Shared by a friend');
    expect(seen.views).toEqual([KIM]);
});

test('a crash on a friend\'s data has a way back to your own world', async ({page}) => {
    const seen = await friends(page);
    await seen.show();
    await expect(page.locator('.status')).toContainText('Shared by a friend');
    // A list that is not a list breaks the rail itself, not one page.
    await page.evaluate(() => {
        window.__f.list = [{name: 'shared:x', kind: 'shared', label: {not: 'text'}}];
        window.__f.status();
    });
    await page.getByRole('button', {name: /Switch world/}).click().catch(() => {});
    await expect(page.getByText('Something went wrong')).toBeVisible();
    await shot(page, 'crash');
    await page.getByRole('button', {name: 'Back to your own world'}).click();
    await expect(switcher(page)).toHaveText('Demo world');
    expect(seen.views).toEqual([null]);
});

test('in the app: the question before a shared factory is added, and a message when one cannot be opened', async ({browser, baseURL}) => {
    const ctx = await browser.newContext({baseURL, userAgent: 'Mozilla/5.0 Chrome/140.0.0.0 Electron/45.5.0 Safari/537.36'});
    const page = await ctx.newPage();
    const answers = [];
    await ctx.route('**/__window/**', (r) => {
        answers.push(new URL(r.request().url()).pathname);
        return r.fulfill({status: 204}); // no new page, as when electron/main.cjs cancels it
    });
    // What electron/main.cjs runs in the page.
    const push = (s) => page.evaluate((x) => {
        window.satiscopeShared = x;
        window.dispatchEvent(new Event('satiscope-shared'));
    }, {ask: null, notice: null, ...s});
    await page.goto('/');
    await expect(page.getByRole('heading', {name: 'Dashboard', level: 1})).toBeVisible();
    const ask = {id: 'aaaaaaaaaaaaaaaa', host: 'quiet-river.trycloudflare.com'};
    await push({ask});
    const box = page.getByRole('dialog', {name: 'Add this shared factory?'});
    await expect(box).toContainText(ask.host);
    await box.getByRole('button', {name: 'Cancel'}).click();
    await box.getByRole('button', {name: 'Add and open'}).click();
    await expect.poll(() => answers).toEqual(['/__window/dismiss', `/__window/addshared/${ask.id}`]);
    await expect(box.getByRole('button', {name: 'Cancel'})).toBeDisabled();
    await push({});
    await expect(box).toBeHidden();

    await push({notice: {message: 'Kim world is not shared right now', detail: 'Later.'}});
    await page.getByRole('dialog', {name: 'Kim world is not shared right now'}).getByRole('button', {name: 'Close'}).last().click();
    await expect.poll(() => answers.at(-1)).toBe('/__window/dismiss');
    await ctx.close();
});
