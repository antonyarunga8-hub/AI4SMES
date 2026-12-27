import { expect, test } from '@playwright/test';

// Each tab's sidebar label and text that appears only on that tab.
const tabs = [
  ['WhatsApp OS Simulator', 'WhatsApp Business AI Assistant'],
  ['AI Customer Service', 'Live Support Monitor'],
  ['AI Bookkeeping & Invoices', 'Automated Invoices & Payment Tracking'],
  ['AI Marketing Manager', 'AI Marketing Manager & Content Studio'],
  ['AI Sales & Lead CRM', 'AI Sales & Lead Generation CRM'],
  ['AI Business Advisor', 'Revenue & Net Profit Growth Trajectory'],
  ['Settings & AI Rules', 'Business Settings & AI Automation Rules'],
  ['OS Command Overview', 'AI Virtual Business Team Active']
];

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

  await page.getByRole('button', { name: 'Launch Business OS' }).click();
  await page.getByPlaceholder('e.g. Nairobi Fresh Supplies Ltd').fill('Smoke Test Traders');
  await page.locator('form').getByRole('button', { name: 'Launch Business OS' }).click();
  await expect(main.getByRole('heading', { name: 'Smoke Test Traders Operating System' })).toBeVisible();
  await expect(main.getByText('AI Virtual Business Team Active')).toBeVisible();

  for (const [label, uniqueText] of tabs) {
    await test.step(label, async () => {
      if (mobile) {
        // The menu button has no accessible name; it is the last one in the mobile header.
        await page.locator('div.sticky.md\\:hidden button').last().click();
      }
      await page.getByRole('button', { name: label }).click();
      await expect(main.getByText(uniqueText, { exact: true })).toBeVisible();
      if (label !== 'OS Command Overview') {
        await expect(main.getByText('AI Virtual Business Team Active')).toHaveCount(0);
      }
      if (label === 'AI Business Advisor') {
        await expect(main.locator('svg.recharts-surface').first()).toBeVisible();
      }
      expect(problems, `after opening "${label}"`).toEqual([]);
    });
  }
});
