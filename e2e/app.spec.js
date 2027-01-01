// Browser tests for the new app (React + Ant Design, served at /) on the demo data.
import {test, expect} from '@playwright/test';
import {boxGlb} from './boxglb.js';

// A page that keeps polling can still be in a route handler as it closes; that would fail a test that passed.
test.afterEach(({page}) => page.unrouteAll({behavior: 'ignoreErrors'}));

/* The layers sit on their own tab in the panel beside the map. */
const openLayers = (page) => page.locator('.mapside-tabs .ant-tabs-tab', {hasText: 'Layers'}).click();

async function openApp(page, hash = '') {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`/${hash}`);
    await expect(page.getByText('Demo world', {exact: false}).first()).toBeVisible(); // the status line has the live data
    return errors;
}

test('the dashboard shows the demo world and its problems', async ({page}) => {
    const errors = await openApp(page);
    await expect(page.getByRole('heading', {name: 'Dashboard'})).toBeVisible();
    await expect(page.locator('.sband').getByRole('heading', {name: '3 machines without power'})).toBeVisible();
    await expect(page.getByText('No power').first()).toBeVisible();
    await expect(page.getByRole('button', {name: /on the map/})).toBeVisible();
    expect(errors).toEqual([]);
});

test('Mark fixed hides a problem with an Undo message, and it stays hidden after a reload', async ({page}) => {
    await openApp(page);
    await page.evaluate(() => localStorage.removeItem('sc-hidden'));
    await page.reload();
    await expect(page.getByRole('button', {name: 'Mark fixed'})).toBeVisible();
    await page.getByRole('button', {name: 'Mark fixed'}).click();
    await expect(page.locator('.ant-message')).toContainText('Marked fixed');
    await expect(page.getByRole('button', {name: /1 hidden/})).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', {name: /1 hidden/})).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('sc-hidden'));
});

test('Undo brings the problem back', async ({page}) => {
    await openApp(page);
    await page.evaluate(() => localStorage.removeItem('sc-hidden'));
    await page.reload();
    await page.getByRole('button', {name: 'Mark fixed'}).click();
    await page.locator('.ant-message').getByRole('button', {name: 'Undo'}).click();
    await expect(page.getByRole('button', {name: /hidden/})).toHaveCount(0);
    await page.evaluate(() => localStorage.removeItem('sc-hidden'));
});

test('the pages open from the rail', async ({page}) => {
    const errors = await openApp(page);
    for (const name of ['Transport', 'Power', 'Work']) {
        await page.getByRole('menuitem', {name}).click();
        await expect(page.getByRole('heading', {name, exact: true})).toBeVisible();
    }
    await page.getByRole('menuitem', {name: 'Map'}).click();
    await expect(page.locator('canvas.bigmap')).toBeVisible();
    expect(errors).toEqual([]);
});

