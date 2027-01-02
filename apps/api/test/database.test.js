import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { NotAMember, asMember, connect } from '../dist/database.js';
import { createTestDatabase } from './support/database.js';

let database;
let app; // one connection, so anything left behind by a request would reach the next one
let login;

const ada = { organizationId: 'org-a', userId: 'ada' };
const ben = { organizationId: 'org-b', userId: 'ben' };
const person = { select: { id: true, name: true, email: true } };
const denied = /permission denied/i;
const entry = (organizationId, action = 'test.action') => ({
  organizationId, action, actorType: 'user', actorId: 'ada', entityType: 'organization', entityId: organizationId, changedFields: ['name']
});
const newBusiness = (values) => ({ id: 'x', name: 'X', slug: 'x', countryCode: 'DE', currency: 'EUR', ...values });

before(async () => {
  database = await createTestDatabase();
  app = connect(database.appUrl, 1);
  login = connect(database.loginUrl, 1);
  for (const [{ organizationId, userId }, countryCode, currency] of [[ada, 'KE', 'KES'], [ben, 'DE', 'EUR']]) {
    await login.organization.create({ data: { id: organizationId, name: organizationId, slug: organizationId, countryCode, currency } });
    await login.user.create({ data: { id: userId, name: userId, email: `${userId}@example.test` } });
    await login.member.create({ data: { id: `member-${userId}`, organizationId, userId, role: 'owner' } });
    await login.session.create({ data: { id: `session-${userId}`, token: `token-${userId}`, userId, expiresAt: new Date(Date.now() + 60000) } });
    await asMember(app, { organizationId, userId }, (t) => t.auditEvent.create({ data: entry(organizationId) }));
  }
});

after(async () => {
  await app?.$disconnect();
  await login?.$disconnect();
  await database?.stop();
});

test('the database matches the schema file and is PostgreSQL 18', async () => {
  await database.prisma('migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code');
  assert.match((await database.setup.query('SHOW server_version')).rows[0].server_version, /^18\./);
});

test('the server accounts have no special powers', async () => {
  const { rows } = await database.setup.query(
    `SELECT rolname, rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication AS special FROM pg_roles WHERE rolname IN ('ai4smes_login', 'ai4smes_app') ORDER BY 1`
  );
  assert.deepEqual(rows, [{ rolname: 'ai4smes_app', special: false }, { rolname: 'ai4smes_login', special: false }]);
  for (const account of [app, login]) {
    for (const statement of [
      'ALTER TABLE "member" DISABLE ROW LEVEL SECURITY', 'DROP TABLE "member"', 'TRUNCATE "audit_event"',
      'CREATE TABLE "extra" ("id" int)', 'SET ROLE ai4smes_setup', 'SELECT * FROM "_prisma_migrations"'
    ]) await assert.rejects(account.$executeRawUnsafe(statement), undefined, statement);
  }
});

