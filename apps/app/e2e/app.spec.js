import { createBusiness, expect, fillRegistration, linkFor, logIn, open, password, register, test } from './people.js';

test('two people, two businesses and an invitation', async ({ person }) => {
  const ada = await person('Ada Berg');
  const ben = await person('Ben Mori');
  const { page } = ada;

  // Ada registers. Nothing is chosen for her.
  await register(ada);
  await expect(page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();
  await expect(page.getByLabel('Country')).toHaveValue('');
  await expect(page.getByLabel('Currency')).toHaveValue('');
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await expect(page.getByRole('main')).toContainText('Germany');
  await expect(page.getByRole('main')).toContainText('EUR');
  await expect(page.getByRole('main')).toContainText('Owner');

  // She invites Ben, who has no account yet. He registers and comes back to the invitation.
  await open(ada, 'Members');
  await page.getByLabel('Their email').fill(ben.email);
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${ben.email}`)).toBeVisible();
  await ben.page.goto(await linkFor(ben.email, 'Join'));
  await expect(ben.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await ben.page.getByRole('link', { name: 'Create an account' }).click();
  await fillRegistration(ben);
  await ben.page.goto(await linkFor(ben.email, 'Confirm'));
  await logIn(ben);
  await expect(ben.page.getByRole('heading', { name: 'Join Berg Bakery' })).toBeVisible();
  await expect(ben.page.getByRole('main')).toContainText('as member');
  await ben.page.getByRole('button', { name: 'Join' }).click();
  await expect(ben.page.getByRole('heading', { name: 'Berg Bakery', level: 1 })).toBeVisible();

  // A member sees no settings, log or invitations, also not by address.
  const menu = ben.page.getByRole('navigation').getByRole('link');
  await expect(menu).toHaveText(['Home', 'Customers', 'Deals', 'Tasks', 'Quotes', 'Purchasing', 'Content', 'Marketing', 'Members']);
  await ben.page.goto('/activity');
  await expect(ben.page).toHaveURL('/');
  await open(ben, 'Members');
  await expect(ben.page.getByRole('heading', { name: 'Invite someone' })).toHaveCount(0);
  await expect(ben.page.getByLabel('Role of Ada Berg')).toHaveCount(0);

  // Ben has his own business too, and switches between them.
  await ben.page.getByLabel('Business').selectOption('new');
  await createBusiness(ben, 'Mori Studio', 'Japan', 'Japanese Yen (JPY)');
  await expect(ben.page.getByRole('main')).toContainText('JPY');
  await ben.page.getByLabel('Business').selectOption({ label: 'Berg Bakery' });
  await expect(ben.page.getByRole('heading', { name: 'Berg Bakery', level: 1 })).toBeVisible();
  await expect(ben.page.getByRole('main')).toContainText('EUR');
  await expect(ben.page.getByRole('main')).not.toContainText('JPY');

  // Ada makes Ben an admin. He can rename the business, but not change its country or currency.
  await page.reload();
  await page.getByLabel('Role of Ben Mori').selectOption('admin');
  await page.getByRole('button', { name: 'Save role' }).click();
  await expect(page.getByRole('button', { name: 'Save role' })).toHaveCount(0);
  await ben.page.reload();
  await expect(menu).toHaveText(['Home', 'Customers', 'Deals', 'Tasks', 'Quotes', 'Invoices', 'Expenses', 'Purchasing', 'Content', 'Marketing', 'Members', 'Activity log', 'Settings']);
  await open(ben, 'Settings');
  await expect(ben.page.getByLabel('Country')).toHaveCount(0);
  await ben.page.getByLabel('Business name').fill('Berg & Co');
  await ben.page.getByRole('button', { name: 'Save' }).click();
  await expect(ben.page.getByText('Saved.')).toBeVisible();
  await open(ben, 'Members');
  await expect(ben.page.getByLabel('Role of Ada Berg')).toHaveCount(0);
  await expect(ben.page.getByLabel('Role', { exact: true }).getByRole('option')).toHaveText(['Admin', 'Sales manager', 'Finance manager', 'Marketing manager', 'Purchasing manager', 'Member', 'Viewer']);

  // Ada corrects the currency, and the log says who did what.
  await page.reload();
  await open(ada, 'Settings');
  await page.getByLabel('Currency').selectOption({ label: 'Swiss Franc (CHF)' });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await open(ada, 'Activity log');
  await expect(page.getByRole('main').getByRole('listitem').locator('span')).toHaveText([
    'Ada Berg changed the currency of the business', 'Ben Mori changed the name of the business', 'Ada Berg changed the role of Ben Mori',
    /^Ben Mori /, /^Ben Mori /, 'Ada Berg invited someone', /^Ada Berg /, /^Ada Berg /
  ]);

  // The only owner cannot give up the role or leave. Removing Ben ends his access to this business only.
  await open(ada, 'Members');
  await page.getByLabel('Role of Ada Berg').selectOption('member');
  await page.getByRole('button', { name: 'Save role' }).click();
  await expect(page.getByRole('alert')).toContainText('needs at least one owner');
  await page.reload();
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'Yes, leave' }).click();
  await expect(page.getByRole('alert')).toContainText('needs at least one owner');
  await page.getByRole('button', { name: 'Remove Ben Mori' }).click();
  await page.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(page.getByText(ben.email)).toHaveCount(0);
  await ben.page.reload();
  await expect(ben.page.getByLabel('Role of Ben Mori')).toBeVisible();
  await expect(ben.page.getByLabel('Business').getByRole('option')).toHaveText(['Mori Studio', 'Create another business…']);
  await expect(ben.page.locator('body')).not.toContainText('Berg');
});

test('invitations: declined, cancelled, and opened by someone else', async ({ person }) => {
  const ada = await person('Ada Berg');
  const cleo = await person('Cleo Diaz');
  const stranger = `x-${cleo.email}`;
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await register(cleo);
  await expect(cleo.page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();

  const invite = async (email) => {
    await ada.page.getByLabel('Their email').fill(email);
    await ada.page.getByRole('button', { name: 'Send invitation' }).click();
    await expect(ada.page.getByText(`Invitation sent to ${email}`)).toBeVisible();
  };
  await open(ada, 'Members');
  await invite(stranger);
  await cleo.page.goto(await linkFor(stranger, 'Join'));
  await expect(cleo.page.getByRole('alert')).toContainText('This invitation cannot be used');
  await expect(cleo.page.locator('body')).not.toContainText('Berg');

  await invite(cleo.email);
  await cleo.page.goto(await linkFor(cleo.email, 'Join'));
  await cleo.page.getByRole('button', { name: 'Decline' }).click();
  await expect(cleo.page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();

  await ada.page.reload();
  await expect(ada.page.getByRole('button', { name: `Cancel the invitation for ${cleo.email}` })).toHaveCount(0);
  await invite(cleo.email);
  await ada.page.getByRole('button', { name: `Cancel the invitation for ${cleo.email}` }).click();
  await ada.page.getByRole('button', { name: 'Yes, cancel it' }).click();
  // The question stays until the server has cancelled the invitation.
  await expect(ada.page.getByRole('group')).toHaveCount(0);
  await expect(ada.page.getByRole('button', { name: `Cancel the invitation for ${cleo.email}` })).toHaveCount(0);
  await cleo.page.goto(await linkFor(cleo.email, 'Join', 2));
  await expect(cleo.page.getByRole('alert')).toContainText('This invitation cannot be used');
});

test('logging in: unconfirmed email, wrong password, forgotten password, log out', async ({ person }) => {
  const dan = await person('Dan Osei');
  const { page } = dan;
  await page.goto('/register');
  await fillRegistration(dan);

  await page.goto('/login');
  await logIn(dan);
  await expect(page.getByRole('alert')).toContainText('Confirm your email first');
  await page.getByRole('button', { name: 'Send the email again' }).click();
  await expect(page.getByText('We sent it again.')).toBeVisible();
  await page.goto(await linkFor(dan.email, 'Confirm', 2));
  await expect(page.getByText('Your email is confirmed')).toBeVisible();
  await logIn(dan, 'not the password');
  await expect(page.getByRole('alert')).toContainText('The email or password is not correct.');
  await logIn(dan);
  await createBusiness(dan, 'Osei Repairs', 'Ghana', 'Ghanaian Cedi (GHS)');

  // The forgotten password, on another device.
  const other = { ...await person('Dan Osei'), email: dan.email };
  await other.page.goto('/login');
  await other.page.getByRole('link', { name: 'Forgot your password?' }).click();
  await other.page.getByLabel('Email').fill(dan.email);
  await other.page.getByRole('button', { name: 'Send a link' }).click();
  await expect(other.page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  const link = await linkFor(dan.email, 'password');
  await other.page.goto(link);
  await expect(other.page).toHaveURL('/reset'); // the one-time code is gone from the address
  await other.page.getByLabel('New password').fill(`${password} new`);
  await other.page.getByRole('button', { name: 'Save password' }).click();
  await expect(other.page.getByText('Your new password is saved')).toBeVisible();
  await logIn(other, `${password} new`);
  await expect(other.page.getByRole('heading', { name: 'Osei Repairs', level: 1 })).toBeVisible();

  // The first device is logged out, and the link works only once.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await page.goto(link);
  await expect(page.getByText('This link has expired or was already used.')).toBeVisible();

  await other.page.getByRole('button', { name: 'Log out' }).click();
  await expect(other.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await other.page.goto('/members');
  await expect(other.page).toHaveURL('/login');
});

test('someone who is not on the test list is told so', async ({ person }) => {
  const { page, name, email } = await person('Stranger Danger');
  await page.goto('/register');
  await expect(page.getByText('Enter invented data only')).toBeVisible();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toContainText('This is a closed test');
});

test('a lost connection loses nothing that was typed', async ({ person }) => {
  const eva = await person('Eva Lind');
  await register(eva);
  const { page, context } = eva;
  await page.getByLabel('Business name').fill('Lind Shop');
  await page.getByLabel('Country').selectOption({ label: 'Sweden' });
  await page.getByLabel('Currency').selectOption({ label: 'Swedish Krona (SEK)' });
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Create business' }).click();
  await expect(page.getByRole('alert')).toContainText('The server cannot be reached');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Create business' }).click();
  await expect(page.getByRole('heading', { name: 'Lind Shop', level: 1 })).toBeVisible();
});

test('every screen fits, can be used with a keyboard and has names for its controls', async ({ person }, info) => {
  const zoe = await person('Zoe-Alexandra Featherstonehaugh-Papadopoulos');
  const { page } = zoe;
  const check = async (name, { plain = false } = {}) => {
    // The public website is loaded page by page, so the browser itself announces each one.
    if (!plain) await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${name} is too wide`).toBeLessThanOrEqual(0);
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter((c) => !c.labels.length && !c.getAttribute('aria-label')).length
      + [...document.querySelectorAll('button, a')].filter((c) => !c.textContent.trim()).length);
    expect(unnamed, `${name} has controls without a name`).toBe(0);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-${colorScheme}-${name}.png`, fullPage: true, animations: 'disabled' });
    }
    await page.emulateMedia({ colorScheme: 'light' });
  };
  for (const name of ['login', 'register', 'forgot', 'reset']) { await page.goto(`/${name}`); await check(name); }
  await register(zoe);
  await expect(page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();
  await check('first-business');
  await createBusiness(zoe, 'The Extraordinarily Long-Named International Trading Company', 'United Kingdom', 'British Pound (GBP)');
  await check('home');
  const long = 'Rechtsschutzversicherungsgesellschaften-International-Trading-and-Logistics';
  await page.goto('/customers?show=companies');
  await page.getByRole('button', { name: 'Add company' }).click();
  await page.getByLabel('Name', { exact: true }).fill(long);
  await page.getByRole('heading', { level: 1 }).focus();
  await check('add-company');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: long })).toBeVisible();
  await page.getByLabel('New task').fill(`Call ${long}`);
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByLabel(`Call ${long}`)).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('company');
  await page.goto('/deals');
  await page.getByRole('button', { name: 'Add deal' }).click();
  await page.getByLabel('Name', { exact: true }).fill(`${long} 2027`);
  await page.getByLabel('Amount').fill('999999999999.99');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: `${long} 2027` })).toBeVisible();
  await check('deal');
  for (const name of ['deals', 'tasks', 'customers', 'import']) {
    await page.goto(`/${name}`);
    if (name === 'deals' || name === 'tasks') await expect(page.getByRole('main')).toContainText(long);
    await check(name);
  }
  await page.goto('/edit-automation');
  await page.getByLabel('When', { exact: true }).selectOption('Every month');
  for (const [label, value] of Object.entries({ 'Day of the month': '28', 'Task to add': long })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('heading', { level: 1 }).focus();
  await check('edit-automation');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: long, level: 1 })).toBeVisible();
  await check('automation');
  await page.goto('/automations');
  await expect(page.getByRole('main')).toContainText(long);
  await check('automations');
  await page.goto('/edit-invoice');
  for (const [label, value] of Object.entries({ 'Name on the invoice': long, 'Their address': long, Due: '2099-01-31', 'Description 1': long, 'Price 1': '999999999999.99', 'Tax % 1': '9.975' })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('heading', { level: 1 }).focus();
  await check('edit-invoice');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('main')).toContainText('GBP 1,099,749,999,999.99');
  await page.getByRole('button', { name: 'Issue' }).click();
  await page.getByRole('button', { name: 'Yes, issue it' }).click();
  await expect(page.getByRole('heading', { name: 'Invoice INV-0001' })).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('invoice');
  await page.getByRole('button', { name: 'Write a credit note' }).click();
  await page.getByLabel('Reason').fill(long);
  await page.getByLabel('What to credit').selectOption('Some of it');
  await page.getByRole('heading', { level: 1 }).focus();
  await check('write-credit-note');
  await page.getByLabel('What to credit').selectOption('The whole invoice');
  await page.getByRole('button', { name: 'Write the credit note' }).click();
  await page.getByRole('link', { name: 'CN-0001' }).click();
  await expect(page.getByRole('heading', { name: 'Credit note CN-0001', level: 1 })).toBeVisible();
  await check('credit-note');
  await page.goto('/edit-recurring-invoice');
  for (const [label, value] of Object.entries({ 'Name on the invoice': long, 'Days to pay': '365', 'Description 1': long, 'Price 1': '999999999999.99', 'Tax % 1': '9.975' })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('heading', { level: 1 }).focus();
  await check('edit-recurring-invoice');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Switch on' }).click();
  await expect(page.getByText('It wrote 1 draft.')).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('recurring-invoice');
  await page.goto('/recurring-invoices');
  await expect(page.getByRole('main')).toContainText(long);
  await check('recurring-invoices');
  await page.goto('/edit-quote');
  for (const [label, value] of Object.entries({ 'Name on the quote': long, 'Valid until': '2099-01-31', 'Description 1': long, 'Price 1': '999999999999.99', 'Tax % 1': '9.975' })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('heading', { level: 1 }).focus();
  await check('edit-quote');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('button', { name: 'Issue' }).click();
  await page.getByRole('button', { name: 'Yes, issue it' }).click();
  await expect(page.getByRole('heading', { name: 'Quote Q-0001' })).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('quote');
  await page.goto('/quotes');
  await expect(page.getByRole('main')).toContainText(long);
  await check('quotes');
  await page.goto('/expenses');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await page.getByLabel('What for').fill(long);
  await page.getByLabel('Category').selectOption('Other');
  await page.getByLabel('Amount').fill('999999999999.99');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('link', { name: long }).waitFor();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('expenses');
  await page.getByRole('link', { name: long }).click();
  await expect(page.getByRole('heading', { name: long })).toBeVisible();
  await check('expense');
  for (const name of ['invoices', 'invoice-settings']) {
    await page.goto(`/${name}`);
    await expect(page.getByText('Loading…')).toHaveCount(0);
    if (name === 'invoices') await expect(page.getByRole('main')).toContainText(long);
    await check(name);
  }
  await page.goto('/campaigns');
  await page.getByRole('button', { name: 'Add campaign' }).click();
  await page.getByLabel('Name', { exact: true }).fill(long);
  await page.getByLabel('First day').fill('2031-01-01');
  await page.getByRole('heading', { level: 1 }).focus();
  await check('campaigns');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: long, level: 1 })).toBeVisible();
  await check('campaign');
  await page.getByRole('link', { name: 'Write a post' }).click();
  for (const [label, value] of Object.entries({ 'What it is about': long, 'Text of the post': long, Hashtags: `#${long}`, 'Day to post it': '2031-01-08', Time: '09:30' })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('heading', { level: 1 }).focus();
  await check('edit-post');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: long, level: 1 })).toBeVisible();
  await check('post');
  await page.goto('/marketing-plan');
  await page.getByLabel('First day').fill('2031-01-06');
  await page.getByLabel('Theme 1, days 1 to 30').fill(long);
  await page.getByRole('heading', { level: 1 }).focus();
  await check('new-plan');
  await page.getByRole('button', { name: /^Make the plan with/ }).click();
  await expect(page.getByText('The plan is ready')).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('plan');
  for (const name of ['month', 'week', 'day']) {
    await page.goto(`/marketing?view=${name}&day=2031-01-08`);
    await expect(page.getByRole('main').getByRole('listitem').getByRole('link', { name: long })).toBeVisible();
    await check(`calendar-${name}`);
  }
  await page.goto('/marketing-results');
  await expect(page.getByText('No posts went out in this time.')).toBeVisible();
  await check('marketing-results');
  await page.goto('/posts');
  await expect(page.getByRole('main')).toContainText(long);
  await check('posts');
  await page.goto('/edit-content?kind=page');
  for (const [label, value] of Object.entries({ Title: long, Summary: long, Text: `## ${long}\n- ${long}\n[${long}](https://example.com/${long})`, Category: long, Tags: long.slice(0, 50), 'Title for search engines': long })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Add an image or PDF' }).click();
  await page.getByLabel('New image or PDF').setInputFiles({ name: `${long}.png`, mimeType: 'image/png', buffer: await page.screenshot() });
  await page.getByLabel('Description of the file').fill(long);
  await page.getByRole('button', { name: 'Add file' }).click();
  await expect(page.getByRole('region', { name: 'Preview' }).getByRole('img')).toBeVisible();
  await page.getByRole('button', { name: 'Add an image or PDF' }).click();
  await expect(page.getByText('1 file.')).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('edit-content');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('heading', { name: long, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Approved by')).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('content-item');
  await page.goto('/website');
  const address = `x${Date.now()}`.padEnd(50, 'x');
  await page.getByLabel('Address').fill(address);
  await page.getByLabel('Description').fill(long);
  await page.getByLabel('Language').selectOption('English');
  await page.getByRole('button', { name: 'Set up the website' }).click();
  await page.getByRole('button', { name: 'Open the website' }).click();
  await page.getByRole('button', { name: 'Yes, open it' }).click();
  await expect(page.getByText('Your website is open:')).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('website');
  await page.goto('/content');
  await page.getByRole('link', { name: long }).click();
  await page.getByRole('button', { name: 'Publish later' }).click();
  await expect(page.getByLabel('Date and time')).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('publish-later');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, publish' }).click();
  await expect(page.getByText('On the website, since')).toBeVisible();
  await page.goto(`/site/${address}/${long.toLowerCase()}`);
  await expect(page.getByRole('heading', { name: long, level: 1 })).toBeVisible();
  await check('public-page', { plain: true });
  await page.goto('/files');
  await expect(page.getByText('1 file.')).toBeVisible();
  await check('files');
  await page.getByRole('link', { name: `${long}.png` }).click();
  await expect(page.getByRole('region', { name: 'Used in' })).toContainText(long);
  await check('file');
  await page.goto('/posts');
  await page.getByRole('main').getByRole('link', { name: long }).first().click();
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await page.getByRole('button', { name: 'Add an image' }).click();
  await page.getByRole('button', { name: `Add to the post: ${long}.png` }).click();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('edit-post-image');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Image' })).toBeVisible();
  await check('post-image');
  const wide = 'W'.repeat(190);
  await page.goto('/customers?show=companies');
  await page.getByRole('button', { name: 'Add company' }).click();
  await page.getByLabel('Name', { exact: true }).fill(`Z${wide}`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('link', { name: 'Saved twice?' }).click();
  // Without a place to break, a name is too long in every font.
  await page.getByLabel('Other company').fill('ZWWW');
  await expect(page.getByRole('button', { name: wide })).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('merge-search');
  await page.getByLabel('Other company').fill(long.slice(0, 20));
  await page.getByRole('button', { name: long }).first().click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('region', { name: 'What happens' })).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('merge');
  for (const name of ['companies', 'contacts']) {
    await page.goto(`/import-${name}`);
    await page.getByLabel('CSV file').setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from(`Name,Email,${wide}\n${wide},${wide},x\nNew ${wide},,\n${long},,\n`) });
    await page.getByRole('button', { name: 'Check the list' }).click();
    await expect(page.getByText('Nothing is saved yet')).toBeVisible();
    await page.getByRole('heading', { level: 1 }).focus();
    await check(`import-${name}`);
  }
  for (const name of ['content', 'import-questions']) {
    await page.goto(`/${name}`);
    if (name === 'content') await expect(page.getByRole('main')).toContainText(long);
    await check(name);
  }
  await page.goto('/suppliers');
  await page.getByRole('button', { name: 'Add supplier' }).click();
  for (const [label, value] of Object.entries({ Name: long, Category: long, 'Checked on': '2026-01-05', 'How you checked': long })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('heading', { level: 1 }).focus();
  await check('add-supplier');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: long, level: 1 })).toBeVisible();
  await page.goto('/edit-purchase');
  for (const [label, value] of Object.entries({ 'What you want to buy': long, 'Where it should be delivered': long, 'Description 1': long, 'Quantity 1': '999999999.999', 'Unit 1': 'x'.repeat(30) })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('heading', { level: 1 }).focus();
  await check('edit-purchase');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByLabel('Supplier', { exact: true }).fill('Rechts');
  await page.getByRole('button', { name: long, exact: true }).click();
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await page.getByRole('button', { name: /^Write down the answer/ }).click();
  await page.getByText('Text for your message to suppliers').click();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('purchase-answer');
  for (const [label, value] of Object.entries({ 'Total price': '999999999999.99', 'They deliver on': '2030-01-31', 'Terms and remarks': long })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Save the answer' }).click();
  await page.getByRole('button', { name: /^Choose/ }).click();
  for (const name of ['Approve', 'Yes, approve', 'Write the order', 'Yes, write it']) await page.getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('region', { name: 'Purchase order' })).toContainText('999,999,999,999.99');
  await page.getByRole('button', { name: 'Write down a delivery' }).click();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('purchase-order');
  await page.getByRole('button', { name: 'Add an expense' }).click();
  await page.getByRole('button', { name: 'Save expense' }).click();
  await expect(page.getByRole('region', { name: 'Expenses' })).toContainText('999,999,999,999.99');
  await page.getByRole('button', { name: 'Add a document' }).click();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('purchase-document-form');
  await page.getByLabel('Image or PDF').setInputFiles({ name: `${long}.png`, mimeType: 'image/png', buffer: await page.screenshot() });
  await page.getByLabel('Type', { exact: true }).selectOption('Certificate');
  await page.getByLabel('Valid until', { exact: true }).fill('2020-01-31');
  await page.getByLabel('Remarks', { exact: true }).fill(long);
  await page.getByRole('button', { name: 'Save document' }).click();
  await page.getByRole('region', { name: 'Documents' }).getByRole('link', { name: long }).click();
  await expect(page.getByText('This ended on')).toBeVisible();
  await expect(page.getByRole('img', { name: long })).toBeVisible();
  await check('document');
  await page.goto('/purchase-budgets');
  await page.getByRole('button', { name: 'Add a budget' }).click();
  await page.getByLabel('Name', { exact: true }).fill(long);
  await page.getByLabel('Amount', { exact: true }).fill('999999999999.99');
  await page.getByRole('heading', { level: 1 }).focus();
  await check('purchase-budget-form');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('heading', { name: long, level: 1 }).focus();
  await check('purchase-budget');
  await page.goto('/purchase-report');
  await expect(page.getByRole('region', { name: 'By supplier' })).toContainText(long);
  await check('purchase-report');
  for (const name of ['purchases', 'purchase-budgets', 'suppliers']) {
    await page.goto(`/${name}`);
    await expect(page.getByRole('main')).toContainText(long);
    await check(name);
  }
  await page.getByRole('link', { name: long }).click();
  await expect(page.getByRole('region', { name: 'Buying from them' })).toContainText('chosen, ordered');
  await check('supplier');
  await page.goto('/');
  await expect(page.getByRole('main')).toContainText('999,999,999,999.99');
  await check('home-with-deals');
  await open(zoe, 'Members');
  await page.getByLabel('Their email').fill('a.very.long.address.for.someone@subdomain.example.test');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Invitation sent to')).toBeVisible();
  await page.getByRole('heading', { level: 1 }).focus();
  await check('members');
  await open(zoe, 'Activity log');
  await expect(page.getByText('created the business')).toBeVisible();
  await check('activity');
  await open(zoe, 'Settings');
  await check('settings');
});