test('right click opens the app menu, Go to changes page, and text fields keep the browser menu', async ({page}) => {
    const errors = await openApp(page);
    await page.getByRole('heading').first().click({button: 'right'});
    const menu = page.locator('.ant-dropdown:visible');
    await expect(menu.getByText('Refresh data')).toBeVisible();
    await expect(menu.getByText('Copy link to this page')).toBeVisible();
    await menu.getByText('Go to').hover();
    await page.locator('.ant-dropdown-menu-submenu-popup:visible').getByText('Power', {exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Power', exact: true})).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto('/#/work');
    await page.getByPlaceholder(/Add a task/).click({button: 'right'});
    await expect(page.locator('.ant-dropdown:visible')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('right click on a Work task and phase adds their actions to the menu', async ({page}) => {
    const errors = await openApp(page, '#/work');
    await page.evaluate(() => localStorage.setItem('sc-work-show-suggested', 'true'));
    await page.reload();
    await page.locator('.taskrow').first().click({button: 'right'});
    const menu = page.locator('.ant-dropdown:visible');
    await expect(menu.getByText('Open details', {exact: true})).toBeVisible();
    await expect(menu.getByText('Open phase details')).toBeVisible();
    await expect(menu.getByText('Move to phase')).toBeVisible();
    await expect(menu.getByText('Move to project')).toBeVisible();
    await expect(menu.getByText('Refresh data')).toHaveCount(0); // an element's own menu replaces the app-wide items
    await page.keyboard.press('Escape');
    await page.evaluate(() => localStorage.removeItem('sc-work-show-suggested'));
    expect(errors).toEqual([]);
});

test('Work: a project has a right-click menu with details, rename and delete in centred windows', async ({page}) => {
    const errors = await openApp(page, '#/work');
    await page.evaluate(() => localStorage.setItem('sc-work-projects', JSON.stringify([{
        id: 'p-1',
        name: 'Copper expansion',
        areas: []
    }])));
    await page.reload();
    await page.getByRole('menuitem', {name: /Copper expansion/}).click({button: 'right'});
    const menu = page.locator('.ant-dropdown:visible');
    await expect(menu.getByText('Open details')).toBeVisible();
    await expect(menu.getByText('Rename')).toBeVisible();
    await expect(menu.getByText('Delete project')).toBeVisible();
    await menu.getByText('Open details').click();
    await expect(page.locator('.ant-modal')).toContainText('Copper expansion');
    await expect(page.locator('.ant-drawer')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('menuitem', {name: /Copper expansion/}).click({button: 'right'});
    await page.locator('.ant-dropdown:visible').getByText('Rename').click();
    await page.locator('.ant-modal').getByRole('textbox').fill('Copper phase 2');
    await page.locator('.ant-modal').getByRole('button', {name: 'Save'}).click();
    await expect(page.getByRole('menuitem', {name: /Copper phase 2/})).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('menuitem', {name: /All tasks/}).click({button: 'right'});
    await expect(page.locator('.ant-dropdown:visible').getByText('Open details')).toBeVisible();
    await expect(page.locator('.ant-dropdown:visible').getByText('Refresh data')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('menuitem', {name: /Suggested/}).click({button: 'right'});
    const sys = page.locator('.ant-dropdown:visible');
    await expect(sys.getByText('Open details')).toBeVisible();
    await expect(sys.getByText('Rename')).toHaveCount(0);
    await expect(sys.getByText('Refresh data')).toHaveCount(0);
    await sys.getByText('Open details').click();
    await expect(page.locator('.ant-modal')).toContainText('Suggested');
    await page.evaluate(() => localStorage.removeItem('sc-work-projects'));
    expect(errors).toEqual([]);
});

test('Work: All tasks shows suggested tasks until Show suggested is switched off', async ({page}) => {
    const errors = await openApp(page, '#/work');
    await page.evaluate(() => localStorage.removeItem('sc-work-show-suggested'));
    await page.reload();
    const box = page.getByRole('switch', {name: /Show suggested/});
    await expect(box).toBeChecked();
    expect(await page.locator('.ruletag').count()).toBeGreaterThan(3);
    await box.click();
    await expect(page.locator('.ant-card', {hasText: 'Start here'}).locator('.ruletag')).toHaveCount(3); // no own tasks: the top three
    await page.evaluate(() => localStorage.removeItem('sc-work-show-suggested'));
    expect(errors).toEqual([]);
});

test('Work: adding a task shows it in the list', async ({page}) => {
    await openApp(page, '#/work');
    await page.evaluate(() => localStorage.removeItem('sc-work-user'));
    await page.reload();
    await page.getByPlaceholder('Add a task', {exact: true}).fill('Check the new belt');
    await page.getByPlaceholder('Add a task', {exact: true}).press('Enter');
    await expect(page.getByText('Check the new belt')).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('sc-work-user'));
});

test('Work: tasks can be grouped by project', async ({page}) => {
    await openApp(page, '#/work');
    await page.evaluate(() => {
        localStorage.setItem('sc-work-projects', JSON.stringify([
            {id: 'p-one', name: 'Project One', areas: []},
            {id: 'p-two', name: 'Project Two', areas: []},
        ]));
        localStorage.setItem('sc-work-user', JSON.stringify([
            {key: 'u-one', text: 'Task one', phase: 'own', project: 'p-one', area: null},
            {key: 'u-two', text: 'Task two', phase: 'own', project: 'p-two', area: null},
            {key: 'u-none', text: 'Unassigned task', phase: 'own', project: 'none', area: null},
        ]));
    });
    await page.reload();
    await page.getByText('By project', {exact: true}).click();
    const groupOf = (name) => page.locator('.phasegroup').filter({has: page.locator('.taskgroup b', {hasText: name})});
    await expect(groupOf('Project One')).toContainText('Task one');
    await expect(groupOf('Project Two')).toContainText('Task two');
    await expect(groupOf('Uncategorised')).toContainText('Unassigned task');
    await page.locator('.projnav').getByText('Project One', {exact: true}).click();
    await expect(page.getByText('By project', {exact: true})).toHaveCount(0);
    await expect(page.locator('.phasegroup')).not.toHaveCount(0);
    await page.evaluate(() => ['sc-work-projects', 'sc-work-user'].forEach((k) => localStorage.removeItem(k)));
});

test('Work: a task added under a phase, dragged to another phase, then moved to Uncategorised from its menu', async ({page}) => {
    await openApp(page, '#/work');
    await page.evaluate(() => {
        localStorage.setItem('sc-work-projects', JSON.stringify([{id: 'p-test', name: 'Test project', areas: []}]));
        localStorage.setItem('sc-work-phases', JSON.stringify({
            'p-test': [{
                id: 'ph-a',
                label: 'Foundations'
            }, {id: 'ph-b', label: 'Walls'}]
        }));
        localStorage.removeItem('sc-work-user');
        localStorage.removeItem('sc-work-extra');
    });
    await page.reload();
    await page.locator('.projnav').getByText('Test project').click();
    const groupOf = (name) => page.locator('.phasegroup').filter({has: page.locator('.taskgroup b', {hasText: name})});
    // add directly under Foundations
    await groupOf('Foundations').getByRole('button', {name: 'Add task'}).click();
    await page.getByLabel('New task in Foundations').fill('Pour the floor');
    await page.getByLabel('New task in Foundations').press('Enter');
    await expect(groupOf('Foundations')).toContainText('Pour the floor');
    // drag it to Walls
    await groupOf('Foundations').locator('.taskrow', {hasText: 'Pour the floor'}).dragTo(groupOf('Walls').locator('.taskgroup'));
    await expect(groupOf('Walls')).toContainText('Pour the floor');
    await expect(page.locator('.ant-message')).toContainText('Moved to Walls');
    // the … menu moves it to the Uncategorised project
    await page.getByRole('button', {name: 'Actions for Pour the floor'}).click();
    await page.locator('.ant-dropdown').getByRole('menuitem', {name: 'Move to project'}).hover();
    await page.locator('.ant-dropdown-menu-sub').getByRole('menuitem', {name: 'Uncategorised'}).click();
    await expect(page.locator('.taskrow', {hasText: 'Pour the floor'})).toHaveCount(0);
    await page.locator('.projnav').getByText('Uncategorised').click();
    await expect(page.getByText('Pour the floor')).toBeVisible();
    await page.evaluate(() => ['sc-work-projects', 'sc-work-phases', 'sc-work-user', 'sc-work-extra'].forEach((k) => localStorage.removeItem(k)));
});

// ---- Map tab ----
// A 1x1 PNG stands in for the world map (the real image is never in the repo); createImageBitmap resizes it.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'); // a valid 1x1 grey PNG (the old one did not decode)
const withMapImage = (page) => page.route('**/assets/world-map.jpg', (r) => r.fulfill({
    status: 200,
    contentType: 'image/png',
    body: PNG
}));

test('the Map tab draws the map and finds a machine through the search', async ({page}) => {
    await withMapImage(page);
    const errors = await openApp(page, '#/map');
    await expect(page.locator('canvas.bigmap')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0); // the old map page is not embedded any more
    await page.getByPlaceholder(/Find an area/).fill('Constructor');
    await page.getByText('Constructor, Concrete factory').click();
    await expect(page.locator('.mapinfo')).toContainText('Constructor');
    expect(errors).toEqual([]);
});

test('the search finds the nearest power slug, and Next nearest walks to another one', async ({page}) => {
    await withMapImage(page);
    const errors = await openApp(page, '#/map');
    await page.getByPlaceholder(/Find an area/).fill('slug');
    await page.getByText('Nearest Blue Power Slug').click();
    const card = page.locator('.mapinfo');
    await expect(card).toContainText('Blue Power Slug');
    await expect(card).toContainText('6 Blue slugs');
    const first = await card.textContent();
    await card.getByRole('button', {name: 'Next nearest'}).click();
    await expect(card).not.toHaveText(first);
    await expect(card).toContainText('Blue Power Slug');
    await card.getByRole('button', {name: 'Show only Blue slugs'}).click();
    const filters = await page.evaluate(() => JSON.parse(localStorage.getItem('sc-map-filters')));
    expect(filters.collect.kind).toContain('mercer');
    expect(filters.collect.kind).not.toContain('slugBlue');
    expect(errors).toEqual([]);
});

test('clicking a machine on the map selects it', async ({page}) => {
    await withMapImage(page);
    await openApp(page, '#/map');
    await page.getByPlaceholder(/Find an area/).fill('Constructor');
    await page.getByText('Constructor, Concrete factory').click();
    await page.getByRole('button', {name: 'Close details'}).click();
    await expect(page.locator('.mapinfo')).toHaveCount(0);
    const box = await page.locator('canvas.bigmap').boundingBox(); // the search flew to the machine, so it sits at the centre
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.mapinfo')).toContainText('Constructor');
});

test('Show on map from the dashboard rings the problem', async ({page}) => {
    await withMapImage(page);
    await openApp(page);
    await page.evaluate(() => localStorage.removeItem('sc-hidden'));
    await page.reload();
    await page.getByRole('button', {name: /on the map/}).click();
    await expect(page.locator('.ant-alert')).toContainText(/without power/);
    await expect(page.locator('canvas.bigmap')).toBeVisible();
});

test('layer choices and the background switch are remembered', async ({page}) => {
    await withMapImage(page);
    await openApp(page, '#/map');
    await page.evaluate(() => {
        localStorage.removeItem('sc-map-layers');
        localStorage.removeItem('sc-map-bg');
    });
    await page.reload();
    await openLayers(page);
    await page.getByLabel('Belts').uncheck();
    await page.locator('.mapbg').getByText('Colour map').click(); // the dark map is the default
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sc-map-layers')))).not.toContain('belts');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sc-map-bg')))).toBe('colour');
    await page.reload();
    await expect(page.locator('.mapbg .ant-segmented-item-selected')).toHaveText('Colour map');
    await openLayers(page);
    await expect(page.getByLabel('Belts')).not.toBeChecked();
    await page.evaluate(() => {
        localStorage.removeItem('sc-map-layers');
        localStorage.removeItem('sc-map-bg');
    });
});

test('without the world image the map says so and still works', async ({page}) => {
    await page.route(/\/assets\/world-map(-hd)?\.jpg$/, (r) => r.fulfill({status: 404, body: 'Not found'}));
    await openApp(page, '#/map');
    await expect(page.getByText('World map missing')).toBeVisible();
    await expect(page.locator('canvas.bigmap')).toBeVisible();
});

test('Overview lists every factory, filters to problems, and a new factory is remembered', async ({page}) => {
    const errors = await openApp(page, '#/overview');
    await page.evaluate(() => localStorage.removeItem('sc-factories'));
    await page.reload();
    await expect(page.getByRole('heading', {name: 'Overview'})).toBeVisible();
    // Six cards first; the factory list is one click away.
    for (const name of ['Factories', 'Problems', 'Power', 'Transport', 'Resources', 'Work']) await expect(page.locator('.ovcard').getByRole('heading', {name})).toBeVisible();
    const openList = () => page.getByRole('button', {name: /^All \d+/}).click();
    await openList();
    const rows = page.getByRole('list', {name: 'Factories'}).getByRole('listitem');
    await expect(rows.first().getByRole('button', {name: /^Open details/})).toBeVisible();
    const all = await rows.count();
    await page.getByLabel('Problems only').check();
    expect(await rows.count()).toBeLessThanOrEqual(all);
    await expect(rows.filter({hasText: 'Nothing to do.'})).toHaveCount(0);
    await page.getByLabel('Problems only').uncheck();
    await rows.first().getByRole('button', {name: /^Open details/}).click();
    await expect(page.locator('.ant-modal')).toContainText('Diagnosis');
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'New factory'}).click();
    await page.getByLabel('Name').fill('Test works');
    await page.getByLabel('Areas').click();
    await page.locator('.ant-select-item-option').first().click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Add factory'}).click();
    await expect(page.getByText('Test works').first()).toBeVisible();
    await page.reload();
    await openList();
    await expect(page.getByText('Test works').first()).toBeVisible();
    await page.getByRole('button', {name: 'Open details of Test works'}).click();
    await expect(page.locator('.ant-modal')).toContainText('Lines');
    await page.keyboard.press('Escape');
    await page.locator('.ovfactories').getByRole('button', {name: 'Overview'}).click();
    await page.locator('.powbox').getByRole('button', {name: 'Power'}).click();
    await expect(page.getByRole('heading', {name: 'Power', exact: true})).toBeVisible();
    expect(errors).toEqual([]);
});

test('a factory without power says so in its window, also under Diagnosis', async ({page}) => {
    await openApp(page, '#/overview');
    await page.locator('.facgrid').getByRole('button', {name: /Concrete factory/}).click();
    const win = page.locator('.ant-modal');
    await expect(win).toContainText('2 machines: no wire');
    await expect(win.getByText('No problems in this factory')).toHaveCount(0);
});

