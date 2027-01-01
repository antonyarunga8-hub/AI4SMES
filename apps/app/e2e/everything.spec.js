import { createBusiness, expect, open, register, test } from './people.js';

test('an owner downloads everything, and the log says so', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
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
  const data = page.getByRole('region', { name: 'Your data' });
  const button = data.getByRole('button', { name: 'Download everything' });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(/^ai4smes-\d{4}-\d\d-\d\d\.zip$/);
  await download.saveAs(`node_modules/.e2e-pictures/${info.project.name}-everything.zip`);
  expect(await download.failure()).toBeNull();
  await expect(data).toContainText('It includes 1 file with');
  await expect(page.getByRole('heading', { name: 'Business settings' })).toBeVisible();
  await page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-everything.png`, fullPage: true });

  // A refusal is explained on the page, and nothing is downloaded.
  await page.route('**/everything', (route) => route.fulfill({ status: 409, json: { code: 'DOWNLOAD_RUNNING' } }));
  await button.click();
  await expect(data.getByRole('alert')).toContainText('Another download is still running');
  await open(ada, 'Activity log');
  await expect(page.getByText('Ada Berg downloaded everything the business has saved')).toBeVisible();
});
