import { createBusiness, expect, open, register, test } from './people.js';

const fill = async (page, fields) => { for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value); };
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const title = (page, name) => expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
const picture = (page, info, name) => page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-${name}.png`, fullPage: true });

test('an invoice that repeats writes drafts, and a person issues them', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await open(ada, 'Invoices');
  await page.getByRole('link', { name: 'Write an invoice' }).click();
  await fill(page, { 'Name on the invoice': 'Hotel Adler', Due: '2099-01-31', 'Description 1': 'Bread for a month', 'Price 1': '300', 'Tax % 1': '7' });
  await press(page, 'Save draft');
  await title(page, 'Draft invoice');

  // A recurring invoice begins with what is on this one.
  await page.getByRole('link', { name: 'Repeat this invoice' }).click();
  await title(page, 'Add a recurring invoice');
  await expect(page.getByLabel('Description 1')).toHaveValue('Bread for a month');
  await expect(page.getByLabel('Name on the invoice')).toHaveValue('Hotel Adler');
  await fill(page, { 'Days to pay': '14', 'Last day': '2020-01-01' });
  await press(page, 'Save');
  await expect(page.getByRole('alert')).toContainText('Check the last day');
  await fill(page, { 'Last day': '' });
  await picture(page, info, 'recurring-form');
  await press(page, 'Save');
  await title(page, 'Hotel Adler');
  await expect(page.getByText('It is off. If you switch it on')).toBeVisible();
  await press(page, 'Switch on');
  await expect(page.getByText('It wrote 1 draft.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change', exact: true })).toHaveCount(0);
  await picture(page, info, 'recurring');

  // The draft waits on the home screen until someone issues it.
  await open(ada, 'Home');
  const waiting = page.getByRole('region', { name: 'Needs your attention' });
  await expect(waiting).toContainText('Invoices to check and issue (1)');
  await waiting.getByRole('link', { name: 'Hotel Adler' }).click();
  await title(page, 'Draft invoice');
  await expect(page.getByRole('region', { name: 'Invoice', exact: true })).toContainText('EUR 321.00');
  await press(page, 'Issue');
  await press(page, 'Yes, issue it');
  await title(page, 'Invoice INV-0001');
  await page.getByRole('link', { name: 'a recurring invoice' }).click();
  await expect(page.getByRole('region', { name: 'Invoices it wrote' })).toContainText('Issued');

  await press(page, 'Switch off');
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await fill(page, { Every: '2', 'Price 1': '310' });
  await page.getByLabel('Weeks or months').selectOption('Weeks');
  await press(page, 'Save');
  await expect(page.getByText('Every 2 weeks, EUR 331.70. Off.')).toBeVisible();
  await press(page, 'Switch on');
  await expect(page.getByText('Nothing is due today.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to recurring invoices' }).click();
  await expect(page.getByRole('main')).toContainText('Every 2 weeks, next on');
  await page.getByRole('link', { name: 'Hotel Adler' }).click();
  await press(page, 'Remove');
  await press(page, 'Yes, remove it');
  await expect(page.getByText('None yet.')).toBeVisible();
  await open(ada, 'Activity log');
  for (const text of ['switched on a recurring invoice', 'A recurring invoice that Ada Berg switched on wrote a draft']) await expect(page.getByRole('main')).toContainText(text);
});
