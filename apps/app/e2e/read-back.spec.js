import { createBusiness, expect, open, register, test } from './people.js';

test('an owner reads a download back into a new business', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  const picture = (name) => page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-read-back-${name}.png`, fullPage: true });
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Kenya', 'Kenyan Shilling (KES)');
  await page.goto('/customers?show=companies');
  await page.getByRole('button', { name: 'Add company' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Müller & Söhne');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const documents = page.getByRole('region', { name: 'Documents' });
  await documents.getByRole('button', { name: 'Add a document' }).click();
  await documents.getByLabel('Image or PDF').setInputFiles({ name: 'Größe.png', mimeType: 'image/png', buffer: await page.screenshot() });
  await documents.getByLabel('Type', { exact: true }).selectOption('Contract');
  await documents.getByRole('button', { name: 'Save document' }).click();
  await expect(documents.getByRole('link', { name: 'Größe.png' })).toBeVisible();

  await open(ada, 'Settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download everything' }).click()]);
  const zip = info.outputPath('download.zip');
  await download.saveAs(zip);
  const section = page.getByRole('region', { name: 'Read a download back in' });
  // Not into a business that has records.
  await section.getByLabel('Zip file').setInputFiles(zip);
  await expect(section.getByRole('alert')).toContainText('This business already has records');

  await page.goto('/new-business');
  await createBusiness(ada, 'Berg Bakery again', 'Germany', 'Euro (EUR)');
  await open(ada, 'Settings');
  await section.getByLabel('Zip file').setInputFiles({ name: 'other.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip') });
  await expect(section.getByRole('alert')).toContainText('not a complete download');
  await section.getByLabel('Zip file').setInputFiles(zip);
  await expect(section).toContainText('This is a download of Berg Bakery.');
  await expect(section).toContainText('Kenya, KES');
  await expect(section.getByRole('term').filter({ hasText: 'Companies' })).toBeVisible();
  await expect(section.getByRole('alert')).toHaveCount(0);
  await section.getByRole('button', { name: 'Read it in' }).click();
  await picture('found');
  // The first look saved nothing.
  await expect(page.getByLabel('Currency')).toHaveValue('EUR');
  await section.getByRole('button', { name: 'Yes, read it in' }).click();
  await expect(section).toContainText('Everything from the file is here now.');
  await expect(page.getByLabel('Currency')).toHaveValue('KES');
  await picture('done');

  await page.goto('/customers?show=companies');
  await page.getByRole('link', { name: 'Müller & Söhne' }).click();
  const paper = documents.getByRole('link', { name: 'Größe.png' });
  await expect(paper).toBeVisible();
  await paper.click();
  await expect.poll(() => page.locator('main img').evaluateAll((all) => all.some((one) => one.naturalWidth > 100))).toBe(true);
  await open(ada, 'Activity log');
  await expect(page.getByText('Ada Berg filled this business from a download')).toBeVisible();
});
