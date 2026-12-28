import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { readConfig } from '../dist/config.js';
import { resend } from '../dist/mail.js';
import { createTestDatabase } from './support/database.js';

// The server with live settings, behind a pretend host. Only the email service is replaced.
const APP = 'https://app.example.com';
const password = newPassword();
const sent = [];
let database;
let app;
let url;
let folder;
let visitor = 0;
let holdEmail = null;

const go = (method, path, { body, cookie = '', ...headers } = {}) => fetch(url + path, {
  method,
  redirect: 'manual',
  headers: {
    origin: APP, 'x-forwarded-proto': 'https', 'x-forwarded-host': 'app.example.com', 'x-forwarded-for': `10.1.0.${visitor++}`, cookie,
    ...(body ? { 'content-type': 'application/json' } : {}), ...headers
  },
  body: body && JSON.stringify(body)
});
const register = (email) => go('POST', '/api/auth/sign-up/email', { body: { name: 'Test', email, password } });

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'ai4smes-screens-'));
  await mkdir(join(folder, 'assets'));
  await writeFile(join(folder, 'index.html'), '<p>screens</p>');
  await writeFile(join(folder, 'assets', 'app-1.js'), '1');
  database = await createTestDatabase();
  const config = readConfig({
    NODE_ENV: 'production', APP_URL: APP, AUTH_SECRET: newPassword(), PROXIES: '1', DATABASE_LOGIN_URL: database.loginUrl, DATABASE_APP_URL: database.appUrl,
    RESEND_API_KEY: 'unused', MAIL_FROM: 'test@example.com', TESTERS: 'Ada@example.test,ben@example.test'
  });
  app = await createApp({ ...config, screens: folder, send: async (message) => { sent.push(message); await holdEmail; } });
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

after(async () => {
  await app?.close();
  await database?.stop();
  await rm(folder, { recursive: true, force: true });
});

test('only testers can register, be invited or receive email', async () => {
  const stranger = await register('stranger@example.test');
  assert.equal(stranger.status, 400);
  assert.equal((await stranger.json()).code, 'NOT_A_TESTER');
  assert.equal((await database.setup.query('SELECT FROM "user"')).rowCount, 0);
  assert.equal(sent.length, 0);

  assert.equal((await register('ADA@example.test')).status, 200);
  assert.equal(sent.length, 1);
  const link = new URL(sent[0].text.match(/http\S+/)[0]);
  assert.equal(link.origin, APP);
  assert.ok((await go('GET', link.pathname + link.search)).status < 400);

  const login = await go('POST', '/api/auth/sign-in/email', { body: { email: 'ada@example.test', password } });
  assert.equal(login.status, 200);
  const [set] = login.headers.getSetCookie();
  assert.match(set, /^__Secure-/);
  for (const rule of [/; Secure/i, /; HttpOnly/i, /; SameSite=Lax/i]) assert.match(set, rule);
  const cookie = set.split(';')[0];
  const created = await go('POST', '/api/auth/organization/create', { cookie, body: { name: 'A', slug: 'a', countryCode: 'DE', currency: 'EUR' } });
  const { id: organizationId } = await created.json();
  const invite = (email) => go('POST', '/api/auth/organization/invite-member', { cookie, body: { organizationId, email, role: 'member' } });
  const refused = await invite('stranger@example.test');
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).code, 'NOT_A_TESTER');
  assert.equal(sent.length, 1);
  assert.equal((await invite('ben@example.test')).status, 200);
  assert.equal(sent.at(-1).to, 'ben@example.test');
});

test('a slow email service does not show who has an account', async () => {
  let release;
  holdEmail = new Promise((resolve) => { release = resolve; });
  const count = sent.length;
  const reset = (email) => go('POST', '/api/auth/request-password-reset', { body: { email, redirectTo: '/reset' } });
  const known = await reset('ada@example.test');
  const unknown = await reset('nobody@example.test');
  assert.deepEqual([known.status, await known.text()], [unknown.status, await unknown.text()]);
  assert.equal(sent.length, count + 1);
  release();
  holdEmail = null;
});

