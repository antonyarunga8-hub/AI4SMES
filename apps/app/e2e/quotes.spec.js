import { createBusiness, expect, linkFor, open, register, test } from './people.js';

const fill = async (page, fields) => { for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value); };
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const title = (page, name) => expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
const picture = (page, info, name) => page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-${name}.png`, fullPage: true });

test('a quote for a deal becomes an invoice, which a credit note takes back in part', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await open(ada, 'Deals');
  await press(page, 'Add deal');
  await fill(page, { Name: 'Breakfast for a year' });
  await press(page, 'Save');
  await title(page, 'Breakfast for a year');

  // The quote starts from the deal.
  await page.getByRole('link', { name: 'Write a quote for this deal' }).click();
  await expect(page.getByText('Breakfast for a year')).toBeVisible();
  await fill(page, { 'Quote date': '2020-01-15', 'Valid until': '2020-01-01', 'Description 1': 'Rye bread', 'Quantity 1': '10', 'Price 1': '10', 'Tax % 1': '7' });
  await press(page, 'Save draft');
  await expect(page.getByRole('alert')).toContainText('last day it is valid');
  await fill(page, { 'Valid until': '2020-01-31' });
  await press(page, 'Save draft');
  await expect(page.getByRole('alert')).toContainText('Say who this is for');
  await fill(page, { 'Name on the quote': 'Hotel Adler' });
  await press(page, 'Save draft');
  await title(page, 'Draft quote');
  const sheet = page.getByRole('region', { name: 'Quote', exact: true });
  await expect(sheet).toContainText('Draft, not a quote yet');
  await press(page, 'Issue');
  await press(page, 'Yes, issue it');
  await title(page, 'Quote Q-0001');
  for (const text of ['Hotel Adler', 'Valid until', '31 Jan 2020', 'EUR 107.00']) await expect(sheet).toContainText(text);
  await expect(sheet).not.toContainText('Left to pay');
  await expect(page.getByText('Expired. Added by Ada Berg')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change', exact: true })).toHaveCount(0);
  await picture(page, info, 'quote');
  await page.emulateMedia({ media: 'print' });
  await expect(sheet).toBeVisible();
  for (const hidden of [page.getByRole('navigation'), page.getByText('What did the customer say?'), page.getByText('For the deal')]) await expect(hidden.first()).toBeHidden();
  await page.emulateMedia({ media: null });

  // A wrong answer can be taken back.
  await page.getByLabel('Answer', { exact: true }).selectOption('Declined');
  await press(page, 'Write down the answer');
  await expect(page.getByText(/^Declined on/)).toBeVisible();
  await press(page, 'Take back the answer');
  await press(page, 'Yes, take it back');
  await fill(page, { Remark: 'By phone, Ms Adler' });
  await press(page, 'Write down the answer');
  await expect(page.getByText('By phone, Ms Adler')).toBeVisible();
  await fill(page, { 'Invoice date': '2020-02-01', Due: '2020-02-29' });
  await press(page, 'Make a draft invoice');
  await title(page, 'Draft invoice');
  await expect(page.getByRole('link', { name: 'quote Q-0001' })).toBeVisible();
  await press(page, 'Issue');
  await press(page, 'Yes, issue it');
  await title(page, 'Invoice INV-0001');
  await page.getByRole('link', { name: 'quote Q-0001' }).click();
  await expect(page.getByRole('link', { name: 'See the invoice made from this quote' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take back the answer' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Breakfast for a year' }).click();
  await expect(page.getByRole('region', { name: 'Quotes' })).toContainText('Has an invoice');

  // The customer pays, then sends two of the ten loaves back.
  await open(ada, 'Invoices');
  await page.getByRole('link', { name: 'INV-0001 · Hotel Adler' }).click();
  await press(page, 'Write down payment');
  await expect(page.getByText('Paid. Added by Ada Berg')).toBeVisible();
  await press(page, 'Write a credit note');
  await page.getByLabel('What to credit').selectOption('Some of it');
  await fill(page, { Reason: 'Two were stale', 'Quantity 1': '11' });
  await press(page, 'Write the credit note');
  await expect(page.getByRole('alert')).toContainText('more than is left of the invoice');
  await fill(page, { 'Quantity 1': '2' });
  await picture(page, info, 'credit-form');
  await press(page, 'Write the credit note');
  const bill = page.getByRole('region', { name: 'Invoice', exact: true });
  await expect(bill).toContainText('You get back');
  await expect(bill).toContainText('EUR 21.40');
  await picture(page, info, 'credited-invoice');
  await page.getByRole('link', { name: 'CN-0001' }).click();
  await title(page, 'Credit note CN-0001');
  const note = page.getByRole('region', { name: 'Credit note', exact: true });
  for (const text of ['CN-0001', 'INV-0001', 'Hotel Adler', 'Reason: Two were stale', 'EUR 21.40']) await expect(note).toContainText(text);
  await picture(page, info, 'credit-note');
  await page.getByRole('link', { name: 'Back to the invoice' }).click();

  await open(ada, 'Home');
  await expect(page.getByRole('region', { name: 'Unpaid invoices' })).toContainText('To give back to customers');
  await open(ada, 'Invoices');
  await expect(page.getByRole('main')).toContainText('Money to give back');
  await page.getByRole('link', { name: 'INV-0001 · Hotel Adler' }).click();
  await expect(page.getByLabel('Amount in EUR')).toHaveValue('21.40');
  await press(page, 'Write down money given back');
  await expect(page.getByText('Given back: EUR 21.40')).toBeVisible();
  await expect(page.getByText('Paid. Added by Ada Berg')).toBeVisible();
  await open(ada, 'Invoices');
  await expect(page.getByText('Nothing is owed to you.')).toBeVisible();

  // The rest is credited too.
  await page.getByRole('link', { name: 'INV-0001 · Hotel Adler' }).click();
  await press(page, 'Write a credit note');
  await expect(page.getByLabel('What to credit')).toHaveCount(0);
  await fill(page, { Reason: 'Sent to the wrong hotel', 'Quantity 1': '8' });
  await press(page, 'Write the credit note');
  await expect(page.getByRole('link', { name: 'CN-0002' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Write a credit note' })).toHaveCount(0);
  await open(ada, 'Activity log');
  for (const text of ['wrote a quote', 'issued a quote', 'took back the answer to a quote', 'made an invoice from a quote', 'wrote a credit note', 'wrote down that money was given back']) await expect(page.getByRole('main')).toContainText(text);
});

test('members write quotes, and others issue them', async ({ person }) => {
  const [ada, ben] = [await person('Ada Berg'), await person('Ben Mori')];
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await open(ada, 'Members');
  await ada.page.getByLabel('Their email').fill(ben.email);
  await press(ada.page, 'Send invitation');
  const invitation = await linkFor(ben.email, 'Join');
  await register(ben);
  await title(ben.page, 'Create your first business');
  await ben.page.goto(invitation);
  await press(ben.page, 'Join');
  await title(ben.page, 'Berg Bakery');

  await open(ben, 'Quotes');
  await expect(ben.page.getByText('No quotes yet.')).toBeVisible();
  await ben.page.getByRole('link', { name: 'Write a quote' }).click();
  await fill(ben.page, { 'Name on the quote': 'Café Mond', 'Valid until': '2099-01-31', 'Description 1': 'Rolls', 'Price 1': '50', 'Tax % 1': '0' });
  await press(ben.page, 'Save draft');
  await title(ben.page, 'Draft quote');
  await expect(ben.page.getByText('can issue this quote')).toBeVisible();
  await expect(ben.page.getByRole('button', { name: 'Issue' })).toHaveCount(0);

  await open(ada, 'Quotes');
  await ada.page.getByRole('link', { name: 'Draft · Café Mond' }).click();
  await press(ada.page, 'Issue');
  await press(ada.page, 'Yes, issue it');
  await title(ada.page, 'Quote Q-0001');
  await ben.page.reload();
  await title(ben.page, 'Quote Q-0001');
  await expect(ben.page.getByRole('button', { name: 'Withdraw' })).toHaveCount(0);
  await press(ben.page, 'Write down the answer');
  await expect(ben.page.getByText('Someone who works with invoices')).toBeVisible();
  await expect(ben.page.getByRole('button', { name: 'Make a draft invoice' })).toHaveCount(0);
});
