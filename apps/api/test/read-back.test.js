import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { request as send } from 'node:http';
import pg from 'pg';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
import { TABLES } from '../dist/everything.js';
import { Prisma } from '../dist/generated/client.js';
import { COLUMNS, NOT_READ } from '../dist/read-back.js';
import { carryOutAll } from '../dist/reminders.js';
import { Packed, Zip, unzip } from '../dist/zip.js';
import { APP, browser, ok, refused } from './support/browser.js';
import { createTestDatabase } from './support/database.js';

const password = newPassword();
const sent = [];
let database;
let admin; // the administrator of the test database, who sees every row
let app;
let url;
let direct; // the business account, without the server in between
let ada; // owner of every business here but one
let ben; // member of the first business and the next ones
let dora; // member of the first business only
let cleo; // owner of another business
let original; // the download of the first business

async function register(name) {
  const person = browser(() => url);
  const email = `${name}@example.test`;
  ok(await person.auth('/sign-up/email', { name, email, password }));
  const link = new URL(sent.findLast((m) => m.to === email).text.match(/http\S+/)[0]);
  await person.get(link.pathname + link.search);
  person.id = ok(await person.auth('/sign-in/email', { email, password })).user.id;
  return Object.assign(person, { email });
}
let names = 0;
/** Ada starts another business and works in it from then on. */
const startBusiness = async (person = ada, countryCode = 'DE', currency = 'EUR') => {
  names += 1;
  person.organizationId = ok(await person.org('create', { name: `Shop ${names}`, slug: `shop-${names}`, countryCode, currency })).id;
  return person.organizationId;
};
async function join(person, role) {
  ok(await ada.org('invite-member', { email: person.email, role, organizationId: ada.organizationId }));
  ok(await person.org('accept-invitation', { invitationId: sent.findLast((m) => m.to === person.email && m.subject.includes('Join')).text.match(/invitation\?id=(\S+)/)[1] }));
}
const at = (path, business = ada.organizationId) => `/api/v1/businesses/${business}/${path}`;
const add = async (kind, values, person = ada) => ok(await person.go('POST', at(kind), values), 201);
const act = async (kind, item, step, values, person = ada) => ok(await person.go('POST', at(`${kind}/${item.id}/${step}`), { updatedAt: item.updatedAt, ...values }), 201);
const change = async (kind, item, values) => ok(await ada.go('PATCH', at(`${kind}/${item.id}`), { updatedAt: item.updatedAt, ...values }));
const upload = async (kind, query, data, person = ada) => ok(await person.go('POST', `${at(kind)}?${new URLSearchParams(query)}`, data, { 'content-type': 'application/octet-stream' }), 201);
const PDF = Buffer.from('%PDF-1.7\nPaper\n%%EOF\n');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const day = (n = 0) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function download(person = ada) {
  const response = await fetch(url + at('everything/download', person.organizationId), { headers: { cookie: [...person.cookies].map(([name, value]) => `${name}=${value}`).join('; ') } });
  assert.equal(response.status, 200);
  return Buffer.from(await response.arrayBuffer());
}
const readBack = (file, { path = '', person = ada, business = ada.organizationId } = {}) => person.go('POST', at(`everything/read${path}`, business), file, { 'content-type': 'application/octet-stream' });
const contents = async (file) => Object.fromEntries(await Promise.all([...unzip(file)].map(async ([name, entry]) => [name, await entry.read()])));
/** Packs files into a zip, as the download does. */
async function pack(files) {
  const out = new PassThrough();
  const parts = [];
  out.on('data', (part) => parts.push(part));
  const zip = new Zip(out, new Date());
  for (const [name, data] of Object.entries(files)) {
    if (!/^data\//.test(name)) { await zip.add(name, data); continue; }
    const packed = new Packed();
    await packed.add(data.toString());
    await zip.add(name, await packed.end());
  }
  await zip.end();
  return Buffer.concat(parts);
}
/** The same download with one change in the records of one kind. */
async function forged(kind, edit, file = original) {
  const files = await contents(file);
  const rows = JSON.parse(files[`data/${kind}.json`] ?? '[]');
  files[`data/${kind}.json`] = Buffer.from(JSON.stringify(edit(rows) ?? rows));
  return pack(files);
}
const count = async (business = ada.organizationId) => {
  let sum = 0;
  for (const { model } of Object.values(TABLES)) {
    if (['organization', 'member', 'auditEvent'].includes(model)) continue;
    const name = tableOf(model);
    sum += (await admin.query(`SELECT count(*)::int AS n FROM "${name}" WHERE "organizationId" = $1`, [business])).rows[0].n;
  }
  return sum;
};
const tableOf = (model) => model.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

before(async () => {
  database = await createTestDatabase();
  admin = new pg.Client({ connectionString: database.adminUrl });
  await admin.connect();
  app = await createApp({ appUrl: APP, secret: newPassword(), loginDatabaseUrl: database.loginUrl, appDatabaseUrl: database.appUrl, proxies: 1, send: async (m) => { sent.push(m); } });
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  direct = connect(database.appUrl, 2);
  [ada, ben, dora, cleo] = [await register('ada'), await register('ben'), await register('dora'), await register('cleo')];
  await startBusiness(cleo);
  await startBusiness(ada, 'KE', 'KES');
  await join(ben, 'admin');
  await join(dora, 'member');
});

after(async () => {
  await direct?.$disconnect();
  await app?.close();
  await admin?.end();
  await database?.stop();
});

test('every column is read, and every trigger rests', async () => {
  assert.deepEqual([...Object.keys(COLUMNS), ...NOT_READ].sort(), Object.keys(TABLES).sort());
  const enums = Object.fromEntries(Object.entries(Prisma).filter(([name]) => name.endsWith('ScalarFieldEnum')).map(([name, fields]) => [name.replace('ScalarFieldEnum', '').toLowerCase(), Object.keys(fields)]));
  for (const [kind, columns] of Object.entries(COLUMNS)) {
    const all = enums[TABLES[kind].model.toLowerCase()].filter((name) => name !== 'organizationId' && name !== 'data');
    assert.deepEqual(Object.keys(columns).sort(), all.sort(), kind);
  }
  const triggers = async () => (await database.setup.query(`
    SELECT c.relname || ' ' || t.tgname AS name FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND NOT t.tgisinternal AND pg_get_triggerdef(t.oid) !~ 'WHEN \\(.*NOT reading_back\\(\\)' ORDER BY 1`)).rows.map(({ name }) => name);
  assert.deepEqual(await triggers(), ['invitation log_change', 'member keep_an_owner', 'member log_change', 'organization keep_currency', 'organization log_change']);
});

/** One of everything, with the states that only come about step by step. */
async function fillBusiness() {
  const line = (values) => ({ description: 'Bread', quantity: '2.5', unitPrice: '100.10', taxRate: '16', ...values });
  const paper = { customerName: 'Müller & Söhne', currency: 'KES', lines: [line(), line({ description: 'Discount', quantity: '1', unitPrice: '-10', taxRate: '0' })] };
  const campaign = await add('campaigns', { name: 'Spring', startsOn: '2026-03-01', endsOn: '2026-04-01', budget: '5000', currency: 'KES', ownerId: ben.id });
  const [mill, farm] = [await add('suppliers', { name: 'Mill', website: 'mill.example.com', countryCode: 'KE', checkedOn: '2026-01-05', checkNote: 'Visit' }), await add('suppliers', { name: 'Farm' }, dora)];
  const [company, twin] = [await add('companies', { name: 'Müller & Söhne', email: 'a@example.test', website: 'https://example.com/a?b=c' }), await add('companies', { name: 'Muller' })];
  const contact = await add('contacts', { name: 'Erika', phone: '+254 700 000 000', companyId: twin.id }, dora);
  const deal = await add('deals', { name: 'Bread', stage: 'won', amount: '1250.50', currency: 'KES', companyId: twin.id, campaignId: campaign.id, ownerId: dora.id }, dora);
  await add('deals', { name: 'No amount', stage: 'discovery' });
  const task = await add('tasks', { name: 'Call', dueOn: '2026-05-01', assigneeId: dora.id, contactId: contact.id });
  await change('tasks', task, { done: true });
  await add('notes', { kind: 'call', text: 'Line one\nLine "two"', dealId: deal.id }, ben);
  await act('companies', company, 'merge', { fromId: twin.id, fromUpdatedAt: twin.updatedAt, take: [] });

  const [photo, menu] = [await upload('files', { name: 'Brot.png', description: 'A loaf' }, PNG, ben), await upload('files', { name: 'Menü: a/b.pdf' }, PDF)];
  await upload('documents', { companyId: company.id, kind: 'contract', name: 'Contract.pdf', validUntil: '2028-01-01' }, PDF, dora);
  await upload('documents', { supplierId: mill.id, kind: 'certificate', name: 'Paper', note: 'Checked' }, PNG);

  ok(await ada.go('PATCH', at('finance/settings'), { sellerName: 'Bakery', sellerAddress: 'Road 1\nNairobi', taxName: 'VAT', numberPrefix: 'B-', nextNumber: '40' }));
  const draft = await add('invoices', { ...paper, companyId: company.id, issuedOn: '2026-12-01', dueOn: '2026-12-31' });
  let invoice = await act('invoices', draft, 'issue');
  invoice = await act('invoices', invoice, 'payments', { amount: '200', paidOn: '2026-12-05', method: 'mobile_money', reference: 'QX1' });
  invoice = await act('invoices', invoice, 'payments', { amount: '50', paidOn: '2026-12-06', method: 'cash' });
  invoice = ok(await ada.go('POST', at(`invoices/${invoice.id}/payments/${invoice.payments[1].id}/cancel`), { updatedAt: invoice.updatedAt }), 201);
  invoice = await act('invoices', invoice, 'credit-notes', { whole: 'yes', issuedOn: '2026-12-10', reason: 'Returned' });
  await act('invoices', invoice, 'refunds', { amount: '30', paidOn: '2026-12-11', method: 'cash' });
  await act('invoices', await act('invoices', await add('invoices', { ...paper, currency: 'JPY', lines: [line({ unitPrice: '1000' })], issuedOn: '2026-12-01', dueOn: '2026-12-31' }), 'issue'), 'void', { reason: 'Mistake' });
  await act('recurring-invoices', await add('recurring-invoices', { ...paper, every: '1', unit: 'month', startsOn: day(), dueInDays: '14' }), 'start');
  let quote = await act('offers', await add('offers', { ...paper, issuedOn: '2026-11-01', validUntil: '2026-12-01', dealId: deal.id }), 'issue');
  quote = await act('offers', quote, 'accept', { decidedOn: '2026-11-05' });
  await act('offers', quote, 'invoice', { issuedOn: '2026-11-06', dueOn: '2026-12-06' });
  await add('offers', { ...paper, issuedOn: '2026-11-01', validUntil: '2026-12-01' });

  const budget = await add('purchase-budgets', { name: 'Flour', startsOn: '2026-01-01', endsOn: '2026-12-31', amount: '9000', currency: 'KES' });
  let bought = await add('purchases', { name: 'Flour', neededOn: '2026-02-01', items: [{ description: 'Rye', quantity: '50', unit: 'kg' }, { description: 'Bags', quantity: '5' }] }, dora);
  bought = await act('purchases', bought, 'quotes', { supplierId: mill.id, askedOn: '2026-01-02' });
  bought = await act('purchases', bought, 'quotes', { supplierId: farm.id, askedOn: '2026-01-02' });
  const of = ({ id }) => bought.quotes.find((one) => one.supplierId === id).id;
  bought = await act('purchases', bought, `quotes/${of(mill)}/answer`, { outcome: 'price', answeredOn: '2026-01-03', amount: '4000', currency: 'KES', deliverOn: '2026-02-01' });
  bought = await act('purchases', bought, `quotes/${of(farm)}/answer`, { outcome: 'declined', answeredOn: '2026-01-03' });
  bought = await act('purchases', bought, 'choose', { quoteId: of(mill) });
  bought = await act('purchases', bought, 'budget', { budgetId: budget.id });
  bought = await act('purchases', bought, 'approve');
  bought = await act('purchases', bought, 'order');
  await act('purchases', bought, 'deliveries', { arrivedOn: '2026-02-02', complete: 'yes', note: 'All there' });
  await add('purchases', { name: 'Only an idea', items: [{ description: 'Oven', quantity: '1' }] });
  await add('expenses', { name: 'Rye flour', amount: '4000', tax: '551.72', currency: 'KES', spentOn: '2026-02-03', category: 'goods', purchaseId: bought.id, campaignId: campaign.id });

  const body = `We bake.\n\n![A loaf](${photo.id})\n\n[Menu](${menu.id})`;
  const first = await add('content', { kind: 'page', title: 'Über uns', body: 'Old words' }, ben);
  let page = await act('content', await change('content', first, { body, tags: 'bread, rolls' }), 'approve');
  ok(await ada.go('PUT', at('site'), { address: 'bakery', name: 'Bakery', description: 'Bread', language: 'en', online: true }));
  page = await act('content', page, 'publish');
  ok(await ada.go('PUT', at('site'), { address: 'bakery', name: 'Bakery', description: 'Bread', language: 'en', online: true, homeId: page.id, updatedAt: ok(await ada.get(at('site'))).site.updatedAt }));
  await act('content', await act('content', await add('content', { kind: 'question', title: 'Open?', body: 'Yes' }), 'approve'), 'schedule', { publishAt: '2027-12-01T09:00:00Z' });
  await add('plans', { startsOn: '2031-01-06', weekdays: [1], channels: ['instagram'] });
  const post = await act('posts', await add('posts', { name: 'Loaf', channel: 'instagram', format: 'image', text: 'Fresh', images: [photo.id], campaignId: campaign.id, plannedOn: '2026-03-02', plannedTime: '09:30' }, dora), 'approve');
  const posted = await act('posts', post, 'posted', { postedOn: '2026-03-02', postedLink: 'https://example.com/p/1' }, ben);
  await act('posts', posted, 'results', { reach: '100', clicks: '3', measuredOn: '2026-03-09' });
  await act('automations', await add('automations', { trigger: 'deal_won', days: '0', taskName: 'Say thank you', older: true, assigneeId: dora.id }), 'start');
  await carryOutAll(direct);
  await asMember(direct, { organizationId: ada.organizationId, userId: ada.id }, (t) => t.content.updateMany({ where: { id: first.id }, data: { importKey: 'demo-1' } }));
}

/** All records of a download, with the ids replaced by their place, so that two downloads can be compared. */
async function comparable(file) {
  const files = await contents(file);
  const ids = new Map();
  for (const kind of Object.keys(COLUMNS)) for (const { id } of JSON.parse(files[`data/${kind}.json`] ?? '[]')) if (id) ids.set(id, `${kind} ${ids.size}`);
  const named = (text) => text.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => ids.get(id) ?? id);
  return {
    records: Object.fromEntries(Object.keys(COLUMNS).map((kind) => [kind, JSON.parse(named((files[`data/${kind}.json`] ?? '[]').toString()))])),
    files: Object.entries(files).filter(([name]) => /^(files|documents)\//.test(name)).map(([name, data]) => [named(name), data.toString('hex')]).sort()
  };
}

test('a download arrives in a new business exactly as it was', async () => {
  await fillBusiness();
  const old = ada.organizationId;
  original = await download();
  const was = await comparable(original);
  for (const [kind, rows] of Object.entries(was.records)) assert.ok(rows.length, `the test has no ${kind}`);
  const records = await count(old);

  // On the same server, beside the first one, with another currency until then.
  await startBusiness();
  await join(ben, 'member');
  ok(await ada.get(at('finance/settings'))); // this creates the settings
  ok(await ada.get(at('everything/read')));
  const tried = ok(await readBack(original, { path: '/check' }), 201);
  assert.equal(await count(), 2); // only the settings from before
  assert.equal(ok(await ada.get('/api/business')).currency, 'EUR');

  const done = ok(await readBack(original), 201);
  assert.deepEqual({ ...tried, address: null }, { ...done, address: null });
  assert.deepEqual([done.countryCode, done.currency, done.people, done.others, done.missing], ['KE', 'KES', 2, ['dora'], 0]);
  assert.deepEqual(done.switchedOff, { automations: 1, recurring: 1, planned: 1, website: true });
  assert.deepEqual(done.address, { was: 'bakery', is: 'bakery-2' });
  for (const [kind, n] of Object.entries(done.counts)) assert.equal(n, was.records[kind].length, kind);

  const is = await comparable(await download());
  const off = { enabled: false, enabledAt: null, enabledById: null };
  Object.assign(was.records.automations[0], off);
  Object.assign(was.records['recurring-invoices'][0], off, { nextOn: null });
  for (const text of was.records.texts) Object.assign(text, { publishAt: null, publishById: null });
  Object.assign(was.records.website[0], { address: 'bakery-2', online: false });
  for (const kind of Object.keys(COLUMNS)) assert.deepEqual(is.records[kind], was.records[kind], kind);
  assert.deepEqual(is.files, was.files);

  // The first business stays as it was, and its website too.
  assert.equal(await count(old), records);
  assert.match(ok(await browser(() => url).get('/site/bakery')), /Bakery/);
  refused(await browser(() => url).get('/site/bakery-2'), 404);
  const business = ok(await ada.get('/api/business'));
  assert.deepEqual([business.countryCode, business.currency, business.currencyFixed, business.name], ['KE', 'KES', true, 'Shop 3']);
  // The log of the new business says one thing about all of this, besides the country and currency.
  assert.deepEqual(ok(await ada.get('/api/business/activity')).map(({ action }) => action).slice(0, 4), ['organization.downloaded', 'organization.restored', 'organization.updated', 'finance_settings.created']);
});

test('daily work goes on in the new business, with every rule', async () => {
  const issued = ok(await ada.get(at('invoices'))).items.find(({ number }) => number === 'B-0040');
  const as = (work) => asMember(direct, { organizationId: ada.organizationId, userId: ada.id }, work);
  await assert.rejects(as((t) => t.invoice.updateMany({ where: { id: issued.id }, data: { customerName: 'Other' } })), /issued invoice cannot be changed/);
  await assert.rejects(as((t) => t.organization.updateMany({ data: { currency: 'USD' } }).then(({ count: n }) => { if (!n) throw new Error('nothing changed'); })), /nothing changed/);
  // The numbers go on where they were.
  const next = await act('invoices', await add('invoices', { customerName: 'New', currency: 'KES', issuedOn: day(), dueOn: day(), lines: [{ description: 'Bun', quantity: '1', unitPrice: '5', taxRate: '0' }] }), 'issue');
  assert.equal(next.number, 'B-0042');
  // What the rule did already is not done again.
  const [rule] = ok(await ada.get(at('automations'))).items;
  const before = ok(await ada.get(at('tasks'))).total;
  await act('automations', rule, 'start');
  await carryOutAll(direct);
  assert.equal(ok(await ada.get(at('tasks'))).total, before);
  // Nobody reads a second one into it.
  refused(await ada.get(at('everything/read')), 409, 'BUSINESS_NOT_EMPTY');
  refused(await readBack(original), 409, 'BUSINESS_NOT_EMPTY');
});

test('only an owner can do it, and the database insists on that', async () => {
  const mine = await startBusiness();
  await join(ben, 'admin');
  refused(await ben.get(at('everything/read')), 403, 'NOT_ALLOWED');
  refused(await readBack(original, { person: ben }), 403, 'NOT_ALLOWED');
  refused(await readBack(original, { person: cleo }), 403);
  refused(await readBack(original, { person: browser(() => url) }), 401);
  const begin = (t) => t.$executeRaw`INSERT INTO "read_back" ("organizationId") VALUES (${mine})`;
  await assert.rejects(asMember(direct, { organizationId: mine, userId: ben.id }, begin), /row-level security/);
  await assert.rejects(asMember(direct, { organizationId: cleo.organizationId, userId: cleo.id }, begin), /row-level security/);
  // Not by naming a transaction, and not in a business with a record.
  await assert.rejects(asMember(direct, { organizationId: mine, userId: ada.id }, (t) => t.$executeRaw`INSERT INTO "read_back" ("organizationId", "transaction") VALUES (${mine}, '1')`), /permission denied/);
  await assert.rejects(asMember(direct, { organizationId: mine, userId: ada.id }, async (t) => {
    await t.company.create({ data: { organizationId: mine, name: 'One', createdById: ada.id } });
    await begin(t);
  }), /row-level security/);
  // The rules rest in this one transaction. Afterwards they are back.
  const issued = { organizationId: mine, createdById: ada.id, status: 'approved', kind: 'question', title: 'x', body: 'y' };
  const write = (t) => t.content.create({ data: issued });
  await asMember(direct, { organizationId: mine, userId: ada.id }, async (t) => { await begin(t); assert.equal((await write(t)).status, 'approved'); });
  assert.equal((await asMember(direct, { organizationId: mine, userId: ada.id }, write)).status, 'draft');
});

test('a damaged or changed file changes nothing', async () => {
  await startBusiness();
  const files = await contents(original);
  const tries = {
    'not a zip': [Buffer.from('hello'), 'NOT_A_DOWNLOAD'],
    'nothing': [Buffer.alloc(0), undefined],
    'cut off': [original.subarray(0, original.length - 30_0), 'NOT_A_DOWNLOAD'],
    'cut off at the start': [original.subarray(100), undefined],
    'another zip': [await pack({ 'hello.txt': Buffer.from('x') }), 'NOT_A_DOWNLOAD'],
    'a newer kind': [await pack({ ...files, 'data/robots.json': Buffer.from('[]') }), 'DOWNLOAD_TOO_NEW'],
    'a newer column': [await forged('companies', (rows) => { rows[0].mood = 'good'; }), 'DOWNLOAD_TOO_NEW'],
    'no list': [await pack({ ...files, 'data/companies.json': Buffer.from('{}') }), 'DOWNLOAD_DAMAGED'],
    'no JSON': [await pack({ ...files, 'data/companies.json': Buffer.from('[') }), 'DOWNLOAD_DAMAGED'],
    'a null': [await forged('companies', () => [null]), 'DOWNLOAD_DAMAGED'],
    'a missing image': [await pack(Object.fromEntries(Object.entries(files).filter(([name]) => !name.startsWith('files/Brot')))), 'DOWNLOAD_DAMAGED'],
    'another file type': [await pack(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, name.startsWith('files/Brot') ? Buffer.from('<script>alert(1)</script>') : data]))), 'DOWNLOAD_DAMAGED'],
    'an unsafe link': [await forged('companies', (rows) => { rows[0].website = 'javascript:alert(1)'; }), 'DOWNLOAD_DAMAGED'],
    'an unsafe post link': [await forged('posts', (rows) => { rows.at(-1).postedLink = 'javascript:alert(1)'; }), 'DOWNLOAD_DAMAGED'],
    'an id twice': [await forged('companies', (rows) => { rows[1].id = rows[0].id; }), 'DOWNLOAD_DAMAGED'],
    'an id that is none': [await forged('companies', (rows) => { rows[0].id = '../x'; }), 'DOWNLOAD_DAMAGED'],
    'an unknown state': [await forged('deals', (rows) => { rows[0].stage = 'stolen'; }), 'DOWNLOAD_DAMAGED'],
    'a long name': [await forged('companies', (rows) => { rows[0].name = 'x'.repeat(201); }), 'DOWNLOAD_DAMAGED'],
    'a null byte': [await forged('companies', (rows) => { rows[0].name = 'a\0b'; }), 'DOWNLOAD_DAMAGED'],
    'another total': [await forged('invoices', (rows) => { rows[0].net = '1.00'; }), 'DOWNLOAD_DAMAGED'],
    'another sum of payments': [await forged('payments', (rows) => { rows[0].amount = '201.00'; }), 'DOWNLOAD_DAMAGED'],
    'an amount with too many decimals': [await forged('expenses', (rows) => { rows[0].amount = '4000.001'; }), 'DOWNLOAD_DAMAGED'],
    'an unknown currency': [await forged('business', (rows) => { rows[0].currency = 'XYQ'; }), 'DOWNLOAD_DAMAGED'],
    'an image that is not there': [await forged('posts', (rows) => { rows.at(-1).images = ['019b0000-0000-7000-8000-000000000000']; }), 'DOWNLOAD_DAMAGED']
  };
  const damaged = Buffer.from(original);
  damaged[original.indexOf('%PDF') + 10] ^= 1;
  tries['a changed byte'] = [damaged, 'DOWNLOAD_DAMAGED'];
  // A small file that unpacks to more than it says, and one that says so.
  const bomb = await pack({ ...files, 'data/companies.json': Buffer.from(`[${' '.repeat(5_000_000)}]`) });
  const place = bomb.lastIndexOf('data/companies.json') - 46;
  const liar = Buffer.from(bomb);
  liar.writeUInt32LE(10, place + 24);
  tries['a bomb that lies'] = [liar, 'DOWNLOAD_DAMAGED'];
  const honest = Buffer.from(bomb);
  honest.writeUInt32LE(4_000_000_000, place + 24);
  tries['a bomb'] = [honest, 'DOWNLOAD_TOO_LARGE'];

  for (const [what, [file, code]] of Object.entries(tries)) {
    const answer = await readBack(file);
    assert.ok([400, 409, 413].includes(answer.status), `${what}: ${answer.status} ${JSON.stringify(answer.json)}`);
    if (code) assert.equal(answer.json.code, code, `${what}: ${JSON.stringify(answer.json)}`);
    assert.equal(await count(), 0, what);
  }
  assert.deepEqual(ok(await ada.get('/api/business/activity')).map(({ action }) => action).filter((action) => !/member/.test(action)), ['organization.created']);

  // Links into a business of someone else are refused like links to nothing.
  const theirs = ok(await cleo.go('POST', at('companies', cleo.organizationId), { name: 'Secret' }), 201);
  assert.equal(refused(await readBack(await forged('contacts', (rows) => { rows[0].companyId = theirs.id; })), 400, 'DOWNLOAD_DAMAGED').field, 'contacts');

  // After all of that, the right file still fits.
  ok(await readBack(original), 201);
});

