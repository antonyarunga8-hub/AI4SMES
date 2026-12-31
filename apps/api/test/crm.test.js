import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
import { REQUESTS_PER_MINUTE } from '../dist/limit.js';
import { fromMinor, toMinor } from '../dist/money.js';
import { APP, browser, ok, refused } from './support/browser.js';
import { createTestDatabase } from './support/database.js';

const KINDS = ['companies', 'contacts', 'deals', 'tasks', 'notes'];
const NOBODY = '01900000-0000-7000-8000-000000000000';
const password = newPassword();
const sent = [];
let database;
let app;
let url;
let direct; // the business account, without the server in between
let ada; // owner of a bakery
let ben; // member of the bakery
let cleo; // owner of another business

async function register(name) {
  const person = browser(() => url);
  const email = `${name}@example.test`;
  ok(await person.auth('/sign-up/email', { name, email, password }));
  const link = new URL(sent.findLast((m) => m.to === email).text.match(/http\S+/)[0]);
  await person.get(link.pathname + link.search);
  person.id = ok(await person.auth('/sign-in/email', { email, password })).user.id;
  return Object.assign(person, { email, name });
}

/** Adds shortcuts for the records of one business. */
function workIn(person, organizationId) {
  const base = `/api/v1/businesses/${organizationId}`;
  return Object.assign(person, {
    organizationId,
    base,
    list: async (path) => ok(await person.get(`${base}/${path}`)),
    add: async (kind, values) => ok(await person.go('POST', `${base}/${kind}`, values), 201),
    try: (kind, values) => person.go('POST', `${base}/${kind}`, values),
    change: (kind, record, values) => person.go('PATCH', `${base}/${kind}/${record.id}`, { updatedAt: record.updatedAt, ...values })
  });
}

before(async () => {
  database = await createTestDatabase();
  app = await createApp({ appUrl: APP, secret: newPassword(), loginDatabaseUrl: database.loginUrl, appDatabaseUrl: database.appUrl, proxies: 1, send: async (m) => { sent.push(m); } });
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  direct = connect(database.appUrl, 2);
  [ada, ben, cleo] = [await register('ada'), await register('ben'), await register('cleo')];
  const create = async (person, name, countryCode, currency) => ok(await person.org('create', { name, slug: name, countryCode, currency })).id;
  workIn(ada, await create(ada, 'bakery', 'DE', 'EUR'));
  workIn(cleo, await create(cleo, 'studio', 'JP', 'JPY'));
  ok(await ada.org('invite-member', { email: ben.email, role: 'member', organizationId: ada.organizationId }));
  ok(await ben.org('accept-invitation', { invitationId: sent.findLast((m) => m.subject.includes('Join')).text.match(/invitation\?id=(\S+)/)[1] }));
  workIn(ben, ada.organizationId);
});

after(async () => {
  await direct?.$disconnect();
  await app?.close();
  await database?.stop();
});

test('amounts are exact in every currency and never rounded', () => {
  for (const [text, currency, minor, shown] of [['12.5', 'EUR', 1250n, '12.50'], ['0.07', 'USD', 7n, '0.07'], ['1500', 'JPY', 1500n, '1500'], ['1.234', 'KWD', 1234n, '1.234'], ['999999999999.99', 'KES', 99999999999999n, '999999999999.99'], ['0', 'UGX', 0n, '0']]) {
    assert.equal(toMinor(text, currency), minor);
    assert.equal(fromMinor(minor, currency), shown);
  }
  for (const [text, currency] of [['1.234', 'EUR'], ['1.5', 'JPY'], ['1,234', 'EUR'], ['-1', 'EUR'], ['1e3', 'EUR'], ['', 'EUR'], ['1.', 'EUR']]) assert.equal(toMinor(text, currency), undefined);
});

