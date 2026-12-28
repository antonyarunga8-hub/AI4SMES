// Prepares an empty database at a hosting company, or brings an existing one up to date.
// Runs on a person's own computer, so the running server never needs the host's own database password.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { newPassword, prisma, setPassword } from './postgres.js';

/** A problem to show as it is, without technical details. */
export class Stop extends Error {}

const LOCAL = ['localhost', '127.0.0.1'];

export function readAddress(text) {
  let address;
  try {
    address = new URL(text.trim());
  } catch { /* handled below */ }
  // Never repeat the text: it contains a password.
  if (!address || !/^postgres(ql)?:$/.test(address.protocol) || !address.hostname || !address.password || address.pathname.length < 2) {
    throw new Stop('That is not a complete database address. It should look like postgresql://user:password@host/name.');
  }
  address.search = '';
  return address;
}

const client = (address, user, password) => {
  const url = new URL(address);
  if (user) Object.assign(url, { username: user, password });
  // Over the internet the connection must be encrypted, and the host must prove who it is.
  return new pg.Client({ connectionString: url.href, ssl: LOCAL.includes(url.hostname) ? false : { rejectUnauthorized: true }, connectionTimeoutMillis: 20000, query_timeout: 60000 });
};

async function using(connection, work) {
  try {
    await connection.connect();
  } catch (error) {
    connection.end().catch(() => {}); // a half-open connection would keep the program waiting
    if (error.code === '28P01') throw new Stop('The database refused the user name or password.');
    throw new Stop(`The database could not be reached safely (${error.code ?? error.message}).`);
  }
  try {
    return await work(async (text, values) => (await connection.query(text, values)).rows);
  } finally {
    await connection.end();
  }
}

const refused = async (query, text) => {
  try {
    await query(text);
    return false;
  } catch (error) {
    if (error.code === '42501') return true;
    throw error;
  }
};

/** Looks at the finished database itself, instead of trusting that setting it up went well. */
export async function check(address, passwords) {
  const problems = [];
  const expect = (fine, problem) => { if (!fine) problems.push(problem); };
  await using(client(address), async (query) => {
    const accounts = await query("SELECT * FROM pg_roles WHERE rolname IN ('ai4smes_login', 'ai4smes_app')");
    expect(accounts.length === 2 && accounts.every((a) => a.rolcanlogin && !a.rolsuper && !a.rolbypassrls && !a.rolcreaterole && !a.rolcreatedb), 'an account has too many rights');
    expect(!(await query("SELECT FROM pg_auth_members WHERE member IN (SELECT oid FROM pg_roles WHERE rolname IN ('ai4smes_login', 'ai4smes_app'))")).length, 'an account has the rights of another account');
    const open = await query("SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') AND relname <> '_prisma_migrations' AND NOT (relrowsecurity AND relforcerowsecurity)");
    expect(!open.length, 'a table is not protected');
  });
  await using(client(address, 'ai4smes_app', passwords.app), async (query) => {
    expect((await query('SELECT count(*)::int AS n FROM "organization"'))[0].n === 0, 'the business account can see businesses nobody chose');
    expect(await refused(query, 'SELECT FROM "account"'), 'the business account can read login data');
    expect(await refused(query, 'CREATE TABLE "check" ()'), 'the business account can create tables');
  });
  await using(client(address, 'ai4smes_login', passwords.login), async (query) => {
    expect(await refused(query, 'SELECT FROM "audit_event"'), 'the login account can read the activity log');
    expect(await refused(query, 'CREATE TABLE "check" ()'), 'the login account can create tables');
  });
  if (problems.length) throw new Stop(`The database is NOT safe to use: ${problems.join('; ')}.`);
}

/** Render's servers reach the database by the first part of its public name, inside Render's own network. */
const forServer = (address, user, password) => {
  const url = new URL(address);
  Object.assign(url, { username: user, password });
  const inside = url.hostname.match(/^([^.]+)\.[a-z]+-postgres\.render\.com$/)?.[1];
  if (inside) url.hostname = inside;
  else if (!LOCAL.includes(url.hostname)) url.search = '?sslmode=verify-full';
  return url.href;
};

export const serverSettings = (address, { login, app, secret }) => `# Private settings for the server. Contains passwords: never share this file or paste it into a chat.
NODE_ENV=production
HOST=0.0.0.0
AUTH_SECRET=${secret}
DATABASE_LOGIN_URL=${forServer(address, 'ai4smes_login', login)}
DATABASE_APP_URL=${forServer(address, 'ai4smes_app', app)}
`;

export async function setUp(text, folder, say = () => {}) {
  const address = readAddress(text);
  const name = decodeURIComponent(address.pathname.slice(1));
  say(`Database ${name} at ${address.hostname}`);

  const existing = await using(client(address), async (query) => {
    const [{ version }] = await query("SELECT current_setting('server_version_num')::int / 10000 AS version");
    if (version < 18) throw new Stop(`This is PostgreSQL ${version}. Version 18 or newer is needed.`);
    say(`1. Connected safely to PostgreSQL ${version}.`);
    const [me] = await query('SELECT rolcreaterole OR rolsuper AS ok FROM pg_roles WHERE rolname = current_user');
    if (!me.ok) throw new Stop('This host does not allow us to create database accounts. Our protection between businesses needs them, so this host is not suitable. Nothing was changed.');
    say('2. The host allows separate accounts.');
    return (await query("SELECT FROM pg_roles WHERE rolname LIKE 'ai4smes\\_%' AND rolcanlogin")).length > 0;
  });

  // One file for each database. It is written first, so a password is never set and then lost.
  const file = join(folder, `${address.hostname.split('.')[0]}-${name}.env`.replace(/[^\w.-]/g, '_'));
  let passwords;
  if (existsSync(file)) {
    const saved = Object.fromEntries((await readFile(file, 'utf8')).split(/\r?\n/).filter((line) => /^\w+=/.test(line)).map((line) => line.split(/=(.*)/s)));
    passwords = { login: new URL(saved.DATABASE_LOGIN_URL).password, app: new URL(saved.DATABASE_APP_URL).password, secret: saved.AUTH_SECRET };
  } else if (existing) {
    throw new Stop(`This database is already in use, but its settings file is missing: ${file}\nNew passwords would lock out the running server. Restore the file and try again. Nothing was changed.`);
  } else {
    passwords = { login: newPassword(), app: newPassword(), secret: newPassword() };
    await mkdir(folder, { recursive: true });
    await writeFile(file, serverSettings(address, passwords), { mode: 0o600, flag: 'wx' });
  }

  const forPrisma = new URL(address);
  if (!LOCAL.includes(address.hostname)) forPrisma.search = '?sslmode=require&sslaccept=strict';
  try {
    await prisma(forPrisma.href, 'migrate', 'deploy');
  } catch (error) {
    // The tool's own output can contain the address, so show only the lines that explain the error.
    const why = `${error.stdout ?? ''}\n${error.stderr ?? ''}`.split('\n').filter((line) => /P\d{4}|ERROR/.test(line) && !line.includes('://')).slice(0, 3).join(' ');
    if (error.killed) throw new Stop('Creating or updating the tables took more than 5 minutes. Check the database, then run this again.');
    throw new Stop(`The tables could not be created or updated. ${why}`);
  }
  say('3. The tables are up to date.');
  await using(client(address), async (query) => {
    await setPassword(query, 'ai4smes_login', passwords.login);
    await setPassword(query, 'ai4smes_app', passwords.app);
  });
  say('4. The login account and the business account are ready.');
  await check(address, passwords);
  say('5. Checked: each account can do only what it should.');
  return { file, passwords };
}
