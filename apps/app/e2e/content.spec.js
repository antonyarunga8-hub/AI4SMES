import { createBusiness, expect, linkFor, open, register, test } from './people.js';

const start = async (person) => { await register(person); await createBusiness(person, 'Berg Bakery', 'Germany', 'Euro (EUR)'); };
const fill = async (page, fields) => { for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value); };
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const picture = (page, info, name) => page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-${name}.png`, fullPage: true });
const preview = (page) => page.getByRole('region', { name: 'Preview' });

test('a page is written, sent back, changed and approved', async ({ person }, info) => {
  const [ada, ben] = [await person('Ada Berg'), await person('Ben Mori')];
  await start(ada);
  await open(ada, 'Members');
  await ada.page.getByLabel('Their email').fill(ben.email);
  await ada.page.keyboard.press('Enter');
  const invitation = await linkFor(ben.email, 'Join');
  await register(ben);
  await expect(ben.page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();
  await ben.page.goto(invitation);
  await press(ben.page, 'Join');
  await expect(ben.page.getByRole('heading', { name: 'Berg Bakery', level: 1 })).toBeVisible();

  // Ben, a member, writes.
  const { page } = ben;
  await open(ben, 'Content');
  await expect(page.getByText('No pages yet.')).toBeVisible();
  await expect(page.getByText('Nothing here is online yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Write a page' }).click();
  await fill(page, { Title: 'About us', Summary: 'Who bakes your bread', Text: 'We bake <b>every</b> day.\nSince 1990.\n\n## Our bread\n- Rye\n- Wheat\n\nSee [our prices](https://example.com/prices), not [this](javascript:alert(1)).', Tags: 'bread, team' });
  await expect(preview(page).getByRole('heading', { name: 'Our bread' })).toBeVisible();
  await expect(preview(page).getByRole('listitem')).toHaveText(['Rye', 'Wheat']);
  await expect(preview(page).getByRole('link')).toHaveText(['our prices']);
  await expect(preview(page)).toContainText('<b>every</b>');
  await picture(page, info, 'edit-content');
  await press(page, 'Save draft');
  await expect(page.getByRole('heading', { name: 'About us', level: 1 })).toBeVisible();
  await expect(page.getByText('about-us', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await press(page, 'Ask for a review');
  await expect(page.getByText('Waiting for review.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take back' })).toBeVisible();
  const address = page.url();

  // Ada, the owner, sends it back.
  await open(ada, 'Content');
  await ada.page.getByLabel('Status').selectOption('Waiting for review');
  await ada.page.getByRole('link', { name: 'About us' }).click();
  await press(ada.page, 'Send back');
  await fill(ada.page, { 'What should change': 'Name the baker.' });
  await ada.page.getByRole('region', { name: 'Send back' }).getByRole('button', { name: 'Send back' }).click();
  await expect(ada.page.getByText('To change: Name the baker. (Ada Berg)')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Name the baker.')).toBeVisible();
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await fill(page, { Text: 'Ada bakes every day.' });
  await press(page, 'Save draft');
  await press(page, 'Ask for a review');
  await expect(page.getByText('Waiting for review.')).toBeVisible();
  await ada.page.goto(address);
  await press(ada.page, 'Approve');
  await expect(ada.page.getByText('Approved by Ada Berg.')).toBeVisible();
  await picture(ada.page, info, 'content-item');

  // The first text can be read and put back. Then it needs a new approval.
  await press(ada.page, 'Read version 1');
  await expect(ada.page.getByRole('region', { name: 'Versions' })).toContainText('Since 1990.');
  await press(ada.page, 'Put this text back');
  await press(ada.page, 'Yes, put it back');
  await expect(ada.page.getByText('Version 3 (current)')).toBeVisible();
  await expect(ada.page.getByText('Draft. Added by Ben Mori')).toBeVisible();
  await expect(preview(ada.page).first()).toContainText('Since 1990.');
  await open(ada, 'Activity log');
  for (const line of ['Ben Mori wrote a new text', 'Ben Mori asked for a review of a text', 'Ada Berg made a text a draft again', 'Ada Berg approved a text']) await expect(ada.page.getByText(line).first()).toBeVisible();

  // A viewer reads, and that is all.
  await open(ada, 'Members');
  await ada.page.getByLabel('Role of Ben Mori').selectOption({ label: 'Viewer' });
  await press(ada.page, 'Save role');
  await expect(ada.page.getByRole('button', { name: 'Save role' })).toHaveCount(0);
  await page.goto(address);
  await expect(preview(page).first()).toContainText('Since 1990.');
  for (const name of ['Archive', 'Ask for a review']) await expect(page.getByRole('button', { name })).toHaveCount(0);
  await page.goto(address.replace('content-item', 'edit-content'));
  await expect(page.getByText('Your role lets you read content, not change it.')).toBeVisible();
});

test('mistakes are explained, and a text can be archived', async ({ person }) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada);
  await page.goto('/edit-content?kind=article');
  await fill(page, { Title: 'Rye', 'Web address': 'Not An Address' });
  await press(page, 'Save draft');
  await expect(page.getByRole('alert')).toContainText('small letters, numbers and single hyphens');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Rye');
  await fill(page, { 'Web address': 'rye' });
  await press(page, 'Save draft');
  await expect(page.getByText('There is no text yet, so it cannot be reviewed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await page.goto('/edit-content?kind=article');
  await fill(page, { Title: 'Rye again', 'Web address': 'rye' });
  await press(page, 'Save draft');
  await expect(page.getByRole('alert')).toContainText('already has this web address');

  await page.goto('/content?show=article');
  await page.getByRole('link', { name: 'Rye' }).click();
  await press(page, 'Archive');
  await press(page, 'Yes, archive');
  await expect(page.getByText('This article is archived.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change', exact: true })).toHaveCount(0);
  await press(page, 'Restore');
  await press(page, 'Yes, restore');
  await expect(page.getByRole('link', { name: 'Change', exact: true })).toBeVisible();
});

test('questions from the demo come over as drafts', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada);
  await page.goto('/content?show=question');
  await page.getByRole('link', { name: 'Bring questions and answers over from the demo' }).click();
  const sample = { id: 3, question: 'Do you deliver across East Africa?', answer: 'Yes! We ship across Kenya, Uganda, Tanzania, and Rwanda within 24-48 hours.', category: 'Shipping' };
  const faqs = [sample, { ...sample, id: 1, answer: 'Only to Bremen.' }, { id: 1790000000000, question: 'Do you bake cakes?', answer: 'Yes, on order.', category: 'Custom FAQ' }];
  const file = { format: 'ai4smes-browser-export', version: 1, data: { ai4smes_faqs: JSON.stringify(faqs), ai4smes_leads: JSON.stringify([{ id: 1790000000001, name: 'Lagos Prints', val: 0 }]) } };
  const choose = () => page.getByLabel('Data file from the demo').setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await choose();
  await expect(page.getByRole('region', { name: 'Your questions' }).getByRole('checkbox', { checked: true })).toHaveCount(1);
  await expect(page.getByRole('checkbox', { checked: false })).toHaveCount(2);
  await expect(page.getByLabel('Currency of the amounts')).toHaveCount(0);
  await expect(page.getByText('The file also has 1 lead of yours.')).toBeVisible();
  await picture(page, info, 'import-questions');
  await press(page, 'Add 1 question to Berg Bakery');
  await expect(page.getByText('1 question was added.')).toBeVisible();
  await page.getByRole('link', { name: 'See your questions' }).click();
  await page.getByRole('link', { name: 'Do you bake cakes?' }).click();
  await expect(page.getByText('Draft. Added by Ada Berg')).toBeVisible();
  await expect(preview(page)).toContainText('Yes, on order.');

  await page.goto('/import-questions');
  await choose();
  await press(page, 'Add 1 question to Berg Bakery');
  await expect(page.getByText('0 questions were added. 1 had been added before')).toBeVisible();
});