test('each account has exactly the permissions listed here', async () => {
  const { rows } = await database.setup.query(`
    SELECT r.rolname, c.relname, string_agg(p.name, ',' ORDER BY p.name) AS allowed
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    CROSS JOIN pg_roles r CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER'), ('MAINTAIN')) p(name)
    WHERE c.relkind IN ('r', 'p', 'v', 'm') AND r.rolname IN ('ai4smes_login', 'ai4smes_app') AND has_table_privilege(r.oid, c.oid, p.name)
    GROUP BY 1, 2`);
  const all = 'DELETE,INSERT,SELECT,UPDATE';
  const work = 'INSERT,SELECT,UPDATE';
  assert.deepEqual(Object.fromEntries(rows.map((r) => [`${r.rolname} ${r.relname}`, r.allowed]).sort()), {
    'ai4smes_app audit_event': 'SELECT',
    'ai4smes_app automated_task': 'INSERT,SELECT',
    'ai4smes_app automation': work,
    'ai4smes_app campaign': work,
    'ai4smes_app company': work,
    'ai4smes_app contact': work,
    'ai4smes_app content': work,
    'ai4smes_app content_version': 'SELECT', // and INSERT of the current version
    'ai4smes_app credit_note': 'INSERT,SELECT',
    'ai4smes_app deal': work,
    'ai4smes_app delivery': 'INSERT,SELECT',
    'ai4smes_app document': 'DELETE,INSERT,SELECT', // and UPDATE of its customer, for a merge
    'ai4smes_app expense': work,
    'ai4smes_app file': 'DELETE,INSERT,SELECT',
    'ai4smes_app finance_settings': work,
    'ai4smes_app invoice': work,
    'ai4smes_app letterhead': work,
    'ai4smes_app member': 'SELECT',
    'ai4smes_app money_lock': 'INSERT,SELECT',
    'ai4smes_app note': work,
    'ai4smes_app offer': work,
    'ai4smes_app organization': 'SELECT', // and UPDATE of the columns below, while a download is read back
    'ai4smes_app payment': 'INSERT,SELECT', // and UPDATE of the columns below
    'ai4smes_app plan': work,
    'ai4smes_app post': work,
    'ai4smes_app publication': all, // a public copy; the text itself stays
    'ai4smes_app purchase': work,
    'ai4smes_app purchase_budget': work,
    'ai4smes_app quote': work,
    'ai4smes_app read_back': 'SELECT', // and INSERT of the business only
    'ai4smes_app recurring_invoice': work,
    'ai4smes_app site': work,
    'ai4smes_app supplier': work,
    'ai4smes_app task': work,
    'ai4smes_login account': all,
    'ai4smes_login invitation': all,
    'ai4smes_login member': all,
    'ai4smes_login money_lock': 'SELECT',
    'ai4smes_login organization': 'INSERT,SELECT', // and UPDATE of the columns below
    'ai4smes_login session': all,
    'ai4smes_login user': 'INSERT,SELECT,UPDATE',
    'ai4smes_login verification': all
  });
  const { rows: columns } = await database.setup.query(
    `SELECT attname FROM pg_attribute WHERE attrelid = '"organization"'::regclass AND attnum > 0 AND has_column_privilege('ai4smes_login', attrelid, attnum, 'UPDATE')`
  );
  assert.deepEqual(columns.map((c) => c.attname).sort(), ['countryCode', 'currency', 'name']);
  const { rows: taken } = await database.setup.query(
    `SELECT attname FROM pg_attribute WHERE attrelid = '"organization"'::regclass AND attnum > 0 AND has_column_privilege('ai4smes_app', attrelid, attnum, 'UPDATE')`
  );
  assert.deepEqual(taken.map((c) => c.attname).sort(), ['countryCode', 'currency']);
  const { rows: payment } = await database.setup.query(
    `SELECT attname FROM pg_attribute WHERE attrelid = '"payment"'::regclass AND attnum > 0 AND has_column_privilege('ai4smes_app', attrelid, attnum, 'UPDATE')`
  );
  assert.deepEqual(payment.map((c) => c.attname).sort(), ['cancelledAt', 'updatedAt']);
});

test('every table is protected, and a forgotten one is caught', async () => {
  const unprotected = async () => (await database.setup.query(`
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind IN ('r', 'p') AND c.relname <> '_prisma_migrations' AND NOT (c.relrowsecurity AND c.relforcerowsecurity)`)).rows.map((r) => r.relname);
  assert.deepEqual(await unprotected(), []);
  await database.setup.query('CREATE TABLE "forgotten" ("organizationId" text)');
  try {
    assert.deepEqual(await unprotected(), ['forgotten']);
    await assert.rejects(app.$queryRawUnsafe('SELECT * FROM "forgotten"'), denied);
  } finally {
    await database.setup.query('DROP TABLE "forgotten"');
  }
});

test('business code sees only the current business, even without a filter', async () => {
  for (const who of [ada, ben]) {
    await asMember(app, who, async (t, role) => {
      assert.equal(role, 'owner');
      assert.deepEqual((await t.organization.findMany()).map((o) => o.id), [who.organizationId]);
      assert.deepEqual((await t.member.findMany()).map((m) => m.userId), [who.userId]);
      assert.deepEqual((await t.user.findMany(person)).map((u) => u.id), [who.userId]);
      assert.deepEqual([...new Set((await t.auditEvent.findMany()).map((e) => e.organizationId))], [who.organizationId]);
      const other = who === ada ? ben : ada;
      assert.equal(await t.member.count({ where: { organizationId: other.organizationId } }), 0);
      assert.equal((await t.$queryRaw`SELECT * FROM "audit_event" WHERE "organizationId" = ${other.organizationId}`).length, 0);
    });
  }
});

test('with no business chosen, nothing is visible, even after another request or a failed one', async () => {
  const nothing = async () => {
    assert.equal(await app.organization.count(), 0);
    assert.equal(await app.member.count(), 0);
    assert.equal((await app.user.findMany(person)).length, 0);
    assert.equal(await app.auditEvent.count(), 0);
  };
  await nothing();
  await asMember(app, ada, (t) => t.member.count());
  await nothing();
  await assert.rejects(asMember(app, ada, async () => { throw new Error('stopped'); }), /stopped/);
  await nothing();
});

