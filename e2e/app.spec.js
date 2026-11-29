// Browser tests for the new app (React + Ant Design, served at /) on the demo data. The old map's tests are in map.spec.js.
import { test, expect } from '@playwright/test';

async function openApp(page, hash = '') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/${hash}`);
  await expect(page.getByText('Demo world', { exact: false }).first()).toBeVisible(); // the status line has the live data
  return errors;
}

test('the dashboard shows the demo world and its problems', async ({ page }) => {
  const errors = await openApp(page);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('Favourites')).toBeVisible();
  await expect(page.getByText('No power').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /on the map/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Mark fixed hides a problem with an Undo message, and it stays hidden after a reload', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => localStorage.removeItem('sc-hidden'));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Mark fixed' })).toBeVisible();
  await page.getByRole('button', { name: 'Mark fixed' }).click();
  await expect(page.locator('.ant-message')).toContainText('Marked fixed');
  await expect(page.getByRole('button', { name: /1 hidden/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /1 hidden/ })).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('sc-hidden'));
});

test('Undo brings the problem back', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => localStorage.removeItem('sc-hidden'));
  await page.reload();
  await page.getByRole('button', { name: 'Mark fixed' }).click();
  await page.locator('.ant-message').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: /hidden/ })).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('sc-hidden'));
});

test('the pages open from the rail', async ({ page }) => {
  const errors = await openApp(page);
  for (const name of ['Trains', 'Power', 'Work']) {
    await page.getByRole('menuitem', { name }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }
  await page.getByRole('menuitem', { name: 'Map' }).click();
  await expect(page.locator('canvas.bigmap')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Work: adding a task shows it in the list', async ({ page }) => {
  await openApp(page, '#/work');
  await page.evaluate(() => localStorage.removeItem('sc-work-user'));
  await page.reload();
  await page.getByPlaceholder(/Add a task to/).fill('Check the new belt');
  await page.getByPlaceholder(/Add a task to/).press('Enter');
  await expect(page.getByText('Check the new belt')).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('sc-work-user'));
});

test('Work: a task added under a phase, dragged to another phase, then moved to Uncategorized from its menu', async ({ page }) => {
  await openApp(page, '#/work');
  await page.evaluate(() => {
    localStorage.setItem('sc-work-projects', JSON.stringify([{ id: 'p-test', name: 'Test project', areas: [] }]));
    localStorage.setItem('sc-work-phases', JSON.stringify({ 'p-test': [{ id: 'ph-a', label: 'Foundations' }, { id: 'ph-b', label: 'Walls' }] }));
    localStorage.removeItem('sc-work-user'); localStorage.removeItem('sc-work-extra');
  });
  await page.reload();
  await page.locator('.projnav').getByText('Test project').click();
  const groupOf = (name) => page.locator('.phasegroup').filter({ has: page.locator('.taskgroup b', { hasText: name }) });
  // add directly under Foundations
  await groupOf('Foundations').getByRole('button', { name: 'Add task' }).click();
  await page.getByLabel('New task in Foundations').fill('Pour the floor');
  await page.getByLabel('New task in Foundations').press('Enter');
  await expect(groupOf('Foundations')).toContainText('Pour the floor');
  // drag it to Walls
  await groupOf('Foundations').locator('.taskrow', { hasText: 'Pour the floor' }).dragTo(groupOf('Walls').locator('.taskgroup'));
  await expect(groupOf('Walls')).toContainText('Pour the floor');
  await expect(page.locator('.ant-message')).toContainText('Moved to Walls');
  // the … menu moves it to the Uncategorized project
  await page.getByRole('button', { name: 'Move Pour the floor' }).click();
  await page.locator('.ant-dropdown').getByRole('menuitem', { name: 'Move to project' }).hover();
  await page.locator('.ant-dropdown-menu-sub').getByRole('menuitem', { name: 'Uncategorized' }).click();
  await expect(page.locator('.taskrow', { hasText: 'Pour the floor' })).toHaveCount(0);
  await page.locator('.projnav').getByText('Uncategorized').click();
  await expect(page.getByText('Pour the floor')).toBeVisible();
  await page.evaluate(() => ['sc-work-projects', 'sc-work-phases', 'sc-work-user', 'sc-work-extra'].forEach((k) => localStorage.removeItem(k)));
});

test('the old map is still at /map', async ({ page }) => {
  await page.goto('/map');
  await page.waitForFunction(() => typeof data !== 'undefined' && data.live?.factories?.length > 0);
});

// ---- Map tab ----
// A 1x1 PNG stands in for the world map (the real image is never in the repo); createImageBitmap resizes it.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'); // a valid 1x1 grey PNG (the old one did not decode)
const withMapImage = (page) => page.route('**/assets/world-map.jpg', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));

test('the Map tab draws the map and finds a machine through the search', async ({ page }) => {
  await withMapImage(page);
  const errors = await openApp(page, '#/map');
  await expect(page.locator('canvas.bigmap')).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0); // the old map page is not embedded any more
  await page.getByPlaceholder(/Find an area/).fill('Constructor');
  await page.getByText('Constructor, Concrete factory').click();
  await expect(page.locator('.mapinfo')).toContainText('Constructor');
  expect(errors).toEqual([]);
});

test('clicking a machine on the map selects it', async ({ page }) => {
  await withMapImage(page);
  await openApp(page, '#/map');
  await page.getByPlaceholder(/Find an area/).fill('Constructor');
  await page.getByText('Constructor, Concrete factory').click();
  await page.getByRole('button', { name: 'Close details' }).click();
  await expect(page.locator('.mapinfo')).toHaveCount(0);
  const box = await page.locator('canvas.bigmap').boundingBox(); // the search flew to the machine, so it sits at the centre
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.mapinfo')).toContainText('Constructor');
});

test('Show on map from the dashboard rings the problem', async ({ page }) => {
  await withMapImage(page);
  await openApp(page);
  await page.evaluate(() => localStorage.removeItem('sc-hidden'));
  await page.reload();
  await page.getByRole('button', { name: /on the map/ }).click();
  await expect(page.locator('.ant-alert')).toContainText(/without power/);
  await expect(page.locator('canvas.bigmap')).toBeVisible();
});

test('layer choices and the background switch are remembered', async ({ page }) => {
  await withMapImage(page);
  await openApp(page, '#/map');
  await page.evaluate(() => { localStorage.removeItem('sc-map-layers'); localStorage.removeItem('sc-map-bg'); });
  await page.reload();
  await page.getByRole('button', { name: 'Layers' }).click();
  await page.getByLabel('Belts').uncheck();
  await page.locator('.mapbg').getByText('Dark map').click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sc-map-layers')))).not.toContain('belts');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sc-map-bg')))).toBe('dark');
  await page.reload();
  await expect(page.locator('.mapbg .ant-segmented-item-selected')).toHaveText('Dark map');
  await page.getByRole('button', { name: 'Layers' }).click();
  await expect(page.getByLabel('Belts')).not.toBeChecked();
  await page.evaluate(() => { localStorage.removeItem('sc-map-layers'); localStorage.removeItem('sc-map-bg'); });
});

test('without the world image the map says so and still works', async ({ page }) => {
  await page.route('**/assets/world-map.jpg', (r) => r.fulfill({ status: 404, body: 'Not found' }));
  await openApp(page, '#/map');
  await expect(page.getByText('World map not downloaded')).toBeVisible();
  await expect(page.locator('canvas.bigmap')).toBeVisible();
});

test('Overview lists production and factories, and a new factory is remembered', async ({ page }) => {
  const errors = await openApp(page, '#/overview');
  await page.evaluate(() => localStorage.removeItem('sc-factories'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.getByText('Production', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New factory' }).click();
  await page.getByLabel('Name').fill('Test works');
  await page.getByLabel('Areas').click();
  await page.locator('.ant-select-item-option').first().click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Add factory' }).click();
  await expect(page.getByText('Test works').first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('Test works').first()).toBeVisible();
  await page.getByText('Test works').first().click();
  await expect(page.locator('.ant-drawer')).toContainText('Lines');
  expect(errors).toEqual([]);
});

test('Storage lists containers, filters full ones, and shows one on the map', async ({ page }) => {
  const errors = await openApp(page, '#/storage');
  await expect(page.getByRole('heading', { name: 'Storage' })).toBeVisible();
  await page.locator('.ant-segmented-item', { hasText: /^Full/ }).click();
  await expect(page.locator('.ant-table-row').first()).toContainText('Full');
  await page.getByRole('button', { name: 'Show on map' }).first().click();
  await expect(page).toHaveURL(/#\/map\?show=store%3A/);
  expect(errors).toEqual([]);
});

test('Settings shows the history retention and saves a change', async ({ page }) => {
  const errors = await openApp(page, '#/settings');
  await expect(page.getByText('Save history')).toBeVisible();
  const days = page.getByLabel('Keep for (days)');
  await expect(days).toHaveValue('30');
  await days.fill('14');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.ant-message')).toContainText('Applied');
  await page.getByRole('button', { name: 'Reset to recommended' }).click();
  await expect(days).toHaveValue('30');
  expect(errors).toEqual([]);
});

test('Settings lists the demo backups and Back up now adds one', async ({ page }) => {
  const errors = await openApp(page, '#/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByText('Backups', { exact: true })).toBeVisible();
  const rows = page.locator('.ant-table-tbody tr.ant-table-row');
  const before = await rows.count();
  expect(before).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.locator('.ant-message')).toContainText('Backed up 1 save');
  await expect(rows).toHaveCount(before + 1);
  await expect(page.getByText(/Restore: copy a backup back/)).toBeVisible();
  expect(errors).toEqual([]);
  expect(errors).toEqual([]);
});

// ---- Map pins (localStorage sc-pins-<world>; the demo world is "Demo world") ----
const PINS_KEY = 'sc-pins-Demo world';
async function addPin(page, title, note) {
  await page.getByRole('button', { name: 'pushpin Pin', exact: true }).click();
  await expect(page.locator('canvas.bigmap.placing')).toBeVisible();
  const box = await page.locator('canvas.bigmap').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const dlg = page.getByRole('dialog', { name: 'New pin' });
  await dlg.getByLabel('Title').fill(title);
  if (note) await dlg.getByLabel('Note').fill(note);
  await dlg.getByRole('button', { name: 'Add pin' }).click();
  await expect(page.locator('.mapinfo')).toContainText(title);
}

test('a pin added on the map persists after a reload and the search finds it by its note', async ({ page }) => {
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

test('Escape leaves pin mode without adding a pin', async ({ page }) => {
  await withMapImage(page);
  await openApp(page, '#/map');
  await page.getByRole('button', { name: 'pushpin Pin', exact: true }).click();
  await expect(page.locator('canvas.bigmap.placing')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('canvas.bigmap.placing')).toHaveCount(0);
});

test('deleting a pin shows a message, and Undo brings it back', async ({ page }) => {
  await withMapImage(page);
  await openApp(page, '#/map');
  await page.evaluate((k) => localStorage.removeItem(k), PINS_KEY);
  await page.reload();
  await addPin(page, 'Spare coal node');
  await page.locator('.mapinfo').getByRole('button', { name: 'Delete' }).click();
  await page.locator('.ant-popconfirm').getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.ant-message')).toContainText('Pin deleted');
  expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).length, PINS_KEY)).toBe(0);
  await page.locator('.ant-message').getByRole('button', { name: 'Undo' }).click();
  expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).map((p) => p.title), PINS_KEY)).toEqual(['Spare coal node']);
  await page.getByPlaceholder(/Find an area/).fill('Spare coal');
  await page.getByText('Spare coal node (note pin)').click();
  await expect(page.locator('.mapinfo')).toContainText('Spare coal node');
  await page.evaluate((k) => localStorage.removeItem(k), PINS_KEY);
});

/* History page. /api/forecast is routed in these tests, so they do not depend on the server side of the forecast. */
const FORECAST = {
  at: Date.now(),
  power: { usedMW: 1842, capacityMW: 2400, headroomMW: 558, trendMWPerHour: 38, capacityTrendMWPerHour: 0, minutesToLimit: 880, level: 'warn', windowMin: 60, samples: 60 },
  battery: { state: 'draining', pct: 62, netMW: -40, minutesLeft: 130, minutesToFull: null },
  notes: ['Use is climbing 38 MW an hour. Add generators before the evening peak.'],
};
const routeForecast = (page, body) => page.route('**/api/forecast', (r) => (body ? r.fulfill({ json: body }) : r.fulfill({ status: 404, json: { error: 'Not found' } })));

test('History draws the demo charts, remembers the range and shows values on hover', async ({ page }) => {
  await routeForecast(page, null);
  const errors = await openApp(page, '#/history');
  await page.evaluate(() => localStorage.removeItem('sc-history-range'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
  const power = page.getByRole('img', { name: 'Power used and capacity in MW over time' });
  await expect(power).toBeVisible();
  await expect(page.getByRole('img', { name: /Machines producing/ })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Storage containers full over time' })).toBeVisible();
  await expect(page.getByText('Power forecast')).toHaveCount(0); // no forecast endpoint: the card stays hidden
  const box = await power.boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.locator('.ctip')).toContainText('Capacity');
  await page.getByText('7 d', { exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('sc-history-range'))).toBe('"7d"');
  await page.reload();
  await expect(page.locator('.ant-segmented-item-selected')).toContainText('7 d');
  await page.evaluate(() => localStorage.removeItem('sc-history-range'));
  expect(errors).toEqual([]);
});

test('History says when history is off and points to Settings', async ({ page }) => {
  await routeForecast(page, null);
  await page.route('**/api/history/info', (r) => r.fulfill({ json: { enabled: false, active: false, retentionDays: 30, sampleSeconds: 60, samples: 0 } }));
  await page.route('**/api/history?*', (r) => r.fulfill({ json: { from: 0, to: 0, stepSeconds: 300, t: [], series: {} } }));
  await openApp(page, '#/history');
  await expect(page.getByText('History is off.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Open Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test('the power forecast shows on History and as a Dashboard favourite', async ({ page }) => {
  await routeForecast(page, FORECAST);
  const errors = await openApp(page, '#/history');
  const card = page.locator('.forecast');
  await expect(card).toContainText('Needs attention');
  await expect(card).toContainText('14 h 40 min');
  await expect(card).toContainText('Draining, 62%, 2 h 10 min left');
  await page.evaluate(() => localStorage.setItem('sc-favs', JSON.stringify(['power', 'forecast'])));
  await page.goto('/#/dashboard');
  const tile = page.locator('.topgrid').getByRole('button', { name: /Power forecast/ });
  await expect(tile).toContainText('to limit');
  await expect(tile).toContainText('batteries 2 h 10 min left');
  await tile.click();
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('sc-favs'));
  expect(errors).toEqual([]);
});

test('Settings saves a forecast threshold and resets it', async ({ page }) => {
  const errors = await openApp(page, '#/settings');
  const warn = page.getByLabel('Warn when the limit is within');
  await expect(warn).toHaveValue('60');
  await warn.fill('30');
  await page.getByRole('button', { name: 'Save forecast settings' }).click();
  await expect(page.locator('.ant-message')).toContainText('Applied');
  await page.getByRole('button', { name: 'Reset forecast to recommended' }).click();
  await expect(warn).toHaveValue('60');
  expect(errors).toEqual([]);
});

test('Simple mode shows the top problem without the rail, is remembered, and a problem opens the full Dashboard', async ({ page }) => {
  const errors = await openApp(page, '#/dashboard');
  await page.evaluate(() => { localStorage.removeItem('sc-hidden'); localStorage.removeItem('sc-simple'); });
  await page.reload();
  await page.getByRole('button', { name: 'Simple' }).click();
  await expect(page.getByRole('button', { name: 'Full view' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Overview' })).toHaveCount(0); // no rail
  await expect(page.locator('.simple-now')).toContainText('What to do');
  await expect(page.getByText('Power used')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Full view' })).toBeVisible(); // remembered
  await page.locator('.simple-row').first().click();
  await expect(page).toHaveURL(/#\/dashboard\?show=/);
  await expect(page.getByRole('button', { name: 'Simple' })).toBeVisible();
  await expect(page.locator('#detail-d .detail')).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('sc-simple'));
  expect(errors).toEqual([]);
});