test('Resources, Containers: filters full ones, picks one and shows it on the map; the menu stays on Resources', async ({page}) => {
    const errors = await openApp(page, '#/resources');
    await page.getByRole('tab', {name: 'Containers', exact: true}).click();
    await expect(page).toHaveURL(/#\/storage/);
    await expect(page.getByRole('menuitem', {name: 'Resources'})).toHaveClass(/ant-menu-item-selected/);
    await page.locator('.ant-segmented-item', {hasText: /^Full/}).click();
    const full = page.locator('.tiles-big > button.t-full');
    expect(await full.count()).toBe(13); // one full stack in a big container is not a full container
    await expect(page.locator('.tiles-big > button.t-empty').first()).toBeDisabled();
    await full.last().click();
    await expect(full.last()).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', {name: 'Show on map'}).click();
    await expect(page).toHaveURL(/#\/map\?show=store%3A/);
    await page.evaluate(() => localStorage.removeItem('sc-st-filter'));
    expect(errors).toEqual([]);
});

test('Settings shows the history retention and saves a change', async ({page}) => {
    const errors = await openApp(page, '#/settings');
    await page.getByRole('menuitem', {name: 'History'}).click();
    await expect(page.getByText('Save history')).toBeVisible();
    const days = page.getByLabel('Keep for');
    await expect(days).toHaveValue('30');
    await days.fill('14');
    await days.press('Enter');
    await expect(page.locator('.ant-message')).toContainText('Applied');
    await page.getByRole('button', {name: 'Reset history to recommended'}).click();
    await expect(days).toHaveValue('30');
    expect(errors).toEqual([]);
});

test('Settings lists the demo backups and Back up now adds one', async ({page}) => {
    const errors = await openApp(page, '#/settings');
    await expect(page.getByRole('heading', {name: 'Settings'})).toBeVisible();
    await page.getByRole('menuitem', {name: 'Backups'}).click();
    await expect(page.getByRole('heading', {name: 'Backups'})).toBeVisible();
    const rows = page.locator('.ant-table-tbody tr.ant-table-row');
    const before = await rows.count();
    expect(before).toBeGreaterThan(0);
    await page.getByRole('button', {name: 'Back up now'}).click();
    await expect(page.locator('.ant-message')).toContainText('Backed up 1 save');
    await expect(rows).toHaveCount(before + 1);
    expect(errors).toEqual([]);
});

test('Settings restores a demo backup after confirming the dialog', async ({page}) => {
    const errors = await openApp(page, '#/settings');
    await page.getByRole('menuitem', {name: 'Backups'}).click();
    const firstRow = page.locator('.ant-table-tbody tr.ant-table-row').first();
    await expect(firstRow).toBeVisible();
    await firstRow.getByRole('button', {name: 'Restore'}).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText(/Restore Demo world from /);
    await dlg.getByRole('button', {name: 'Restore'}).click();
    await expect(page.locator('.ant-message')).toContainText(/Restored Demo world from /);
    expect(errors).toEqual([]);
});

// ---- Map pins (localStorage sc-pins-<world>; the demo world is "Demo world") ----
const PINS_KEY = 'sc-pins-Demo world';

async function addPin(page, title, note) {
    await page.getByRole('button', {name: 'pushpin Pin', exact: true}).click();
    await expect(page.locator('canvas.bigmap.placing')).toBeVisible();
    const box = await page.locator('canvas.bigmap').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const dlg = page.getByRole('dialog', {name: 'New pin'});
    await dlg.getByLabel('Title').fill(title);
    if (note) await dlg.getByLabel('Note').fill(note);
    await dlg.getByRole('button', {name: 'Add pin'}).click();
    await expect(page.locator('.mapinfo')).toContainText(title);
}

test('a pin added on the map persists after a reload and the search finds it by its note', async ({page}) => {
    await withMapImage(page);
    const errors = await openApp(page, '#/map');
    await page.evaluate((k) => localStorage.removeItem(k), PINS_KEY);
    await page.reload();
    await addPin(page, 'Future oil refinery', 'Needs two water extractors');
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).map((p) => p.title), PINS_KEY)).toEqual(['Future oil refinery']);
    await page.reload();
    await expect(page.locator('canvas.bigmap')).toBeVisible();
    await page.getByPlaceholder(/Find an area/).fill('water extractors');
    await page.getByText('Future oil refinery (note pin)').click();
    await expect(page.locator('.mapinfo')).toContainText('Needs two water extractors');
    await page.evaluate((k) => localStorage.removeItem(k), PINS_KEY);
    expect(errors).toEqual([]);
});

test('renaming an area you drew keeps it an area', async ({page}) => {
    await withMapImage(page);
    const errors = await openApp(page, '#/map');
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify([{id: 'a1', x: 0, y: 0, title: 'Steel', kind: 'Area', box: [-100, -100, 100, 100], created: 1}])), PINS_KEY);
    await page.reload();
    await page.getByPlaceholder(/Find an area/).fill('Steel');
    await page.getByText('Steel (area pin)').click();
    await page.locator('.mapinfo').getByRole('button', {name: 'Edit'}).first().click();
    const dlg = page.getByRole('dialog', {name: 'Edit pin'});
    await dlg.getByLabel('Name').fill('Steel works');
    await dlg.getByRole('button', {name: 'Save'}).click();
    await expect(page.locator('.mapinfo')).toContainText('Steel works');
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0].kind, PINS_KEY)).toBe('Area');
    await page.evaluate((k) => localStorage.removeItem(k), PINS_KEY);
    expect(errors).toEqual([]);
});

test('Escape leaves pin mode without adding a pin', async ({page}) => {
    await withMapImage(page);
    await openApp(page, '#/map');
    await page.getByRole('button', {name: 'pushpin Pin', exact: true}).click();
    await expect(page.locator('canvas.bigmap.placing')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('canvas.bigmap.placing')).toHaveCount(0);
});

test('deleting a pin shows a message, and Undo brings it back', async ({page}) => {
    await withMapImage(page);
    await openApp(page, '#/map');
    await page.evaluate((k) => localStorage.removeItem(k), PINS_KEY);
    await page.reload();
    await addPin(page, 'Spare coal node');
    await page.locator('.mapinfo').getByRole('button', {name: 'Delete'}).click();
    await page.locator('.ant-popconfirm').getByRole('button', {name: 'Delete'}).click();
    await expect(page.locator('.ant-message')).toContainText('Pin deleted');
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).length, PINS_KEY)).toBe(0);
    await page.locator('.ant-message').getByRole('button', {name: 'Undo'}).click();
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).map((p) => p.title), PINS_KEY)).toEqual(['Spare coal node']);
    await page.getByPlaceholder(/Find an area/).fill('Spare coal');
    await page.getByText('Spare coal node (note pin)').click();
    await expect(page.locator('.mapinfo')).toContainText('Spare coal node');
    await page.evaluate((k) => localStorage.removeItem(k), PINS_KEY);
});

/* History charts on Power and Overview. /api/forecast is routed in these tests, so they do not depend on the server side of the forecast. */
const FORECAST = {
    at: Date.now(),
    power: {
        usedMW: 1842,
        capacityMW: 2400,
        headroomMW: 558,
        trendMWPerHour: 38,
        capacityTrendMWPerHour: 0,
        minutesToLimit: 880,
        level: 'warn',
        windowMin: 60,
        samples: 60
    },
    battery: {state: 'draining', pct: 62, netMW: -40, minutesLeft: 130, minutesToFull: null},
    notes: ['Use is climbing 38 MW an hour. Add generators before the evening peak.'],
};
const routeForecast = (page, body) => page.route('**/api/forecast', (r) => (body ? r.fulfill({json: body}) : r.fulfill({
    status: 404,
    json: {error: 'Not found'}
})));

test('Power draws the demo power graph, remembers the range and shows values on hover', async ({page}) => {
    await routeForecast(page, null);
    const errors = await openApp(page, '#/power');
    await page.evaluate(() => localStorage.removeItem('sc-history-range'));
    await page.reload();
    await expect(page.getByRole('heading', {name: 'Power'})).toBeVisible();
    const power = page.getByRole('img', {name: 'Power consumption and capacity in MW over time'});
    await expect(power).toBeVisible();
    await expect(page.locator('.plegend')).toContainText('Consumption');
    await expect(page.getByText('Power forecast')).toHaveCount(0); // no forecast endpoint: the card stays hidden
    const box = await power.boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect(page.locator('.ctip')).toContainText('Capacity');
    await page.getByText('10 min', {exact: true}).click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sc-history-range'))).toBe('"10m"');
    await page.reload();
    await expect(page.locator('.ant-segmented-item-selected')).toContainText('10 min');
    await page.evaluate(() => localStorage.removeItem('sc-history-range'));
    expect(errors).toEqual([]);
});

