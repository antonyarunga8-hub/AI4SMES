import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';

const run = promisify(execFile);
const API = fileURLToPath(new URL('../../', import.meta.url));
const PRISMA = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build', 'index.js');
const password = () => randomBytes(24).toString('hex');

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// TEST_DATABASE_URL points to an empty, disposable PostgreSQL 18 (GitHub's checks use one).
// Without it, a private PostgreSQL starts in a temporary folder and is deleted afterwards.
async function startServer() {
  if (process.env.TEST_DATABASE_URL) return { url: process.env.TEST_DATABASE_URL, stop: async () => {} };
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const folder = await mkdtemp(join(tmpdir(), 'ai4smes-test-'));
  const [port, secret] = [await freePort(), password()];
  const server = new EmbeddedPostgres({
    databaseDir: join(folder, 'data'),
    port,
    user: 'postgres',
    password: secret,
    persistent: false,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
    onLog: () => {}
  });
  try {
    await server.initialise();
    await server.start();
  } catch (cause) {
    await rm(folder, { recursive: true, force: true });
    // npm can report success after a partial download, so say what to do about it.
    throw new Error('PostgreSQL could not start. Its download may be incomplete: run "npm ci" and try again.', { cause });
  }
  return {
    url: `postgresql://postgres:${secret}@127.0.0.1:${port}/postgres`,
    stop: async () => {
      // The package's own stop() force-kills PostgreSQL on Windows and can leave a helper process behind.
      const { spawnfile } = server.process;
      await run(join(dirname(spawnfile), 'pg_ctl'), ['stop', '--wait', '--mode=fast', '-D', join(folder, 'data')]);
      server.process = undefined;
      await rm(folder, { recursive: true, force: true, maxRetries: 5 });
    }
  };
}

/** Builds a new database from the repository, as an ordinary (not superuser) setup account. */
export async function createTestDatabase() {
  const server = await startServer();
  const admin = new pg.Client({ connectionString: server.url });
  const name = `test_${randomBytes(6).toString('hex')}`;
  const accounts = ['ai4smes_setup', 'ai4smes_login', 'ai4smes_app'];
  const secrets = Object.fromEntries(accounts.map((account) => [account, password()]));
  const url = (account) => {
    const address = new URL(server.url);
    Object.assign(address, { username: account, password: secrets[account], pathname: `/${name}` });
    return address.href;
  };
  const prisma = (...args) =>
    run(process.execPath, [PRISMA, ...args], { cwd: API, env: { ...process.env, DATABASE_SETUP_URL: url('ai4smes_setup'), CHECKPOINT_DISABLE: '1' } });

  let setup;
  const stop = async () => {
    await setup?.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    for (const account of accounts.toReversed()) await admin.query(`DROP ROLE IF EXISTS ${account}`);
    await admin.end();
    await server.stop();
  };

  await admin.connect();
  try {
    await admin.query(`CREATE ROLE ai4smes_setup LOGIN CREATEROLE PASSWORD '${secrets.ai4smes_setup}'`);
    await admin.query(`CREATE DATABASE ${name} OWNER ai4smes_setup`);
    // Not UTC on purpose, so the tests notice code that relies on the database's time zone.
    await admin.query(`ALTER DATABASE ${name} SET TimeZone = 'Africa/Nairobi'`);
    await prisma('migrate', 'deploy');
    setup = new pg.Client({ connectionString: url('ai4smes_setup') });
    await setup.connect();
    for (const account of ['ai4smes_login', 'ai4smes_app']) await setup.query(`ALTER ROLE ${account} LOGIN PASSWORD '${secrets[account]}'`);
    return { setup, prisma, stop, loginUrl: url('ai4smes_login'), appUrl: url('ai4smes_app') };
  } catch (error) {
    await stop();
    throw error;
  }
}
