// Map browser tests on the demo data (playwright.config.js starts `node src/index.js --demo`).
// map.js is a classic script, so its top-level names (data, on, view, sx, sy, pick) are reachable from page.evaluate.
import { test, expect } from '@playwright/test';

async function openMap(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  // Live machines and static layers have both arrived.
  await page.waitForFunction(() => data.live.factories?.length > 0 && data.static.belts?.length > 0);
  // The map refits while layers arrive (a later static event can move it); wait until the view holds still.
  await page.waitForFunction(async () => {
    const before = JSON.stringify(view);
    await new Promise((r) => setTimeout(r, 300));
    return JSON.stringify(view) === before;
  });
  return errors;
}

// A factory whose centre on screen is the canvas (not under a sheet) and picks that factory.
function clickableFactory(page) {
  return page.evaluate(() => {
    for (const p of data.live.factories) {
      const x = sx(p.x), y = sy(p.y);
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      if (document.elementFromPoint(x, y)?.id !== 'map') continue;
      if (pick(x, y)?.item.id === p.id) return { id: p.id, name: p.name, x, y };
    }
    return null;
  });
}

test('map loads the demo world live', async ({ page }) => {
  // Missing world map image (gitignored game art) is expected: a 404, not a script error.
  const errors = await openMap(page);
  await expect(page.locator('#world')).toHaveText('Demo world');
  await expect(page.locator('#source')).toHaveText(/^Live/);
  await expect(page).toHaveTitle('Demo world · Satiscope');
  await expect(page.locator('#pwUsed')).not.toHaveText('–');
  await expect(page.locator('#st-producing td.num')).toHaveText(/^[1-9]\d*$/);
  // The canvas has drawn something other than the background.
  const colours = await page.evaluate(() => {
    const c = document.getElementById('map');
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < px.length && seen.size < 50; i += 4 * 97) seen.add((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
    return seen.size;
  });
  expect(colours).toBeGreaterThan(2);
  expect(errors.filter((e) => !/404|Failed to load resource/.test(e))).toEqual([]);
});

test('layers toggle on and off and are remembered', async ({ page }) => {
  await openMap(page);
  await page.locator('#toggleLayers').click();
  await expect(page.locator('#layersSheet')).toBeVisible();
  await expect(page.locator('#ly-belts td.num')).toHaveText(/^[1-9]\d*$/);

  const belts = page.locator('#ly-belts input[type=checkbox]');
  await expect(belts).toBeChecked();
  await belts.uncheck();
  expect(await page.evaluate(() => on.belts)).toBe(false);
  const powerLines = page.locator('#ly-powerLines input[type=checkbox]');
  await expect(powerLines).not.toBeChecked();
  await powerLines.check();
  expect(await page.evaluate(() => on.powerLines)).toBe(true);

  await page.reload();
  await page.waitForFunction(() => data.live.factories?.length > 0);
  await expect(page.locator('#layersSheet')).toBeVisible();
  await expect(page.locator('#ly-belts input[type=checkbox]')).not.toBeChecked();
  await expect(page.locator('#ly-powerLines input[type=checkbox]')).toBeChecked();
});

test('clicking a machine selects it and shows its details', async ({ page }) => {
  await openMap(page);
  const f = await clickableFactory(page);
  expect(f, 'a factory visible on the canvas').not.toBeNull();
  await page.mouse.click(f.x, f.y);
  await expect(page.locator('#details')).toBeVisible();
  await expect(page.locator('#detailsTitle')).toHaveText(f.name);
  await expect(page.locator('#detailsBody')).toContainText('Factories');
  await expect(page.locator('#detailsBody')).toContainText('State');
  expect(await page.evaluate(() => selected?.item.id)).toBe(f.id);

  await page.locator('#detailsClose').click();
  await expect(page.locator('#details')).toBeHidden();
});

test('a hidden machine layer cannot be clicked', async ({ page }) => {
  await openMap(page);
  const f = await clickableFactory(page);
  await page.locator('#toggleLayers').click();
  await page.locator('#ly-factories input[type=checkbox]').uncheck();
  await page.locator('#toggleLayers').click(); // close the sheet again, so the spot is canvas
  await expect(page.locator('#layersSheet')).toBeHidden();
  await page.mouse.click(f.x, f.y);
  expect(await page.evaluate(() => selected?.key ?? null)).not.toBe('factories');
});

test('tips and the Work layer fill from the demo data', async ({ page }) => {
  await openMap(page);
  await expect(page.locator('#short tbody tr').first()).toBeVisible(); // the recording has shortages
  await page.locator('#toggleWork').click();
  await expect(page.locator('#workSheet')).toBeVisible();
  await expect(page.locator('#workList')).not.toBeEmpty();
  expect(await page.evaluate(() => on.areas)).toBe(true);
});