test('a customer from first contact to a won deal', async () => {
  const company = await ada.add('companies', { name: ' Hotel Adler ', website: 'hotel-adler.example', city: 'Bremen', countryCode: 'DE', phone: '' });
  assert.deepEqual([company.name, company.website, company.phone, company.organizationId], ['Hotel Adler', 'https://hotel-adler.example/', null, undefined]);
  const contact = await ben.add('contacts', { name: 'Eva Lang', email: 'Eva@Adler.example', phone: '+49 421 1234', companyId: company.id, source: 'Trade fair' });
  assert.equal(contact.email, 'eva@adler.example');
  let deal = await ben.add('deals', { name: 'Daily bread', amount: '1200.5', currency: 'EUR', companyId: company.id, contactId: contact.id, ownerId: ada.id, expectedClose: '2027-02-28' });
  assert.deepEqual([deal.stage, deal.amount, deal.currency, deal.expectedClose, deal.closedAt], ['discovery', '1200.50', 'EUR', '2027-02-28', null]);
  let task = await ada.add('tasks', { name: 'Send samples', dueOn: '2027-01-15', assigneeId: ben.id, dealId: deal.id });
  await ada.add('notes', { kind: 'call', text: 'Wants rye.\nCall again.', dealId: deal.id });

  const seen = await ada.list(`deals/${deal.id}`);
  assert.deepEqual([seen.company.name, seen.contact.name, seen.tasks[0].name, seen.notes[0].text, seen.notes[0].createdById], ['Hotel Adler', 'Eva Lang', 'Send samples', 'Wants rye.\nCall again.', ada.id]);
  assert.deepEqual((await ada.list(`companies/${company.id}`)).contacts.map((c) => c.name), ['Eva Lang']);
  assert.deepEqual((await ben.list('tasks?mine=1')).items.map((t) => [t.name, t.deal.name, t.dueOn]), [['Send samples', 'Daily bread', '2027-01-15']]);
  assert.equal((await ada.list('tasks?mine=1')).total, 0);

  task = ok(await ben.change('tasks', task, { done: true }));
  assert.ok(task.doneAt);
  assert.equal((await ben.list('tasks?mine=1')).total, 0);
  assert.equal((await ben.list('tasks?done=1')).total, 1);

  deal = ok(await ada.change('deals', deal, { stage: 'lost', lostReason: 'Price' }));
  assert.ok(deal.closedAt);
  deal = ok(await ada.change('deals', deal, { stage: 'won' }));
  assert.ok(deal.closedAt);
  assert.equal(deal.lostReason, null);
  deal = ok(await ada.change('deals', deal, { stage: 'negotiation' }));
  assert.equal(deal.closedAt, null);

  const log = ok(await ada.get('/api/business/activity')).filter((e) => /^(company|contact|deal|task|note)\./.test(e.action)).map((e) => `${e.actor} ${e.action}`);
  assert.deepEqual(log.reverse(), ['ada company.created', 'ben contact.created', 'ben deal.created', 'ada task.created', 'ada note.created', 'ben task.completed', 'ada deal.moved', 'ada deal.moved', 'ada deal.moved']);
});

test('the pipeline adds up exactly, per currency', async () => {
  await cleo.add('deals', { name: 'One', amount: '0.10', currency: 'EUR' });
  await cleo.add('deals', { name: 'Two', amount: '0.20', currency: 'EUR' });
  await cleo.add('deals', { name: 'Three', amount: '5000', currency: 'JPY' });
  await cleo.add('deals', { name: 'No amount yet' });
  const won = await cleo.add('deals', { name: 'Four', stage: 'won', amount: '7', currency: 'JPY' });
  assert.ok(won.closedAt);
  const stages = await cleo.list('pipeline?limit=2');
  assert.deepEqual(stages.map((s) => [s.stage, s.count, s.totals, s.deals.length]), [
    ['discovery', 4, [{ currency: 'EUR', amount: '0.30' }, { currency: 'JPY', amount: '5000' }], 2],
    ['qualified', 0, [], 0], ['negotiation', 0, [], 0], ['won', 1, [{ currency: 'JPY', amount: '7' }], 1], ['lost', 0, [], 0]
  ]);
});

