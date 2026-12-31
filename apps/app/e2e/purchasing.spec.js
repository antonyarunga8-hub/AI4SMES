import { createBusiness, expect, linkFor, open, register, test } from './people.js';

const fill = async (page, fields) => { for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value); };
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const picture = (page, info, name) => page.screenshot({ path: `node_modules/.e2e-pictures/${info.project.name}-${name}.png`, fullPage: true });
const title = (page, name) => expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible();

async function addSupplier(page, name, more = {}) {
  await page.goto('/suppliers');
  await press(page, 'Add supplier');
  await fill(page, { Name: name, ...more });
  await press(page, 'Save');
  await title(page, name);
}
async function ask(page, name) {
  await page.getByLabel('Supplier', { exact: true }).fill(name);
  await page.getByRole('button', { name, exact: true }).click();
  await press(page, 'Add to the list');
  await expect(page.getByRole('listitem', { name })).toBeVisible();
}
async function answer(page, name, fields) {
  await press(page, `Write down the answer of ${name}`);
  if (fields) await fill(page, fields);
  else await page.getByLabel('Answer', { exact: true }).selectOption('They declined');
  await press(page, 'Save the answer');
}

test('a purchase goes from asking suppliers to an order and its delivery', async ({ person }, info) => {
  const [ada, ben] = [await person('Ada Berg'), await person('Ben Mori')];
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await open(ada, 'Members');
  await ada.page.getByLabel('Their email').fill(ben.email);
  await ada.page.keyboard.press('Enter');
  const invitation = await linkFor(ben.email, 'Join');
  await register(ben);
  await expect(ben.page.getByRole('heading', { name: 'Create your first business' })).toBeVisible();
  await ben.page.goto(invitation);
  await press(ben.page, 'Join');
  await title(ben.page, 'Berg Bakery');

  // An owner can note that a supplier was checked. A member cannot.
  await ada.page.goto('/suppliers');
  await press(ada.page, 'Add supplier');
  await fill(ada.page, { Name: 'North Mill', Category: 'Flour', 'Checked on': '2026-01-05' });
  await press(ada.page, 'Save');
  await expect(ada.page.getByRole('alert')).toContainText('Say when the supplier was checked and how');
  await fill(ada.page, { 'How you checked': 'Visited the mill' });
  await press(ada.page, 'Save');
  await title(ada.page, 'North Mill');
  await expect(ada.page.getByText('Visited the mill', { exact: false }).first()).toBeVisible();

  const { page } = ben;
  await open(ben, 'Purchasing');
  await expect(page.getByText('This app contacts no supplier and pays nobody.')).toBeVisible();
  await addSupplier(page, 'South Mill');
  await expect(page.getByLabel('How you checked')).toHaveCount(0);
  await addSupplier(page, 'Quiet Mill');

  await page.goto('/purchases');
  await page.getByRole('link', { name: 'Add purchase' }).click();
  await fill(page, { 'What you want to buy': 'Flour for spring', 'Needed by': '2030-02-01', 'Where it should be delivered': 'Back door', 'Description 1': 'Rye flour', 'Quantity 1': '0', 'Unit 1': 'kg' });
  await press(page, 'Save');
  await expect(page.getByRole('alert')).toContainText('Check the quantity');
  await fill(page, { 'Quantity 1': '50' });
  await press(page, 'Add another item');
  await fill(page, { 'Description 2': 'Paper bags', 'Quantity 2': '200' });
  await press(page, 'Save');
  await title(page, 'Flour for spring');
  const address = page.url();
  await page.getByText('Text for your message to suppliers').click();
  await expect(page.getByText('- 50 kg × Rye flour')).toBeVisible();
  for (const name of ['North Mill', 'South Mill', 'Quiet Mill']) await ask(page, name);
  await answer(page, 'North Mill', { 'Total price': '120.50', 'They deliver on': '2030-01-20', 'Price valid until': '2030-01-31', 'Terms and remarks': '30 days' });
  await expect(page.getByRole('listitem', { name: 'North Mill' })).toContainText('EUR 120.50');
  await answer(page, 'South Mill', { 'Total price': '99.90', 'They deliver on': '2030-02-10' });
  await expect(page.getByRole('listitem', { name: 'South Mill' })).toContainText('Lowest price in EUR');
  await expect(page.getByRole('listitem', { name: 'South Mill' })).toContainText('later than needed');
  await expect(page.getByRole('listitem', { name: 'North Mill' })).toContainText('Earliest delivery');
  await answer(page, 'Quiet Mill');
  await expect(page.getByRole('listitem', { name: 'Quiet Mill' })).toContainText('Declined');
  await press(page, 'Choose North Mill');
  await fill(page, { 'Why not the cheapest': 'Delivers in time' });
  await press(page, 'Choose this quote');
  await expect(page.getByRole('listitem', { name: 'North Mill' })).toContainText('Chosen');
  await picture(page, info, 'purchase');
  await press(page, 'Ask for approval');
  await expect(page.getByText('Waiting for approval.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  await ada.page.goto(address);
  await press(ada.page, 'Approve');
  await expect(ada.page.getByText('Approve buying this from North Mill for EUR 120.50?')).toBeVisible();
  await press(ada.page, 'Yes, approve');
  await press(ada.page, 'Write the order');
  await press(ada.page, 'Yes, write it');
  const order = ada.page.getByRole('region', { name: 'Purchase order' });
  await expect(order).toContainText('Total EUR 120.50');
  await expect(order).toContainText('Back door');
  await expect(ada.page.getByText('The app did not send this order.')).toBeVisible();
  await picture(ada.page, info, 'order');
  await ada.page.emulateMedia({ media: 'print' });
  await expect(ada.page.getByRole('region', { name: 'Suppliers asked' })).toHaveCount(0);
  await expect(order).toBeVisible();
  await ada.page.emulateMedia({ media: null });

  await page.reload();
  await press(page, 'Write down a delivery');
  await page.getByLabel('Is everything here now').selectOption('Yes, the order is complete');
  await fill(page, { Remarks: 'All dry' });
  await press(page, 'Save delivery');
  await expect(page.getByText(', order complete')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['Print or save as PDF']);
  await page.getByRole('listitem', { name: 'North Mill' }).getByRole('link', { name: 'North Mill' }).click();
  await expect(page.getByRole('region', { name: 'Buying from them' })).toContainText('chosen, received');
  await picture(page, info, 'supplier');
  await page.goto('/purchases');
  await expect(page.getByText('Order 1 · North Mill')).toBeVisible();
  await picture(page, info, 'purchases');
  await open(ada, 'Activity log');
  for (const line of ['Ben Mori added a purchase', 'Ben Mori chose a quote', 'Ada Berg approved a purchase', 'Ada Berg wrote a purchase order', 'Ben Mori wrote down a delivery', 'Ben Mori wrote down that a supplier declined']) await expect(ada.page.getByText(line).first()).toBeVisible();
});

test('a purchase is sent back or cancelled with a reason', async ({ person }) => {
  const ada = await person('Ada Berg');
  const { page } = ada;
  await register(ada);
  await createBusiness(ada, 'Berg Bakery', 'Germany', 'Euro (EUR)');
  await addSupplier(page, 'North Mill');
  await page.goto('/edit-purchase');
  await fill(page, { 'What you want to buy': 'Oven gloves', 'Description 1': 'Gloves', 'Quantity 1': '4' });
  await press(page, 'Save');
  await ask(page, 'North Mill');
  await answer(page, 'North Mill', { 'Total price': '20' });
  await press(page, 'Choose North Mill');
  await press(page, 'Approve');
  await press(page, 'Yes, approve');
  await expect(page.getByText('Nobody has noted that North Mill was checked.')).toBeVisible();
  await press(page, 'Send back');
  await fill(page, { 'What should change': 'Buy six' });
  await page.getByRole('region', { name: 'Send back' }).getByRole('button', { name: 'Send back' }).click();
  await expect(page.getByText('To change: Buy six')).toBeVisible();
  await page.getByRole('link', { name: 'Change', exact: true }).click();
  await expect(page.getByText('Suppliers already gave prices for these items.')).toBeVisible();
  await fill(page, { 'Quantity 1': '6' });
  await press(page, 'Save');
  await expect(page.getByText('6 × Gloves', { exact: true })).toBeVisible();
  await press(page, 'Cancel purchase');
  await fill(page, { Reason: 'Found some' });
  await press(page, 'Cancel it for good');
  await expect(page.getByText('Cancelled: Found some.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  await page.goto('/purchases');
  await expect(page.getByText('No purchases yet.')).toBeVisible();
  await page.getByLabel('Show').selectOption('Cancelled');
  await expect(page.getByRole('link', { name: 'Oven gloves' })).toBeVisible();
});
