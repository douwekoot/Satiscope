// The screens added for launch, on the demo data: Timeline, Transport analytics, Doctor improvements, Satisfactory Tools
// plans and save repair.
import {test, expect} from '@playwright/test';
import {deflateSync} from 'node:zlib';

const open = async (page, hash) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`/${hash}`);
    await expect(page.getByText('Demo world', {exact: false}).first()).toBeVisible();
    return errors;
};

test('Timeline lists what changed, filters to problems and shows an event on the map', async ({page}) => {
    const errors = await open(page, '#/overview');
    await page.locator('.ovtabs').getByText('Timeline', {exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Timeline', level: 1})).toBeVisible();
    await expect(page.getByText('Machines over time', {exact: true})).toBeVisible();
    await expect(page.getByText(/^Fuse tripped on /).first()).toBeVisible();
    await expect(page.getByText(/machines in Iron Ingot factory/).first()).toBeVisible();
    await expect(page.getByText('Power plants', {exact: true})).toBeVisible();
    await expect(page.locator('.tlfigs em').first()).toBeVisible(); // the change over the period, also below 1500 px
    await page.getByRole('radiogroup', {name: 'Period'}).getByText('All', {exact: true}).click();
    await expect(page.getByText(/machines in Iron Ingot factory/).first()).toBeVisible();
    await page.getByRole('radiogroup', {name: 'Show'}).getByText('Problems').click();
    await expect(page.getByText(/machines in Iron Ingot factory/)).toHaveCount(0);
    await expect(page.getByText(/^Fuse tripped on /).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(/machines in Iron Ingot factory/)).toHaveCount(0); // the filter is remembered
    await page.getByRole('row', {name: /Fuse tripped/}).first().getByRole('button', {name: 'Show on map'}).click();
    await expect(page.getByText(/^Showing \d+ places?\./)).toBeVisible();
    await page.goto('/#/overview');
    await expect(page.getByRole('heading', {name: 'Overview', level: 1})).toBeVisible();
    expect(errors).toEqual([]);
});

test('Transport analytics shows routes, stops and where each train spends its time', async ({page}) => {
    const errors = await open(page, '#/trains');
    await page.getByRole('radiogroup', {name: 'Transport view'}).getByText('Analytics').click();
    await expect(page.getByText('Median round trip')).toBeVisible();
    await expect(page.getByText('Stops, longest wait first')).toBeVisible();
    await expect(page.getByRole('cell', {name: /Oil Refinery/}).first()).toBeVisible();
    await expect(page.getByText("Where each train's time goes")).toBeVisible();
    await page.getByRole('radiogroup', {name: 'Period'}).getByText('30 days').click();
    await expect(page.getByText('Median round trip')).toBeVisible();
    expect(errors).toEqual([]);
});

test('Doctor improvements suggests a change and adds it to Work once', async ({page}) => {
    const errors = await open(page, '#/doctor');
    await page.getByText('Improvements', {exact: true}).click();
    await expect(page.getByText('From save')).toBeVisible({timeout: 20_000}); // worked out on request
    await page.getByRole('button', {name: 'Add to Work'}).click();
    await expect(page.getByRole('button', {name: 'Task added'})).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', {name: 'Task added'})).toBeVisible({timeout: 20_000});
    await page.getByRole('button', {name: 'Task added'}).click();
    await expect(page.getByRole('button', {name: 'Add to Work'})).toBeVisible();
    expect(errors).toEqual([]);
});

// A Satisfactory Tools export, laid out as the tools write it (src/sftplan.js).
const sft = () => {
    const tab = {metadata: {name: 'Plates', schemaVersion: 1}, request: {input: [], production: [{item: 'Desc_IronPlate_C', type: 'perMinute', amount: 100000}]}};
    return `# Satisfactory Tools export (version 1)\n\n0${deflateSync(JSON.stringify({type: 'tabs', tabs: [tab]})).toString('base64')}\n`;
};

test('a Satisfactory Tools plan is imported, compared, turned into Work tasks and removed', async ({page}) => {
    const errors = await open(page, '#/resources');
    await page.getByText('Plans', {exact: true}).click();
    await expect(page.getByText('No plans.', {exact: false})).toBeVisible();
    const pick = (name, text) => page.locator('input[type=file]').setInputFiles({name, mimeType: 'text/plain', buffer: Buffer.from(text)});
    await pick('wrong.sft', 'not a plan');
    await expect(page.locator('.ant-message')).toBeVisible();
    await expect(page.getByText('No plans.', {exact: false})).toBeVisible();
    await pick('plates.sft', sft());
    await expect(page.getByText('0 of 1 targets met')).toBeVisible();
    await expect(page.getByRole('cell', {name: /^Short /})).toBeVisible();
    await page.getByRole('button', {name: 'Add gaps to Work'}).click();
    await expect(page.getByRole('button', {name: 'Add gaps to Work'})).toBeDisabled();
    await page.getByRole('button', {name: 'Remove plans'}).click();
    await expect(page.getByText('No plans.', {exact: false})).toBeVisible();
    expect(errors).toEqual([]);
});

test('Save repair lists the players and writes a repaired copy only after confirming', async ({page}) => {
    const errors = await open(page, '#/settings');
    let writes = 0;
    page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/repair') && writes++);
    await page.getByRole('menuitem', {name: 'Save repair'}).click();
    await expect(page.getByRole('row', {name: /Player 1/})).toBeVisible();
    await page.getByRole('row', {name: /Player 1/}).getByRole('button', {name: 'Move to HUB'}).click();
    const ask = page.getByRole('dialog');
    await expect(ask).toContainText('Demo world (repaired)');
    await ask.getByRole('button', {name: 'Cancel'}).click();
    await expect(ask).toBeHidden();
    expect(writes).toBe(0);
    await page.getByRole('row', {name: /Player 1/}).getByRole('button', {name: 'Move to HUB'}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'Write repaired save'}).click();
    await expect(page.getByText('Saved as Demo world (repaired)')).toBeVisible();
    expect(writes).toBe(1);
    expect(errors).toEqual([]);
});

test('Save repair removes a player only after the box is ticked', async ({page}) => {
    const errors = await open(page, '#/settings');
    const sent = [];
    page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/repair') && sent.push(r.postDataJSON()));
    await page.getByRole('menuitem', {name: 'Save repair'}).click();
    await page.getByRole('row', {name: /Player 1/}).getByRole('button', {name: 'Remove'}).click();
    const ask = page.getByRole('dialog');
    await expect(ask.getByRole('button', {name: 'Write repaired save'})).toBeDisabled();
    await ask.getByRole('checkbox').check();
    await ask.getByRole('button', {name: 'Write repaired save'}).click();
    await expect(page.getByText('Saved as Demo world (repaired)')).toBeVisible();
    expect(sent).toEqual([{save: 'demo/Demo world.sav', player: 'demo-1', action: 'remove'}]);
    expect(errors).toEqual([]);
});
