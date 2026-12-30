import { readFile } from 'node:fs/promises';
import { createBusiness, expect, linkFor, open, register, test } from './people.js';

const start = async (person) => { await register(person); await createBusiness(person, 'Berg Bakery', 'Germany', 'Euro (EUR)'); };
const fill = async (page, fields) => { for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value); };
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const picture = (page, info, name) => page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-${name}.png`, fullPage: true });

test('an invoice from the first draft to the last payment', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada);
  await expect(page.getByText('Nothing is owed to you.')).toBeVisible();
  await open(ada, 'Customers');
  await page.getByRole('link', { name: 'Companies' }).click();
  await press(page, 'Add company');
  await fill(page, { Name: 'Hotel Adler' });
  await press(page, 'Save');
  await expect(page.getByRole('heading', { name: 'Hotel Adler', level: 1 })).toBeVisible();

  await open(ada, 'Invoices');
  await expect(page.getByText('No invoices yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Write an invoice' }).click();
  await fill(page, { Company: 'Hotel Adler' });
  await press(page, 'Hotel Adler');
  await fill(page, { 'Their address': 'Marktplatz 1\n28195 Bremen', 'Invoice date': '2020-01-15', Due: '2020-01-01', 'Description 1': 'Rye bread', 'Quantity 1': '2,5', 'Price 1': '10', 'Tax % 1': '7' });
  await press(page, 'Add another item');
  await fill(page, { 'Description 2': 'Delivery', 'Price 2': '30.50', 'Tax % 2': '19' });
  await press(page, 'Add another item');
  await press(page, 'Remove item 3');
  await picture(page, info, 'invoice-form');
  // Mistakes are named, and nothing typed is lost.
  await press(page, 'Save draft');
  await expect(page.getByRole('alert')).toContainText('due date');
  await fill(page, { Due: '2020-01-31' });
  await press(page, 'Save draft');
  await expect(page.getByRole('alert')).toContainText('Quantity');
  await fill(page, { 'Quantity 1': '2.5' });
  await press(page, 'Save draft');

  await expect(page.getByRole('heading', { name: 'Draft invoice', level: 1 })).toBeVisible();
  const sheet = page.getByRole('region', { name: 'Invoice', exact: true });
  for (const text of ['Draft, not an invoice yet', 'Hotel Adler', 'EUR 55.50', 'Tax 7% on EUR 25.00', 'EUR 1.75', 'EUR 5.80', 'EUR 63.05']) await expect(sheet).toContainText(text);

  // The draft shows new details at once.
  await page.getByRole('link', { name: 'Add your details' }).click();
  await fill(page, { 'Your address': 'Backgasse 2\nBremen', 'Your tax number': 'DE123', 'Name of the tax': 'VAT', 'How to pay': 'IBAN DE00 1234', 'Text before the number': 'B-', 'Next number': '41' });
  await press(page, 'Save');
  await expect(page.getByText('Saved.')).toBeVisible();
  await open(ada, 'Invoices');
  await page.getByRole('link', { name: 'Draft · Hotel Adler' }).click();
  await expect(sheet).toContainText('VAT 19% on EUR 30.50');
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await expect(page.getByLabel('Description 2')).toHaveValue('Delivery');
  await fill(page, { 'Message on the invoice': 'Thank you!' });
  await press(page, 'Save draft');
  await expect(sheet).toContainText('Thank you!');
  await press(page, 'Issue');
  await press(page, 'Yes, issue it');
  await expect(page.getByRole('heading', { name: 'Invoice B-0041', level: 1 })).toBeVisible();
  await expect(page.getByText('Overdue. Added by Ada Berg')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change', exact: true })).toHaveCount(0);

  // On paper there is only the invoice.
  await page.emulateMedia({ media: 'print' });
  await expect(sheet).toBeVisible();
  for (const hidden of [page.getByRole('navigation'), page.getByText('Test site.'), page.getByRole('button', { name: 'Print or save as PDF' }), page.getByText('Write down payment')]) await expect(hidden.first()).toBeHidden();
  await picture(page, info, 'invoice-print');
  await page.emulateMedia({ media: null });

  await fill(page, { 'Amount in EUR': '100' });
  await press(page, 'Write down payment');
  await expect(page.getByRole('alert')).toContainText('more than is still owed');
  await fill(page, { 'Amount in EUR': '13.05' });
  await press(page, 'Write down payment');
  await expect(sheet).toContainText('Left to pay');
  await expect(page.getByLabel('Amount in EUR')).toHaveValue('50.00');
  await expect(page.getByRole('button', { name: 'Make void' })).toHaveCount(0);
  await open(ada, 'Home');
  await expect(page.getByRole('region', { name: 'Unpaid invoices' })).toContainText('EUR 50.00');
  await open(ada, 'Invoices');
  await expect(page.getByText('Overdue, EUR 50.00 left')).toBeVisible();
  await page.getByRole('link', { name: 'B-0041 · Hotel Adler' }).click();
  await press(page, 'Write down payment');
  await expect(page.getByText('Paid. Added by Ada Berg')).toBeVisible();
  await picture(page, info, 'invoice');

  // A payment entered by mistake.
  await press(page, 'Cancel the payment of EUR 50.00');
  await press(page, 'Yes, cancel it');
  await expect(page.getByText('Overdue. Added by Ada Berg')).toBeVisible();

  // A copy is a new draft. Issued by mistake, it is made void.
  await page.getByRole('link', { name: 'Copy to a new draft' }).click();
  await expect(page.getByLabel('Description 1')).toHaveValue('Rye bread');
  await fill(page, { Due: '2099-01-31' });
  await press(page, 'Save draft');
  await press(page, 'Issue');
  await press(page, 'Yes, issue it');
  await expect(page.getByRole('heading', { name: 'Invoice B-0042', level: 1 })).toBeVisible();
  await press(page, 'Make void');
  await fill(page, { Reason: 'Sent twice' });
  await press(page, 'Make void');
  await expect(page.getByText('This invoice is void: Sent twice.')).toBeVisible();

  await open(ada, 'Invoices');
  await expect(page.getByText('1 invoice', { exact: true })).toBeVisible();
  await page.getByLabel('Show').selectOption('Void and discarded');
  await expect(page.getByRole('link', { name: 'B-0042 · Hotel Adler' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download all issued invoices as CSV' }).click();
  expect(await readFile(await (await download).path(), 'utf8')).toContain('B-0042');
  await open(ada, 'Activity log');
  for (const line of ['issued an invoice', 'added a payment', 'cancelled a payment', 'voided an invoice', 'changed the invoice settings']) await expect(page.getByText(`Ada Berg ${line}`).first()).toBeVisible();
});

test('expenses, and who may see finance', async ({ person }, info) => {
  const [ada, ben] = [await person('Ada Berg'), await person('Ben Mori')];
  const { page } = ada;
  await start(ada);
  await open(ada, 'Expenses');
  await press(page, 'Add expense');
  await fill(page, { 'What for': 'Flour', Amount: '10.70', 'Tax in it': '11', 'Paid to': 'Mill' });
  await page.getByLabel('Category').selectOption('Goods and materials');
  await press(page, 'Save');
  await expect(page.getByRole('alert')).toContainText('Check the tax');
  await fill(page, { 'Tax in it': '0.70' });
  await press(page, 'Save');
  await page.getByRole('link', { name: 'Flour' }).click();
  await fill(page, { Reference: 'R-1' });
  await press(page, 'Save changes');
  await expect(page.getByText('Saved.')).toBeVisible();
  await open(ada, 'Invoices');
  const month = page.getByRole('region', { name: 'By month' });
  await expect(month).toContainText('EUR 10.70');
  await expect(month).toContainText('-EUR 10.70');
  await picture(page, info, 'invoices');
  await press(page, 'Previous month');
  await expect(month).toContainText('Nothing in this month.');
  await open(ada, 'Expenses');
  await page.getByRole('link', { name: 'Flour' }).click();
  await press(page, 'Archive');
  await press(page, 'Yes, archive');
  await expect(page.getByText('It does not count in any sum')).toBeVisible();
  await press(page, 'Restore');
  await press(page, 'Yes, restore');
  await expect(page.getByLabel('Reference')).toHaveValue('R-1');
  const address = page.url();

  await open(ada, 'Members');
  await page.getByLabel('Their email').fill(ben.email);
  await press(page, 'Send invitation');
  const invitation = await linkFor(ben.email, 'Join');
  await register(ben);
  await expect(ben.page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();
  await ben.page.goto(invitation);
  await press(ben.page, 'Join');
  await expect(ben.page.getByRole('heading', { name: 'Berg Bakery', level: 1 })).toBeVisible();
  // As a member he is not offered finance, and its address leads nowhere.
  await expect(ben.page.getByRole('link', { name: 'Invoices' })).toHaveCount(0);
  await ben.page.goto(address);
  await expect(ben.page.getByRole('heading', { name: 'Berg Bakery', level: 1 })).toBeVisible();
  await expect(ben.page.getByRole('main')).not.toContainText('Unpaid invoices');

  await open(ada, 'Home');
  await open(ada, 'Members');
  await page.getByLabel('Role of Ben Mori').selectOption({ label: 'Finance manager' });
  await press(page, 'Save role');
  await expect(page.getByRole('button', { name: 'Save role' })).toHaveCount(0);
  await ben.page.goto(address);
  await expect(ben.page.getByLabel('Reference')).toHaveValue('R-1');
  await expect(ben.page.getByRole('link', { name: 'Activity log' })).toHaveCount(0);
});
