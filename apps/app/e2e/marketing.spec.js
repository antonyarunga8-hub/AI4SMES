import { createBusiness, expect, linkFor, open, register, test } from './people.js';

const start = async (person) => { await register(person); await createBusiness(person, 'Berg Bakery', 'Germany', 'Euro (EUR)'); };
const fill = async (page, fields) => { for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value); };
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const picture = (page, info, name) => page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-${name}.png`, fullPage: true });
const tab = (page, name) => page.getByRole('navigation', { name: 'Marketing' }).getByRole('link', { name }).click();
const title = (page, name) => expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible();

test('a post is planned in a campaign, reviewed, and written down as posted', async ({ person }, info) => {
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
  await title(ben.page, 'Berg Bakery');

  const { page } = ben;
  await open(ben, 'Marketing');
  await expect(page.getByText('This app is not connected to any social network')).toBeVisible();
  await tab(page, 'Campaigns');
  await press(page, 'Add campaign');
  await fill(page, { Name: 'Winter bread', Objective: '20 orders for rye', 'First day': '2030-01-31', 'Last day': '2030-01-01' });
  await press(page, 'Save');
  await expect(page.getByRole('alert')).toContainText('cannot be before the first day');
  await fill(page, { 'First day': '2030-01-01', 'Last day': '2030-01-31' });
  await press(page, 'Save');
  await title(page, 'Winter bread');
  await page.getByRole('link', { name: 'Write a post' }).click();
  await fill(page, { 'What it is about': 'Rye is back', Time: '09:30' });
  await press(page, 'Save');
  await expect(page.getByRole('alert')).toContainText('Choose the day too');
  await fill(page, { 'Day to post it': '2030-01-08', Hashtags: '#rye' });
  await page.getByLabel('Channel').selectOption('Facebook');
  await press(page, 'Save');
  await title(page, 'Rye is back');
  await expect(page.getByText('There is no text or image yet, so it cannot be reviewed.')).toBeVisible();
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await fill(page, { 'Text of the post': 'Fresh rye bread.\nFrom Tuesday.', 'Call to action': 'Call us to order' });
  await press(page, 'Save');
  await press(page, 'Ask for a review');
  await expect(page.getByText('Waiting for review.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  const address = page.url();

  await ada.page.goto(address);
  await press(ada.page, 'Send back');
  await fill(ada.page, { 'What should change': 'Add the price' });
  await ada.page.getByRole('region', { name: 'Send back' }).getByRole('button', { name: 'Send back' }).click();
  await expect(ada.page.getByText('To change: Add the price (Ada Berg)')).toBeVisible();
  await press(ada.page, 'Approve');
  await expect(ada.page.getByText('Approved by Ada Berg. This app does not post it.')).toBeVisible();
  await picture(ada.page, info, 'post');

  await page.reload();
  await press(page, 'I posted it');
  await fill(page, { 'Link to it': 'https://example.com/post/1' });
  await press(page, 'Write it down');
  await expect(page.getByText('Ben Mori wrote down that this was posted on')).toBeVisible();
  await expect(page.getByRole('link', { name: 'See it there' })).toHaveAttribute('href', 'https://example.com/post/1');
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await expect(page.getByLabel('Text of the post')).toHaveCount(0);
  await page.goto(address);
  await press(page, 'It was not posted');
  await press(page, 'Yes, take it back');
  await expect(page.getByText('Approved by Ada Berg.')).toBeVisible();

  // The calendar shows it by month, week and day.
  await page.goto('/marketing?view=month&day=2030-01-15');
  for (const view of ['Month', 'Week', 'Day']) {
    await page.goto(`/marketing?view=${view.toLowerCase()}&day=2030-01-08`);
    await expect(page.getByRole('main').getByRole('link', { name: 'Rye is back' })).toBeVisible();
    await expect(page.getByText(/09:30 · Facebook · Approved/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Winter bread' })).toBeVisible();
    await picture(page, info, `calendar-${view.toLowerCase()}`);
  }
  await expect(page.getByRole('heading', { name: 'Tuesday 8 January 2030' }).or(page.getByRole('heading', { name: 'Tuesday, 8 January 2030' })).first()).toBeVisible();
  await page.getByRole('link', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Nothing is planned.')).toBeVisible();
  await page.getByRole('group', { name: 'View' }).getByRole('link', { name: 'Month' }).click();
  await page.getByRole('link', { name: 'Previous' }).click();
  await expect(page.getByRole('heading', { name: 'December 2029' })).toBeVisible();

  // A viewer reads, and that is all.
  await ada.page.goto('/members');
  await ada.page.getByLabel('Role of Ben Mori').selectOption('viewer');
  await press(ada.page, 'Save role');
  await expect(ada.page.getByRole('button', { name: 'Save role' })).toHaveCount(0);
  await page.goto(address);
  await title(page, 'Rye is back');
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['Copy text']);
  await page.goto('/posts');
  await expect(page.getByRole('link', { name: 'Rye is back' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Write a post|demo/ })).toHaveCount(0);
  await open(ada, 'Activity log');
  for (const line of ['Ben Mori wrote a new post', 'Ben Mori asked for a review of a post', 'Ada Berg made a post a draft again', 'Ada Berg approved a post', 'Ben Mori wrote down that a post went out', 'Ben Mori took back that a post went out']) await expect(ada.page.getByText(line).first()).toBeVisible();
});

test('a post shows images in an order, and keeps them once it went out', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada);
  const shot = await page.screenshot({ type: 'jpeg' });
  await page.goto('/edit-post');
  await fill(page, { 'What it is about': 'Our ovens' });
  const upload = async (name, description, mimeType = 'image/jpeg') => {
    await press(page, 'Add an image');
    await page.getByLabel('New image').setInputFiles({ name, mimeType, buffer: shot });
    await page.getByLabel('Description of the file').fill(description);
    await press(page, 'Add file');
  };
  await upload('prices.pdf', 'Prices', 'application/pdf');
  await expect(page.getByRole('alert')).toContainText('A post cannot show a PDF.');
  await press(page, 'Close');
  await upload('oven.jpg', 'The old oven');
  await upload('bread.jpg', 'Fresh bread');
  const items = page.getByRole('group', { name: 'Images' }).getByRole('listitem');
  await expect(items).toContainText(['oven.jpg', 'bread.jpg']);
  await press(page, 'Move up bread.jpg');
  await expect(items).toContainText(['bread.jpg', 'oven.jpg']);
  await expect(page.getByLabel('What it is about')).toHaveValue('Our ovens');
  await picture(page, info, 'edit-post-images');
  await press(page, 'Save');
  await title(page, 'Our ovens');
  const address = page.url();
  const shown = page.getByRole('region', { name: 'Images' }).getByRole('img');
  await expect(shown).toHaveCount(2);
  expect(await shown.evaluateAll((all) => all.map((one) => [one.alt, one.naturalWidth > 0]))).toEqual([['Fresh bread', true], ['The old oven', true]]);
  await picture(page, info, 'post-images');

  // An approval covers the images.
  await press(page, 'Approve');
  await expect(page.getByText('Copy the text, download the images, post it yourself')).toBeVisible();
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await press(page, 'Take out oven.jpg');
  await press(page, 'Save');
  await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download bread.jpg' }).click();
  expect((await download).suggestedFilename()).toBe('bread.jpg');
  await press(page, 'Approve');
  await press(page, 'I posted it');
  await press(page, 'Write it down');
  await expect(page.getByText('wrote down that this was posted')).toBeVisible();
  await page.goto('/files');
  await page.getByRole('link', { name: 'bread.jpg' }).click();
  await expect(page.getByRole('region', { name: 'Used in' })).toContainText('Our ovens · post');
  await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await page.goto('/files');
  await page.getByRole('link', { name: 'oven.jpg' }).click();
  await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible();
  await page.goto(address);
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Images' })).toHaveCount(0);
});

test('a 90-day plan suggests posts, and can be changed and removed', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada);
  await open(ada, 'Marketing');
  await tab(page, '90-day plan');
  await page.getByLabel('First day').fill('2031-01-06');
  await fill(page, { 'Theme 1, days 1 to 30': 'Meet the bakers' });
  await page.getByLabel('LinkedIn').check();
  await picture(page, info, 'new-plan');
  await press(page, 'Make the plan with 39 suggested posts');
  await expect(page.getByText('The plan is ready, with 39 suggested posts.')).toBeVisible();
  await expect(page.getByLabel('Theme 1', { exact: true })).toHaveValue('Meet the bakers');
  await fill(page, { 'Week 1': 'Show the ovens' });
  await press(page, 'Save plan');
  await expect(page.getByText('The plan is saved.')).toBeVisible();
  await expect(page.getByLabel('Week 1', { exact: true })).toHaveValue('Show the ovens');
  await picture(page, info, 'plan');

  await page.getByRole('link', { name: 'calendar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'January 2031' })).toBeVisible();
  await expect(page.getByText('Meet the bakers')).toBeVisible();
  await expect(page.getByText('Show the ovens')).toBeVisible();
  await expect(page.getByText(/· Draft/)).not.toHaveCount(0);
  await picture(page, info, 'calendar-plan');
  await page.getByRole('link', { name: 'Introduce the business' }).click();
  await expect(page.getByText('A photo of your place or team.')).toBeVisible();
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await fill(page, { 'Text of the post': 'We are Ada and Ben.' });
  await press(page, 'Save');
  await title(page, 'Introduce the business');

  // The same days cannot be planned twice.
  await page.goto('/marketing-plan');
  await press(page, 'Make another plan');
  await page.getByLabel('First day').fill('2031-02-01');
  await page.getByRole('button', { name: /^Make the plan with/ }).click();
  await expect(page.getByRole('alert')).toContainText('Another plan already covers');
  await press(page, 'Remove this plan');
  await press(page, 'Yes, remove it');
  await expect(page.getByText('The plan is removed, with 38 unchanged suggestions. 1 post you worked on stayed.')).toBeVisible();
  await page.goto('/posts');
  await expect(page.getByText('1 post', { exact: true })).toBeVisible();
});

test('results and spending are typed in, and compared for a campaign', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada);
  await page.goto('/campaigns');
  await press(page, 'Add campaign');
  await fill(page, { Name: 'Spring bread', Budget: '100' });
  await press(page, 'Save');
  await title(page, 'Spring bread');
  const campaign = page.url();
  await expect(page.getByRole('region', { name: 'Results' })).toContainText('EUR 100.00');
  await page.getByRole('link', { name: 'Write a post' }).click();
  await expect(page.getByText('Spring bread')).toBeVisible();
  await fill(page, { 'What it is about': 'Spring rolls', 'Text of the post': 'Fresh.' });
  await press(page, 'Save');
  await press(page, 'Approve');
  await press(page, 'I posted it');
  await press(page, 'Write it down');
  const post = page.url();
  await expect(page.getByText('No results entered yet.')).toBeVisible();
  await press(page, 'Enter results');
  await fill(page, { 'People reached': '1.200' });
  await press(page, 'Save results');
  await expect(page.getByRole('alert')).toContainText('Write a whole number');
  await fill(page, { 'People reached': '1200', Enquiries: '4' });
  await press(page, 'Save results');
  await expect(page.getByText('Entered by Ada Berg, from')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Results' })).toContainText('1,200');
  await expect(page.getByRole('button', { name: 'It was not posted' })).toHaveCount(0);
  await picture(page, info, 'post-results');

  // A deal and an expense name the campaign.
  const choose = async (label) => { await page.getByLabel(label, { exact: true }).fill('spring'); await page.getByRole('button', { name: 'Spring bread' }).click(); };
  await page.goto('/deals');
  await press(page, 'Add deal');
  await fill(page, { Name: 'Hotel Adler', Amount: '300' });
  await page.getByLabel('Stage').selectOption('Won');
  await choose('Campaign that brought it');
  await press(page, 'Save');
  await title(page, 'Hotel Adler');
  await page.goto('/expenses');
  await press(page, 'Add expense');
  await fill(page, { 'What for': 'Flyers', Amount: '120' });
  await page.getByLabel('Category').selectOption('Marketing');
  await choose('Campaign it was for');
  await press(page, 'Save');
  await page.getByRole('link', { name: 'Flyers' }).click();
  await expect(page.getByText('Spring bread')).toBeVisible();

  await page.goto(campaign);
  const results = page.getByRole('region', { name: 'Results' });
  for (const text of ['Over the budgetEUR 20.00', 'Spent for each dealEUR 120.00', 'Spent for each enquiryEUR 30.00', 'Won deals minus spendingEUR 180.00', '150% of what was spent']) await expect(results).toContainText(text);
  await expect(results.getByRole('link', { name: 'Hotel Adler' })).toBeVisible();
  await picture(page, info, 'campaign-results');
  await page.goto('/campaigns');
  await tab(page, 'Results');
  await expect(page.getByRole('row', { name: /Instagram/ })).toContainText('1,200');
  await expect(page.getByRole('row', { name: /Instagram/ })).toContainText('Not entered');
  await picture(page, info, 'results');

  await page.goto(post);
  await press(page, 'Remove results');
  await press(page, 'Yes, remove them');
  await expect(page.getByText('No results entered yet.')).toBeVisible();
  await page.goto('/marketing-results');
  await expect(page.getByRole('region', { name: 'Still without results' }).getByRole('link', { name: 'Spring rolls' })).toBeVisible();
});

test('campaigns from the demo come over as draft posts', async ({ person }, info) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await start(ada);
  await page.goto('/posts');
  await page.getByRole('link', { name: 'Bring campaigns over from the demo' }).click();
  const campaigns = [
    { id: 1790000000000, platform: 'LinkedIn Business', content: 'Berg Bakery is pleased to offer rye.\n\nContact us.', time: '2026-12-01', status: 'Saved' },
    { id: 1, platform: 'WhatsApp Status & Story', content: '🚀 Big News! Get 15% off all inventory items this Friday. Tap link to order via WhatsApp!', time: 'Friday 8:00 AM', status: 'Scheduled' }
  ];
  const file = { format: 'ai4smes-browser-export', version: 1, data: { ai4smes_campaigns: JSON.stringify(campaigns) } };
  const choose = () => page.getByLabel('Data file from the demo').setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await choose();
  await expect(page.getByRole('region', { name: 'Your campaigns' }).getByRole('checkbox', { checked: true })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Unchanged sample campaigns' }).getByRole('checkbox', { checked: false })).toHaveCount(1);
  await picture(page, info, 'import-campaigns');
  await press(page, 'Add 1 campaign to Berg Bakery');
  await expect(page.getByText('1 campaign was added.')).toBeVisible();
  await page.getByRole('link', { name: 'See your posts' }).click();
  await page.getByRole('link', { name: 'Berg Bakery is pleased to offer rye.' }).click();
  await expect(page.getByText('Draft. Added by Ada Berg')).toBeVisible();
  await expect(page.getByText('Channel as written there: LinkedIn Business')).toBeVisible();
  await page.goto('/import-campaigns');
  await choose();
  await press(page, 'Add 1 campaign to Berg Bakery');
  await expect(page.getByText('0 campaigns were added. 1 had been added before')).toBeVisible();
});
