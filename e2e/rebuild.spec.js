// Rebuild page on the demo data: opened for an area, a changed count moves the balance, and the plan survives a reload.
import {expect, test} from '@playwright/test';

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
