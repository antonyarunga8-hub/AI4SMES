import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { APP, browser, ok, refused } from './support/browser.js';
import { createTestDatabase } from './support/database.js';

const password = newPassword();
const sent = [];
let database;
let app;
let url;
let ada; // owner
let ben; // member of the same business
let cleo; // owner of another business

async function register(name) {
  const person = browser(() => url);
  const email = `${name}@example.test`;
  ok(await person.auth('/sign-up/email', { name, email, password }));
  const link = new URL(sent.findLast((m) => m.to === email).text.match(/http\S+/)[0]);
  await person.get(link.pathname + link.search);
  person.id = ok(await person.auth('/sign-in/email', { email, password })).user.id;
  return Object.assign(person, { email });
}
const own = async (person, name) => { person.organizationId = ok(await person.org('create', { name, slug: name, countryCode: 'DE', currency: 'EUR' })).id; };
const at = (path, to = ada) => `/api/v1/businesses/${to.organizationId}/${path}`;
const add = (kind, values, person = ada) => person.go('POST', at(kind), values);
const role = async (name) => {
  const { members } = ok(await ada.get('/api/business'));
  ok(await ada.org('update-member-role', { memberId: members.find((member) => member.userId === ben.id).id, role: name, organizationId: ada.organizationId }));
};

before(async () => {
  database = await createTestDatabase();
  app = await createApp({ appUrl: APP, secret: newPassword(), loginDatabaseUrl: database.loginUrl, appDatabaseUrl: database.appUrl, proxies: 1, send: async (m) => { sent.push(m); } });
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  [ada, ben, cleo] = [await register('ada'), await register('ben'), await register('cleo')];
  await own(ada, 'bakery');
  await own(cleo, 'studio');
  ok(await ada.org('invite-member', { email: ben.email, role: 'member', organizationId: ada.organizationId }));
  ok(await ben.org('accept-invitation', { invitationId: sent.findLast((m) => m.subject.includes('Join')).text.match(/invitation\?id=(\S+)/)[1] }));
});

after(async () => {
  await app?.close();
  await database?.stop();
});

const ordered = async (from, values) => {
  const bought = await priced(await buy(), from, '100', values);
  const chosen = ok(await step(bought, 'choose', { quoteId: quoteOf(bought, from).id }), 201);
  return ok(await step(ok(await step(chosen, 'approve'), 201), 'order'), 201);
};
const budget = async (values, person = ada) => add('purchase-budgets', { name: 'Ingredients', startsOn: '2026-01-01', endsOn: '2026-12-31', amount: '500.00', currency: 'EUR', ...values }, person);
const load = async (path, person = ada) => ok(await person.get(at(path)));
const money = ({ planned, ordered: bought, left, others }) => [planned, bought, left, others];

const send = (kind, rows, person = ada, to = ada) => person.go('POST', at(`import/${kind}`, to), { rows });
const list = async (kind) => ok(await ada.get(at(kind)));

test('a list of companies is checked first, and then saved once', async () => {
  const old = ok(await add('companies', { name: 'North Mill', email: 'hello@mill.example', city: 'Kiel' }), 201);
  const rows = [
    { name: 'Berg Foods', website: 'berg.example', email: 'Info@Berg.example', phone: '+49 30 123456', city: 'Berlin', countryCode: 'DE' },
    { name: 'north MILL', city: 'Hamburg' },
    { name: 'Another name', email: 'HELLO@mill.example' },
    { name: 'berg foods' },
    { name: 'Lagos Prints', email: 'no address', phone: '2.5E+11', countryCode: 'Germany' },
    { name: '', city: 'Nairobi' },
    { name: "50% O'Neil_\\ \"Söhne\"", city: null }
  ];
  const { items } = ok(await send('companies/check', rows), 201);
  const mill = { id: old.id, name: 'North Mill' };
  assert.deepEqual(items.map(({ same }) => same), [null, mill, mill, { row: 0 }, null, null, null]);
  assert.deepEqual(items.map(({ problems }) => problems), [[], [], [], [], ['email', 'phone', 'countryCode'], ['name'], []]);
  assert.equal((await list('companies')).total, 1);

  // A row that cannot be used does not stand in the way of a correct one.
  const again = ok(await send('companies/check', [{ name: 'Twice', phone: 'x' }, { name: 'Twice' }, { name: 'Twice' }]), 201).items;
  assert.deepEqual(again.map((item) => item.same), [null, null, { row: 1 }]);

  // One wrong row stops everything.
  refused(await send('companies', rows), 400, 'INVALID_FIELD');
  assert.equal((await list('companies')).total, 1);
  const good = rows.filter((_, n) => ![4, 5].includes(n));
  assert.deepEqual(ok(await send('companies', good), 201), { added: 2, skipped: 3, companies: 0 });
  assert.deepEqual(ok(await send('companies', good), 201), { added: 0, skipped: 5, companies: 0 });
  const saved = (await list('companies')).items;
  assert.equal(saved.length, 3);
  const berg = saved.find(({ name }) => name === 'Berg Foods');
  assert.deepEqual([berg.email, berg.website, berg.city, berg.countryCode, berg.createdById], ['info@berg.example', 'https://berg.example/', 'Berlin', 'DE', ada.id]);
  // What was there is not changed.
  assert.equal(saved.find(({ id }) => id === old.id).city, 'Kiel');
});