test('another business can never see, change or link to a record', async () => {
  const mine = {};
  mine.companies = await ada.add('companies', { name: 'Secret GmbH' });
  mine.contacts = await ada.add('contacts', { name: 'Secret Person' });
  mine.deals = await ada.add('deals', { name: 'Secret deal' });
  mine.tasks = await ada.add('tasks', { name: 'Secret task' });
  mine.notes = await ada.add('notes', { kind: 'note', text: 'Secret note', companyId: mine.companies.id });
  for (const kind of KINDS) {
    // Through Ada's business, Cleo is no member. Through her own, the record does not exist.
    refused(await cleo.get(`${ada.base}/${kind}`), 403);
    refused(await cleo.get(`${ada.base}/${kind}/${mine[kind].id}`), 403);
    refused(await cleo.go('POST', `${ada.base}/${kind}`, { name: 'x' }), 403);
    refused(await cleo.go('PATCH', `${ada.base}/${kind}/${mine[kind].id}`, { archived: true, updatedAt: mine[kind].updatedAt }), 403);
    refused(await cleo.get(`${cleo.base}/${kind}/${mine[kind].id}`), 404);
    refused(await cleo.change(kind, mine[kind], { archived: true }), 404);
    assert.ok(!JSON.stringify(await cleo.list(kind)).includes('Secret'));
    assert.ok(!JSON.stringify(await cleo.list(`${kind}?search=Secret`)).includes('Secret'));
    refused(await browser(() => url).get(`${ada.base}/${kind}`), 401);
  }
  for (const path of ['pipeline', 'export/contacts.csv']) {
    refused(await cleo.get(`${ada.base}/${path}`), 403);
    refused(await browser(() => url).get(`${ada.base}/${path}`), 401);
  }
  for (const [field, kind] of [['companyId', 'companies'], ['contactId', 'contacts'], ['dealId', 'deals']]) {
    refused(await cleo.try('tasks', { name: 'x', [field]: mine[kind].id }), 400, 'INVALID_FIELD');
    refused(await cleo.try('notes', { kind: 'note', text: 'x', [field]: mine[kind].id }), 400, 'INVALID_FIELD');
  }
  refused(await cleo.try('deals', { name: 'x', ownerId: ada.id }), 400, 'INVALID_FIELD');

  // Without the server's checks, the database refuses as well.
  const own = { organizationId: cleo.organizationId, userId: cleo.id };
  const data = { ...own, name: 'x', createdById: cleo.id, userId: undefined };
  await assert.rejects(asMember(direct, own, (t) => t.deal.create({ data: { ...data, companyId: mine.companies.id } })), /foreign key/i);
  await assert.rejects(asMember(direct, own, (t) => t.deal.create({ data: { ...data, organizationId: ada.organizationId } })), /row-level security/i);
  assert.equal(await asMember(direct, own, (t) => t.company.count({ where: { id: mine.companies.id } })), 0);
  assert.equal((await asMember(direct, own, (t) => t.company.updateMany({ where: { id: mine.companies.id }, data: { name: 'Taken' } }))).count, 0);
  assert.equal(await direct.company.count(), 0, 'nothing without a chosen business');
  await assert.rejects(asMember(direct, own, (t) => t.note.deleteMany()), /permission denied/i);
});

