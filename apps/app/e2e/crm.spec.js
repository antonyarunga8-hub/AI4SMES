import { readFile } from 'node:fs/promises';
import { createBusiness, expect, linkFor, open, register, test } from './people.js';

const start = async (person, name) => { await register(person); await createBusiness(person, name, 'Germany', 'Euro (EUR)'); };
const add = async ({ page }, button, fields) => {
  await page.getByRole('button', { name: button }).click();
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value);
};
const pick = async ({ page }, label, name) => {
  await page.getByLabel(label, { exact: true }).fill(name);
  await page.getByRole('button', { name }).click();
};
const stage = ({ page }, name) => page.getByRole('region', { name, exact: true });

test('from a new customer to a won deal', async ({ person }) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada, 'Berg Bakery');
  await expect(page.getByText('No deals yet.')).toBeVisible();
  await expect(page.getByText('You have no open tasks.')).toBeVisible();

  await open(ada, 'Customers');
  await expect(page.getByText('No contacts yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Companies' }).click();
  await add(ada, 'Add company', { Name: 'Hotel Adler', City: 'Bremen' });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Hotel Adler', level: 1 })).toBeVisible();

  await open(ada, 'Customers');
  await add(ada, 'Add contact', { Name: 'Eva Lang', Email: 'eva@adler.example' });
  await pick(ada, 'Company', 'Hotel Adler');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Eva Lang', level: 1 })).toBeVisible();

  // The same person again is pointed out, with everything typed still there.
  await open(ada, 'Customers');
  await add(ada, 'Add contact', { Name: 'E. Lang', Email: 'eva@adler.example' });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toContainText('already be saved as Eva Lang');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('E. Lang');
  await page.getByRole('button', { name: 'Add it anyway' }).click();
  await expect(page.getByRole('heading', { name: 'E. Lang', level: 1 })).toBeVisible();

  await open(ada, 'Deals');
  await add(ada, 'Add deal', { Name: 'Daily bread', Amount: '12,50' });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toContainText('Check the amount');
  await page.getByLabel('Amount').fill('1250.50');
  await pick(ada, 'Contact', 'Eva Lang');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Daily bread', level: 1 })).toBeVisible();

  // A task and a note belong to the deal.
  await page.getByLabel('New task').fill('Send samples');
  await page.getByLabel('Due').fill('2020-01-31');
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByText('Overdue since 31 Jan 2020')).toBeVisible();
  await page.getByLabel('Type').selectOption('Call');
  await page.getByLabel('What happened').fill('Wants rye bread.');
  await page.getByRole('button', { name: 'Add to history' }).click();
  await expect(page.getByText('Wants rye bread.')).toBeVisible();

  await open(ada, 'Deals');
  await expect(stage(ada, 'Discovery')).toContainText('EUR 1,250.50');
  await page.getByLabel('Stage of Daily bread').selectOption('Won');
  await expect(stage(ada, 'Won')).toContainText('Daily bread');
  await expect(stage(ada, 'Discovery')).not.toContainText('Daily bread');

  await open(ada, 'Tasks');
  await expect(page.getByRole('main')).toContainText('Daily bread');
  await page.getByLabel('Send samples').click();
  await expect(page.getByText('No open tasks.')).toBeVisible();

  // Everything is still there after a reload, and the log names it.
  await open(ada, 'Home');
  await page.reload();
  await expect(page.getByRole('main')).toContainText('EUR 1,250.50');
  await open(ada, 'Activity log');
  for (const line of ['completed a task', 'moved a deal to another stage', 'added a note', 'added a deal', 'added a company']) await expect(page.getByText(`Ada Berg ${line}`).first()).toBeVisible();

  // The first amount fixed the currency.
  await open(ada, 'Settings');
  await expect(page.getByLabel('Currency')).toBeDisabled();
  await page.getByLabel('Business name').fill('Berg & Co');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
});