test('the old History address opens Power', async ({page}) => {
    await routeForecast(page, null);
    const errors = await openApp(page, '#/overview');
    await page.goto('/#/history');
    await expect(page.getByRole('heading', {name: 'Power'})).toBeVisible();
    await expect(page.getByRole('menuitem', {name: 'History'})).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('Power still draws against an older companion that does not know max consumption', async ({page}) => {
    await routeForecast(page, null);
    await page.route('**/api/history?*', (r) => (r.request().url().includes('powerMaxMW') ? r.fulfill({
        status: 400,
        json: {error: 'Unknown metric'}
    }) : r.continue()));
    const errors = await openApp(page, '#/power');
    await expect(page.getByRole('img', {name: 'Power consumption and capacity in MW over time'})).toBeVisible();
    await expect(page.locator('.plegend')).not.toContainText('Max consumption');
    await expect(page.getByText('Could not read the history')).toHaveCount(0);
    expect(errors.filter((e) => !/400/.test(e))).toEqual([]);
});

test('Power says when history is off and points to Settings', async ({page}) => {
    await routeForecast(page, null);
    await page.route('**/api/history/info', (r) => r.fulfill({
        json: {
            enabled: false,
            active: false,
            retentionDays: 30,
            sampleSeconds: 60,
            samples: 0
        }
    }));
    await page.route('**/api/history?*', (r) => r.fulfill({
        json: {
            from: 0,
            to: 0,
            stepSeconds: 300,
            t: [],
            series: {}
        }
    }));
    await openApp(page, '#/power');
    await expect(page.getByText('History is off', {exact: false})).toBeVisible();
    await page.getByRole('button', {name: 'Open Settings'}).click();
    await expect(page.getByRole('heading', {name: 'Settings'})).toBeVisible();
});

test('the power forecast shows on Power and as a Dashboard favourite', async ({page}) => {
    await routeForecast(page, FORECAST);
    const errors = await openApp(page, '#/power');
    const card = page.locator('.forecast');
    await expect(card).toContainText('Add power or cut load now.');
    await expect(card).toContainText('14 h 40 min');
    await expect(card).toContainText('2 h 10 min');
    await page.evaluate(() => localStorage.setItem('sc-favs', JSON.stringify(['power', 'forecast'])));
    await page.goto('/#/dashboard');
    const tile = page.locator('.figs').getByRole('button', {name: /Power forecast/});
    await expect(tile).toContainText('to limit');
    await expect(tile).toContainText('batteries 2 h 10 min left');
    await tile.click();
    await expect(page.getByRole('heading', {name: 'Power', exact: true})).toBeVisible();
    await expect(page.locator('.forecast')).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('sc-favs'));
    expect(errors).toEqual([]);
});

test('the Dashboard bar swaps names for icons when they do not fit', async ({page}) => {
    const errors = await openApp(page, '#/dashboard');
    await page.evaluate(() => localStorage.setItem('sc-favs', JSON.stringify(['power', 'peak', 'free', 'batteries', 'forecast',
        'generators', 'machines', 'unpowered', 'idle', 'backed', 'extractors', 'problems'])));
    await page.setViewportSize({width: 1280, height: 800});
    await page.reload();
    const bar = page.locator('.figs');
    await expect(bar).toHaveClass(/figs-icons/);
    await expect(bar.locator('.fig')).toHaveCount(12);
    await bar.getByRole('button', {name: /Max consumption/}).hover();
    await expect(page.getByRole('tooltip')).toContainText('Max consumption');
    // One row at every desktop width, including those where the names fit as text but not in equal 150 px cells.
    for (const width of [1920, 1725, 1500, 1280, 1100]) {
        await page.setViewportSize({width, height: 800});
        await expect.poll(() => bar.locator('.fig').evaluateAll((c) => new Set(c.map((x) => x.offsetTop)).size)).toBe(1);
    }
    await page.evaluate(() => localStorage.removeItem('sc-favs'));
    await page.reload();
    await page.setViewportSize({width: 1280, height: 800});
    await expect(bar.locator('.fig')).toHaveCount(5);
    await expect(bar).not.toHaveClass(/figs-icons/);
    await expect(bar.locator('.fig-i:visible')).toHaveCount(5);
    expect(errors).toEqual([]);
});

test('Settings saves a forecast threshold and resets it', async ({page}) => {
    const errors = await openApp(page, '#/settings');
    await page.getByRole('menuitem', {name: 'Power forecast'}).click();
    const warn = page.getByLabel('Warn when the limit is within');
    await expect(warn).toHaveValue('60');
    await warn.fill('30');
    await warn.press('Enter');
    await expect(page.locator('.ant-message')).toContainText('Applied');
    await page.getByRole('button', {name: 'Reset power forecast to recommended'}).click();
    await expect(warn).toHaveValue('60');
    expect(errors).toEqual([]);
});

test('Simple mode shows the top problem without the rail, is remembered, and a problem opens the full Dashboard', async ({page}) => {
    const errors = await openApp(page, '#/dashboard');
    await page.evaluate(() => {
        localStorage.removeItem('sc-hidden');
        localStorage.removeItem('sc-simple');
    });
    await page.reload();
    await page.getByRole('button', {name: 'Simple'}).click();
    await expect(page.getByRole('button', {name: 'Full view'})).toBeVisible();
    await expect(page.getByRole('menuitem', {name: 'Overview'})).toHaveCount(0); // no rail
    await expect(page.locator('.simple-now')).toContainText('What to do');
    await expect(page.getByText('Consumption')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', {name: 'Full view'})).toBeVisible(); // remembered
    await page.locator('.simple-row').first().click();
    await expect(page).toHaveURL(/#\/dashboard\?show=/);
    await expect(page.getByRole('button', {name: 'Simple'})).toBeVisible();
    await expect(page.locator('#detail-d .detail')).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('sc-simple'));
    expect(errors).toEqual([]);
});

test('Simple mode lists the open work beside the map; the column filters, hides and remembers', async ({page}) => {
    const errors = await openApp(page, '#/dashboard');
    await page.evaluate(() => {
        localStorage.setItem('sc-simple', 'true');
        localStorage.setItem('sc-work-show-suggested', 'true'); // suggestions are off by default
        localStorage.removeItem('sc-simple-work');
        localStorage.removeItem('sc-work-done');
    });
    await page.reload();
    const col = page.getByRole('complementary', {name: 'Work list'});
    await expect(col).toContainText('Fix factories');
    const open0 = await col.locator('.simplework-row').count();
    await col.getByRole('checkbox').first().click(); // done tasks leave the list
    await expect(col.locator('.simplework-row')).toHaveCount(open0 - 1);
    await col.getByRole('button', {name: 'Filter the work list'}).click();
    await page.getByText('Area', {exact: true}).click();
    await page.keyboard.press('Escape');
    await page.reload();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sc-simple-work')).group)).toBe('area'); // remembered
    await page.getByRole('button', {name: 'Hide the work list'}).click();
    await expect(col).toHaveCount(0);
    await page.getByRole('button', {name: 'Show the work list'}).click();
    await expect(col).toBeVisible();
    await page.evaluate(() => {
        localStorage.removeItem('sc-simple');
        localStorage.removeItem('sc-simple-work');
        localStorage.removeItem('sc-work-done');
    });
    expect(errors).toEqual([]);
});


// ---- Map layers, filters and remembered state ----
test('the map panel holds the key and the layers beside the map, and stays hidden when you hide it', async ({page}) => {
    const errors = await openApp(page, '#/map');
    await page.evaluate(() => ['sc-map-panel', 'sc-map-tab'].forEach((k) => localStorage.removeItem(k)));
    await page.reload();
    const panel = page.getByRole('complementary', {name: 'Key and layers'});
    await expect(panel).toContainText('Number of problems in an area');
    await page.getByRole('button', {name: 'Hide panel'}).click();
    await expect(panel).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button', {name: 'Key and layers'})).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('sc-map-panel'));
    expect(errors).toEqual([]);
});

test('the Layers panel has pipes, hypertubes and filters, and the map remembers its state after a reload', async ({page}) => {
    await withMapImage(page);
    await openApp(page, '#/map');
    await page.evaluate(() => {
        ['sc-map-layers', 'sc-map-layers-v', 'sc-map-filters', 'sc-map-only-problems', 'sc-map-view'].forEach((k) => localStorage.removeItem(k));
    });
    await page.reload();
    await openLayers(page);
    await expect(page.locator('#layer-pipes')).toBeChecked();
    await expect(page.locator('#layer-hypertubes')).toBeChecked();
    await page.getByText('Resource nodes').last().click(); // opens the node filter
    await page.getByRole('checkbox', {name: /Copper Ore/}).uncheck();
    await page.locator('.mapbar .ant-segmented-item', {hasText: 'Problems only'}).click();
    await page.reload();
    await expect(page.locator('.mapbar .ant-segmented-item-selected', {hasText: 'Problems only'})).toHaveCount(1);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sc-map-filters')).nodes.res)).toContain('Copper Ore');
});

test('the Layers panel has a Power poles layer that is off by default and remembered', async ({page}) => {
    await withMapImage(page);
    const errors = await openApp(page, '#/map');
    await page.evaluate(() => {
        ['sc-map-layers', 'sc-map-layers-v'].forEach((k) => localStorage.removeItem(k));
    });
    await page.reload();
    await openLayers(page);
    await expect(page.locator('#layer-poles')).not.toBeChecked();
    await page.locator('#layer-poles').check();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sc-map-layers')))).toContain('poles');
    await page.reload();
    await openLayers(page);
    await expect(page.locator('#layer-poles')).toBeChecked();
    await page.evaluate(() => {
        localStorage.removeItem('sc-map-layers');
    });
    expect(errors).toEqual([]);
});

test('the Map switches to a 3D view with the machines at their heights', async ({page}) => {
    await withMapImage(page);
    await openApp(page, '#/map');
    await page.locator('#map-view').getByText('3D', {exact: true}).click();
    await expect(page.locator('[data-view="3d"]')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__view3d?.stats().units ?? 0)).toBeGreaterThan(0);
    await page.locator('#map-view').getByText('2D', {exact: true}).click();
    await expect(page.locator('[data-view="3d"]')).toHaveCount(0);
});

test('the 3D view falls back to its own shapes when models are missing, broken or only some exist', async ({page}) => {
    await withMapImage(page);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const flow = await (await page.request.get('/api/flow')).json();
    const classes = [...new Set(Object.values(flow.machines).map((m) => m.cls))];
    const stats = async () => {
        await page.locator('#map-view').getByText('3D', {exact: true}).click();
        await expect.poll(() => page.evaluate(() => window.__view3d?.stats().units ?? 0)).toBeGreaterThan(0);
        await page.waitForTimeout(500);
        return page.evaluate(() => window.__view3d.stats());
    };
    // No index at all.
    await page.route('**/assets/models/index.json', (r) => r.fulfill({status: 404, body: 'no'}));
    await openApp(page, '#/map');
    expect((await stats()).models).toBe(0);
    // An index that is not JSON.
    await page.unroute('**/assets/models/index.json');
    await page.route('**/assets/models/index.json', (r) => r.fulfill({body: '<html>', contentType: 'application/json'}));
    await page.reload();
    expect((await stats()).models).toBe(0);
    // One class has a model, one lists a file that is missing, one file is not a model.
    const [a, b, c] = classes;
    await page.unroute('**/assets/models/index.json');
    await page.route('**/assets/models/index.json', (r) => r.fulfill({json: {version: 1, models: {[a]: {file: 'a.glb'}, [b]: {file: 'b.glb'}, ...(c ? {[c]: {file: 'c.glb'}} : {})}}}));
    await page.route('**/assets/models/a.glb', (r) => r.fulfill({body: boxGlb(4, 5, 6), contentType: 'model/gltf-binary'}));
    await page.route('**/assets/models/b.glb', (r) => r.fulfill({status: 404, body: 'no'}));
    await page.route('**/assets/models/c.glb', (r) => r.fulfill({body: 'not a model', contentType: 'model/gltf-binary'}));
    await page.reload();
    const s = await stats();
    expect(s.models).toBe(1);
    expect(s.groups).toBeGreaterThan(1);
    expect(errors).toEqual([]);
});

test('the app opens on the page it was left on', async ({page}) => {
    await openApp(page, '#/power');
    await page.goto('/');
    await expect(page).toHaveURL(/#\/power/);
});

test('the Predicted speed layer lists causes, follows one to its machines and goes off again', async ({page}) => {
    await withMapImage(page);
    const errors = await openApp(page, '#/map');
    const map = page.locator('[data-flow]');
    await expect(map).toHaveAttribute('data-flow', 'off');
    await openLayers(page);
    await expect(page.locator('.mapside-tabs').getByText('Causes')).toHaveCount(0); // the tab belongs to the layer
    await page.getByRole('checkbox', {name: 'Predicted speed'}).check();
    await expect(map).toHaveAttribute('data-flow', 'on');
    await page.getByRole('button', {name: 'Show causes'}).click();
    const causes = page.getByRole('list', {name: 'Causes'});
    await expect(causes.getByRole('button').first()).toContainText('Miner Mk.1 without power');
    await causes.getByRole('button', {name: /Mk\.2 belt full at 120 \/min/}).click();
    await expect(map).toHaveAttribute('data-flow', 'way');
    const card = page.locator('.mapinfo');
    await expect(card).toContainText('This Mk.2 belt is full at 120 /min with more Iron Ingot waiting.');
    await expect(card).toContainText('4 machines');
    await card.locator('.mrow').first().click(); // one of the machines: its own card with the way back to the belt
    await expect(card).toContainText('Predicted speed');
    await expect(card.locator('.dact').first()).toContainText('This Mk.2 belt is full');
    await card.getByRole('button', {name: 'Close details'}).click();
    await expect(map).toHaveAttribute('data-flow', 'on');
    await page.reload();
    await expect(map).toHaveAttribute('data-flow', 'on'); // remembered
    await openLayers(page);
    await page.getByRole('checkbox', {name: 'Predicted speed'}).uncheck();
    await expect(map).toHaveAttribute('data-flow', 'off');
    await expect(page.locator('.mapside-tabs').getByText('Causes')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('without a save the Predicted speed layer says why and the map keeps working', async ({page}) => {
    await withMapImage(page);
    await page.route('**/api/flow*', (r) => r.fulfill({status: 503, contentType: 'application/json', body: '{"error":"No save of this world on this PC"}'}));
    const errors = await openApp(page, '#/map');
    await openLayers(page);
    await page.getByRole('checkbox', {name: 'Predicted speed'}).check();
    await expect(page.locator('.flowstate')).toHaveText('No save of this world on this PC');
    await page.getByPlaceholder(/Find an area/).fill('Constructor');
    await page.getByText('Constructor, Concrete factory').click();
    await expect(page.locator('.mapinfo')).toContainText('Constructor');
    expect(errors).toEqual([]);
});

test('Doctor lists diagnoses with exact fixes, adds a fix to Work, filters by type and shows one on the map', async ({page}) => {
    const errors = await openApp(page, '#/doctor');
    await expect(page.getByRole('heading', {name: 'Doctor'})).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('sc-work-user'));
    await expect(page.locator('.docdetail .dacttext')).toBeVisible();
    await expect(page.getByText('Belt limit').first()).toBeVisible();
    // Picking a row shows its own detail; Add to Work makes a task in the Fix phase, with Undo.
    await page.locator('.doclist .ant-table-row', {hasText: 'Belt limit'}).click();
    await expect(page.locator('.dacttext')).toContainText('belt limit');
    await expect(page.getByText('Likely').first()).toBeVisible();
    await page.getByRole('button', {name: 'Add to Work'}).first().click();
    await expect(page.getByRole('button', {name: /Task added/}).first()).toBeVisible();
    const mine = () => page.evaluate(() => JSON.parse(localStorage.getItem('sc-work-user') || '[]'));
    expect((await mine()).length).toBe(1);
    expect((await mine())[0].doctor).toBeTruthy();
    // Added tasks are removed with one click, no confirmation.
    await page.getByRole('button', {name: /Task added/}).first().click();
    expect((await mine()).length).toBe(0);
    // The Show menu holds the extra lists and stays open while you tick.
    await page.getByRole('button', {name: 'Show', exact: false}).filter({hasText: /^Show$/}).click();
    await page.getByRole('menuitem', {name: /Backed up lines/}).click();
    await expect(page.getByRole('menuitem', {name: /Backed up lines/})).toBeVisible();
    await expect(page.getByText('1 extra on')).toBeVisible();
    await page.getByRole('menuitem', {name: /Backed up lines/}).click();
    await page.keyboard.press('Escape');
    // Type filter and the factory view.
    await page.locator('.ant-segmented-item', {hasText: /^Supply/}).click();
    await expect(page.locator('.doclist .ant-table-row', {hasText: 'Belt limit'})).toHaveCount(0);
    await page.locator('.ant-segmented-item', {hasText: /^All/}).click();
    await page.getByRole('tab', {name: 'By factory'}).click();
    // Picking a factory stays on the page and shows its problem; one without power says so.
    await page.locator('.doclist .ant-table-row', {hasText: 'Concrete factory'}).click();
    await expect(page.locator('.dacttext')).toContainText('2 machines without power');
    await page.getByRole('tab', {name: /^Problems/}).click();
    await page.getByRole('button', {name: 'Show on map'}).click();
    await expect(page).toHaveURL(/#\/map\?show=doc-/);
    await expect(page.locator('canvas.bigmap')).toBeVisible();
    expect(errors).toEqual([]);
});

test('Doctor resolves, snoozes and dismisses, and ticking every fix resolves the diagnosis', async ({page}) => {
    const errors = await openApp(page, '#/doctor');
    await page.evaluate(() => {
        localStorage.removeItem('sc-hidden');
        localStorage.removeItem('sc-work-done');
        localStorage.removeItem('sc-doc-auto');
    });
    await page.reload();
    const row = page.locator('.doclist .ant-table-row', {hasText: 'Belt limit'});
    await row.click();
    await expect(page.locator('.crop canvas').first()).toBeVisible();
    const hidden = () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('sc-hidden') || '{}')).filter((k) => k.startsWith('doc-')));
    await page.getByRole('button', {name: 'Snooze 1 hour'}).click();
    expect((await hidden()).length).toBe(1);
    await page.locator('.ant-message').getByRole('button', {name: 'Undo'}).first().click();
    expect((await hidden()).length).toBe(0);
    await page.getByRole('button', {name: 'Dismiss'}).click();
    expect((await hidden()).length).toBe(1);
    await page.getByRole('button', {name: 'Restore'}).click();
    expect((await hidden()).length).toBe(0);
    // Every fix ticked: the diagnosis resolves by itself.
    const boxes = page.locator('.dfix .ant-checkbox-input');
    const n = await boxes.count();
    for (let i = 0; i < n; i += 1) await boxes.nth(i).check();
    await expect.poll(hidden).toHaveLength(1);
    expect(errors).toEqual([]);
});

test('a factory window on Overview lists its diagnoses and opens one in the Doctor', async ({page}) => {
    const errors = await openApp(page, '#/doctor');
    const area = await page.evaluate(() => fetch('/api/doctor').then((r) => r.json()).then((d) => d.diagnoses.find((x) => x.kind === 'limit').area));
    await page.goto(`/#/overview?show=area:${area}`);
    await page.reload();
    const win = page.locator('.ant-modal');
    await expect(win.getByText('Diagnosis')).toBeVisible();
    await expect(win.getByText('Belt limit', {exact: true})).toBeVisible();
    await win.getByRole('button', {name: 'Open in Doctor'}).first().click();
    await expect(page).toHaveURL(/#\/doctor\?show=/);
    await expect(page.locator('.dacttext')).toBeVisible();
    expect(errors).toEqual([]);
});

// The map's wrapper reports what the last frame drew (data-band, data-icons, data-badges, data-marks).
const mapAt = async (page, scale, centre) => {
    await page.evaluate(([cx, cy, s]) => localStorage.setItem('sc-map-view', JSON.stringify({cx, cy, scale: s})), [...centre, scale]);
    await page.reload();
    await expect(page.locator('canvas.bigmap')).toBeVisible();
    return page.locator('.bigmapwrap[data-band]');
};
const firstArea = (page) => page.evaluate(async () => {
    const a = (await (await fetch('/api/live')).json()).areas[0];
    return {name: a.name, centre: [(a.box[0] + a.box[2]) / 200, (a.box[1] + a.box[3]) / 200]};
});

test('the map shows icons zoomed out, merged badges closer in and single machines closest', async ({page}) => {
    const errors = await openApp(page, '#/map');
    const {centre} = await firstArea(page);
    let map = await mapAt(page, 0.2, centre);
    await expect(map).toHaveAttribute('data-band', 'overview');
    await expect(map).not.toHaveAttribute('data-icons', '0');
    await expect(map).toHaveAttribute('data-badges', '0');
    map = await mapAt(page, 0.6, centre);
    await expect(map).toHaveAttribute('data-band', 'area');
    await expect(map).not.toHaveAttribute('data-badges', '0');
    await expect(map).toHaveAttribute('data-icons', '0');
    map = await mapAt(page, 3, centre);
    await expect(map).toHaveAttribute('data-band', 'detail');
    await expect(map).toHaveAttribute('data-badges', '0');
    expect(errors).toEqual([]);
});

test('an area icon opens the area, and a changed icon is remembered', async ({page}) => {
    const errors = await openApp(page, '#/map');
    const {name, centre} = await firstArea(page);
    await mapAt(page, 0.2, centre);
    const box = await page.locator('canvas.bigmap').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.mapfloat')).toContainText(name);
    await page.locator('.mapfloat').getByRole('button', {name: 'Change icon'}).click();
    const modal = page.locator('.ant-modal');
    await modal.getByText('Number', {exact: true}).click();
    await modal.getByRole('textbox', {name: /Number/}).fill('42');
    await modal.getByRole('button', {name: 'Save icon'}).click();
    const saved = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sc-area-icons-')).map((k) => JSON.parse(localStorage.getItem(k)))[0]);
    expect(saved[0].v).toBe('42');
    await page.locator('.mapfloat').getByRole('button', {name: 'Zoom to area'}).click();
    await expect(page.locator('.bigmapwrap[data-band]')).not.toHaveAttribute('data-band', 'overview');
    expect(errors).toEqual([]);
});

test('Settings changes what the map marks and where detail starts', async ({page}) => {
    const errors = await openApp(page, '#/settings');
    await expect(page.getByRole('heading', {name: 'Settings'})).toBeVisible(); // the page loads as its own chunk
    await expect(page.getByRole('menuitem', {name: 'Map'})).toHaveCount(2); // the rail's, and the section once the chunk is in
    await page.getByRole('menuitem', {name: 'Map'}).last().click();
    await page.getByRole('switch', {name: /Storage full/}).click();
    await page.getByRole('slider', {name: 'Machines show from'}).press('ArrowRight');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('sc-map-detail')));
    expect(saved.problems.full).toBe(false);
    expect(saved.machinesFrom).toBeGreaterThan(0.45);
    await page.getByRole('button', {name: 'Reset map to recommended'}).click();
    expect((await page.evaluate(() => JSON.parse(localStorage.getItem('sc-map-detail')))).machinesFrom).toBe(0.45);
    expect(errors).toEqual([]);
});

test('zoomed out, a small text box hides and takes no clicks; a large one stays', async ({page}) => {
    const errors = await openApp(page, '#/map');
    const {centre} = await firstArea(page);
    const spot = [centre[0] + 600, centre[1] + 600]; // clear of the factory
    const click = async (size, scale) => {
        await page.evaluate(([k, x, y, s]) => localStorage.setItem(k, JSON.stringify([{id: 't1', x, y, shape: 'text', title: 'Spare ground here', size: s, color: '#f5f5f5', kind: 'Note'}])),
            [PINS_KEY, ...spot, size]);
        await mapAt(page, scale, spot);
        const box = await page.locator('canvas.bigmap').boundingBox();
        await page.mouse.click(box.x + box.width / 2 + 20, box.y + box.height / 2 + 10);
    };
    await click('s', 0.2);
    await page.waitForTimeout(300);
    await expect(page.getByText('Spare ground here')).toHaveCount(0);
    await click('l', 0.2);
    await expect(page.locator('.mapfloat')).toContainText('Spare ground here');
    await click('s', 0.8);
    await expect(page.locator('.mapfloat')).toContainText('Spare ground here');
    await page.evaluate((k) => localStorage.removeItem(k), PINS_KEY);
    expect(errors).toEqual([]);
});

test('Follow player keeps the map on the player until you drag it', async ({page}) => {
    const errors = await openApp(page);
    await page.getByRole('menuitem', {name: 'Map'}).click();
    const canvas = page.locator('canvas.bigmap');
    await expect(canvas).toBeVisible();
    const follow = page.getByRole('button', {name: 'Follow player'});
    await expect(follow).toBeEnabled();
    await follow.click();
    await expect(follow).toHaveAttribute('aria-pressed', 'true');
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 40, {steps: 5});
    await page.mouse.up();
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
    expect(errors).toEqual([]);
});