test('wrong input is refused with the field it concerns', async () => {
  for (const [kind, values, code, field] of [
    ['contacts', {}, 'MISSING_FIELD', 'name'],
    ['contacts', { name: '   ' }, 'MISSING_FIELD', 'name'],
    ['contacts', { name: 'x'.repeat(201) }, 'INVALID_FIELD', 'name'],
    ['contacts', { name: 'a\0b' }, 'INVALID_FIELD', 'name'],
    ['contacts', { name: { contains: 'x' } }, 'INVALID_FIELD', 'name'],
    ['contacts', { name: 'x', email: 'not an email' }, 'INVALID_FIELD', 'email'],
    ['contacts', { name: 'x', phone: 'call me' }, 'INVALID_FIELD', 'phone'],
    ['contacts', { name: 'x', companyId: 'x' }, 'INVALID_FIELD', 'companyId'],
    ['contacts', { name: 'x', companyId: NOBODY }, 'INVALID_FIELD', 'companyId'],
    ['contacts', { name: 'x', organizationId: cleo.organizationId }, 'UNKNOWN_FIELD', 'organizationId'],
    ['contacts', { name: 'x', createdById: cleo.id }, 'UNKNOWN_FIELD', 'createdById'],
    ['contacts', { name: 'x', constructor: 'x' }, 'UNKNOWN_FIELD', 'constructor'],
    ['companies', { name: 'x', website: 'javascript:alert(1)' }, 'INVALID_FIELD', 'website'],
    ['companies', { name: 'x', countryCode: 'XX' }, 'INVALID_FIELD', 'countryCode'],
    ['deals', { name: 'x', stage: 'paid' }, 'INVALID_FIELD', 'stage'],
    ['deals', { name: 'x', amount: '5' }, 'MISSING_FIELD', 'currency'],
    ['deals', { name: 'x', currency: 'EUR' }, 'MISSING_FIELD', 'amount'],
    ['deals', { name: 'x', amount: '5.55', currency: 'JPY' }, 'INVALID_FIELD', 'amount'],
    ['deals', { name: 'x', amount: '-5', currency: 'EUR' }, 'INVALID_FIELD', 'amount'],
    ['deals', { name: 'x', amount: 5, currency: 'EUR' }, 'INVALID_FIELD', 'amount'],
    ['deals', { name: 'x', amount: '5', currency: 'QQQ' }, 'INVALID_FIELD', 'currency'],
    ['deals', { name: 'x', expectedClose: '2027-02-30' }, 'INVALID_FIELD', 'expectedClose'],
    ['notes', { kind: 'note', text: 'x' }, 'INVALID_FIELD', 'companyId'],
    ['notes', { kind: 'sent', text: 'x' }, 'INVALID_FIELD', 'kind']
  ]) assert.equal(refused(await ada.try(kind, values), 400, code).field, field);
  refused(await ada.go('POST', `${ada.base}/contacts`, [1]), 400, 'INVALID_BODY');
  refused(await ada.get(`${ada.base}/contacts/not-an-id`), 404, 'NOT_FOUND');
  refused(await ada.go('POST', `${ada.base}/contacts`, { name: 'x' }, { origin: 'https://evil.example' }), 403);
  // A business without an amount in it: cleared amounts leave no currency behind.
  const deal = await ada.add('deals', { name: 'x', amount: '5', currency: 'USD' });
  const cleared = ok(await ada.change('deals', deal, { amount: '', currency: 'USD' }));
  assert.deepEqual([cleared.amount, cleared.currency], [null, null]);
});

test('someone who may already be saved is pointed out', async () => {
  const first = await ada.add('contacts', { name: 'Omar Said', email: 'omar@example.test', phone: '+254 (711) 000-111' });
  for (const twin of [{ email: 'OMAR@example.test' }, { phone: '+254711000111' }]) {
    assert.deepEqual(refused(await ada.try('contacts', { name: 'O. Said', ...twin }), 409, 'DUPLICATE').existing, { id: first.id, name: 'Omar Said' });
  }
  await ada.add('contacts', { name: 'Omar Said' }); // the same name alone is no reason
  await ada.add('contacts', { name: 'Family phone', phone: '+254 711 000 111', allowDuplicate: true });
  await ada.add('companies', { name: 'Said Traders' });
  refused(await ada.try('companies', { name: 'SAID traders' }), 409, 'DUPLICATE');
  await cleo.add('contacts', { name: 'Omar Said', email: 'omar@example.test' }); // another business learns nothing
});

