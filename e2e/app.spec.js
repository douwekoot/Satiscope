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

test('the old map is still at /map', async ({ page }) => {
  await page.goto('/map');
  await page.waitForFunction(() => typeof data !== 'undefined' && data.live?.factories?.length > 0);
});

// ---- Map tab ----
// A 1x1 PNG stands in for the world map (the real image is never in the repo); createImageBitmap resizes it.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==', 'base64');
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
