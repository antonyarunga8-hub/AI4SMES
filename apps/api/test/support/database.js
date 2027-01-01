import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { ACCOUNTS, newPassword, prepareDatabase, prisma, startPostgres } from '../../tools/postgres.js';

// TEST_DATABASE_URL points to an empty, disposable PostgreSQL 18 (GitHub's checks use one).
// Without it, a private PostgreSQL starts in a temporary folder and is deleted afterwards.
export async function startServer() {
  if (process.env.TEST_DATABASE_URL) return { url: process.env.TEST_DATABASE_URL, stop: async () => {} };
  const folder = await mkdtemp(join(tmpdir(), 'ai4smes-test-'));
  const remove = () => rm(folder, { recursive: true, force: true, maxRetries: 5 });
  try {
    const server = await startPostgres(join(folder, 'data'), newPassword());
    return { url: server.url, stop: async () => { await server.stop(); await remove(); } };
  } catch (error) {
    await remove();
    throw error;
  }
}

/** Builds a new database from the repository. */
export async function createTestDatabase() {
  const server = await startServer();
  const admin = new pg.Client({ connectionString: server.url });
  const name = `test_${randomBytes(6).toString('hex')}`;
  let setup;
  const stop = async () => {
    try {
      await setup?.end();
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      for (const account of ACCOUNTS.toReversed()) await admin.query(`DROP ROLE IF EXISTS ${account}`);
    } finally {
      // An open connection would keep a failed test waiting for ever.
      await admin.end();
      await server.stop();
    }
  };

  await admin.connect();
  try {
    const { setupUrl, loginUrl, appUrl } = await prepareDatabase(server.url, name, Object.fromEntries(ACCOUNTS.map((account) => [account, newPassword()])));
    setup = new pg.Client({ connectionString: setupUrl });
    await setup.connect();
    // The server's own administrator sees every row, whatever the rules of a table say.
    const adminUrl = Object.assign(new URL(server.url), { pathname: `/${name}` }).href;
    return { setup, adminUrl, loginUrl, appUrl, stop, prisma: (...args) => prisma(setupUrl, ...args) };
  } catch (error) {
    await stop();
    throw error;
  }
}