test('two people changing the same record do not overwrite each other', async () => {
  const record = await ada.add('companies', { name: 'Old name' });
  const answers = await Promise.all([ada.change('companies', record, { name: 'From Ada' }), ben.change('companies', record, { name: 'From Ben' })]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
  assert.equal(answers.find((a) => a.status === 409).json.code, 'CHANGED_MEANWHILE');
  const won = answers.find((a) => a.status === 200).json;
  assert.equal((await ada.list(`companies/${record.id}`)).name, won.name);
  refused(await ada.go('PATCH', `${ada.base}/companies/${record.id}`, { name: 'x' }), 400, 'MISSING_FIELD');
});

test('records are archived, not deleted, by their creator or a manager', async () => {
  let record = await ada.add('companies', { name: 'To archive' });
  refused(await ben.change('companies', record, { archived: true }), 403, 'NOT_ALLOWED');
  record = ok(await ada.change('companies', record, { archived: true }));
  assert.equal((await ada.list('companies?search=To archive')).total, 0);
  assert.equal((await ada.list('companies?search=To archive&archived=1')).total, 1);
  refused(await ada.change('companies', record, { name: 'x' }), 409, 'ARCHIVED');
  record = ok(await ada.change('companies', record, { archived: false }));
  assert.equal((await ada.list('companies?search=To archive')).total, 1);
  ok(await ben.change('contacts', await ben.add('contacts', { name: 'By Ben' }), { archived: true }));
  refused(await ada.go('DELETE', `${ada.base}/companies/${record.id}`, {}), 404);
});

test('long lists come in pages, and search treats every character literally', async () => {
  const own = { organizationId: cleo.organizationId, userId: cleo.id };
  await asMember(direct, own, (t) => t.contact.createMany({ data: Array.from({ length: 120 }, (_, n) => ({ organizationId: own.organizationId, createdById: own.userId, name: `Guest ${String(n).padStart(3, '0')}` })) }));
  const pages = [];
  for (const page of [1, 2, 3, 4]) pages.push(await cleo.list(`contacts?search=guest&page=${page}`));
  assert.deepEqual(pages.map((p) => p.items.length), [50, 50, 20, 0]);
  assert.equal(new Set(pages.flatMap((p) => p.items.map((c) => c.id))).size, 120);
  assert.equal(pages[0].total, 120);
  await cleo.add('contacts', { name: '100% cotton_shop' });
  for (const [words, total] of [['100%', 1], ['%', 1], ['_', 1], ['\\', 0], ["'; DROP TABLE", 0]]) assert.equal((await cleo.list(`contacts?search=${encodeURIComponent(words)}`)).total, total, words);
  assert.equal((await cleo.list('contacts?page=-5')).page, 1);
});

test('the currency is fixed after the first amount, the country is not', async () => {
  const id = ok(await ada.org('create', { name: 'New', slug: 'new', countryCode: 'KE', currency: 'KES' })).id;
  const update = (data) => ada.org('update', { organizationId: id, data });
  const base = `/api/v1/businesses/${id}`;
  ok(await ada.go('POST', `${base}/deals`, { name: 'No amount' }), 201);
  ok(await update({ currency: 'USD' }));
  assert.equal(ok(await ada.get('/api/business')).currencyFixed, false);
  ok(await ada.go('POST', `${base}/deals`, { name: 'Amount', amount: '10', currency: 'EUR' }), 201);
  assert.equal(ok(await ada.get('/api/business')).currencyFixed, true);
  refused(await update({ name: 'Newer', currency: 'KES' }), 400, 'CURRENCY_FIXED');
  ok(await update({ name: 'Newer', countryCode: 'UG', currency: 'USD' }));
  const login = connect(database.loginUrl, 1);
  try {
    await assert.rejects(login.organization.update({ where: { id }, data: { currency: 'KES' } }), /fixed once an amount/);
  } finally {
    await login.$disconnect();
  }
  ok(await ada.org('set-active', { organizationId: ada.organizationId }));
});

test('owners and admins can export, and a spreadsheet runs nothing', async () => {
  await ada.add('contacts', { name: '=1+1', jobTitle: 'Says "hi", often', phone: '+44 20 1234' });
  refused(await ben.get(`${ada.base}/export/contacts.csv`), 403, 'NOT_ALLOWED');
  refused(await ada.get(`${ada.base}/export/secrets.csv`), 404);
  const file = await ada.get(`${ada.base}/export/contacts.csv`);
  assert.match(file.headers.get('content-type'), /^text\/csv/);
  assert.match(file.json, /^\uFEFF?name,jobTitle,email,phone,source,company,createdAt\r\n/);
  assert.match(file.json, /\r\n'=1\+1,"Says ""hi"", often",,\+44 20 1234,,,20/);
  assert.match(file.json, /\r\nEva Lang,,eva@adler\.example,\+49 421 1234,Trade fair,Hotel Adler,20/);
  assert.match((await ada.get(`${ada.base}/export/deals.csv`)).json, /\r\nDaily bread,negotiation,1200\.50,EUR,2027-02-28,/);
});

test('each role can do exactly what it should', async () => {
  const members = async () => ok(await ada.get('/api/business')).members;
  const become = async (role) => {
    const { id } = (await members()).find((m) => m.userId === ben.id);
    ok(await ada.org('update-member-role', { organizationId: ada.organizationId, memberId: id, role }));
  };
  const company = await ada.add('companies', { name: 'Role test' });
  const mine = await ben.add('companies', { name: 'Added by Ben' });
  const tries = {
    see: () => ben.get(`${ada.base}/companies/${company.id}`),
    add: () => ben.try('notes', { kind: 'note', text: 'Hello', companyId: company.id }),
    change: async () => ben.change('companies', await ada.list(`companies/${company.id}`), { city: 'Kiel' }),
    archiveOwn: async () => ben.change('companies', await ada.list(`companies/${mine.id}`), { archived: false }),
    archive: async () => ben.change('companies', await ada.list(`companies/${company.id}`), { archived: false }),
    export: () => ben.get(`${ada.base}/export/companies.csv`),
    // An empty list is refused as wrong input only if the role is allowed to import.
    import: () => ben.go('POST', `${ada.base}/import/demo-leads`, { leads: [] }),
    finance: () => ben.get(`${ada.base}/invoices`),
    write: () => ben.try('content', { kind: 'question', title: 'Open?', body: 'Yes.' }),
    approve: async () => { const item = ok(await ada.go('POST', `${ada.base}/content`, { kind: 'question', title: 'Open?', body: 'Yes.' }), 201); return ben.go('POST', `${ada.base}/content/${item.id}/approve`, { updatedAt: item.updatedAt }); },
    // An empty request is refused as wrong input only if the role is allowed to change the website.
    website: () => ben.go('PUT', `${ada.base}/site`, {}),
    suppliers: () => ben.get(`${ada.base}/export/suppliers.csv`),
    log: () => ben.get('/api/business/activity'),
    invite: () => ben.org('invite-member', { organizationId: ada.organizationId, email: 'guest@example.test', role: 'viewer' }),
    promote: async () => ben.org('update-member-role', { organizationId: ada.organizationId, memberId: (await members()).find((m) => m.userId === ben.id).id, role: 'owner' }),
    rename: () => ben.org('update', { organizationId: ada.organizationId, data: { name: 'bakery' } })
  };
  const sells = ['see', 'add', 'change', 'archiveOwn', 'archive', 'export', 'import'];
  const works = ['see', 'add', 'change', 'archiveOwn'];
  const expected = { viewer: ['see'], member: [...works, 'write'], sales_manager: [...sells, 'write'], finance_manager: [...works, 'finance', 'write', 'suppliers'], marketing_manager: [...works, 'write', 'approve', 'website'], purchasing_manager: [...works, 'write', 'suppliers'], admin: [...sells, 'finance', 'write', 'approve', 'website', 'suppliers', 'log', 'invite', 'rename'] };
  ok(await ben.org('set-active', { organizationId: ada.organizationId }));
  for (const [role, allowed] of Object.entries(expected)) {
    await become(role);
    const done = [];
    for (const [name, attempt] of Object.entries(tries)) {
      const { status, json } = await attempt();
      if (status < 300 || json.code === 'INVALID_BODY' || json.field === 'online') done.push(name);
      else assert.ok([400, 403].includes(status), `${role} ${name}: ${status} ${JSON.stringify(json)}`);
    }
    assert.deepEqual(done, allowed, role);
  }
  refused(await ada.org('update-member-role', { organizationId: ada.organizationId, memberId: (await members()).find((m) => m.userId === ben.id).id, role: 'boss' }), 400);

  // Even without the server's own check, the database refuses a viewer.
  await become('viewer');
  assert.deepEqual(ok(await ben.get('/api/business')).can, []);
  const viewer = { organizationId: ada.organizationId, userId: ben.id };
  const row = { organizationId: ada.organizationId, createdById: ben.id, name: 'Sneaky' };
  for (const model of ['company', 'contact', 'deal', 'task']) await assert.rejects(asMember(direct, viewer, (t) => t[model].create({ data: row })), /row-level security/, model);
  await assert.rejects(asMember(direct, viewer, (t) => t.note.create({ data: { organizationId: row.organizationId, createdById: ben.id, kind: 'note', text: 'x', companyId: company.id } })), /row-level security/);
  for (const model of ['company', 'contact', 'deal', 'task']) await assert.rejects(asMember(direct, viewer, (t) => t[model].updateMany({ data: { name: 'Sneaky' } })), /row-level security/, model);
  await become('member');
});

test('someone who is removed loses access at once', async () => {
  const member = ok(await ada.get('/api/business')).members.find((m) => m.userId === ben.id);
  ok(await ada.org('remove-member', { organizationId: ada.organizationId, memberIdOrEmail: member.id }));
  refused(await ben.get(`${ada.base}/contacts`), 403);
  assert.equal((await ada.list('contacts?search=Eva')).items[0].createdById, ben.id, 'what they entered stays');
});

test('one person cannot flood the server, and nobody else is held up', async () => {
  const [dora, emil] = [await register('dora'), await register('emil')];
  const base = `/api/v1/businesses/${ok(await dora.org('create', { name: 'Flood', slug: 'flood', countryCode: 'DE', currency: 'EUR' })).id}`;
  // The browser helper uses a new address for every request, and that does not help. Wrong requests count too.
  const paths = ['/api/business', `${base}/companies`, `${base}/nothing`, `${base}/finance/summary`, `${ada.base}/companies`];
  let [sent, stopped] = [0, undefined];
  // The count may start again once on the way.
  while (!stopped && sent < 2 * REQUESTS_PER_MINUTE + 20) {
    const answers = await Promise.all(Array.from({ length: 10 }, (_, n) => dora.get(paths[n % paths.length])));
    sent += answers.length;
    stopped = answers.find((answer) => answer.status === 429);
    assert.ok(answers.every((answer) => answer.status < 500));
  }
  refused(stopped, 429, 'TOO_MANY');
  // Addresses that do not exist are not counted.
  assert.ok(sent > REQUESTS_PER_MINUTE, `stopped after ${sent}`);
  const wait = Number(stopped.headers.get('retry-after'));
  assert.ok(wait >= 1 && wait <= 60, `wait ${wait}`);
  refused(await emil.get(`${base}/companies`), 403);
  ok(await ada.get(`${ada.base}/companies`));
  // The host's health check has no person.
  ok(await browser(() => url).get('/api/health'));
});

test('leads from the demo are added once, completely, and with the chosen currency', async () => {
  const id = ok(await ada.org('create', { name: 'Imported', slug: 'imported', countryCode: 'KE', currency: 'KES' })).id;
  const base = `/api/v1/businesses/${id}`;
  const send = (leads, person = ada) => person.go('POST', `${base}/import/demo-leads`, { leads });
  const lead = (n, values) => ({ key: `demo|${n}|x`, company: 'Mia Ltd', contact: 'Mia', phone: '+254 700 000 001', city: 'Kisumu', source: 'Referral', stage: 'discovery', amount: '1000', currency: 'UGX', ...values });

  refused(await send([lead(1)], cleo), 403);
  refused(await send([]), 400);
  refused(await send(Array.from({ length: 51 }, (_, n) => lead(n))), 400);
  // One wrong lead stops its whole batch.
  refused(await send([lead(1), lead(2, { currency: '' })]), 400, 'MISSING_FIELD');
  refused(await send([lead(1), lead(2, { amount: '1.5' })]), 400, 'INVALID_FIELD');
  assert.equal(ok(await ada.get(`${base}/companies`)).total, 0);

  const leads = [lead(1), lead(2, { company: 'mia ltd', stage: 'won', amount: '', currency: '' }), lead(3, { company: 'Other', contact: '', phone: 'ask Mia', city: 'Nakuru' }), lead(1)];
  assert.deepEqual(ok(await send(leads), 201), { added: 3, skipped: 1 });
  assert.deepEqual(ok(await send(leads), 201), { added: 0, skipped: 4 });
  assert.deepEqual(ok(await ada.get(`${base}/companies`)).items.map((c) => [c.name, c.city]), [['Mia Ltd', 'Kisumu'], ['Other', 'Nakuru']]);
  assert.equal(ok(await ada.get(`${base}/contacts`)).total, 1);
  const deals = ok(await ada.get(`${base}/deals`)).items.reverse();
  assert.deepEqual(deals.map((d) => [d.stage, d.amount, d.currency, d.importKey]), [['discovery', '1000', 'UGX', undefined], ['won', null, null, undefined], ['discovery', '1000', 'UGX', undefined]]);
  assert.match(ok(await ada.get(`${base}/deals/${deals[2].id}`)).notes[0].text, /Phone as written there: ask Mia/);
});