test('Resources lists items, shows a short item in one terse line, and the build check adds Work tasks', async ({page}) => {
    const errors = await openApp(page, '#/resources');
    await page.evaluate(() => ['sc-work-user', 'sc-res-check', 'sc-res-where'].forEach((k) => localStorage.removeItem(k)));
    await page.reload();
    await expect(page.getByRole('heading', {name: 'Resources'})).toBeVisible();
    await expect(page.locator('.fig-l', {hasText: 'Short at full speed'})).toBeVisible();
    await page.locator('.ant-segmented-item', {hasText: 'Short'}).click();
    await expect(page.getByRole('row').filter({hasText: 'Short'}).first()).toBeVisible();
    // The lead is a size and an action, not a sentence.
    await expect(page.getByTestId('res-lead')).toHaveText(/^.?[−+]\d[\d,.]*\/min .+, (add miners|build more lines)/);
    expect(await page.getByTestId('res-lead').innerText()).not.toMatch(/\bmakes\b|\bask for\b/);
    // Build check: ask for far more than any container holds.
    await page.getByRole('button', {name: 'Add item'}).click();
    await page.getByLabel('Need amount').fill('99999999');
    await expect(page.getByTestId('res-short')).toContainText(/^.?−[\d,.]+ .+, /);
    await page.getByRole('button', {name: 'Add to Work'}).click();
    await expect(page.getByRole('button', {name: 'Added to Work'})).toBeDisabled();
    const tasks = await page.evaluate(() => JSON.parse(localStorage.getItem('sc-work-user')));
    expect(tasks.length).toBe(1);
    expect(tasks[0].text).toMatch(/^−[\d,.]+ .+, .+/);
    expect(errors).toEqual([]);
    await page.evaluate(() => ['sc-work-user', 'sc-res-check', 'sc-res-where'].forEach((k) => localStorage.removeItem(k)));
});

