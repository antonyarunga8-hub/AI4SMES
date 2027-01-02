import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32, inflateRawSync } from 'node:zlib';
import { newPassword } from '../tools/postgres.js';
import pg from 'pg';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
import { TABLES } from '../dist/everything.js';
import { APP, browser, ok, refused } from './support/browser.js';
import { createTestDatabase } from './support/database.js';

const password = newPassword();
const sent = [];
let database;
let app;
let url;
let direct; // the business account, without the server in between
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
const make = async (kind, values, person = ada) => ok(await person.go('POST', at(kind, person), values), 201);
const role = async (name) => {
  const { members } = ok(await ada.get('/api/business'));
  ok(await ada.org('update-member-role', { memberId: members.find((member) => member.userId === ben.id).id, role: name, organizationId: ada.organizationId }));
};
const PDF = { 'content-type': 'application/pdf' };
const pdf = (size = 0) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(size, 'x'), Buffer.from('\n%%EOF\n')]);
const upload = async (kind, query, data = pdf()) => ok(await ada.go('POST', `${at(kind)}?${new URLSearchParams(query)}`, data, PDF), 201);

/** Starts a download without reading it. */
const start = (person, to = person, signal) => fetch(url + at('everything/download', to), { signal, headers: { cookie: [...person.cookies].map(([name, value]) => `${name}=${value}`).join('; ') } });

/** Reads a zip file from its list at the end, as other programs do, and checks every entry. */
function unzip(zip) {
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  const entries = new Map();
  let at = zip.readUInt32LE(end + 16);
  assert.equal(at + zip.readUInt32LE(end + 12), end);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n -= 1) {
    assert.equal(zip.readUInt32LE(at), 0x02014b50);
    const [packed, size, length, place] = [zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 24), zip.readUInt16LE(at + 28), zip.readUInt32LE(at + 42)];
    const name = zip.toString('utf8', at + 46, at + 46 + length);
    assert.equal(zip.readUInt32LE(place), 0x04034b50);
    assert.deepEqual(zip.subarray(place + 4, place + 30), zip.subarray(at + 6, at + 32), name);
    assert.equal(zip.toString('utf8', place + 30, place + 30 + length), name);
    const raw = zip.subarray(place + 30 + length, place + 30 + length + packed);
    const data = zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(raw) : raw;
    assert.equal(data.length, size, name);
    assert.equal(crc32(data), zip.readUInt32LE(at + 16), name);
    assert.ok(!entries.has(name), `${name} is there twice`);
    entries.set(name, data);
    at += 46 + length;
  }
  assert.equal(at, end);
  return entries;
}
async function download(person = ada) {
  const response = await start(person);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/zip');
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="ai4smes-\d{4}-\d\d-\d\d\.zip"$/);
  const entries = unzip(Buffer.from(await response.arrayBuffer()));
  return { entries, text: (name) => entries.get(name)?.toString(), rows: (kind) => JSON.parse(entries.get(`data/${kind}.json`) ?? '[]') };
}

before(async () => {
  database = await createTestDatabase();
  app = await createApp({ appUrl: APP, secret: newPassword(), loginDatabaseUrl: database.loginUrl, appDatabaseUrl: database.appUrl, proxies: 1, send: async (m) => { sent.push(m); } });
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  direct = connect(database.appUrl, 2);
  [ada, ben, cleo] = [await register('ada'), await register('ben'), await register('cleo')];
  await own(ada, 'bakery');
  await own(cleo, 'studio');
  ok(await ada.org('invite-member', { email: ben.email, role: 'member', organizationId: ada.organizationId }));
  ok(await ben.org('accept-invitation', { invitationId: sent.findLast((m) => m.subject.includes('Join')).text.match(/invitation\?id=(\S+)/)[1] }));
});

after(async () => {
  await direct?.$disconnect();
  await app?.close();
  await database?.stop();
});

