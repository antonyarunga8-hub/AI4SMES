// Takes the pictures in system-snapshots/ from the running apps and writes INDEX.md.
// The app runs on a temporary, empty database that is deleted afterwards. No sample customers or amounts are added.
// Run from the repository's root: npm run build --workspaces --if-present, then: node documentation-assets/take-snapshots.mjs
import { createRequire } from 'node:module';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import setup from '../apps/app/e2e/setup.js';
import { MAIL, password } from '../apps/app/e2e/people.js';

const require = createRequire(new URL('../apps/app/package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const { preview } = await import(new URL('../node_modules/vite/dist/node/index.js', import.meta.url).href);

const folder = fileURLToPath(new URL('./system-snapshots/', import.meta.url));
const APP = 'http://127.0.0.1:4174';
const DEMO = 'http://127.0.0.1:4175';
const SIZES = { desktop: { width: 1440, height: 900 }, tablet: { width: 820, height: 1180 }, mobile: { width: 390, height: 844 } };
const EMPTY = 'Real, empty';
const FORM = 'Real, nothing entered';

// file, module, address, sizes, what it shows, status, dark?
const APP_PAGES = [
  ['dashboard/home', 'Home', '/', ['desktop', 'tablet', 'mobile'], 'The first page of a new business, before anything is saved', EMPTY],
  ['dashboard/home-dark', 'Home', '/', ['desktop'], 'The same page on a device that is set to dark', EMPTY, true],
  ['crm/customers', 'CRM', '/customers', ['desktop', 'mobile'], 'Contacts and companies', EMPTY],
  ['crm/deals', 'CRM', '/deals', ['desktop'], 'Deals by stage', EMPTY],
  ['crm/tasks', 'CRM', '/tasks', ['desktop'], 'Tasks and follow-ups', EMPTY],
  ['crm/import-contacts', 'CRM', '/import-contacts', ['desktop'], 'Bringing in contacts from a spreadsheet', FORM],
  ['finance/invoices', 'Finance', '/invoices', ['desktop'], 'Invoices', EMPTY],
  ['finance/new-invoice', 'Finance', '/edit-invoice', ['desktop', 'mobile'], 'Writing an invoice', FORM],
  ['finance/expenses', 'Finance', '/expenses', ['desktop'], 'Expenses', EMPTY],
  ['finance/new-quote', 'Finance', '/edit-quote', ['desktop'], 'Writing a quote', FORM],
  ['finance/recurring-invoices', 'Finance', '/recurring-invoices', ['desktop'], 'Invoices that repeat', EMPTY],
  ['marketing/calendar', 'Marketing', '/marketing', ['desktop', 'mobile'], 'Marketing calendar', EMPTY],
  ['marketing/plan', 'Marketing', '/marketing-plan', ['desktop'], 'Making a 30, 60 and 90 day plan', FORM],
  ['marketing/new-post', 'Marketing', '/edit-post', ['desktop'], 'Writing a post. The app does not post to social networks', FORM],
  ['cms/content', 'CMS', '/content', ['desktop'], 'Pages, articles and questions', EMPTY],
  ['cms/new-page', 'CMS', '/edit-content?kind=page', ['desktop'], 'Writing a page with a preview', FORM],
  ['cms/website', 'CMS', '/website', ['desktop'], 'Setting up the business website', FORM],
  ['sourcing/purchasing', 'Purchasing', '/purchases', ['desktop', 'mobile'], 'Purchase requests and orders', EMPTY],
  ['sourcing/new-request', 'Purchasing', '/edit-purchase', ['desktop'], 'Asking for a purchase', FORM],
  ['sourcing/suppliers', 'Purchasing', '/suppliers', ['desktop'], 'Suppliers that the business knows', EMPTY],
  ['ai-and-automation/automations', 'Automation', '/automations', ['desktop'], 'Automations. They follow fixed rules and use no AI', EMPTY],
  ['ai-and-automation/new-automation', 'Automation', '/edit-automation', ['desktop'], 'Making an automation', FORM],
  ['administration/members', 'Administration', '/members', ['desktop'], 'People and their roles', 'Real, one test account'],
  ['administration/activity-log', 'Administration', '/activity', ['desktop'], 'Who did what and when', 'Real, one test account'],
  ['administration/settings', 'Administration', '/settings', ['desktop'], 'Business settings and the download of all data', 'Real, one test account']
];
const VISITOR_PAGES = [
  ['administration/login', 'Accounts', '/login', ['desktop', 'mobile'], 'Logging in', FORM],
  ['administration/register', 'Accounts', '/register', ['desktop'], 'Creating an account', FORM]
];
const index = [];
const date = new Date().toISOString().slice(0, 10);

async function shoot(page, name, module, size, text, status) {
  await page.waitForLoadState('networkidle');
  await page.getByText('Loading…').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${size}.jpg`;
  await mkdir(dirname(folder + file), { recursive: true });
  await page.screenshot({ path: folder + file, type: 'jpeg', quality: 82, animations: 'disabled' });
  index.push({ file, module, size, text, status });
}
async function shootAll(page, pages, base) {
  for (const [name, module, path, sizes, text, status, dark] of pages) {
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    for (const size of sizes) {
      await page.setViewportSize(SIZES[size]);
      await page.goto(base + path);
      await page.getByRole('heading', { level: 1 }).waitFor();
      await shoot(page, name, module, size, text, status);
    }
  }
}

async function shootApp(browser) {
  const page = await browser.newPage();
  const email = 'snapshots@example.test';
  await shootAll(page, VISITOR_PAGES, APP);
  await page.goto(`${APP}/register`);
  await page.getByLabel('Your name').fill('Snapshot Tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('heading', { name: 'Check your email' }).waitFor();
  let mail = '';
  while (!mail.includes('Confirm')) mail = await readFile(MAIL, 'utf8');
  await page.goto(JSON.parse(mail.trim().split('\n').at(-1)).text.match(/http\S+/)[0]);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByLabel('Business name').waitFor();
  await page.setViewportSize(SIZES.desktop);
  await shoot(page, 'administration/new-business', 'Accounts', 'desktop', 'Creating the first business', FORM);
  await page.getByLabel('Business name').fill('Snapshot Test Business');
  await page.getByLabel('Country').selectOption({ label: 'Kenya' });
  await page.getByLabel('Currency').selectOption({ label: 'Kenyan Shilling (KES)' });
  await page.getByRole('button', { name: 'Create business' }).click();
  await page.getByRole('heading', { name: 'Snapshot Test Business', level: 1 }).waitFor();
  await shootAll(page, APP_PAGES, APP);
}

async function shootDemo(browser) {
  const SAMPLE = 'Demo with its built-in sample records';
  for (const [size, theme] of [['desktop', 'dark'], ['desktop', 'light'], ['tablet', 'dark'], ['mobile', 'dark']]) {
    const page = await browser.newPage({ viewport: SIZES[size], serviceWorkers: 'block', colorScheme: theme });
    await page.goto(DEMO);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await shoot(page, `web/landing-${theme}`, 'Demo website', size, `The public page, ${theme}`, 'Real');
    if (theme === 'dark' && size !== 'tablet') {
      await page.getByRole('button', { name: 'Launch Business OS' }).click();
      await page.getByPlaceholder('e.g. Nairobi Fresh Supplies Ltd').fill('Snapshot Test Business');
      await page.locator('form').getByRole('button', { name: 'Launch Business OS' }).click();
      const main = page.getByRole('main');
      await main.getByText('Quick links').waitFor();
      await page.waitForTimeout(1500); // the window fades out and the page scrolls up
      await shoot(page, 'web/demo-overview', 'Demo', size, 'The demo workspace', SAMPLE);
      if (size === 'desktop') {
        for (const [label, name, text] of [
          ['WhatsApp OS Simulator', 'demo-whatsapp-simulation', 'A simulation of a WhatsApp assistant. Nothing is connected to WhatsApp or to an AI'],
          ['AI Business Advisor', 'demo-business-advisor', 'A summary that the demo calculates from the records in the browser. It uses no AI']
        ]) {
          await page.getByRole('button', { name: label }).click();
          await page.waitForTimeout(2000); // charts draw themselves
          await shoot(page, `ai-and-automation/${name}`, 'Demo', size, text, SAMPLE);
        }
      }
    }
    await page.close();
  }
}

await rm(folder, { recursive: true, force: true });
process.chdir(fileURLToPath(new URL('../apps/app/', import.meta.url))); // where the build looks for its settings
const stop = await setup({ projects: [{ use: { baseURL: APP } }] });
const demo = await preview({ root: fileURLToPath(new URL('../apps/web/', import.meta.url)), configFile: false, base: '/', logLevel: 'warn', build: { outDir: 'dist' }, preview: { host: '127.0.0.1', port: 4175, strictPort: true } });
const browser = await chromium.launch();
const newPage = browser.newPage.bind(browser);
browser.newPage = async (options) => {
  const page = await newPage(options);
  page.setDefaultTimeout(180000); // enough for a busy computer
  return page;
};
try {
  await shootApp(browser);
  await shootDemo(browser);
} finally {
  await browser.close();
  await demo.close();
  await stop();
}

index.sort((a, b) => a.file.localeCompare(b.file, 'en'));
const rows = await Promise.all(index.map(async ({ file, module, size, text, status }) => `| [${file}](${file}) | ${module} | Web | ${SIZES[size].width} × ${SIZES[size].height} (${size}) | ${date} | ${status} | ${text} | ${Math.round((await stat(folder + file)).size / 1024)} KB |`));
await writeFile(`${folder}INDEX.md`, `# System snapshots

Every picture shows the running software and was taken by [take-snapshots.mjs](../take-snapshots.mjs). None is a drawing or was made by an AI.

What the status means:

- **Real, empty** and **Real, nothing entered**: the app on a temporary test database. No customers, invoices or amounts were invented, so lists are empty.
- **Real, one test account**: the same, showing the one test account (an invented person at \`example.test\`) and test business that were needed to log in.
- **Demo with its built-in sample records**: the demo website comes with sample records. Its names and amounts are not real. The demo says so on the page.

| File | Module | Platform | Size | Taken on | Status | What it shows | File size |
| --- | --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

## Not available yet

| Folder | Status | Why |
| --- | --- | --- |
| \`integrations/\` | Pending | Nothing is connected to another service yet, so there is no screen to show |
| \`android/\` | Pending | There is no Android app yet |
| \`ios/\` | Pending | There is no iOS app yet. Building one needs a Mac with Xcode |
`);
console.log(`${index.length} pictures`);
