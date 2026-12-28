import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../dist/config.js';

const printMail = async () => {};
const good = { APP_URL: 'http://localhost:3001', AUTH_SECRET: 'x'.repeat(32), DATABASE_LOGIN_URL: 'a', DATABASE_APP_URL: 'b' };
const read = (changes) => readConfig({ ...good, ...changes }, printMail);

test('the server starts with complete settings', () => {
  assert.equal(read({}).appUrl, 'http://localhost:3001');
  assert.equal(read({}).proxies, 0);
});

const live = { APP_URL: 'https://app.example.com/', PROXIES: '1', RESEND_API_KEY: 'key', MAIL_FROM: 'AI4SMEs <no-reply@example.com>', TESTERS: ' Ada@Example.com, ben@example.com, ' };

test('a live server needs https, an email service, a tester list and the number of proxies', () => {
  const config = read({ ...live, NODE_ENV: 'production' });
  assert.equal(config.appUrl, 'https://app.example.com');
  assert.deepEqual([...config.testers], ['ada@example.com', 'ben@example.com']);
  assert.match(config.screens, /app[\\/]dist[\\/]$/);
  assert.notEqual(config.send, printMail, 'links are never printed on a live server');
  for (const name of Object.keys(live)) assert.throws(() => read({ ...live, [name]: name === 'APP_URL' ? 'http://app.example.com' : ' ' }), new RegExp(name));
  for (const APP_URL of ['http://localhost.example.com', 'http://192.168.0.5:3000']) assert.throws(() => read({ ...live, APP_URL }), /https/);
  assert.throws(() => read({ ...live, TESTERS: ',' }), /at least one/);
  assert.throws(() => read({ ...live, TESTERS: 'secret-name' }), (error) => /entry 1/.test(error.message) && !error.message.includes('secret-name'));
  assert.throws(() => read({ NODE_ENV: 'production' }), /live server/);
});

test('on your own computer emails are printed, and everyone can register', () => {
  const config = read({ RESEND_API_KEY: 'key' });
  assert.equal(config.send, printMail);
  assert.equal(config.testers, undefined);
});

test('missing or weak settings stop the server', () => {
  for (const name of Object.keys(good)) assert.throws(() => read({ [name]: '' }), new RegExp(name));
  assert.throws(() => read({ AUTH_SECRET: 'short' }), /at least 32/);
  for (const PROXIES of ['-1', 'yes', '1.5']) assert.throws(() => read({ PROXIES }), /whole number/);
});