test('a file that was deleted during the download is left out', async () => {
  await startBusiness();
  const files = await contents(original);
  const [name] = Object.keys(files).filter((one) => one.startsWith('files/Brot'));
  const { [name]: _, ...rest } = files;
  const done = ok(await readBack(await pack({ ...rest, 'not-included.txt': Buffer.from(`\uFEFFSomeone deleted these while the download was running:\r\n${name}\r\n`) })), 201);
  assert.deepEqual([done.missing, done.counts.files], [1, 1]);
  assert.deepEqual(ok(await ada.get(at('posts?search=Loaf'))).items[0].images, []);
});

test('an older download without the newest details is accepted, and many records too', async () => {
  await startBusiness();
  const row = JSON.parse((await contents(original))['data/suppliers.json'])[0];
  const many = await forged('suppliers', (rows) => [...rows, ...Array.from({ length: 3000 }, (_, n) => ({ ...row, id: `019b0000-0000-7000-8000-${String(n).padStart(12, '0')}`, name: `Supplier ${n}` }))]);
  const older = await forged('texts', (rows) => { for (const text of rows) delete text.importKey; }, many);
  assert.equal(ok(await readBack(older), 201).counts.suppliers, 3002);
});

test('one at a time, and a broken upload makes room for the next', async () => {
  await startBusiness();
  const { hostname, port } = new URL(url);
  const headers = { origin: APP, cookie: [...ada.cookies].map(([name, value]) => `${name}=${value}`).join('; '), 'content-type': 'application/octet-stream', 'content-length': original.length };
  const slow = send({ hostname, port, method: 'POST', path: at('everything/read'), headers });
  slow.on('error', () => {});
  slow.write(original.subarray(0, 100));
  const until = async (status) => { for (let n = 0; (await ada.get(at('everything/read'))).status !== status; n += 1) { assert.ok(n < 100, `never ${status}`); await new Promise((resolve) => { setTimeout(resolve, 50); }); } };
  await until(409);
  refused(await readBack(original), 409, 'READING_RUNNING');
  slow.destroy();
  await until(200);
  assert.equal(await count(), 0);
  refused(await ada.go('POST', at('everything/read/other'), Buffer.alloc(200_000), { 'content-type': 'application/octet-stream' }), 413);
});
