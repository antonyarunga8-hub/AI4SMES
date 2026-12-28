// Shared by the tests, the development server and the setup of a hosted database. Never used by the running product.
import { execFile } from 'node:child_process';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';

const run = promisify(execFile);
const API = fileURLToPath(new URL('../', import.meta.url));
const PRISMA = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build', 'index.js');

export const ACCOUNTS = ['ai4smes_setup', 'ai4smes_login', 'ai4smes_app'];
export const newPassword = () => randomBytes(24).toString('hex');

/** Sends only a scrambled form (SCRAM-SHA-256), so the password never appears in the database's own logs. */
export async function setPassword(query, account, password) {
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, 4096, 32, 'sha256');
  const key = (name) => createHmac('sha256', salted).update(name).digest();
  const stored = createHash('sha256').update(key('Client Key')).digest('base64');
  await query(`ALTER ROLE ${account} LOGIN PASSWORD 'SCRAM-SHA-256$4096:${salt.toString('base64')}$${stored}:${key('Server Key').toString('base64')}'`);
}

export async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** Starts a PostgreSQL that only this computer can reach, creating it in the folder the first time. */
export async function startPostgres(databaseDir, password) {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir,
    port,
    user: 'postgres',
    password,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
    onLog: () => {}
  });
  try {
    if (!existsSync(join(databaseDir, 'PG_VERSION'))) await server.initialise();
    await server.start();
  } catch (cause) {
    // npm can report success after a partial download, so say what to do about it.
    throw new Error('PostgreSQL could not start. Its download may be incomplete: run "npm ci" and try again. It also cannot start twice in one folder.', { cause });
  }
  const { spawnfile } = server.process;
  return {
    url: `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`,
    stop: async () => {
      // The package's own stop() force-kills PostgreSQL on Windows and can leave a helper process behind.
      const stopped = server.process.exitCode !== null;
      if (!stopped) await run(join(dirname(spawnfile), 'pg_ctl'), ['stop', '--wait', '--mode=fast', '-D', databaseDir]);
      server.process = undefined;
    }
  };
}

/** The address of a database for one of our accounts. */
export function addressFor(serverUrl, name, account, password) {
  const address = new URL(serverUrl);
  Object.assign(address, { username: account, password, pathname: `/${name}` });
  return address.href;
}

export const prisma = (setupUrl, ...args) =>
  run(process.execPath, [PRISMA, ...args], { cwd: API, timeout: 300000, env: { ...process.env, DATABASE_SETUP_URL: setupUrl, CHECKPOINT_DISABLE: '1' } });

/** Creates the database if needed, as an ordinary (not superuser) setup account, and brings it up to date. */
export async function prepareDatabase(serverUrl, name, passwords) {
  const url = (account) => addressFor(serverUrl, name, account, passwords[account]);
  const admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  try {
    if (!(await admin.query('SELECT FROM pg_roles WHERE rolname = $1', ['ai4smes_setup'])).rowCount) {
      await admin.query(`CREATE ROLE ai4smes_setup LOGIN CREATEROLE PASSWORD '${passwords.ai4smes_setup}'`);
    }
    if (!(await admin.query('SELECT FROM pg_database WHERE datname = $1', [name])).rowCount) {
      await admin.query(`CREATE DATABASE ${name} OWNER ai4smes_setup`);
      // Not UTC on purpose, so we notice code that relies on the database's time zone.
      await admin.query(`ALTER DATABASE ${name} SET TimeZone = 'Africa/Nairobi'`);
    }
  } finally {
    await admin.end();
  }
  await prisma(url('ai4smes_setup'), 'migrate', 'deploy');
  const setup = new pg.Client({ connectionString: url('ai4smes_setup') });
  await setup.connect();
  try {
    for (const account of ['ai4smes_login', 'ai4smes_app']) await setPassword((text) => setup.query(text), account, passwords[account]);
  } finally {
    await setup.end();
  }
  return { setupUrl: url('ai4smes_setup'), loginUrl: url('ai4smes_login'), appUrl: url('ai4smes_app') };
}
