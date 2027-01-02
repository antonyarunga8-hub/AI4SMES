import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// Checks what returning visitors see after a release. Other tests block the service worker.
test.use({ serviceWorkers: 'allow' });
test.skip(({ viewport }) => viewport.width < 768, 'does not depend on screen size');

const BUILD = 'node_modules/.e2e-dist';
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', jpg: 'image/jpeg' };
let server;
let site; // path under /app/ -> content, or a function returning it
let address;

const release = (name) => ({
  'index.html': `<!DOCTYPE html><p id="root"></p><script type="module" src="./assets/index-${name}.js"></script>`,
  [`assets/index-${name}.js`]: `document.getElementById('root').textContent = 'Release ${name}'; navigator.serviceWorker.register('./sw.js');`,
  'manifest.json': '{}',
  'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>'
});
const workerFile = async (path) => ({ 'sw.js': await readFile(path) });

test.beforeEach(async ({ context }) => {
  await context.route((url) => url.hostname.startsWith('fonts.'), (route) => route.abort());
  server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname.replace(/^\/app\//, '') || 'index.html';
    try {
      const body = typeof site === 'function' ? await site(path) : site[path];
      if (body === undefined) throw new Error('missing');
      // The same 10-minute browser caching as GitHub Pages.
      response.writeHead(200, { 'Content-Type': types[path.split('.').pop()], 'Cache-Control': 'max-age=600' }).end(body);
    } catch {
      // Like GitHub Pages, answer unknown addresses with the site's 404 page.
      const page = typeof site === 'function' ? await site('404.html') : 'Not found';
      response.writeHead(404, { 'Content-Type': 'text/html' }).end(page);
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  address = `http://127.0.0.1:${server.address().port}/app/`;
});

const stop = () => new Promise((done) => {
  server.close(done);
  server.closeAllConnections();
});
test.afterEach(async () => {
  if (server?.listening) await stop();
});

const inControl = (page) => page.evaluate(() => Boolean(navigator.serviceWorker.controller));
const cacheNames = (page) => page.evaluate(() => caches.keys());
const cachedFiles = (page) => page.evaluate(async () => {
  const cache = await caches.open('ai4smes-cache-v2');
  return (await cache.keys()).map(({ url }) => url.split('/app/')[1]).sort();
});

test('a visitor with the worker from the live site gets the new release without a blank page', async ({ page }) => {
  site = { ...release('one'), ...(await workerFile('e2e/fixtures/live-sw-v1.js')) };
  await page.goto(address);
  await expect(page.getByText('Release one')).toBeVisible();
  // The old worker removes every other cache as it starts, so wait until it is in control.
  await expect.poll(() => inControl(page)).toBe(true);
  expect(await cacheNames(page)).toEqual(['ai4smes-cache-v1']);
  await page.evaluate(async () => {
    localStorage.setItem('ai4smes_invoices', '["kept"]');
    await caches.open('another-app');
  });

  // The old release's files are removed by the deployment.
  site = { ...release('two'), ...(await workerFile('public/sw.js')) };
  await page.goto(address);
  await expect(page.getByText('Release two')).toBeVisible();
  // The old worker may still be finishing a download, so its cache is only sure to be gone by the next visit.
  await page.goto(address);
  await expect(page.getByText('Release two')).toBeVisible();
  await expect.poll(() => cacheNames(page)).toEqual(['another-app', 'ai4smes-cache-v2']);
  expect(await page.evaluate(() => localStorage.getItem('ai4smes_invoices'))).toBe('["kept"]');
});

test('later releases show on the next visit, and the latest one works offline', async ({ page }) => {
  const worker = await workerFile('public/sw.js');
  site = { ...release('one'), ...worker };
  await page.goto(address);
  await expect.poll(() => inControl(page)).toBe(true);

  site = { ...release('two'), ...worker };
  await page.goto(address);
  await expect(page.getByText('Release two')).toBeVisible();
  await expect.poll(() => cachedFiles(page)).toEqual(['assets/index-two.js', 'favicon.svg', 'icon.svg', 'index.html', 'manifest.json']);

  await stop();
  await page.reload();
  await expect(page.getByText('Release two')).toBeVisible();
});

test('a release with a missing file does not replace the working offline copy', async ({ page }) => {
  const worker = await workerFile('public/sw.js');
  site = { ...release('one'), ...worker };
  await page.goto(address);
  await expect.poll(() => inControl(page)).toBe(true);

  const broken = release('two');
  delete broken['assets/index-two.js'];
  site = { ...broken, ...worker };
  await page.goto(address);
  await page.waitForLoadState('networkidle');

  await stop();
  await page.reload();
  await expect(page.getByText('Release one')).toBeVisible();
});

test('an unknown address opens the home page instead of a blank one', async ({ page }) => {
  site = (path) => readFile(join(BUILD, path));
  for (const path of ['nothing-here', 'some/old/link', 'folder/?a=1&b=2']) {
    await page.goto(address + path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).toHaveURL(address);
  }
});

test('the real build opens offline after one visit', async ({ page }) => {
  site = (path) => readFile(join(BUILD, path));
  await page.goto(address);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect.poll(() => inControl(page)).toBe(true);

  await stop();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The logo in the header is there too.
  expect(await page.locator('nav img').first().evaluate((image) => image.decode().then(() => image.naturalWidth > 0))).toBe(true);
});
