import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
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
const add = (kind, values, person = ada) => person.go('POST', at(kind), values);
const buy = async (values, person = ada) => ok(await add('purchases', { name: 'Flour', items: [{ description: 'Rye flour', quantity: '50', unit: 'kg' }], ...values }, person), 201);
const step = (item, path, values, person = ada) => person.go('POST', at(`purchases/${item.id}/${path}`), { updatedAt: item.updatedAt, ...values });
const change = (kind, item, values, person = ada) => person.go('PATCH', at(`${kind}/${item.id}`), { updatedAt: item.updatedAt, ...values });
const actions = async () => ok(await ada.get('/api/business/activity')).map((entry) => entry.action);
const as = (person, work, business = person) => asMember(direct, { organizationId: business.organizationId, userId: person.id }, work);
const role = async (name) => {
  const { members } = ok(await ada.get('/api/business'));
  ok(await ada.org('update-member-role', { memberId: members.find((member) => member.userId === ben.id).id, role: name, organizationId: ada.organizationId }));
};
const today = () => new Date().toISOString().slice(0, 10);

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

const supplier = async (name, values, person = ada) => ok(await add('suppliers', { name, ...values }, person), 201);
const quoteOf = (purchase, { id }) => purchase.quotes.find((quote) => quote.supplierId === id);
/** Asks a supplier and writes down the price they gave. */
async function priced(purchase, from, amount, values) {
  const asked = ok(await step(purchase, 'quotes', { supplierId: from.id, askedOn: '2026-01-02' }), 201);
  return ok(await step(asked, `quotes/${quoteOf(asked, from).id}/answer`, { outcome: 'price', answeredOn: '2026-01-03', amount, currency: 'EUR', ...values }), 201);
}
const ordered = async (from, values) => {
  const bought = await priced(await buy(), from, '100', values);
  const chosen = ok(await step(bought, 'choose', { quoteId: quoteOf(bought, from).id }), 201);
  return ok(await step(ok(await step(chosen, 'approve'), 201), 'order'), 201);
};

after(async () => {
  await direct?.$disconnect();
  await app?.close();
  await database?.stop();
});

const pdf = '%PDF-1.7\n1 0 obj\nendobj\n%%EOF\n';
const send = (query, { person = ada, to = ada, data = pdf } = {}) => person.go('POST', `${at('documents', to)}?${new URLSearchParams({ kind: 'contract', name: 'Contract.pdf', ...query })}`, Buffer.from(data), { 'content-type': 'application/octet-stream' });
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test('a document belongs to one supplier or one purchase', async () => {
  const [from, item] = [await supplier('North'), await buy()];
  const contract = ok(await send({ supplierId: from.id, note: 'Signed by both', validUntil: '2030-06-30' }, { person: ben }), 201);
  assert.deepEqual([contract.kind, contract.validUntil, contract.size, contract.type, 'data' in contract], ['contract', '2030-06-30', pdf.length, 'application/pdf', false]);
  const slip = ok(await send({ purchaseId: item.id, kind: 'delivery', name: 'Slip.pdf' }), 201);
  assert.deepEqual(ok(await ada.get(at(`documents?supplierId=${from.id}`))).items.map(({ id }) => id), [contract.id]);
  assert.deepEqual(ok(await ada.get(at(`documents?purchaseId=${item.id}`))).items.map(({ id }) => id), [slip.id]);
  assert.equal(ok(await ada.get(at(`documents/${contract.id}`))).supplier.name, 'North');
  const data = await ada.get(at(`documents/${contract.id}/data`));
  assert.equal(data.status, 200);
  assert.match(data.headers.get('content-disposition'), /^attachment/);
  // It takes space, but is not one of the files that a text can show.
  const files = ok(await ada.get(at('files')));
  assert.deepEqual([files.total, files.used], [0, 2 * pdf.length]);

  assert.equal(refused(await send({}), 400).field, 'supplierId');
  assert.equal(refused(await send({ supplierId: from.id, purchaseId: item.id }), 400).field, 'supplierId');
  assert.equal(refused(await ada.get(at('documents')), 400).field, 'supplierId');
  assert.equal(refused(await send({ supplierId: from.id, kind: 'secret' }), 400).field, 'kind');
  refused(await send({ supplierId: from.id }, { data: '<html>' }), 400, 'NOT_A_FILE');
  // The largest file fits, and one byte more does not.
  const large = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(5_000_000 - 14), Buffer.from('%%EOF')]);
  assert.equal(ok(await send({ supplierId: from.id }, { data: large }), 201).size, 5_000_000);
  assert.equal((await send({ supplierId: from.id }, { data: Buffer.concat([large, Buffer.from(' ')]) })).status, 413);
  ok(await ada.go('DELETE', at(`documents/${contract.id}`), {}));
  refused(await ada.get(at(`documents/${contract.id}/data`)), 404);
});

