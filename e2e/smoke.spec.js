import { expect, test } from '@playwright/test';

// Each tab's sidebar label and text that appears only on that tab.
const tabs = [
  ['WhatsApp OS Simulator', 'WhatsApp assistant simulation'],
  ['AI Customer Service', 'Test your FAQs'],
  ['AI Bookkeeping & Invoices', 'Invoices & Payment Tracking'],
  ['AI Marketing Manager', 'Marketing Drafts & Campaign List'],
  ['AI Sales & Lead CRM', 'Sales Leads'],
  ['AI Business Advisor', 'Paid Invoices by Month'],
  ['Settings & AI Rules', 'Business Settings'],
  ['OS Command Overview', 'Quick links']
];

// Claims that were removed because they are not true of this demo.
const untrueClaims = /1,482|44M|\b94%|\b80%|94 \/ 100|14ms|QA89XJ920K|pay\.ai4smes|Top 5%|end-to-end|autopilot|autonomous|24\/7|dispatched|guarantee|thousands of|\bSynced\b|Sent (via|directly)|STK Push/i;

let problems;

test.beforeEach(async ({ page, baseURL }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(`uncaught error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });

  // Nothing may leave this machine. Fonts get an empty reply; anything else fails the test.
  await page.route((url) => url.origin !== baseURL, (route) => {
    const { hostname } = new URL(route.request().url());
    if (hostname === 'fonts.googleapis.com') {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    problems.push(`unexpected external request: ${hostname}`);
    return route.abort();
  });
});

test('landing page, onboarding and every dashboard tab work without errors', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  const main = page.getByRole('main');

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await page.locator('body').innerText()).not.toMatch(untrueClaims);
  await expect(page).toHaveTitle('AI4SMEs | Run your business with intelligence');
  await expect(page.getByText(/AI4SMEs Africa|African SMEs/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Launch Business OS' }).click();
  await page.getByPlaceholder('e.g. Nairobi Fresh Supplies Ltd').fill('Smoke Test Traders');
  await page.locator('form').getByRole('button', { name: 'Launch Business OS' }).click();
  await expect(main.getByRole('heading', { name: 'Smoke Test Traders Operating System' })).toBeVisible();
  await expect(main.getByText('Quick links')).toBeVisible();

  for (const [label, uniqueText] of tabs) {
    await test.step(label, async () => {
      if (mobile) {
        // The menu button has no accessible name; it is the last one in the mobile header.
        await page.locator('div.sticky.md\\:hidden button').last().click();
      }
      await page.getByRole('button', { name: label }).click();
      await expect(main.getByText(uniqueText, { exact: true })).toBeVisible();
      if (label !== 'OS Command Overview') {
        await expect(main.getByText('Quick links')).toHaveCount(0);
      }
      if (label === 'AI Business Advisor') {
        await expect(main.locator('svg.recharts-surface').first()).toBeVisible();
      }
      await expect(main.getByText('Demo workspace.')).toBeVisible();
      expect(await main.innerText()).not.toMatch(untrueClaims);
      expect(problems, `after opening "${label}"`).toEqual([]);
    });
  }
});