test('Resources: Net is Made minus Used on every row, and full speed is its own column', async ({page}) => {
    await openApp(page, '#/resources');
    await expect(page.getByRole('columnheader', {name: 'Made'}).first()).toBeVisible();
    await expect(page.getByRole('columnheader', {name: 'Full speed'}).first()).toBeVisible();
    const rows = await page.locator('.restable tbody tr.ant-table-row').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.replace(/,/g, '').replace('−', '-'))));
    expect(rows.length).toBeGreaterThan(3);
    for (const [name, made, used, net] of rows) expect(Math.abs(Number(made) - Number(used) - Number(net)), name).toBeLessThanOrEqual(0.15);
});

test('Power chart shows a No data band for a gap and ends at the newest sample', async ({page}) => {
    const now = Date.now();
    const t = [], v = [];
    for (let i = 29; i >= 0; i--) { // 30 min of one-minute samples, with minutes 10 to 18 missing and the newest 1 min old
        const at = Math.floor((now - i * 60e3) / 60e3) * 60e3 - 60e3;
        if (i > 11 && i < 20) continue;
        t.push(at);
        v.push(500);
    }
    await page.route('**/api/history?*', (r) => r.fulfill({
        json: {from: now - 1800e3, to: now, stepSeconds: 60, t, series: {powerUsedMW: v, powerCapacityMW: v.map(() => 900), powerMaxMW: v}}
    }));
    const errors = await openApp(page);
    await page.evaluate(() => localStorage.setItem('sc-history-range', JSON.stringify('30m')));
    await page.goto('/#/power');
    await page.reload();
    await expect(page.getByRole('heading', {name: 'Power'})).toBeVisible();
    await expect(page.locator('.tchart svg text', {hasText: 'No data'})).toBeVisible();
    expect(errors).toEqual([]);
});

test('the overlay window shows the map around the player and changes its width with the buttons', async ({page}) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.evaluate(() => fetch('/api/settings', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({overlay: {clickThrough: false, viewM: 800}})}));
    await page.goto('/#/overlay');
    await page.reload();
    const root = page.locator('.mmroot');
    await expect(root).toBeVisible();
    await expect(root.locator('canvas').first()).toBeVisible();
    await expect(page.locator('.mmfacing')).toBeVisible();
    await expect.poll(() => page.locator('.mmmap').evaluate((e) => e.style.transform)).toMatch(/rotate\(/); // the frame loop runs
    await expect(page.locator('.mmcell')).toContainText('800 m');
    await page.getByRole('button', {name: 'Zoom out'}).click({force: true});
    await expect(page.locator('.mmcell')).toContainText('1.0 km'); // 1000 m: the width follows the companion's setting
    await page.evaluate(() => fetch('/api/settings', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({overlay: {viewM: 1600, clickThrough: true}})}));
    expect(errors).toEqual([]);
});

test('Settings has an Overlay section that saves the hotkey area, corner and shape', async ({page}) => {
    await openApp(page, '#/settings');
    await page.getByRole('menuitem', {name: 'Overlay'}).click();
    await expect(page.getByRole('heading', {name: 'Overlay'})).toBeVisible();
    await page.getByText('Top right', {exact: true}).click();
    await expect(page.locator('.ant-message')).toContainText(/Applied|Saved/);
    const o = await page.evaluate(() => fetch('/api/settings').then((r) => r.json()).then((d) => d.overlay));
    expect(o.corner).toBe('tr');
    await page.getByText('Top left', {exact: true}).click();
});

