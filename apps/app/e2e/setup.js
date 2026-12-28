import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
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
    await build({ root, logLevel: 'warn', build: { outDir, emptyOutDir: true } });
    const database = await createTestDatabase();
    stops.push(database.stop);
    const server = await createApp({
      appUrl,
      secret: randomBytes(32).toString('hex'),
      loginDatabaseUrl: database.loginUrl,
      appDatabaseUrl: database.appUrl,
      screens: fileURLToPath(new URL(`../${outDir}/`, import.meta.url)),
      testers: { has: (email) => !email.startsWith('stranger') },
      proxies: 1, // so that each person in a test can have an address of their own
      send: (message) => appendFile(MAIL, `${JSON.stringify(message)}\n`)
    });
    stops.push(() => server.close());
    await server.listen(Number(new URL(appUrl).port), '127.0.0.1');
    return stopAll;
  } catch (error) {
    await stopAll();
    throw error;
  }
}