test('roles and businesses are kept apart', async () => {
  const from = await supplier('East');
  const [mine, theirs] = [ok(await send({ supplierId: from.id }), 201), ok(await send({ supplierId: from.id }, { person: ben }), 201)];
  refused(await ben.go('DELETE', at(`documents/${mine.id}`), {}), 403, 'NOT_ALLOWED');
  ok(await ben.go('DELETE', at(`documents/${theirs.id}`), {}));
  for (const path of [`documents/${mine.id}`, `documents/${mine.id}/data`]) {
    refused(await cleo.get(at(path)), 403);
    refused(await cleo.get(at(path, cleo)), 404);
  }
  assert.equal(refused(await send({ supplierId: from.id }, { person: cleo, to: cleo }), 400).field, 'supplierId');
  await role('viewer');
  ok(await ben.get(at(`documents/${mine.id}`)));
  refused(await send({ supplierId: from.id }, { person: ben }), 403, 'NOT_ALLOWED');

  // The same without the server.
  const row = (person, values) => ({ data: { organizationId: ada.organizationId, supplierId: from.id, kind: 'other', name: 'x', type: 'application/pdf', size: 1, data: new Uint8Array(Buffer.from(pdf)), createdById: person.id, ...values }, select: { size: true } });
  await assert.rejects(as(ben, (t) => t.document.create(row(ben)), ada), /row-level security/);
  await role('member');
  await assert.rejects(as(ben, (t) => t.document.create(row(ada)), ada), /row-level security/);
  await assert.rejects(as(ada, (t) => t.document.create(row(ada, { supplierId: null }))), /document_one_subject|check constraint/);
  await assert.rejects(as(ada, (t) => t.document.updateMany({ data: { name: 'x' } })), /permission denied/);
  await assert.rejects(as(cleo, (t) => t.document.create(row(cleo, { organizationId: cleo.organizationId }))), /foreign key/i);
  assert.equal((await as(ben, (t) => t.document.deleteMany({ where: { id: mine.id } }), ada)).count, 0);
  assert.equal((await as(ada, (t) => t.document.create(row(ada)))).size, pdf.length);
  assert.equal(await direct.document.count(), 0);
  assert.ok((await actions()).includes('document.deleted') && (await actions()).includes('document.created'));
});

test('a paper that ends soon is shown to those who decide about purchases', async () => {
  const from = await supplier('South');
  for (const [name, days] of [['Later', 40], ['Past', -2], ['Soon', 20]]) ok(await send({ supplierId: from.id, name, validUntil: inDays(days) }), 201);
  const waits = async (person) => ok(await person.get(at('attention'))).find((group) => group.kind === 'ending_documents')?.items.map(({ name, on }) => [name, on]);
  assert.deepEqual(await waits(ada), [['Soon', inDays(20)]]);
  assert.equal(await waits(ben), undefined);
  ok(await change('suppliers', from, { archived: true }));
  assert.equal(await waits(ada), undefined);
  assert.equal(refused(await send({ supplierId: from.id }), 400).field, 'supplierId');
});

test('a customer has documents, and those who look after customers look after them', async () => {
  const company = ok(await add('companies', { name: 'Berg Foods' }), 201);
  const contact = ok(await add('contacts', { name: 'Eva Lang' }), 201);
  const signed = ok(await send({ companyId: company.id, kind: 'quote', name: 'Signed', validUntil: inDays(20) }), 201);
  const personal = ok(await send({ contactId: contact.id, name: 'Personal' }, { person: ben }), 201);
  assert.deepEqual(ok(await ada.get(at(`documents?companyId=${company.id}`))).items.map(({ id }) => id), [signed.id]);
  assert.deepEqual(ok(await ada.get(at(`documents?contactId=${contact.id}`))).items.map(({ id }) => id), [personal.id]);
  assert.deepEqual(ok(await ada.get(at(`documents/${signed.id}`))).company, { id: company.id, name: 'Berg Foods' });
  assert.equal(refused(await send({ companyId: company.id, contactId: contact.id }), 400).field, 'companyId');
  assert.equal(refused(await send({ companyId: contact.id }), 400).field, 'companyId');
  assert.equal(refused(await send({ companyId: company.id }, { person: cleo, to: cleo }), 400).field, 'companyId');

  const waits = async (person) => ok(await person.get(at('attention'))).filter((group) => /document/.test(group.kind)).map(({ kind, items }) => [kind, items.map(({ name }) => name)]);
  const papers = { supplierId: (await supplier('Papers')).id };
  const theirs = ok(await send({ ...papers, name: 'Supply', validUntil: inDays(5) }), 201);
  // Each role sees and deletes the papers of the records it looks after.
  await role('purchasing_manager');
  assert.deepEqual(await waits(ben), [['ending_documents', ['Supply']]]);
  refused(await ben.go('DELETE', at(`documents/${signed.id}`), {}), 403, 'NOT_ALLOWED');
  assert.equal((await as(ben, (t) => t.document.deleteMany({ where: { id: signed.id } }), ada)).count, 0);
  await role('sales_manager');
  assert.deepEqual(await waits(ben), [['ending_customer_documents', ['Signed']]]);
  refused(await ben.go('DELETE', at(`documents/${theirs.id}`), {}), 403, 'NOT_ALLOWED');
  assert.equal((await as(ben, (t) => t.document.deleteMany({ where: { id: theirs.id } }), ada)).count, 0);
  ok(await ben.go('DELETE', at(`documents/${signed.id}`), {}));
  ok(await ada.go('DELETE', at(`documents/${theirs.id}`), {}));

  // Without the server, a document moves only to the record its customer was merged into.
  const other = ok(await add('contacts', { name: 'Someone else' }), 201);
  await assert.rejects(as(ada, (t) => t.document.updateMany({ where: { id: personal.id }, data: { contactId: other.id } })), /document_follows_merge|moves only when/);
  await assert.rejects(as(ada, (t) => t.document.updateMany({ where: { id: personal.id }, data: { contactId: null, companyId: company.id } })), /document_follows_merge|moves only when/);
  await role('member');
  assert.equal((await as(ben, (t) => t.document.updateMany({ where: { id: personal.id }, data: { contactId: other.id } }), ada)).count, 0);
  ok(await change('contacts', contact, { archived: true }));
  assert.equal(refused(await send({ contactId: contact.id }), 400).field, 'contactId');
});

