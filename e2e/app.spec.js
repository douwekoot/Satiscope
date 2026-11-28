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
  await expect(page.locator('iframe[title="Factory map"]')).toBeVisible();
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
