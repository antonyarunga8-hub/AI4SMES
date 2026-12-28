import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../dist/config.js';

const good = { APP_URL: 'http://localhost:3001', AUTH_SECRET: 'x'.repeat(32), DATABASE_LOGIN_URL: 'a', DATABASE_APP_URL: 'b' };
const read = (changes) => readConfig({ ...good, ...changes }, async () => {});

test('the server starts with complete settings', () => {
  assert.equal(read({}).appUrl, 'http://localhost:3001');
  assert.equal(read({}).proxies, 0);
});

test('without an email service the server refuses to run live', () => {
  for (const changes of [{ NODE_ENV: 'production' }, { APP_URL: 'https://app.example.com' }, { APP_URL: 'http://localhost.example.com' }]) assert.throws(() => read(changes), /No email service/);
});

test('missing or weak settings stop the server', () => {
  for (const name of Object.keys(good)) assert.throws(() => read({ [name]: '' }), new RegExp(name));
  assert.throws(() => read({ AUTH_SECRET: 'short' }), /at least 32/);
  for (const PROXIES of ['-1', 'yes', '1.5']) assert.throws(() => read({ PROXIES }), /whole number/);
});