test('a person cannot work in a business they do not belong to', async () => {
  let ran = false;
  await assert.rejects(asMember(app, { organizationId: 'org-a', userId: 'ben' }, async () => { ran = true; }), NotAMember);
  await assert.rejects(asMember(app, { organizationId: '', userId: 'ada' }, async () => { ran = true; }), NotAMember);
  assert.equal(ran, false);
});

test('a removed member loses access at once', async () => {
  const guest = { organizationId: 'org-a', userId: 'ben' };
  await login.member.create({ data: { id: 'guest', ...guest, role: 'member' } });
  assert.equal(await asMember(app, guest, async (_, role) => role), 'member');
  await login.member.delete({ where: { id: 'guest' } });
  await assert.rejects(asMember(app, guest, async () => {}), NotAMember);
});

test('business code cannot read logins or invitations, or change members, people or the business', async () => {
  const attempts = {
    session: (t) => t.session.findMany(),
    account: (t) => t.account.findMany(),
    verification: (t) => t.verification.findMany(),
    invitation: (t) => t.invitation.findMany(),
    'all details of a person': (t) => t.user.findMany(),
    'add member': (t) => t.member.create({ data: { id: 'x', organizationId: 'org-a', userId: 'ben', role: 'owner' } }),
    'change role': (t) => t.member.updateMany({ data: { role: 'owner' } }),
    'change person': (t) => t.user.updateMany({ data: { name: 'x' } }),
    'change business': (t) => t.organization.updateMany({ data: { name: 'x' } })
  };
  for (const [name, attempt] of Object.entries(attempts)) await assert.rejects(asMember(app, ada, attempt), denied, name);
});

test('times are stored and read correctly whatever the time zone of the database', async () => {
  const createdAt = new Date('2026-06-01T12:00:00Z');
  await login.verification.create({ data: { id: 'time', identifier: 'x', value: 'x', expiresAt: createdAt } });
  assert.deepEqual((await login.verification.findUnique({ where: { id: 'time' } })).expiresAt, createdAt);
  await database.setup.query('ALTER TABLE "verification" NO FORCE ROW LEVEL SECURITY');
  try {
    const { rows } = await database.setup.query(`SELECT "expiresAt" = '2026-06-01T12:00:00Z' AS correct, current_setting('TimeZone') AS zone FROM "verification"`);
    assert.deepEqual(rows, [{ correct: true, zone: 'Africa/Nairobi' }]);
  } finally {
    await database.setup.query('ALTER TABLE "verification" FORCE ROW LEVEL SECURITY');
  }
});

test('the activity log can be added to but not changed, erased or back-dated', async () => {
  const saved = await asMember(app, ada, (t) => t.auditEvent.create({ data: entry('org-a', 'organization.renamed') }));
  assert.deepEqual(saved.changedFields, ['name']);
  assert.ok(Math.abs(Date.now() - saved.createdAt) < 60000);
  const attempts = {
    change: (t) => t.auditEvent.updateMany({ data: { action: 'x' } }),
    erase: (t) => t.auditEvent.deleteMany(),
    'back-date': (t) => t.auditEvent.create({ data: { ...entry('org-a'), createdAt: new Date(0) } })
  };
  for (const [name, attempt] of Object.entries(attempts)) await assert.rejects(asMember(app, ada, attempt), denied, name);
  await assert.rejects(asMember(app, ada, (t) => t.auditEvent.create({ data: entry('org-b') })), /row-level security/i);

  // The login library may add entries (createMany, because it may not read them back).
  await login.auditEvent.createMany({ data: [entry('org-a', 'member.invited')] });
  for (const attempt of [login.auditEvent.findMany(), login.auditEvent.updateMany({ data: { action: 'x' } }), login.auditEvent.deleteMany()]) await assert.rejects(attempt, denied);
});

test('a business keeps at least one owner, whichever way the owner would go', async () => {
  const refused = /at least one owner/;
  const owner = { where: { id: 'member-ada' } };
  await assert.rejects(login.member.delete(owner), refused);
  await assert.rejects(login.member.update({ ...owner, data: { role: 'admin' } }), refused);
  await assert.rejects(login.member.update({ ...owner, data: { organizationId: 'org-b' } }), refused);
  assert.equal((await login.member.findUnique(owner)).role, 'owner');
});

