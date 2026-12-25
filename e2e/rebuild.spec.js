// Rebuild page on the demo data: opened for an area, a changed count moves the balance, and the plan survives a reload.
import {expect, test} from '@playwright/test';
import {boxGlb} from './boxglb.js';

test('rebuild an area: change a line, compare, keep it', async ({page}) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/#/map');
    const live = await (await page.request.get('/api/live')).json();
    const area = [...live.areas].sort((a, b) => b.machines - a.machines)[0];
    await page.goto(`/#/rebuild?show=${area.id}`);
    await expect(page.getByRole('heading', {name: 'Rebuild'})).toBeVisible();
    const count = page.getByRole('spinbutton', {name: / machines$/}).first();
    const before = await count.inputValue();
    await count.fill(String(Number(before) + 3));
    await page.getByText('Compare', {exact: true}).click();
    await expect(page.getByRole('img', {name: 'The factory as built, seen from above'})).toBeVisible();
    await page.reload();
    await expect(page.getByRole('spinbutton', {name: / machines$/}).first()).toHaveValue(String(Number(before) + 3));
    await page.getByRole('button', {name: 'Add to Work'}).click();
    await expect(page.getByText(/tasks? on Work\./)).toBeVisible();
    expect(errors).toEqual([]);
});

test('the 3D layout draws your own game models, falls back to shapes and picks a line', async ({page}) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let models = {};
    await page.route('**/assets/models/index.json', (r) => r.fulfill({json: {version: 1, models}}));
    await page.route('**/assets/models/smelter.glb', (r) => r.fulfill({body: boxGlb(6, 9, 9), contentType: 'model/gltf-binary'}));
    await page.goto('/#/rebuild?show=A1');
    const view = page.locator('.rb3d');
    await expect(view).toHaveAttribute('data-models', '0');
    models = {Build_SmelterMk1_C: {file: 'smelter.glb'}};
    await page.reload();
    await expect(view).toHaveAttribute('data-models', '1');
    // The lowest floor is at the bottom of the drawing: find a machine and click it.
    const box = await view.locator('canvas').boundingBox();
    const cursor = () => view.locator('canvas').evaluate((c) => c.style.cursor);
    let at = null;
    for (let y = 0.9; y > 0.1 && !at; y -= 0.04) {
        for (let x = 0.3; x < 0.9 && !at; x += 0.05) {
            await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
            if (await cursor() === 'pointer') at = [box.x + box.width * x, box.y + box.height * y];
        }
    }
    expect(at).not.toBeNull();
    await page.mouse.click(...at);
    await expect(page.locator('.rebuild tr.picked')).toHaveCount(1);
    expect(errors).toEqual([]);
});