test('the server delivers the screens with strict rules for the browser', async () => {
  for (const path of ['/', '/login', '/invitation?id=1', '/api-help']) {
    const page = await go('GET', path);
    assert.deepEqual([page.status, await page.text(), page.headers.get('cache-control')], [200, '<p>screens</p>', 'no-cache']);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(page.headers.get('content-security-policy'), /default-src 'none'; script-src 'self';.*frame-ancestors 'none'/);
    assert.match(page.headers.get('strict-transport-security'), /max-age=\d+/);
    assert.match(page.headers.get('x-robots-tag'), /noindex/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  }
  const script = await go('GET', '/assets/app-1.js');
  assert.match(script.headers.get('cache-control'), /immutable/);
  assert.equal((await go('GET', '/assets/missing.js')).status, 404);
  assert.equal((await go('GET', '/api/missing')).status, 404);
  assert.equal((await go('GET', '/..%2f..%2fpackage.json')).status < 500, true);
  const api = await go('GET', '/api/business');
  assert.deepEqual([api.status, api.headers.get('cache-control')], [401, 'no-store']);
});

test('there is one address: others lead to it, and never to another website', async () => {
  for (const headers of [{ 'x-forwarded-proto': 'http' }, { 'x-forwarded-host': 'ai4smes.host.example' }]) {
    const answer = await go('GET', '/reset?token=1', headers);
    assert.deepEqual([answer.status, answer.headers.get('location')], [308, `${APP}/reset?token=1`]);
  }
  for (const path of ['//evil.example', '/\\evil.example', '/@evil.example', '/.evil.example']) {
    const { pathname } = new URL(url);
    assert.equal(pathname, '/');
    const answer = await go('GET', path, { 'x-forwarded-proto': 'http' });
    assert.equal(new URL(answer.headers.get('location')).origin, APP, path);
  }
  // The host checks that the server is alive without our address.
  assert.equal((await fetch(`${url}/api/health`)).status, 200);
  assert.equal((await go('POST', '/api/auth/sign-out', { body: {}, origin: 'https://ai4smes.host.example' })).status, 403);
});

test('an oversized request is refused before it is read', async () => {
  const answer = await go('POST', '/api/auth/sign-in/email', { body: { email: 'x'.repeat(200_000) } }).catch(() => null);
  if (answer) assert.equal(answer.status, 413);
  assert.equal((await go('GET', '/api/health')).status, 200);
});

test('real email: the right request, a second try after a hiccup, and no private link in errors', async () => {
  const seen = [];
  let answers = [];
  const service = createServer((request, response) => {
    let text = '';
    request.on('data', (part) => { text += part; });
    request.on('end', () => { seen.push({ headers: request.headers, body: JSON.parse(text) }); response.writeHead(answers.shift() ?? 200).end('{}'); });
  });
  await new Promise((resolve) => service.listen(0, '127.0.0.1', resolve));
  try {
    const send = resend('the-key', 'AI4SMEs <no-reply@example.com>', { url: `http://127.0.0.1:${service.address().port}`, pause: 1 });
    const message = { to: 'ada@example.test', subject: 'Hello', text: 'https://secret.example/link' };
    answers = [500, 429, 200];
    await send(message);
    assert.equal(seen.length, 3);
    assert.equal(new Set(seen.map((s) => s.headers['idempotency-key'])).size, 1);
    assert.equal(seen[0].headers.authorization, 'Bearer the-key');
    assert.deepEqual(seen[0].body, { from: 'AI4SMEs <no-reply@example.com>', to: ['ada@example.test'], subject: 'Hello', text: message.text });
    answers = [403];
    await assert.rejects(send(message), (error) => error.message === 'the email service answered 403');
    assert.equal(seen.length, 4, 'a refused email is not repeated');
    answers = [500, 500, 500];
    await assert.rejects(send(message), (error) => !/secret|the-key|ada/.test(error.message));
  } finally {
    service.close();
  }
});