test('contacts find their company, and colleagues may share a number', async () => {
  const rows = [
    { name: 'Eva Lang', company: 'BERG foods', phone: '030 111', jobTitle: 'Buyer', source: 'Fair' },
    { name: 'Tom Lang', company: 'New Company', phone: '030 111' },
    { name: 'eva lang', phone: '030-111' },
    { name: 'Mia', company: 'new company' },
    { name: 'Mia', company: 'New Company' },
    { name: 'Mia' },
    { name: 'Mia', email: 'mia@example.test' }
  ];
  const { items } = ok(await send('contacts/check', rows), 201);
  assert.deepEqual(items.map(({ same }) => same), [null, null, { row: 0 }, null, { row: 3 }, null, null]);
  assert.deepEqual(ok(await send('contacts', rows), 201), { added: 5, skipped: 2, companies: 1 });
  const { items: saved } = await list('contacts');
  const company = (name) => saved.find((contact) => contact.name === name).company?.name;
  assert.deepEqual([company('Eva Lang'), company('Tom Lang')], ['Berg Foods', 'New Company']);
  assert.deepEqual(ok(await send('contacts', rows), 201), { added: 0, skipped: 7, companies: 0 });
  refused(await send('contacts', [{ name: 'X', companyId: 'x' }]), 400, 'UNKNOWN_FIELD');
  refused(await send('contacts', [{ name: 5 }]), 400, 'INVALID_FIELD');
  refused(await send('contacts', ['x']), 400);
});

test('only those who manage records import, and only into their own business', async () => {
  const rows = [{ name: 'Secret' }];
  for (const path of ['companies', 'contacts', 'companies/check', 'contacts/check']) {
    refused(await send(path, rows, cleo), 403);
    await role('member');
    refused(await send(path, rows, ben), 403);
  }
  await role('sales_manager');
  ok(await send('companies', rows, ben), 201);
  // The other business does not find it.
  assert.deepEqual(ok(await send('companies/check', rows, cleo, cleo), 201).items, [{ problems: [], same: null }]);
  for (const kind of ['suppliers', 'constructor', 'deals/check']) refused(await send(kind, rows), 404);
});

test('a thousand rows fit, more do not, and two imports at once add nothing twice', async () => {
  const before = (await list('contacts')).total;
  const rows = Array.from({ length: 1000 }, (_, n) => ({ name: `Person ${n} ${'x'.repeat(150)}`, email: `p${n}@example.test`, company: `Company ${n % 300} ${'y'.repeat(150)}`, jobTitle: 'z'.repeat(90) }));
  assert.ok(JSON.stringify({ rows }).length > 400_000);
  refused(await send('contacts', [...rows, { name: 'One more' }]), 400, 'INVALID_BODY');
  refused(await send('contacts', []), 400);
  assert.equal(ok(await send('contacts/check', rows), 201).items.filter(({ same }) => same).length, 0);
  const results = (await Promise.all([send('contacts', rows), send('contacts', rows)])).map((answer) => ok(answer, 201));
  assert.deepEqual(results.map(({ added }) => added).sort(), [0, 1000]);
  assert.equal(results.reduce((sum, { companies }) => sum + companies, 0), 300);
  assert.equal((await list('contacts')).total, before + 1000);
  assert.equal((await send('contacts', [{ name: 'x'.repeat(1_000_000) }])).status, 413);
  // Everywhere else the small limit stays.
  assert.equal((await add('companies', { name: 'x'.repeat(100_000) })).status, 413);
});
