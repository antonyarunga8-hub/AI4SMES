import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { NotAMember, asMember, connect } from '../dist/database.js';
import { Stop, check, readAddress, setUp } from '../tools/hosted.js';
import { startServer } from './support/database.js';

// A host gives us one empty database and a user with limited rights.
const id = randomBytes(4).toString('hex');
let server;
let admin;
let folder;

const as = async (url, ...texts) => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    let result;
    for (const text of texts) result = await client.query(text);
    return result.rows;
  } finally {
    await client.end();
  }
};
async function host(name, rights = '') {
  const user = `host_${name}_${id}`;
  await admin.query(`CREATE ROLE ${user} LOGIN ${rights} PASSWORD 'host-password'`);
  await admin.query(`CREATE DATABASE ${user} OWNER ${user}`);
  const url = new URL(server.url);
  Object.assign(url, { username: user, password: 'host-password', pathname: `/${user}` });
  return url.href;
}

before(async () => {
  server = await startServer();
  admin = new pg.Client({ connectionString: server.url });
  await admin.connect();
  folder = await mkdtemp(join(tmpdir(), 'ai4smes-hosted-'));
});

after(async () => {
  try {
    for (const { datname } of (await admin.query('SELECT datname FROM pg_database WHERE datname LIKE $1', [`host_%_${id}`])).rows) await admin.query(`DROP DATABASE ${datname} WITH (FORCE)`);
    for (const account of ['ai4smes_app', 'ai4smes_login']) await admin.query(`DROP ROLE IF EXISTS ${account}`);
    for (const { rolname } of (await admin.query('SELECT rolname FROM pg_roles WHERE rolname LIKE $1', [`host_%_${id}`])).rows) await admin.query(`DROP ROLE ${rolname}`);
  } finally {
    await admin.end();
    await server.stop();
    await rm(folder, { recursive: true, force: true });
  }
});

test('a host that allows no accounts is refused before anything changes', async () => {
  const url = await host('strict');
  await assert.rejects(setUp(url, folder), (error) => error instanceof Stop && /not suitable.*Nothing was changed/.test(error.message));
  assert.deepEqual(await readdir(folder), []);
  assert.equal((await as(url, "SELECT FROM pg_tables WHERE schemaname = 'public'")).length, 0);
});

test('a hosted database is set up, protects businesses from each other, and can be updated later', async () => {
  const url = await host('fine', 'CREATEROLE');
  const said = [];
  const { file, passwords } = await setUp(url, folder, (line) => said.push(line));
  assert.equal(said.length, 6);
  assert.ok(!said.join().includes('host-password') && !said.join().includes(passwords.app));
  const saved = await readFile(file, 'utf8');
  assert.ok(!saved.includes('host-password'), 'the server never gets the strongest password');

  const setting = (name) => saved.match(new RegExp(`^${name}=(.*)$`, 'm'))[1];
  const [login, business] = [connect(setting('DATABASE_LOGIN_URL'), 2), connect(setting('DATABASE_APP_URL'), 2)];
  try {
    for (const name of ['ada', 'ben']) {
      await login.user.create({ data: { id: name, name, email: `${name}@example.test` } });
      await login.organization.create({ data: { id: `${name}-shop`, name: `${name}'s shop`, slug: name, countryCode: 'DE', currency: 'EUR', createdAt: new Date() } });
      await login.member.create({ data: { id: `${name}-member`, organizationId: `${name}-shop`, userId: name, role: 'owner', createdAt: new Date() } });
    }
    assert.equal(await business.organization.count(), 0, 'nothing without a chosen business');
    const seen = await asMember(business, { organizationId: 'ada-shop', userId: 'ada' }, (t) => t.organization.findMany({ select: { id: true } }));
    assert.deepEqual(seen, [{ id: 'ada-shop' }]);
    await assert.rejects(asMember(business, { organizationId: 'ben-shop', userId: 'ada' }, async () => {}), NotAMember);
  } finally {
    await login.$disconnect();
    await business.$disconnect();
  }

  // Again, as for an update: the same passwords keep working, and nothing is lost.
  const again = await setUp(url, folder);
  assert.deepEqual(again.passwords, passwords);
  assert.equal(await readFile(file, 'utf8'), saved);
  assert.equal((await as(setting('DATABASE_LOGIN_URL'), 'SELECT FROM "organization"')).length, 2);

  // Without the file, new passwords would lock out the running server.
  await rm(file);
  await assert.rejects(setUp(url, folder), /settings file is missing.*Nothing was changed/s);
  await as(setting('DATABASE_APP_URL'), 'SELECT 1');

  // The check notices a database that is not safe.
  await as(url, 'ALTER TABLE "member" NO FORCE ROW LEVEL SECURITY');
  await assert.rejects(check(url, passwords), /NOT safe.*a table is not protected/);
  await as(url, 'ALTER TABLE "member" FORCE ROW LEVEL SECURITY', 'GRANT CREATE ON SCHEMA public TO ai4smes_app');
  await assert.rejects(check(url, passwords), /business account can create tables/);
});

test('a wrong address is explained without repeating it', async () => {
  for (const text of ['', 'secret', 'https://user:secret@example.com/x', 'postgresql://user@example.com/x', 'postgresql://user:secret@example.com']) {
    assert.throws(() => readAddress(text), (error) => error instanceof Stop && !error.message.includes('secret'));
  }
  const wrong = new URL(server.url);
  Object.assign(wrong, { username: 'nobody', password: 'secret' });
  // A test server may accept every password; then the unknown user is refused instead.
  await assert.rejects(setUp(wrong.href, folder), (error) => error instanceof Stop && !error.message.includes('secret'));
});

test('a password is never sent over the internet without encryption', async () => {
  const url = new URL(await host('plain', 'CREATEROLE'));
  url.hostname = 'LOCALHOST'; // this computer, under a name the tool does not treat as local
  await assert.rejects(setUp(url.href, folder), /could not be reached safely.*SSL/);
});

test('the server uses the host\'s own network at Render, and a checked connection elsewhere', async () => {
  const { serverSettings } = await import('../tools/hosted.js');
  const values = { login: 'l', app: 'a', secret: 's' };
  assert.match(serverSettings(readAddress('postgresql://u:p@dpg-abc-a.frankfurt-postgres.render.com/shop'), values), /DATABASE_APP_URL=postgresql:\/\/ai4smes_app:a@dpg-abc-a\/shop\n/);
  assert.match(serverSettings(readAddress('postgresql://u:p@db.example.com/shop'), values), /@db\.example\.com\/shop\?sslmode=verify-full\n/);
});
