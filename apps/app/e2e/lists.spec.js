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

test('a customer saved twice becomes one', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await page.goto('/import-contacts');
  await choose(page, 'Name,Email,Phone,Company\nEva Lang,eva@new.example,,North Mill\nE. Lang,eva@old.example,030 111,\n');
  await press(page, 'Check the list');
  await press(page, 'Add 2 contacts to Berg Bakery');
  await page.getByRole('link', { name: 'See your contacts' }).click();
  await page.getByRole('link', { name: 'E. Lang' }).click();
  await page.getByLabel('What happened').fill('She ordered rye bread');
  await press(page, 'Add to history');
  await expect(page.getByText('She ordered rye bread')).toBeVisible();

  const documents = page.getByRole('region', { name: 'Documents' });
  await press(page, 'Add a document');
  await documents.getByLabel('Image or PDF').setInputFiles({ name: 'signed.png', mimeType: 'image/png', buffer: await page.screenshot() });
  await documents.getByLabel('Type', { exact: true }).selectOption('Quote');
  await documents.getByLabel('Name', { exact: true }).fill('Signed quote');
  await documents.getByLabel('Valid until').fill(new Date(Date.now() + 864e6).toISOString().slice(0, 10));
  await press(page, 'Save document');
  await expect(documents).toContainText('valid until');
  await picture(page, info, 'customer-documents');

  await page.getByRole('link', { name: 'Saved twice? Merge with another contact' }).click();
  const pick = async (words, name) => { await page.getByLabel('Other contact').fill(words); await page.getByRole('button', { name }).click(); await press(page, 'Continue'); };
  await pick('E. L', /^E\. Lang/);
  await expect(page.getByRole('alert')).toContainText('This is the record you came from');
  await press(page, 'Clear other contact');
  await pick('Eva', /^Eva Lang/);
  const what = page.getByRole('region', { name: 'What happens' });
  await expect(what).toContainText('Eva Lang has no deals, tasks, history or documents to move.');
  // The other one should stay.
  await page.getByRole('radio', { name: /^Eva Lang/ }).check();
  await expect(what).toContainText('1 entry in the history and 1 document of E. Lang move to Eva Lang.');
  const values = page.getByRole('region', { name: 'Values' });
  await expect(values).toContainText('030 111');
  await expect(values).toContainText('North Mill');
  await expect(values.getByLabel('Name')).toContainText('E. Lang');
  await values.getByLabel('Email').selectOption('eva@old.example');
  await picture(page, info, 'merge');
  await press(page, 'Merge');
  await press(page, 'Yes, merge');

  await expect(page.getByRole('heading', { name: 'Eva Lang', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('eva@old.example');
  await expect(page.getByLabel('Phone', { exact: true })).toHaveValue('030 111');
  const history = page.getByRole('region', { name: 'History' });
  await expect(history).toContainText('She ordered rye bread');
  await expect(history).toContainText('Email: eva@new.example');
  // The document came along. The home page shows it before it ends.
  await expect(documents.getByRole('link', { name: 'Signed quote' })).toBeVisible();
  await open(ada, 'Home');
  const waiting = page.getByRole('region', { name: 'Needs your attention' });
  await expect(waiting).toContainText('Customer documents that end soon (1)');
  await waiting.getByRole('link', { name: 'Signed quote' }).click();
  await expect(page.getByRole('img', { name: 'Signed quote' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Eva Lang' }).click();
  await documents.getByRole('link', { name: 'Signed quote' }).click();
  await press(page, 'Delete');
  await press(page, 'Yes, delete it');
  await expect(page.getByRole('heading', { name: 'Eva Lang', level: 1 })).toBeVisible();
  await expect(documents).toContainText('None yet.');
  await page.getByRole('link', { name: 'Back to contacts' }).click();
  await expect(page.getByText('1 contact', { exact: true })).toBeVisible();
  await page.getByLabel('Archived only').check();
  await page.getByRole('link', { name: 'E. Lang' }).click();
  await expect(page.getByText('This contact was merged into Eva Lang.')).toBeVisible();
  await press(page, 'Restore');
  await expect(page.getByText('What was moved stays with Eva Lang.')).toBeVisible();
  await open(ada, 'Activity log');
  await expect(page.getByText('Ada Berg merged two contacts')).toBeVisible();
});
