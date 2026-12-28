import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { createApp } from '../../api/dist/app.js';
import { createTestDatabase } from '../../api/test/support/database.js';
import { MAIL } from './people.js';

const root = fileURLToPath(new URL('..', import.meta.url));
// dist/ is never touched by a test run.
const outDir = 'node_modules/.e2e-dist';

export default async function setup({ projects }) {
  const appUrl = projects[0].use.baseURL;
  const stops = [];
  const stopAll = async () => { for (const stop of stops.toReversed()) await stop(); };
  try {
    await mkdir(fileURLToPath(new URL('../node_modules/', import.meta.url)), { recursive: true });
    await writeFile(MAIL, '');
    const database = await createTestDatabase();
    stops.push(database.stop);
    const server = await createApp({
      appUrl,
      secret: randomBytes(32).toString('hex'),
      loginDatabaseUrl: database.loginUrl,
      appDatabaseUrl: database.appUrl,
      proxies: 1, // so that each person in a test can have an address of their own
      send: (message) => appendFile(MAIL, `${JSON.stringify(message)}\n`)
    });
    stops.push(() => server.close());
    await server.listen(0, '127.0.0.1');
    await build({ root, logLevel: 'warn', build: { outDir, emptyOutDir: true } });
    const site = await preview({
      root,
      logLevel: 'warn',
      build: { outDir },
      preview: { host: '127.0.0.1', port: Number(new URL(appUrl).port), strictPort: true, proxy: { '/api': `http://127.0.0.1:${server.getHttpServer().address().port}` } }
    });
    stops.push(() => site.close());
    return stopAll;
  } catch (error) {
    await stopAll();
    throw error;
  }
}
