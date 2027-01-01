import { readFile } from 'node:fs/promises';
import { createBusiness, expect, linkFor, open, register, test } from './people.js';

const picture = (page, info, name) => page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-${name}.png`, fullPage: true });
const choose = (page, content, name = 'list.csv') => page.getByLabel('CSV file').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.isBuffer(content) ? content : Buffer.from(content) });
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();

test('companies come in from a spreadsheet, and the check comes first', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await open(ada, 'Customers');
  await page.getByRole('link', { name: 'Companies', exact: true }).click();
  await page.getByRole('link', { name: 'Import companies from a CSV file' }).click();

  for (const [content, answer] of [
    [Buffer.from('PK\u0003\u0004'), 'This is a spreadsheet, not a CSV file'],
    ['Name,City\n', 'There is nothing to import'],
    ['Name,City\n"Berg,Kiel\n', 'never closed'],
    ['Name,City\nBerg, Inc,Kiel\n', 'Line 2 has more cells'],
    [`Name\n${'x\n'.repeat(1001)}`, 'At most 1000 fit at a time']
  ]) {
    await choose(page, content);
    await expect(page.getByRole('alert')).toContainText(answer);
  }

  // As an older Excel in Europe saves it: semicolons, and not UTF-8.
  const text = 'Company Name;E-Mail;Phone;Country;Town;Remarks\r\nMüller & Söhne;Info@mueller.example;+49 40 1234;Germany;Köln;VIP\r\n"Ö ""Two""; Ltd";;;Kenya;"Nairobi\r\nWest";\r\nLagos Prints;;2,5E+11;Nowhere;Lagos;\r\n;x@y.example;;;;\r\nmüller & söhne;;;;;\r\n;;;;;\r\n';
  await choose(page, Buffer.from(text, 'latin1'));
  const columns = page.getByRole('region', { name: 'Columns' });
  await expect(columns).toContainText('5 lines with companies');
  await expect(columns).toContainText('Left out: Remarks.');
  await expect(page.getByLabel('City')).toHaveValue('4');
  await press(page, 'Check the list');
  const check = page.getByRole('region', { name: 'Result of the check' });
  await expect(check.getByRole('status')).toContainText('2 companies can be added. 1 line is already here or twice in the file. 2 lines have something that cannot be used.');
  await expect(check).toContainText('Same as line 2');
  await expect(check).toContainText('Phone: “2,5E+11”');
  await expect(check).toContainText('Country: “Nowhere”');
  await expect(check).toContainText('Name is missing. It cannot be added.');
  await picture(page, info, 'import-companies-check');
  await expect(page.getByRole('button', { name: 'Add 2 companies to Berg Bakery' })).toBeVisible();
  await page.getByRole('checkbox').check();
  await press(page, 'Add 3 companies to Berg Bakery');
  await expect(page.getByText('3 companies were added.')).toBeVisible();
  await page.getByRole('link', { name: 'See your companies' }).click();
  await expect(page.getByRole('main')).toContainText('Köln · Germany · info@mueller.example');
  await expect(page.getByRole('main')).toContainText('Nairobi West · Kenya');
  await expect(page.getByRole('link', { name: 'Ö "Two"; Ltd' })).toBeVisible();

  // The app's own file fits without any change, and adds nothing twice.
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download all companies as CSV' }).click()]);
  const own = await readFile(await file.path());
  await page.getByRole('link', { name: 'Import companies from a CSV file' }).click();
  await choose(page, own);
  await expect(columns).toContainText('Left out: createdAt.');
  await press(page, 'Check the list');
  await expect(check.getByRole('status')).toContainText('0 companies can be added. 3 lines are already here');
  await expect(check.getByRole('link', { name: 'Lagos Prints' })).toBeVisible();
  await expect(check.getByRole('button')).toHaveCount(0);
});

test('contacts come in with first and last names, and only for those who may', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await page.goto('/import-contacts');
  await choose(page, 'First Name\tLast Name\tMobile\tOrganization\tPosition\nEva\tLang\t030 111\tNorth Mill\tBuyer\nTom\tLang\t030 111\tnorth mill\t\n', 'list.tsv');
  await press(page, 'Check the list');
  const check = page.getByRole('region', { name: 'Result of the check' });
  await expect(check).toContainText('2 contacts can be added.');
  await expect(check).toContainText('030 111 · North Mill · Buyer');
  // Another choice needs another check.
  await page.getByLabel('Job title').selectOption('');
  await expect(check).toHaveCount(0);
  await press(page, 'Check the list');
  await picture(page, info, 'import-contacts-check');

  // A lost connection loses nothing.
  await page.route('**/import/contacts', (route) => route.abort());
  await press(page, 'Add 2 contacts to Berg Bakery');
  await expect(page.getByText('You can safely try again.')).toBeVisible();
  await page.unroute('**/import/contacts');
  await press(page, 'Add 2 contacts to Berg Bakery');
  await expect(page.getByText('2 contacts were added. 1 new company was added for them.')).toBeVisible();
  await page.getByRole('link', { name: 'See your contacts' }).click();
  await page.getByRole('link', { name: 'Eva Lang' }).click();
  await expect(page.getByRole('region', { name: 'Details' })).toContainText('North Mill');

  const ben = await person('Ben Otieno');
  await open(ada, 'Members');
  await page.getByLabel('Email').fill(ben.email);
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${ben.email}.`)).toBeVisible();
  await register(ben);
  await expect(ben.page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();
  await ben.page.goto(await linkFor(ben.email, 'Join'));
  await ben.page.getByRole('button', { name: 'Join' }).click();
  await open(ben, 'Customers');
  await expect(ben.page.getByRole('link', { name: 'Eva Lang' })).toBeVisible();
  await expect(ben.page.getByRole('link', { name: /^Import / })).toHaveCount(0);
  await ben.page.goto('/import-contacts');
  await expect(ben.page.getByLabel('CSV file')).toHaveCount(0);
});
