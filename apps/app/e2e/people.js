import { randomBytes, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test as base, expect } from '@playwright/test';

export { expect };
/** The emails the server would have sent, one per line. */
export const MAIL = fileURLToPath(new URL('../node_modules/.e2e-mail.jsonl', import.meta.url));
export const password = `test ${randomBytes(9).toString('hex')}`;

const messages = async (to, subject) => (await readFile(MAIL, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((m) => m.to === to && m.subject.includes(subject));

/** The link in the newest email to someone. `count` waits until that many have arrived. */
export async function linkFor(to, subject, count = 1) {
  await expect.poll(async () => (await messages(to, subject)).length).toBeGreaterThanOrEqual(count);
  return (await messages(to, subject)).at(-1).text.match(/http\S+/)[0];
}

/** `person(name)` opens a browser for someone new. It fails the test on script errors and requests to other sites. */
export const test = base.extend({
  person: async ({ browser, contextOptions, viewport, hasTouch, baseURL }, use) => {
    const contexts = [];
    const problems = [];
    await use(async (name) => {
      const context = await browser.newContext({
        ...contextOptions, viewport, hasTouch, baseURL,
        // Login limits are per address.
        extraHTTPHeaders: { 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}` }
      });
      contexts.push(context);
      context.on('request', (request) => { if (!request.url().startsWith(baseURL)) problems.push(`Request to ${request.url()}`); });
      context.on('weberror', (error) => problems.push(String(error.error())));
      // The browser reports here what the server's security rules blocked.
      context.on('console', (message) => { if (/Content Security Policy/i.test(message.text())) problems.push(message.text()); });
      const page = await context.newPage();
      return { name, page, context, email: `${name.split(' ')[0].toLowerCase()}-${randomBytes(4).toString('hex')}@example.test` };
    });
    await Promise.all(contexts.map((context) => context.close()));
    expect(problems).toEqual([]);
  }
});

export async function fillRegistration({ page, name, email }) {
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
}

export async function logIn({ page, email }, secret = password) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(secret);
  await page.getByRole('button', { name: 'Log in' }).click();
}

export async function register(person) {
  await person.page.goto('/register');
  await fillRegistration(person);
  await person.page.goto(await linkFor(person.email, 'Confirm'));
  await expect(person.page.getByText('Your email is confirmed')).toBeVisible();
  await logIn(person);
}

export async function createBusiness({ page }, name, country, currency) {
  await page.getByLabel('Business name').fill(name);
  await page.getByLabel('Country').selectOption({ label: country });
  await page.getByLabel('Currency').selectOption({ label: currency });
  await page.getByRole('button', { name: 'Create business' }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

export const open = ({ page }, label) => page.getByRole('navigation').getByRole('link', { name: label }).click();
