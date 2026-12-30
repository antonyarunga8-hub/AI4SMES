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
  await expect(page.getByText('Your website is not set up yet, so nothing is online.')).toBeVisible();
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

test('an approved text is published, read by a visitor and taken offline', async ({ person }, info) => {
  const [ada, visitor] = [await person('Ada Berg'), await person('Visitor')];
  const { page } = ada;
  await start(ada);
  await page.goto('/edit-content?kind=page');
  await fill(page, { Title: 'About us', Text: 'Ada bakes.\nEvery day.\n\n## Bread\n- Rye\n- [Wheat](https://example.com/wheat)' });
  await press(page, 'Save draft');
  await press(page, 'Approve');
  await expect(page.getByText('It is not online.')).toBeVisible();
  const text = page.url();
  await page.getByRole('link', { name: 'Set up the website to publish' }).click();
  const address = `bakery-${Date.now()}`;
  await expect(page.getByLabel('Address')).toHaveValue('berg-bakery');
  await fill(page, { Address: address, Description: 'Bread since 1990' });
  await page.getByLabel('Language').selectOption('German');
  await press(page, 'Set up the website');
  await expect(page.getByText('Your website is closed.')).toBeVisible();
  await visitor.page.goto(`/site/${address}`);
  await expect(visitor.page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await press(page, 'Open the website');
  await press(page, 'Yes, open it');
  await expect(page.getByText('Your website is open:')).toBeVisible();
  await picture(page, info, 'website-settings');

  await page.goto(text);
  await expect(preview(page).getByRole('listitem')).toHaveCount(2);
  const shown = await preview(page).getByRole('listitem').allTextContents();
  await press(page, 'Publish');
  await press(page, 'Yes, publish');
  await expect(page.getByText('On the website, since')).toBeVisible();
  await expect(page.getByRole('link', { name: 'See it there' })).toHaveAttribute('href', `/site/${address}/about-us`);

  // The visitor has no account, and sees what the preview showed.
  await visitor.page.goto(`/site/${address}`);
  await expect(visitor.page.getByText('Bread since 1990')).toBeVisible();
  await visitor.page.getByRole('link', { name: 'About us' }).click();
  await expect(visitor.page.getByRole('heading', { name: 'Bread' })).toBeVisible();
  await expect(visitor.page.getByRole('main').getByRole('listitem')).toHaveText(shown);
  expect(await visitor.page.evaluate(() => getComputedStyle(document.querySelector('.test')).textAlign), 'the style is used').toBe('center');
  expect(await visitor.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'too wide').toBeLessThanOrEqual(0);
  await picture(visitor.page, info, 'public-page');

  // A new draft is not online.
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await fill(page, { Text: 'Something new.' });
  await press(page, 'Save draft');
  await expect(page.getByText('An older version is on the website')).toBeVisible();
  await visitor.page.reload();
  await expect(visitor.page.getByRole('main')).toContainText('Ada bakes.');
  await press(page, 'Take offline');
  await press(page, 'Yes, take it offline');
  await expect(page.getByText('An older version is on the website')).toHaveCount(0);
  await visitor.page.reload();
  await expect(visitor.page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await open(ada, 'Activity log');
  for (const line of ['set up the website', 'opened the website', 'published a text on the website', 'took a text off the website']) await expect(page.getByText(`Ada Berg ${line}`)).toBeVisible();
});

test('an approved text goes online by itself at the planned time', async ({ person }, info) => {
  test.slow();
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada);
  await page.goto('/website');
  const address = `plan-${Date.now()}`;
  await fill(page, { Address: address });
  await page.getByLabel('Language').selectOption('English');
  await press(page, 'Set up the website');
  await press(page, 'Open the website');
  await press(page, 'Yes, open it');
  await expect(page.getByText('Your website is open:')).toBeVisible();
  await page.goto('/edit-content?kind=article');
  await fill(page, { Title: 'Summer sale', Text: 'It starts now.' });
  await press(page, 'Save draft');
  await press(page, 'Approve');
  const plan = async (minutes) => {
    // The field wants the time of the device, in full minutes.
    const value = await page.evaluate((more) => { const d = new Date(Date.now() + more * 60000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }, minutes);
    await page.getByLabel('Date and time').fill(value);
    await press(page, 'Save the time');
  };
  await press(page, 'Publish later');
  await plan(60 * 24);
  await expect(page.getByText('Planned to go online on')).toBeVisible();
  await picture(page, info, 'content-planned');
  await press(page, 'Cancel the plan');
  await expect(page.getByText('It is not online.')).toBeVisible();
  await press(page, 'Publish later');
  await plan(2);
  await expect(page.getByText('Planned to go online on')).toBeVisible();
  await page.goto(`/site/${address}/summer-sale`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText('It starts now.')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 170000, intervals: [5000] });
  await page.goto('/');
  await open(ada, 'Activity log');
  for (const line of ['planned when a text goes online', 'cancelled a planned time for a text', 'published a text on the website']) await expect(page.getByText(`Ada Berg ${line}`).first()).toBeVisible();
});

test('an image and a PDF are added, shown to visitors and deleted', async ({ person }, info) => {
  const [ada, visitor] = [await person('Ada Berg'), await person('Visitor')];
  const { page } = ada;
  await start(ada);
  await page.goto('/website');
  const address = `files-${Date.now()}`;
  await fill(page, { Address: address });
  await page.getByLabel('Language').selectOption('English');
  await press(page, 'Set up the website');
  await press(page, 'Open the website');
  await press(page, 'Yes, open it');
  await expect(page.getByText('Your website is open:')).toBeVisible();

  // A real photo that says where it was taken, and that has to be turned.
  const shot = await page.screenshot({ type: 'jpeg' });
  const turned = Buffer.from('4d4d002a00000008000101120003000000010006000000000000', 'hex');
  const hidden = Buffer.concat([Buffer.from('Exif\0\0'), turned, Buffer.from('GPS-53.07-8.80')]);
  const photo = Buffer.concat([shot.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, hidden.length + 2]), hidden, shot.subarray(2)]);
  await page.goto('/edit-content?kind=page');
  await fill(page, { Title: 'Our bakery', Text: 'First line.\n\nLast line.' });
  await page.getByLabel('Text', { exact: true }).evaluate((field) => { field.focus(); field.setSelectionRange(11, 11); });
  await press(page, 'Add an image or PDF');
  const picker = page.getByRole('group', { name: 'Images and files' });
  await picker.getByLabel('Search files').press('Enter');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Our bakery');
  const choose = (name, mimeType, buffer) => page.getByLabel('New image or PDF').setInputFiles({ name, mimeType, buffer });
  await choose('notes.txt', 'text/plain', Buffer.from('hello'));
  await press(page, 'Add file');
  await expect(picker.getByRole('alert')).toContainText('This file cannot be used.');
  await choose('shop.jpg', 'image/jpeg', photo);
  await page.getByLabel('Description of the file').fill('The [new] shop');
  await press(page, 'Add file');
  await expect(picker).toHaveCount(0);
  await expect(page.getByLabel('Text', { exact: true })).toHaveValue(/^First line\.\n\n!\[The new shop\]\([0-9a-f-]{36}\)\n\nLast line\.$/);
  const image = preview(page).getByRole('img', { name: 'The new shop' });
  const width = (img) => img.evaluate((element) => element.decode().then(() => [element.naturalWidth, element.naturalHeight]));
  const [w, h] = await width(image);
  expect(Math.max(w, h)).toBeLessThanOrEqual(1600);
  expect(h / w, 'it was turned').toBeCloseTo(await page.evaluate(() => window.innerWidth / window.innerHeight), 1);

  await press(page, 'Add an image or PDF');
  await choose('prices.pdf', 'application/pdf', Buffer.from('%PDF-1.7\n1 0 obj\nendobj\n%%EOF\n'));
  await page.getByLabel('Description of the file').fill('Our prices');
  // What is written while a file is on its way stays.
  await page.route('**/files?*name=*', async (route) => { await fill(page, { Summary: 'Written meanwhile' }); await route.continue(); });
  await press(page, 'Add file');
  await expect(preview(page).getByRole('link', { name: 'Our prices' })).toBeVisible();
  await expect(page.getByLabel('Summary')).toHaveValue('Written meanwhile');
  await press(page, 'Add an image or PDF');
  await expect(picker.getByRole('listitem')).toHaveCount(2);
  await picture(page, info, 'file-picker');
  await press(page, 'Close');
  await press(page, 'Save draft');
  await press(page, 'Approve');
  await press(page, 'Publish');
  await press(page, 'Yes, publish');
  await expect(page.getByText('On the website, since')).toBeVisible();

  await visitor.page.goto(`/site/${address}/our-bakery`);
  const seen = visitor.page.getByRole('img', { name: 'The new shop' });
  expect(await width(seen)).toEqual([w, h]);
  const received = await (await visitor.page.request.get(await seen.getAttribute('src'))).body();
  expect(received.includes('GPS-53') || received.includes('Exif')).toBe(false);
  expect(await visitor.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'too wide').toBeLessThanOrEqual(0);
  await picture(visitor.page, info, 'public-image');
  const download = visitor.page.waitForEvent('download');
  await visitor.page.getByRole('link', { name: 'Our prices' }).click();
  expect((await download).suggestedFilename()).toBe('prices.pdf');

  // A file in use stays. Once no text shows it, it can go.
  const text = page.url();
  await page.goto('/files');
  await page.getByRole('link', { name: 'shop.jpg' }).click();
  await expect(page.getByRole('region', { name: 'Used in' }).getByRole('link', { name: 'Our bakery' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await page.goto(text);
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await fill(page, { Text: 'Without a photo.' });
  await press(page, 'Save draft');
  await press(page, 'Take offline');
  await press(page, 'Yes, take it offline');
  await expect.poll(async () => (await visitor.page.request.get(`/site/${address}/our-bakery`)).status()).toBe(404);
  await page.goto('/files');
  await page.getByRole('link', { name: 'shop.jpg' }).click();
  await press(page, 'Delete');
  await press(page, 'Yes, delete it');
  await expect(page.getByRole('heading', { name: 'Images and files', level: 1 })).toBeVisible();
  await expect(page.getByText('1 file.')).toBeVisible();
  await open(ada, 'Activity log');
  for (const line of ['added an image or file', 'deleted an image or file']) await expect(page.getByText(`Ada Berg ${line}`).first()).toBeVisible();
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
