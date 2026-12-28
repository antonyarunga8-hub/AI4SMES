import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

// Records must not leave the browser. Only the page's fonts may be requested from outside.
let outsideHosts = [];

test.beforeEach(async ({ context, baseURL }) => {
  outsideHosts = [];
  await context.route((url) => url.origin !== baseURL, (route) => {
    const { hostname } = new URL(route.request().url());
    if (hostname !== 'fonts.googleapis.com') outsideHosts.push(hostname);
    return route.abort();
  });
});

test.afterEach(() => expect(outsideHosts).toEqual([]));

test.skip(({ viewport }) => viewport.width < 768, 'uses the desktop sidebar');

async function openDashboard(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Launch Business OS' }).click();
  await page.getByRole('button', { name: 'Skip & Use Default Demo' }).click();
}

async function addLead(page, name) {
  await page.getByRole('button', { name: 'AI Sales & Lead CRM' }).click();
  await page.getByRole('button', { name: /Add .*Lead/ }).click();
  await page.getByPlaceholder('e.g. Kisumu Retail Hub').fill(name);
  await page.getByPlaceholder('e.g. Brian Otieno').fill('Jo Lee');
  await page.getByRole('button', { name: 'Save Lead' }).click();
  await expect(page.getByRole('cell', { name })).toBeVisible();
}

const storedLeads = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('ai4smes_leads')).map((lead) => lead.name));

test('records added offline in two open tabs are all kept after a reload', async ({ context }) => {
  const tabA = await context.newPage();
  const tabB = await context.newPage();
  await openDashboard(tabA);
  await openDashboard(tabB);

  await addLead(tabA, 'Lead from tab A');
  await addLead(tabB, 'Lead from tab B');
  await addLead(tabA, 'Second lead from tab A');

  await tabA.reload();
  expect((await storedLeads(tabA)).slice(0, 3)).toEqual([
    'Second lead from tab A', 'Lead from tab B', 'Lead from tab A'
  ]);
});

test('"Download my data" saves everything stored by the app', async ({ page }) => {
  await openDashboard(page);
  await addLead(page, 'Shop #5');
  await page.getByRole('button', { name: 'Settings & AI Rules' }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download my data' }).click()
  ]);
  expect(download.suggestedFilename()).toMatch(/^ai4smes_backup_\d{4}-\d{2}-\d{2}\.json$/);
  const file = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(file.data).toEqual(await page.evaluate(() => ({ ...localStorage })));
  expect(file.data.ai4smes_leads).toContain('Shop #5');
});

test('the invoice CSV downloads completely when a client name contains #', async ({ page }) => {
  await openDashboard(page);
  await page.getByRole('button', { name: 'AI Bookkeeping & Invoices' }).click();
  await page.getByRole('button', { name: 'Create invoice' }).click();
  await page.getByPlaceholder('e.g. Mombasa Trading Co.').fill('Shop #5');
  await page.getByPlaceholder('e.g. 35000').fill('1500');
  await page.getByRole('button', { name: 'Save invoice' }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click()
  ]);
  const lines = (await readFile(await download.path(), 'utf8')).split('\n');
  expect(lines).toHaveLength(7);
  expect(lines[1]).toContain('"Shop #5"');
});
