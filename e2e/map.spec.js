// Map browser tests on the demo data (playwright.config.js starts `node src/index.js --demo`).
// map.js is a classic script, so its top-level names (data, on, view, sx, sy, pick) are reachable from page.evaluate.
import {test, expect} from '@playwright/test';

async function openMap(page) {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto('/map');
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
            if (pick(x, y)?.item.id === p.id) return {id: p.id, name: p.name, x, y};
        }
        return null;
    });
}

test('map loads the demo world live', async ({page}) => {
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

test('layers toggle on and off and are remembered', async ({page}) => {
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

test('clicking a machine selects it and shows its details', async ({page}) => {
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

test('a hidden machine layer cannot be clicked', async ({page}) => {
    await openMap(page);
    const f = await clickableFactory(page);
    await page.locator('#toggleLayers').click();
    await page.locator('#ly-factories input[type=checkbox]').uncheck();
    await page.locator('#toggleLayers').click(); // close the sheet again, so the spot is canvas
    await expect(page.locator('#layersSheet')).toBeHidden();
    await page.mouse.click(f.x, f.y);
    expect(await page.evaluate(() => selected?.key ?? null)).not.toBe('factories');
});

test('tips and the Work layer fill from the demo data', async ({page}) => {
    await openMap(page);
    await expect(page.locator('#short tbody tr').first()).toBeVisible(); // the recording has shortages
    await page.locator('#toggleWork').click();
    await expect(page.locator('#workSheet')).toBeVisible();
    await expect(page.locator('#workList')).not.toBeEmpty();
    expect(await page.evaluate(() => on.areas)).toBe(true);
});

// A Windows toast opens the map with #show=<alert>; the entry shows the alert and the map rings its target.
const showUrl = (alert) => `/map#show=${encodeURIComponent(JSON.stringify(alert))}`;

test('an alert link selects its train and explains the alert', async ({page}) => {
    await openMap(page);
    const train = await page.evaluate(() => data.live.trains[0]);
    const alert = {
        kind: 'derailed',
        title: 'Train to Coal derailed',
        body: 'Put it back on the track.',
        target: {type: 'trains', id: train.id}
    };
    await page.evaluate((u) => {
        location.hash = u.slice(u.indexOf('#') + 1);
    }, showUrl(alert));
    await expect(page.locator('#details')).toBeVisible();
    await expect(page.locator('#detailsTitle')).toHaveText(alert.title);
    await expect(page.locator('#detailsBody')).toContainText(alert.body);
    expect(await page.evaluate(() => [selected?.key, selected?.item.id, alertMarks.length])).toEqual(['trains', train.id, 1]);
    expect(await page.evaluate(() => location.hash)).toBe(''); // cleared, so the next toast for it navigates again
    await page.locator('#detailsClose').click();
    expect(await page.evaluate(() => alertMarks.length)).toBe(0);
});

test('an alert link for a circuit rings its machines and counts them', async ({page}) => {
    await openMap(page);
    await page.locator('#toggleLayers').click(); // an open corner sheet makes way for the alert entry
    await expect(page.locator('#layersSheet')).toBeVisible();
    const circuit = await page.evaluate(() => data.live.factories.find((p) => Number.isFinite(p.circuit)).circuit);
    const alert = {
        kind: 'fuse', title: `Fuse tripped on circuit ${circuit}`, body: 'Reset the fuse.',
        target: {type: 'circuit', id: circuit, circuits: [circuit], usedMW: 3194, madeMW: 12324}
    };
    await page.goto(showUrl(alert));
    await expect(page.locator('#detailsTitle')).toHaveText(alert.title);
    await expect(page.locator('#detailsBody')).toContainText('Machines');
    await expect(page.locator('#detailsBody')).toContainText('3,194 of 12,324 MW');
    const ringed = await page.evaluate(() => alertMarks.length);
    expect(ringed).toBeGreaterThan(0);
    await expect(page.locator('#layersSheet')).toBeHidden();
});

test('alert settings change and show the server value', async ({page}) => {
    await openMap(page);
    await page.locator('#toggleSettings').click();
    await expect(page.locator('#settingsSheet')).toBeVisible();
    await expect(page.locator('#layersSheet')).toBeHidden();
    const storage = page.locator('input[data-alert="storageFull"]');
    await expect(storage).not.toBeChecked(); // off by default
    await storage.check();
    await expect(page.locator('#settingsNote')).toHaveText(/Applied until the companion stops/);
    expect((await (await page.request.get('/api/settings')).json()).alerts.storageFull).toBe(true);
    await page.locator('#setBattery').fill('20');
    await expect.poll(async () => (await (await page.request.get('/api/settings')).json()).alerts.batteryMinutes).toBe(20);
    // Back to the defaults, since other tests share this companion.
    await page.locator('#setBattery').fill('10');
    await storage.uncheck();
    await expect.poll(async () => (await (await page.request.get('/api/settings')).json()).alerts).toMatchObject({
        storageFull: false,
        batteryMinutes: 10
    });
});