test('with a second owner, one may go, but two leaving at the same moment cannot both succeed', async () => {
  const pool = connect(database.loginUrl, 4);
  await login.user.create({ data: { id: 'eve', name: 'Eve', email: 'eve@example.test' } });
  try {
    for (let round = 0; round < 10; round++) {
      await login.organization.create({ data: newBusiness({ id: `pair-${round}`, slug: `pair-${round}` }) });
      for (const userId of ['ben', 'eve']) await login.member.create({ data: { id: `${userId}-${round}`, organizationId: `pair-${round}`, userId, role: 'owner' } });
      const results = await Promise.allSettled(['ben', 'eve'].map((userId) => pool.member.delete({ where: { id: `${userId}-${round}` } })));
      assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
      assert.equal(await login.member.count({ where: { organizationId: `pair-${round}`, role: 'owner' } }), 1);
    }
  } finally {
    await pool.$disconnect();
  }
});

test('a change and its log entry are saved together or not at all', async () => {
  const count = () => asMember(app, ada, (t) => t.auditEvent.count());
  const before = await count();
  await login.organization.update({ where: { id: 'org-a' }, data: { name: 'New name' }, select: { id: true } });
  assert.equal(await count(), before + 1);
  await assert.rejects(login.$transaction(async (t) => {
    await t.organization.update({ where: { id: 'org-a' }, data: { name: 'Lost name' }, select: { id: true } });
    throw new Error('stopped');
  }), /stopped/);
  assert.equal(await count(), before + 1);
  await login.organization.update({ where: { id: 'org-a' }, data: { name: 'New name' }, select: { id: true } });
  assert.equal(await count(), before + 1, 'a change that changes nothing is not logged');
  // Without a log there is no change either.
  await database.setup.query('REVOKE INSERT ("actorType") ON "audit_event" FROM ai4smes_login');
  try {
    await assert.rejects(login.organization.update({ where: { id: 'org-a' }, data: { name: 'Unlogged' } }), denied);
    assert.equal((await login.organization.findUnique({ where: { id: 'org-a' } })).name, 'New name');
  } finally {
    await database.setup.query('GRANT INSERT ("actorType") ON "audit_event" TO ai4smes_login');
  }
});

test('nobody can delete a business or a person', async () => {
  for (const account of [login, app]) await assert.rejects(account.user.deleteMany({ where: { id: 'ben' } }), denied);
  for (const account of [login, app]) await assert.rejects(account.organization.deleteMany({ where: { id: 'org-b' } }), denied);
  await database.setup.query('ALTER TABLE "organization" NO FORCE ROW LEVEL SECURITY');
  try {
    await assert.rejects(database.setup.query(`DELETE FROM "organization" WHERE "id" = 'org-b'`), /foreign key|violates/i);
  } finally {
    await database.setup.query('ALTER TABLE "organization" FORCE ROW LEVEL SECURITY');
  }
  assert.equal(await login.organization.count({ where: { id: 'org-b' } }), 1);
});

test('a business needs a valid country and currency, and there is no default', async () => {
  await assert.rejects(login.$executeRaw`INSERT INTO "organization" ("id", "name", "slug") VALUES ('x', 'X', 'x')`, /null value/i);
  for (const values of [{ countryCode: 'Kenya' }, { countryCode: 'de' }, { currency: 'eur' }, { currency: 'E' }]) await assert.rejects(login.organization.create({ data: newBusiness(values) }), undefined, JSON.stringify(values));
  await assert.rejects(login.member.create({ data: { id: 'x', organizationId: 'org-a', userId: 'ben', role: 'superuser' } }), /member_role_known/);
});

test('60 simultaneous requests never mix businesses', async () => {
  const busy = connect(database.appUrl, 5);
  try {
    await Promise.all(Array.from({ length: 60 }, (_, i) => (i % 2 ? ada : ben)).map(async (who) => {
      const seen = await asMember(busy, who, (t) => t.auditEvent.findMany());
      assert.ok(seen.length > 0 && seen.every((e) => e.organizationId === who.organizationId));
    }));
  } finally {
    await busy.$disconnect();
  }
});

test('control: with the protection off, the same request sees both businesses', async () => {
  const businesses = () => asMember(app, ada, async (t) => new Set((await t.auditEvent.findMany()).map((e) => e.organizationId)).size);
  assert.equal(await businesses(), 1);
  await database.setup.query('ALTER TABLE "audit_event" DISABLE ROW LEVEL SECURITY');
  try {
    assert.ok((await businesses()) > 1);
  } finally {
    await database.setup.query('ALTER TABLE "audit_event" ENABLE ROW LEVEL SECURITY');
  }
});

test('a request waits its turn when the database is busy', async () => {
  // This account has one connection, and it is taken for longer than Prisma would wait by itself.
  const slow = asMember(app, ada, (t) => t.$queryRaw`SELECT pg_sleep(3)::text`);
  const waiting = asMember(app, ada, (t) => t.organization.count());
  await slow;
  assert.equal(await waiting, 1);
});