test('the documents of a merged customer move with it', async () => {
  const [keep, from] = [ok(await add('companies', { name: 'Keep' }), 201), ok(await add('companies', { name: 'From' }), 201)];
  const [one, two] = [ok(await send({ companyId: keep.id, name: 'One' }), 201), ok(await send({ companyId: from.id, name: 'Two' }, { person: ben }), 201)];
  assert.equal(ok(await ada.get(at(`companies/${keep.id}/merge?from=${from.id}`))).moves.documents, 1);
  const entries = (await actions()).length;
  ok(await ada.go('POST', at(`companies/${keep.id}/merge`), { fromId: from.id, updatedAt: keep.updatedAt, fromUpdatedAt: from.updatedAt }), 201);
  assert.equal((await actions()).slice(0, (await actions()).length - entries).some((action) => action.startsWith('document')), false);
  const list = async ({ id }) => ok(await ada.get(at(`documents?companyId=${id}`))).items.map(({ name }) => name);
  assert.deepEqual([await list(keep), await list(from)], [['Two', 'One'], []]);
  const moved = ok(await ada.get(at(`documents/${two.id}`)));
  assert.deepEqual([moved.company.id, moved.createdById, moved.createdAt], [keep.id, ben.id, two.createdAt]);
  assert.equal((await ada.get(at(`documents/${two.id}/data`))).status, 200);
  // A screen that was open before the merge still adds to the right place.
  assert.equal(ok(await send({ companyId: from.id, name: 'Late' }), 201).companyId, keep.id);
  assert.deepEqual(await list(keep), ['Late', 'Two', 'One']);
  ok(await ada.go('DELETE', at(`documents/${one.id}`), {}));
});

test('an order can become an expense, and only finance sees it', async () => {
  const from = await supplier('West');
  let item = await priced(await buy(), from, '119.00');
  const values = { name: 'Flour', amount: '119.00', currency: 'EUR', tax: '19.00', category: 'goods', spentOn: '2026-01-05', purchaseId: item.id };
  assert.equal(refused(await add('expenses', values), 400).field, 'purchaseId');
  await assert.rejects(as(ada, (t) => t.expense.create({ data: { organizationId: ada.organizationId, name: 'x', amountMinor: 1n, currency: 'EUR', spentOn: new Date(), category: 'goods', purchaseId: item.id, createdById: ada.id } })), /not ordered yet/);
  item = ok(await step(item, 'choose', { quoteId: quoteOf(item, from).id }), 201);
  item = ok(await step(ok(await step(item, 'approve'), 201), 'order'), 201);
  const expense = ok(await add('expenses', values), 201);
  assert.deepEqual(ok(await ada.get(at(`expenses/${expense.id}`))).purchase, { id: item.id, name: 'Flour', number: item.number });
  const seen = async (person) => ok(await person.get(at(`purchases/${item.id}`))).expenses;
  assert.deepEqual((await seen(ada)).map(({ id, amount }) => [id, amount]), [[expense.id, '119.00']]);
  assert.deepEqual(await seen(ben), []);
  // Changing something else keeps the link, and an archived expense no longer counts.
  const changed = ok(await change('expenses', expense, { reference: 'R-1' }));
  assert.equal(changed.purchaseId, item.id);
  ok(await change('expenses', changed, { archived: true }));
  assert.deepEqual(await seen(ada), []);
});