test('no table of a business is forgotten', () => {
  const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  const all = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].filter(([, , body]) => /^\s+organizationId\s/m.test(body)).map(([, name]) => name);
  // An invitation lets someone in, and the other two only say that the currency is fixed and how the business was filled.
  const leftOut = ['invitation', 'moneyLock', 'readBack'];
  assert.deepEqual(Object.values(TABLES).map(({ model }) => model).sort(), [...all.filter((name) => !leftOut.includes(name)), 'organization'].sort());
});

test('the download holds every record and file, and nothing of anyone else', async (t) => {
  const company = await make('companies', { name: 'Müller, "Söhne" =1+1' });
  await make('companies', { name: '=HYPERLINK("x")' });
  await make('deals', { name: 'Bread', stage: 'won', amount: '1250.50', currency: 'EUR', companyId: company.id });
  const archived = await make('contacts', { name: 'Old contact' });
  ok(await ada.go('PATCH', at(`contacts/${archived.id}`), { updatedAt: archived.updatedAt, archived: true }));
  const draft = await make('invoices', { companyId: company.id, issuedOn: '2026-12-01', dueOn: '2026-12-31', currency: 'JPY', lines: [{ description: 'Bread', quantity: '1', unitPrice: '1000', taxRate: '0' }] });
  ok(await ada.go('PATCH', at('finance/settings'), { sellerName: 'Bakery', taxName: 'VAT' }));
  const issued = ok(await ada.go('POST', at(`invoices/${draft.id}/issue`), { updatedAt: draft.updatedAt }), 201);
  ok(await ada.go('POST', at(`invoices/${draft.id}/payments`), { updatedAt: issued.updatedAt, amount: '400', paidOn: '2026-12-05', method: 'cash' }), 201);
  const paper = await upload('documents', { companyId: company.id, kind: 'contract', name: '../..\\CON: a/b?.pdf' }, pdf(10));
  const twins = [await upload('files', { name: 'Menü.pdf' }, pdf(20)), await upload('files', { name: 'Menü.pdf' }, pdf(30))];
  await make('companies', { name: 'Secret of Cleo' }, cleo);

  const look = ok(await ada.get(at('everything')));
  assert.deepEqual(look, { files: 3, size: pdf(10).length + pdf(20).length + pdf(30).length });
  const { entries, text, rows } = await download();

  assert.deepEqual(rows('companies').map(({ name }) => name), ['Müller, "Söhne" =1+1', '=HYPERLINK("x")']);
  assert.ok(text('spreadsheets/companies.csv').startsWith('\uFEFFid,name,'));
  // A spreadsheet does not run it. The exact value is in the other file.
  assert.match(text('spreadsheets/companies.csv'), /,"'=HYPERLINK\(""x""\)",/);
  assert.deepEqual(rows('deals').map(({ amount, currency }) => [amount, currency]), [['1250.50', 'EUR']]);
  assert.deepEqual(rows('payments').map(({ amount, currency, paidOn }) => [amount, currency, paidOn]), [['400', 'JPY', '2026-12-05']]);
  assert.equal(rows('invoices')[0].paid, '400');
  assert.equal(JSON.parse(JSON.stringify(rows('invoices')[0].lines))[0].description, 'Bread');
  assert.ok(rows('contacts')[0].archivedAt);
  assert.deepEqual(rows('members').map(({ email, role: as }) => [email, as]).sort(), [[ada.email, 'owner'], [ben.email, 'member']]);

  const files = [...entries.keys()].filter((name) => /^(files|documents)\//.test(name));
  assert.deepEqual(files.sort(), [`documents/CON a b ${paper.id}.pdf`, ...twins.map(({ id }) => `files/Menü ${id}.pdf`)].sort());
  assert.deepEqual(entries.get(rows('documents')[0].savedAs), pdf(10));
  for (const [n, size] of [[0, 20], [1, 30]]) assert.deepEqual(entries.get(rows('files').find(({ id }) => id === twins[n].id).savedAs), pdf(size));
  assert.match(text('README.txt'), /Everything that bakery has saved[\s\S]*companies: 2\r\n/);
  assert.equal(text('not-included.txt'), undefined);

  // Each table has as many rows as the database itself counts for this business.
  const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  const admin = new pg.Client({ connectionString: database.adminUrl });
  await admin.connect();
  t.after(() => admin.end());
  for (const [kind, { model }] of Object.entries(TABLES)) {
    const table = schema.match(new RegExp(`^model ${model} \\{[\\s\\S]*?^\\}`, 'm'))[0].match(/@@map\("(\w+)"\)/)?.[1] ?? model;
    const { rows: [{ n }] } = await admin.query(`SELECT count(*)::int AS n FROM "${table}" WHERE "${model === 'organization' ? 'id' : 'organizationId'}" = $1`, [ada.organizationId]);
    assert.equal(rows(kind).length, n, kind);
  }
  const whole = [...entries].filter(([name]) => !/^(files|documents)\//.test(name)).map(([, data]) => data.toString()).join('\n');
  for (const secret of ['Secret of Cleo', cleo.email, cleo.organizationId, password]) assert.ok(!whole.includes(secret), secret);
  assert.equal(rows('activity-log').at(-1).action, 'organization.downloaded');
  assert.equal(ok(await ada.get('/api/business/activity'))[0].action, 'organization.downloaded');
});

test('only an owner gets it', async () => {
  for (const name of ['admin', 'finance_manager', 'member', 'viewer']) {
    await role(name);
    refused(await ben.get(at('everything')), 403, 'NOT_ALLOWED');
    refused(await ben.get(at('everything/download')), 403, 'NOT_ALLOWED');
  }
  refused(await cleo.get(at('everything/download')), 403);
  assert.equal((await fetch(url + at('everything/download'))).status, 401);
  assert.ok(!(await download(cleo)).rows('companies').some(({ name }) => name !== 'Secret of Cleo'));
});

test('long tables are complete', async () => {
  const data = Array.from({ length: 2000 }, (_, n) => ({ organizationId: ada.organizationId, name: `Row ${n}`, createdById: ada.id, updatedAt: new Date() }));
  await asMember(direct, { organizationId: ada.organizationId, userId: ada.id }, (t) => t.supplier.createMany({ data }));
  const { rows, text } = await download();
  assert.equal(new Set(rows('suppliers').map(({ name }) => name)).size, 2000);
  assert.equal(text('spreadsheets/suppliers.csv').split('\r\n').length, 2002);
});

test('one at a time, and a broken download makes room for the next', async () => {
  const large = [];
  for (let n = 0; n < 6; n += 1) large.push(await upload('files', { name: `Large ${n}` }, pdf(4_900_000)));
  // Nobody reads the first one, so it waits.
  const stop = new AbortController();
  const first = await start(ada, ada, stop.signal);
  assert.equal(first.status, 200);
  refused(await ada.get(at('everything')), 409, 'DOWNLOAD_RUNNING');
  refused(await ada.get(at('everything/download')), 409, 'DOWNLOAD_RUNNING');
  // Another business is not in the way.
  await download(cleo);
  stop.abort();
  for (let n = 0; (await ada.get(at('everything'))).status !== 200; n += 1) { assert.ok(n < 100, 'the server still waits'); await new Promise((resolve) => { setTimeout(resolve, 100); }); }

  // A file that is deleted while the download is running is named, and the rest arrives.
  const second = await start(ada);
  ok(await ada.go('DELETE', at(`files/${large[5].id}`), {}));
  const entries = unzip(Buffer.from(await second.arrayBuffer()));
  assert.match(entries.get('not-included.txt').toString(), new RegExp(`files/Large 5 ${large[5].id}\\.pdf`));
  assert.equal([...entries.keys()].filter((name) => name.startsWith('files/Large')).length, 5);

  // Someone who is no longer an owner gets no more files, and no file that looks complete.
  await role('owner');
  const third = await start(ben, ada);
  await role('member');
  await assert.rejects(third.arrayBuffer());
});