test('Resources: an item shows where it is held and made, and Show all opens the map on those places', async ({page}) => {
    const errors = await openApp(page, '#/resources');
    await page.getByPlaceholder(/find|search/i).first().fill('Iron Plate');
    await page.getByRole('row').filter({hasText: 'Iron Plate'}).first().click();
    await expect(page.getByText('Where it is')).toBeVisible();
    await expect(page.getByRole('row').filter({hasText: /Holds|Makes|Uses/}).first()).toBeVisible();
    await page.getByRole('button', {name: 'Show all on map'}).click();
    await expect(page).toHaveURL(/#\/map\?show=ids(:|%3A)/);
    expect(errors).toEqual([]);
});

test('Transport lists trains, vehicles and stations together, flags a vehicle without fuel and shows it on the map', async ({page}) => {
    const errors = await openApp(page, '#/trains');
    const row = (hasText) => page.getByRole('row').filter({hasText});
    await expect(row('Train 2')).toBeVisible();
    await expect(row('Truck 1').first()).toBeVisible();
    await row('Train 2').getByRole('button', {name: 'Show Train 2 on map'}).click();
    await expect(page).toHaveURL(/#\/map\?show=train-/);
    await page.goBack();
    await row('No fuel').first().click();
    await expect(page.getByText('Out of fuel. Load fuel into it')).toBeVisible();
    await expect(page.getByText('Stops and station fuel')).toBeVisible();
    await row('Drone 1').click();
    await expect(page.getByText('Ports and fuel')).toBeVisible();
    await page.locator('.ant-segmented-item', {hasText: 'Ports and stations'}).click();
    await expect(row('Train 2')).toHaveCount(0);
    await expect(row('Arlanda').first()).toBeVisible();
    await expect(row('Iron Mine').first()).toBeVisible();
    await page.locator('.ant-segmented-item', {hasText: 'Vehicles'}).click();
    await page.getByRole('button', {name: 'Show on map'}).click();
    await expect(page).toHaveURL(/#\/map\?show=vehicle-/);
    expect(errors).toEqual([]);
});

test('AWESOME Sink page shows points, coupons and the time to the next coupon', async ({page}) => {
    const errors = await openApp(page, '#/sink');
    await expect(page.getByText('Total points')).toBeVisible({timeout: 15000});
    await expect(page.locator('.fig-v', {hasText: /^3,3/})).toBeVisible(); // the points to go can hold the same digits
    await expect(page.getByText('Next coupon in')).toBeVisible();
    expect(errors).toEqual([]);
});

test('Resources, Containers: finding an item dims the other containers', async ({page}) => {
    const errors = await openApp(page, '#/storage');
    const search = page.getByLabel('Find an item');
    await expect(page.locator('.tiles-big > button.dim')).toHaveCount(0);
    await search.fill('Iron');
    await expect(page.locator('.tiles-big > button.dim').first()).toBeVisible();
    await expect(page.locator('.tiles-big > button:not(.dim)').first()).toBeVisible();
    await search.fill('zzzzqq');
    await expect(page.getByText('No containers match.').first()).toBeVisible();
    expect(errors).toEqual([]);
});

test('Resources shows an item made and used over time', async ({page}) => {
    const errors = await openApp(page, '#/resources');
    await expect(page.getByText('Made and used, whole world')).toBeVisible();
    await page.getByText('Week', {exact: true}).click();
    await expect(page.getByRole('img', {name: /made and used per minute/})).toBeVisible();
    expect(errors).toEqual([]);
});

test('Overview switches between its pages; Recap has figures and power chart from history', async ({page}) => {
    const errors = await openApp(page, '#/overview');
    await expect(page.getByRole('heading', {name: 'Overview'})).toBeVisible();
    const tabs = page.locator('.ovtabs');
    for (const name of ['Flow', 'Timeline', 'Overview', 'Recap']) {
        await tabs.getByText(name, {exact: true}).click();
        await expect(page.getByRole('heading', {name, level: 1})).toBeVisible();
        await expect(tabs.locator('.ant-tabs-tab-active')).toHaveText(name);
    }
    const recap = page.locator('.content');
    await expect(recap.getByText('Active play')).toBeVisible();
    await expect(recap.getByText('What changed')).toBeVisible();
    await expect(recap.getByText('Power over the session')).toBeVisible();
    await expect(recap.getByText('Session figures')).toBeVisible();
    await recap.getByText('While away').click();
    await expect(recap.getByText(/^Since /)).toBeVisible();
    await recap.getByText('Week', {exact: true}).click();
    await expect(recap.getByText('Played per day')).toBeVisible();
    expect(errors).toEqual([]);
});

/* The game's state is replaced in the browser: FRM is off and the last known state is from an hour ago. The pushed
   status event is replaced too, or the demo's own would put it back. */
async function gameAs(page, game) {
    const patch = (status) => ({...status, online: false, frmOnline: false, game, last: {time: Date.now() - 3600_000}});
    await page.route('**/api/status', async (route) => {
        const res = await route.fetch();
        await route.fulfill({response: res, json: patch(await res.json())});
    });
    await page.route('**/api/events*', async (route) => {
        const res = await page.request.get('/api/status');
        const body = `retry: 1000\nevent: status\ndata: ${JSON.stringify(patch(await res.json()))}\n\n`;
        await route.fulfill({status: 200, headers: {'content-type': 'text/event-stream', 'cache-control': 'no-cache'}, body});
    });
}

test('the Dashboard band says Waiting for a save when the game is at its menu and a last state is shown', async ({page}) => {
    await gameAs(page, {running: true});
    await page.goto('/#/dashboard');
    await expect(page.locator('.sband').getByRole('heading', {name: 'Waiting for a save'})).toBeVisible();
    await expect(page.locator('.sband').getByText(/Last seen/)).toBeVisible();
});

test('the Dashboard band says Game closed when the game is not running and a last state is shown', async ({page}) => {
    await gameAs(page, {running: false});
    await page.goto('/#/dashboard');
    await expect(page.locator('.sband').getByRole('heading', {name: 'Game closed'})).toBeVisible();
});

test('Work: a task can be assigned to a player and filtered by them', async ({page}) => {
    await openApp(page, '#/work');
    await page.getByPlaceholder('Add a task', {exact: true}).fill('Fix the coal line');
    await page.getByPlaceholder('Add a task', {exact: true}).press('Enter');
    const row = page.locator('.taskrow', {hasText: 'Fix the coal line'});
    await row.click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Assign to'}).hover();
    await page.getByRole('menuitem', {name: 'Player2'}).click();
    await expect(row.locator('.ant-tag', {hasText: 'Player2'})).toBeVisible();
    await page.locator('.ant-select[aria-label="Assigned to"], .ant-select:has([aria-label="Assigned to"])').first().click();
    await page.locator('.ant-select-item-option', {hasText: 'Player2'}).click();
    await expect(page.locator('.taskrow')).toHaveCount(1);
});

test('Multiplayer lists the players, fits the window and opens the online one on the Map page', async ({page}) => {
    await page.setViewportSize({width: 1366, height: 736}); // 768 less the app's own title bar
    await openApp(page, '#/mp');
    const card = page.locator('.mplist', {hasText: 'Players'});
    await expect(card).toContainText('1 of 2 online');
    await expect(card.getByRole('row', {name: /Player2/})).toHaveClass(/away/);
    expect(await page.locator('.content').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
    await expect(card.getByRole('button')).toHaveCount(1); // an offline player is not on the Map page
    await card.getByRole('button', {name: 'Show Player1 on the map'}).click();
    await expect(page.locator('.mapfloat')).toContainText('All time');
});

test('Flow draws what the factory moves, follows the picked item and opens its machines on the map', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 800}); // the ribbon hovered below is inside the flow box
    const errors = await openApp(page, '#/overview');
    await page.locator('.ovtabs').getByText('Flow', {exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Flow'})).toBeVisible();
    const detail = page.locator('.flowdetail');
    await expect(detail.locator('.ant-card-head-title')).toHaveText('Copper Ingot'); // the item that is shortest
    await expect(detail.locator('.dacttext')).toContainText('Copper Ore');
    const node = (name) => page.getByRole('button', {name: new RegExp(`^${name}, `)});
    await node('Steel Ingot').press('Enter');
    await expect(node('Steel Ingot')).toHaveAttribute('aria-pressed', 'true');
    await expect(detail.getByRole('button', {name: /^Steel Beam/})).toBeVisible();
    await expect(detail.getByRole('button', {name: /^Coal/})).toHaveCount(2); // made from it, and a raw item it needs
    // The broadest ribbon: the coal the generators burn.
    const [x, y] = await page.locator('.flow .rib').first().evaluate((el) => {
        const at = el.getPointAtLength(0).matrixTransform(el.getScreenCTM());
        return [at.x + 8, at.y + 8];
    });
    await page.mouse.move(x, y);
    await expect(page.locator('.flowbox .ctip')).toContainText('Coal to Generators');
    await expect(node('Water')).toHaveCount(0);
    await page.getByTitle('Full speed').click();
    await expect(page.locator('.flowcard .ant-card-head-title')).toHaveText('Items per minute at full speed');
    await page.getByTitle('Now').click();
    await page.getByRole('switch').click();
    await expect(node('Water')).toBeVisible();
    // One factory: what it burns comes from elsewhere.
    await page.getByRole('combobox', {name: 'Scope'}).click();
    await page.locator('.ant-select-item-option', {hasText: 'Coal power'}).click();
    await node('Generators').locator('text').click();
    await expect(detail).toContainText('8 of 8');
    await expect(page.locator('.flowkey')).toContainText('From elsewhere');
    await page.reload();
    await expect(node('Generators')).toBeVisible(); // the scope and Water are remembered
    await expect(node('Water')).toBeVisible();
    await node('Generators').locator('text').click();
    await detail.getByRole('button', {name: 'Show on map'}).click();
    await expect(page).toHaveURL(/#\/map\?show=ids/);
    expect(errors).toEqual([]);
});

test('Flow says when nothing moves, and shows one item with its neighbours on a phone', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    const errors = await openApp(page, '#/flow?show=item:Wire');
    await expect(page.locator('.flowdetail .ant-card-head-title')).toHaveText('Wire');
    await expect(page.locator('.flow .fnode')).toHaveCount(4); // Copper Ingot, Wire, Cable, Stator
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.route('**/api/resources', async (r) => {
        const book = await (await r.fetch()).json();
        await r.fulfill({json: {...book, lines: [], items: book.items.map((i) => ({...i, made: 0, used: 0}))}});
    });
    await page.reload();
    await expect(page.getByText('Nothing moves right now.')).toBeVisible();
    expect(errors).toEqual([]);
});

test('Animations stop when the window loses focus, or always', async ({page}) => {
    await page.goto('/#/settings');
    await expect(page.getByRole('heading', {name: 'Settings'})).toBeVisible();
    await page.getByRole('menuitem', {name: 'Display'}).click();
    const html = page.locator('html');
    const focus = (on) => page.evaluate((v) => {
        document.hasFocus = () => v;
        window.dispatchEvent(new Event(v ? 'focus' : 'blur'));
    }, on);
    await focus(false);
    await expect(html).toHaveClass(/no-motion/);
    await focus(true);
    await expect(html).not.toHaveClass(/no-motion/);
    await page.getByText('Always off').click();
    await expect(html).toHaveClass(/no-motion/);
    await page.getByText('Always on').click();
    await focus(false);
    await expect(html).not.toHaveClass(/no-motion/);
});

test('Settings > Updates: early versions are one opt-in switch, and a beta says what it waits for', async ({page}) => {
    const update = {current: '1.1.0-beta.1', stage: 'beta', channel: 'beta', available: false, latest: null, checkedAt: Date.now(), error: null, busy: null, tokenSet: false, canInstall: true};
    const updates = {enabled: true, auto: false, repo: 'a/b', checkHours: 6, channel: null};
    const posted = [];
    await page.route('**/api/update', (r) => r.fulfill({json: update}));
    await page.route('**/api/settings', async (r) => {
        if (r.request().method() !== 'POST') return r.fulfill({json: {...await (await r.fetch()).json(), updates}});
        posted.push(r.request().postDataJSON());
        Object.assign(updates, posted.at(-1).updates);
        update.channel = updates.channel;
        return r.fulfill({json: {updates, saved: true}});
    });
    await page.addInitScript(() => localStorage.setItem('sc-settings-section', 'updates'));
    await page.goto('/#/settings');
    const early = page.getByRole('switch', {name: 'Opt in to early versions'});
    const kinds = page.getByRole('radiogroup', {name: 'Early versions'});
    await expect(early).toBeChecked(); // never chosen: a beta keeps getting betas
    await expect(kinds.getByRole('radio', {name: 'Betas', exact: true})).toBeChecked();
    await expect(page.getByText(/^Up to date \(/)).toBeVisible();
    await kinds.getByText('Betas and alphas').click();
    await expect(kinds.getByRole('radio', {name: 'Betas and alphas'})).toBeChecked();
    await early.click();
    await expect(early).not.toBeChecked();
    await expect(kinds).toHaveCount(0);
    expect(posted).toEqual([{updates: {channel: 'alpha'}}, {updates: {channel: 'stable'}}]);
    await page.reload();
    await expect(page.getByText(/^Waiting for the next full release \(/)).toBeVisible();
});

test('Progression: Milestones, Research, and Alternate recipes fit 1366x768 and handle save fallback', async ({page}) => {
    await page.setViewportSize({width: 1366, height: 768});
    const errors = await openApp(page, '#/progression');
    await expect(page.getByRole('heading', {name: 'Progression', exact: true})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Phase 3: Main Body'})).toBeVisible();
    await expect(page.getByText('Monorail Train Technology')).toBeVisible();
    await page.getByRole('tab', {name: 'Research', exact: true}).click();
    await expect(page.getByText('Alien Technology')).toBeVisible();
    await expect(page.getByText('Collectibles found')).toBeVisible();
    await page.getByRole('tab', {name: 'Alternate recipes', exact: true}).click();
    await expect(page.getByText('Cast Screw')).toBeVisible();
    await expect(page.getByText('Sloppy Alumina')).toHaveCount(0);
    await page.getByRole('switch', {name: 'Show later tiers'}).click();
    await expect(page.getByText('Sloppy Alumina')).toBeVisible();
    await page.getByRole('tab', {name: 'Milestones', exact: true}).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(overflow).toBeLessThanOrEqual(4);
    expect(errors).toEqual([]);
});

test('Progression: save fallback shows plain message and hides unknown pickup counts', async ({page}) => {
    await page.route('**/api/progression', (r) => r.fulfill({
        json: {
            source: 'save',
            estimated: true,
            saveTime: Date.now(),
            missing: ['mam'],
            spaceElevator: {currentPhase: {number: 4, name: 'Propulsion', lastTier: 8}, targetPhase: {number: 4, name: 'Propulsion', lastTier: 8}, completed: false, parts: [{className: 'P1', name: 'Assembly Director System', needed: 500, delivered: 120, remaining: 380, rate: null}]},
            hub: {highestTier: 8, activeMilestone: null, shipAtHub: null, shipReturnSeconds: null, milestones: []},
            mam: null,
            alternateRecipes: [],
            collectibles: [{key: 'mercer', item: 'Mercer Sphere', label: 'Mercer Spheres', found: null, total: 298}, {key: 'drive', item: 'Hard Drive', label: 'Hard drives', found: 5, total: 118}],
            collectiblesExtra: {pickupsDestroyedTotal: 14},
        },
    }));
    await openApp(page, '#/progression');
    await expect(page.getByRole('heading', {name: 'Phase 4: Propulsion'})).toBeVisible();
    await page.getByRole('tab', {name: 'Research', exact: true}).click();
    await expect(page.getByText('No MAM data available.')).toBeVisible();
    await expect(page.getByText(/14 slugs, spheres and other pickups collected/)).toBeVisible();
});

test('Progression: tiles open details, other phases and tiers show, Add to Work fills the list', async ({page}) => {
    const errors = await openApp(page, '#/progression');
    await page.getByRole('button', {name: /Modular Engine/}).click();
    await expect(page.getByRole('dialog').getByRole('button', {name: 'Open in Resources'})).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Phase 4: Propulsion'}).click();
    await expect(page.getByText('Thermal Propulsion Rocket')).toBeVisible();
    await page.getByRole('button', {name: /Steel Beam/}).click({button: 'right'});
    await expect(page.getByRole('menuitem', {name: 'Open in Resources'})).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Add to Work'}).click();
    await expect(page.getByRole('button', {name: 'Added to Work'})).toBeDisabled();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('h2')).userSelect)).toBe('none');
    expect(errors).toEqual([]);
});

test('Inventory: search bar, player slots, equipment, and Dimensional Depot states', async ({page}) => {
    await page.setViewportSize({width: 1366, height: 768});
    const errors = await openApp(page, '#/resources?show=inventory');
    await expect(page.getByLabel('Find an item')).toBeVisible();
    await expect(page.getByRole('tab', {name: 'Player 1'})).toBeVisible();
    await expect(page.getByText('16 free slots')).toBeVisible();
    await expect(page.getByText('Dimensional Depot')).toBeVisible();
    await expect(page.getByText('15 /min')).toBeVisible();
    await page.getByLabel('Find an item').fill('Computer');
    await expect(page.getByRole('status')).toContainText('149'); // 92 Depot + 45 P1 + 12 P2
    await page.getByRole('tab', {name: /Player 3/}).click();
    await expect(page.getByText('42 free slots')).toBeVisible();
    expect(errors).toEqual([]);
});

test('Inventory: depot not researched and save mode hide upload rates', async ({page}) => {
    await page.route('**/api/inventory', (r) => r.fulfill({
        json: {
            source: 'save',
            saveTime: Date.now(),
            players: [{id: 'p1', name: 'P1', online: null, lastSeenMs: null, slotsTotal: 4, slotsUsed: 1, slotsFree: 3, slots: [{index: 0, className: 'Desc_Wire_C', name: 'Wire', amount: 100}, {index: 1, className: null, name: null, amount: 0}, {index: 2, className: null, name: null, amount: 0}, {index: 3, className: null, name: null, amount: 0}], equipment: {hands: null, body: null, head: null, legs: null, back: null}}],
            depot: {researched: false, built: false, items: []},
        },
    }));
    await openApp(page, '#/resources?show=inventory');
    await expect(page.getByText("The Dimensional Depot isn't researched yet.")).toBeVisible();
    await expect(page.getByText('3 free slots')).toBeVisible();
});

test('Fluids: problem drawings, fix preview, buffers, pumps, and fluid balance', async ({page}) => {
    await page.setViewportSize({width: 1366, height: 768});
    const errors = await openApp(page, '#/fluids');
    await expect(page.getByRole('heading', {name: 'Fluids', exact: true})).toBeVisible();
    await page.getByRole('tab', {name: /Head lift too low/}).click();
    await expect(page.getByRole('button', {name: /Replace with a Mk\.2 pump/})).toBeVisible();
    await page.getByRole('button', {name: /Replace with a Mk\.2 pump/}).click();
    await expect(page.getByRole('img', {name: /Lifts 50 m, needs 26 m/})).toBeVisible();
    await page.getByRole('tab', {name: /Pipe at Mk\.1 limit/}).click();
    await expect(page.getByRole('img', {name: /Carries 300, needs 360/})).toBeVisible();
    await expect(page.getByText('Buffers')).toBeVisible();
    await expect(page.getByText('Pumps')).toBeVisible();
    await expect(page.getByText('Fluid balance')).toBeVisible();
    expect(errors).toEqual([]);
});

test('Fluids: empty world and save mode show plain text without invented problems', async ({page}) => {
    await page.route('**/api/fluids', (r) => r.fulfill({
        json: {source: 'save', empty: true, problems: [], buffers: [], pumps: [], balance: [], colors: {}},
    }));
    await openApp(page, '#/fluids');
    await expect(page.getByText('This world has no pipes yet.')).toBeVisible();
});
