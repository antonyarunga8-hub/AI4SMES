import { createBusiness, expect, linkFor, open, register, test } from './people.js';

const fill = async (page, fields) => { for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value); };
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const picture = (page, info, name) => page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-${name}.png`, fullPage: true });
const title = (page, name) => expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible();
const inDays = (page, n) => page.evaluate((days) => { const day = new Date(Date.now() + days * 86_400_000); return new Date(day - day.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }, n);

test('a rule adds tasks by itself, and the home page shows what waits', async ({ person }, info) => {
  const [ada, ben] = [await person('Ada Berg'), await person('Ben Mori')];
  const { page } = ada;
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible();
  await page.goto('/deals');
  await press(page, 'Add deal');
  await fill(page, { Name: 'Wedding cakes', 'Expected close': await inDays(page, -3) });
  await press(page, 'Save');
  await title(page, 'Wedding cakes');
  await open(ada, 'Home');
  const waiting = page.getByRole('region', { name: 'Needs your attention' });
  await expect(waiting).toContainText('Your deals past their expected close (1)');
  await waiting.getByRole('link', { name: 'Wedding cakes' }).click();
  await title(page, 'Wedding cakes');

  await open(ada, 'Tasks');
  await page.getByRole('link', { name: 'Automatic tasks' }).click();
  await expect(page.getByText('No rules yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Add a rule' }).click();
  await page.getByLabel('When', { exact: true }).selectOption('Every month');
  await fill(page, { 'Day of the month': '28' });
  await page.getByLabel('When', { exact: true }).selectOption('A deal is won');
  await fill(page, { 'Days after that': '0', 'Task to add': 'Say thank you', 'Days to do it': '0' });
  await page.getByLabel('Also add tasks for what is already so').check();
  await picture(page, info, 'edit-automation');
  await press(page, 'Save');
  await title(page, 'Say thank you');
  await expect(page.getByText('This rule is off. It would add no task at once.')).toBeVisible();

  // The preview says what would happen, before it happens.
  const rule = page.url();
  await page.goto('/deals');
  const saved = page.waitForResponse((answer) => answer.request().method() === 'PATCH');
  await page.getByLabel('Stage of Wedding cakes').selectOption('Won');
  expect((await saved).ok()).toBe(true);
  await page.goto(rule);
  await expect(page.getByText('This rule is off. It would add 1 task at once.')).toBeVisible();
  await press(page, 'Switch on');
  await expect(page.getByText('The rule is on. It added 1 task.')).toBeVisible();
  const added = page.getByRole('region', { name: 'Tasks it added' });
  await expect(added).toContainText('Say thank you');
  await expect(added.getByRole('link', { name: 'Wedding cakes' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change', exact: true })).toHaveCount(0);
  await picture(page, info, 'automation');
  await open(ada, 'Home');
  await expect(waiting).toContainText('Your tasks that are due or late (1)');
  await expect(waiting).not.toContainText('expected close');
  await picture(page, info, 'attention');
  await open(ada, 'Activity log');
  await expect(page.getByText('A rule that Ada Berg switched on added a task')).toBeVisible();
  await expect(page.getByText('Ada Berg switched on a rule for automatic tasks')).toBeVisible();

  // Someone else sees the rules, and cannot change them.
  await open(ada, 'Members');
  await page.getByLabel('Their email').fill(ben.email);
  await page.keyboard.press('Enter');
  const invitation = await linkFor(ben.email, 'Join');
  await register(ben);
  await expect(ben.page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();
  await ben.page.goto(invitation);
  await press(ben.page, 'Join');
  await title(ben.page, 'Berg Bakery');
  await ben.page.goto('/automations');
  await expect(ben.page.getByText('Owners and admins decide about these rules.')).toBeVisible();
  await expect(ben.page.getByRole('link', { name: 'Add a rule' })).toHaveCount(0);
  await ben.page.getByRole('link', { name: 'Say thank you' }).click();
  await expect(ben.page.getByRole('region', { name: 'What it does' })).toBeVisible();
  await expect(ben.page.getByRole('button', { name: /Switch|Remove/ })).toHaveCount(0);

  await page.goto(rule);
  await press(page, 'Switch off');
  await expect(page.getByText('This rule is off.')).toBeVisible();
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await page.getByLabel('When', { exact: true }).selectOption('Every week');
  await page.getByLabel('Weekday').selectOption('Friday');
  await press(page, 'Save');
  await expect(page.getByText('Every Friday. Off.')).toBeVisible();
  await press(page, 'Remove');
  await press(page, 'Yes, remove it');
  await expect(page.getByText('No rules yet.')).toBeVisible();
  await open(ada, 'Tasks');
  await expect(page.getByLabel('Say thank you')).toBeVisible();
});
