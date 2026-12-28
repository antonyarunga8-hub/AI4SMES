import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../dist/app.js';

let app;
let url;

before(async () => {
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

after(() => app?.close());

test('the health page answers', async () => {
  const response = await fetch(`${url}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
  assert.equal(response.headers.get('x-powered-by'), null);
});

test('any other address is not found', async () => {
  assert.equal((await fetch(`${url}/api/anything-else`)).status, 404);
});