test('search, change, archive and restore', async ({ person }) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada, 'Berg Bakery');
  for (const name of ['Omar Said', '<b>Mia</b> Roth']) {
    await open(ada, 'Customers');
    await add(ada, 'Add contact', { Name: name });
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  }
  await page.getByLabel('Job title').fill('Buyer');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Job title')).toHaveValue('Buyer');

  await page.getByRole('button', { name: 'Archive' }).click();
  await page.getByRole('button', { name: 'Yes, archive' }).click();
  await expect(page.getByText('This contact is archived.')).toBeVisible();
  await open(ada, 'Customers');
  await expect(page.getByText('1 contact', { exact: true })).toBeVisible();
  await page.getByLabel('Search').fill('mia');
  await expect(page.getByText('Nothing found.')).toBeVisible();
  await page.getByLabel('Archived only').check();
  await page.getByRole('link', { name: 'Mia' }).click();
  await page.getByRole('button', { name: 'Restore' }).click();
  await page.getByRole('button', { name: 'Yes, restore' }).click();
  await expect(page.getByLabel('Job title')).toHaveValue('Buyer');

  await open(ada, 'Customers');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download all contacts as CSV' }).click();
  expect(await readFile(await (await download).path(), 'utf8')).toContain('Omar Said');
});

test('colleagues share records, and a change made meanwhile is not overwritten', async ({ person }, info) => {
  const [ada, ben] = [await person('Ada Berg'), await person('Ben Mori')];
  await start(ada, 'Berg Bakery');
  await open(ada, 'Members');
  await ada.page.getByLabel('Their email').fill(ben.email);
  await ada.page.getByRole('button', { name: 'Send invitation' }).click();
  const invitation = await linkFor(ben.email, 'Join');
  await register(ben);
  await expect(ben.page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();
  await ben.page.goto(invitation);
  await ben.page.getByRole('button', { name: 'Join' }).click();
  await expect(ben.page.getByRole('heading', { name: 'Berg Bakery', level: 1 })).toBeVisible();

  await open(ada, 'Customers');
  await add(ada, 'Add contact', { Name: 'Eva Lang' });
  await ada.page.getByRole('button', { name: 'Save' }).click();
  await expect(ada.page.getByRole('heading', { name: 'Eva Lang', level: 1 })).toBeVisible();
  const address = ada.page.url();
  await ben.page.goto(address);
  await expect(ben.page.getByText('Added by Ada Berg')).toBeVisible();
  await expect(ben.page.getByRole('button', { name: 'Archive' })).toHaveCount(0);
  await ben.page.getByLabel('Phone').fill('+49 421 1234');
  await ben.page.getByRole('button', { name: 'Save changes' }).click();
  await expect(ben.page.getByText('Saved.')).toBeVisible();
  await ada.page.getByLabel('Phone').fill('+49 30 9999');
  await ada.page.getByRole('button', { name: 'Save changes' }).click();
  await expect(ada.page.getByRole('alert')).toContainText('nothing was saved');

  // As a viewer, Ben sees everything and is offered nothing he cannot do.
  await open(ada, 'Members');
  await ada.page.getByLabel('Role of Ben Mori').selectOption({ label: 'Viewer' });
  await ada.page.getByRole('button', { name: 'Save role' }).click();
  await expect(ada.page.getByRole('button', { name: 'Save role' })).toHaveCount(0);
  await ben.page.goto(address);
  await expect(ben.page.getByRole('region', { name: 'Details' })).toContainText('+49 421 1234');
  const main = ben.page.getByRole('main');
  for (const path of [new URL(address).pathname + new URL(address).search, '/tasks', '/deals', '/customers']) {
    await ben.page.goto(path);
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(main.getByText('Loading…')).toHaveCount(0);
    await expect(main.getByRole('button', { name: /add|save|archive/i })).toHaveCount(0);
  }
  await expect(main.getByRole('link', { name: /CSV|demo/ })).toHaveCount(0);
  await expect(main.getByRole('link', { name: 'Eva Lang' })).toBeVisible();
  await ben.page.goto(address);
  await expect(ben.page.getByRole('region', { name: 'Details' })).toContainText('+49 421 1234');
  await ben.page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-viewer.png`, fullPage: true });

  // In a business of his own, Ben cannot open it.
  await ben.page.getByLabel('Business').selectOption('new');
  await createBusiness(ben, 'Mori Studio', 'Japan', 'Japanese Yen (JPY)');
  await ben.page.goto(address);
  await expect(ben.page.getByRole('alert')).toContainText('does not exist in this business');
});

test('leads from the demo come over, with a currency the person chose', async ({ person }) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada, 'Berg Bakery');
  await page.goto('/import');
  const choose = (contents) => page.getByLabel('Data file from the demo').setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(contents)) });
  await choose({ some: 'other file' });
  await expect(page.getByRole('alert')).toContainText('not a data file');

  const sample = { id: 1, name: 'Safari Tours & Travel', contact: 'Dennis Mutua', location: 'Nairobi', score: 94, stage: 'Qualified', val: 120000, source: 'WhatsApp Bot', phone: '+254 711 223 344', lastContact: 'Just now' };
  const mine = { id: 1790000000000, stage: 'Negotiation', lastContact: 'Just now', name: 'Lagos Prints', contact: 'Tola', location: 'Lagos', val: 750, source: 'Referral', phone: '+254' };
  const data = {
    ai4smes_leads: JSON.stringify([mine, { ...mine, id: 1790000000001, name: 'Accra Foods', val: 90 }, sample, { ...sample, id: 2, name: 'Kilifi Organics Store', stage: 'Closed Won' }]),
    ai4smes_profile: JSON.stringify({ currency: 'KES' }),
    ai4smes_invoices: JSON.stringify([{ id: 'INV-2026-084', client: 'Westlands Electronics' }, { id: 'INV-2026-090', client: 'Tola' }])
  };
  await choose({ format: 'ai4smes-browser-export', version: 1, data });
  await expect(page.getByRole('region', { name: 'Your leads' }).getByRole('checkbox', { checked: true })).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Unchanged sample leads' }).getByRole('checkbox', { checked: false })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Changed sample leads', exact: true }).getByRole('checkbox', { checked: false })).toHaveCount(1);
  await expect(page.getByText('The file also has 1 invoice of yours.')).toBeVisible();

  // No currency is assumed, not even the one from the demo's settings.
  const button = page.getByRole('button', { name: 'Add 2 leads to Berg Bakery' });
  await expect(button).toBeDisabled();
  await page.getByLabel('Currency of the amounts').selectOption('NGN');
  await page.getByLabel('Currency of Accra Foods').selectOption('GHS');
  await button.click();
  await expect(page.getByText('2 leads were added.')).toBeVisible();
  await page.getByRole('link', { name: 'See your deals' }).click();
  await expect(stage(ada, 'Negotiation')).toContainText('NGN 750.00');
  await expect(stage(ada, 'Negotiation')).toContainText('GHS 90.00');
  await expect(page.getByRole('main')).not.toContainText('Safari Tours');

  // Again: nothing is added twice.
  await page.goto('/import');
  await choose({ format: 'ai4smes-browser-export', version: 1, data });
  await page.getByLabel('Currency of the amounts').selectOption('NGN');
  await button.click();
  await expect(page.getByText('0 leads were added. 2 had been added before')).toBeVisible();
});

test('too many requests are explained, and nothing typed is lost', async ({ person }) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada, 'Berg Bakery');
  await open(ada, 'Customers');
  await add(ada, 'Add contact', { Name: 'Eva Lang' });
  // The server's own limit is tested there. Here it answers as it would then.
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 429, headers: { 'retry-after': '30' }, json: { code: 'TOO_MANY', message: 'Too many requests.' } }));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toContainText('Wait a minute, then try again.');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Eva Lang');
  await page.unroute('**/api/v1/**');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Eva Lang', level: 1 })).toBeVisible();
});
