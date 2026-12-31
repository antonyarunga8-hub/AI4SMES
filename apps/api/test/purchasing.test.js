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

test('suppliers are kept with how they were checked', async () => {
  const mill = await supplier('Mill One', { category: 'Flour', offers: 'Rye, wheat', email: 'Mill@Example.test', countryCode: 'DE' }, ben);
  assert.equal(mill.email, 'mill@example.test');
  refused(await add('suppliers', { name: 'mill one' }), 409, 'DUPLICATE');
  assert.deepEqual(ok(await ada.get(at('suppliers?search=wheat'))).items.map((one) => one.name), ['Mill One']);
  assert.equal(refused(await change('suppliers', mill, { checkedOn: today() }), 400).field, 'checkNote');
  assert.equal(refused(await change('suppliers', mill, { checkedOn: '2099-01-01', checkNote: 'Visit' }), 400).field, 'checkedOn');
  refused(await change('suppliers', mill, { checkedOn: today(), checkNote: 'Visit' }, ben), 403, 'NOT_ALLOWED');
  const checked = ok(await change('suppliers', mill, { checkedOn: today(), checkNote: 'Visited the mill' }));
  assert.equal(checked.checkedOn, today());
  // A form sends every field. The check may stay as it is.
  const saved = ok(await change('suppliers', checked, { city: 'Kiel', checkedOn: today(), checkNote: 'Visited the mill' }, ben));
  refused(await change('suppliers', saved, { checkedOn: null, checkNote: null }, ben), 403, 'NOT_ALLOWED');

  ok(await add('notes', { kind: 'call', text: 'Asked about prices', supplierId: mill.id }), 201);
  const task = ok(await add('tasks', { name: 'Call the mill', supplierId: mill.id }), 201);
  assert.equal(refused(await add('notes', { kind: 'call', text: 'x' }), 400).field, 'companyId');
  const company = ok(await add('companies', { name: 'Both' }), 201);
  refused(await change('tasks', task, { companyId: company.id }), 400);
  const whole = ok(await ada.get(at(`suppliers/${mill.id}`)));
  assert.deepEqual([whole.notes.length, whole.tasks.length], [1, 1]);
  const foreign = ok(await cleo.go('POST', at('suppliers', cleo), { name: 'Hers' }), 201);
  assert.equal(refused(await add('tasks', { name: 'x', supplierId: foreign.id }), 400).field, 'supplierId');
  refused(await ada.get(at(`suppliers/${foreign.id}/history`)), 404);
  refused(await cleo.get(at(`suppliers/${mill.id}`)), 403);
  const file = await ada.get(at('export/suppliers.csv'));
  assert.match(file.text ?? JSON.stringify(file), /Mill One/);
});

test('a purchase goes from quotes to an approved order and its delivery', async () => {
  const [north, south, quiet] = [await supplier('North'), await supplier('South'), await supplier('Quiet')];
  let item = await buy({ neededOn: '2026-02-01', deliverTo: 'Back door' }, ben);
  assert.deepEqual([item.status, item.neededOn, item.items], ['draft', '2026-02-01', [{ unit: 'kg', description: 'Rye flour', quantity: '50' }]]);
  refused(await step(item, 'submit', {}, ben), 409, 'NO_QUOTE_CHOSEN');
  refused(await step(item, 'approve'), 409, 'NO_QUOTE_CHOSEN');
  refused(await step(item, 'order'), 409, 'WRONG_STEP');
  refused(await step(item, 'nothing'), 404);

  item = await priced(item, north, '120.50', { deliverOn: '2026-01-20', validUntil: '2026-01-31' });
  item = await priced(item, south, '99.90');
  item = ok(await step(item, 'quotes', { supplierId: quiet.id, askedOn: '2026-01-02' }), 201);
  refused(await step(item, 'quotes', { supplierId: quiet.id, askedOn: '2026-01-02' }), 409, 'ALREADY_ASKED');
  assert.equal(refused(await step(item, 'choose', { quoteId: ada.organizationId }), 400).field, 'quoteId');
  refused(await step(item, 'choose', { quoteId: quoteOf(item, quiet).id }), 409, 'NO_PRICE');
  const answer = (values) => step(item, `quotes/${quoteOf(item, quiet).id}/answer`, { outcome: 'price', answeredOn: '2026-01-03', ...values });
  for (const [values, field] of [[{}, 'amount'], [{ amount: '5' }, 'currency'], [{ amount: '0', currency: 'EUR' }, 'amount'], [{ amount: '5.001', currency: 'EUR' }, 'amount'], [{ amount: '5', currency: 'EUR', answeredOn: '2026-01-01' }, 'answeredOn'], [{ amount: '5', currency: 'EUR', answeredOn: '2099-01-01' }, 'answeredOn']]) assert.equal(refused(await answer(values), 400).field, field);
  item = ok(await answer({ outcome: 'declined' }), 201);
  assert.deepEqual([quoteOf(item, quiet).amount, quoteOf(item, quiet).answeredOn], [null, '2026-01-03']);
  refused(await answer({ outcome: 'declined' }), 409, 'ALREADY_ANSWERED');

  // The cheaper one was not taken, so there is a reason.
  assert.equal(refused(await step(item, 'choose', { quoteId: quoteOf(item, north).id }), 400).field, 'choiceReason');
  const old = item;
  item = ok(await step(item, 'choose', { quoteId: quoteOf(item, north).id, reason: 'Delivers in time' }, ben), 201);
  refused(await step(old, 'submit'), 409, 'CHANGED_MEANWHILE');
  refused(await step(item, `quotes/${quoteOf(item, north).id}/remove`), 409, 'QUOTE_CHOSEN');
  item = ok(await step(item, 'submit', {}, ben), 201);
  refused(await step(item, 'approve', {}, ben), 403, 'NOT_ALLOWED');
  item = ok(await step(item, 'return', { note: 'Buy more' }), 201);
  assert.deepEqual([item.status, item.statusNote], ['draft', 'Buy more']);
  item = ok(await step(item, 'approve'), 201);
  assert.deepEqual([item.status, item.decidedById], ['approved', ada.id]);
  refused(await step(item, 'order', {}, ben), 403, 'NOT_ALLOWED');
  refused(await step(item, 'cancel', { reason: 'x' }, ben), 403, 'NOT_ALLOWED');

  // Another amount of flour needs a new approval.
  const more = { updatedAt: item.updatedAt, name: item.name, deliverTo: item.deliverTo, neededOn: item.neededOn, items: [{ description: 'Rye flour', quantity: '60', unit: 'kg' }] };
  item = ok(await ben.go('PUT', at(`purchases/${item.id}`), more));
  assert.equal(item.status, 'draft');
  item = ok(await step(ok(await step(item, 'approve'), 201), 'order'), 201);
  assert.deepEqual([item.status, item.number, item.buyerName, item.supplierName], ['ordered', 1, 'bakery', 'North']);
  refused(await ada.go('PUT', at(`purchases/${item.id}`), { ...more, updatedAt: item.updatedAt }), 409, 'PURCHASE_CLOSED');
  refused(await step(item, `quotes/${quoteOf(item, south).id}/remove`), 409, 'PURCHASE_CLOSED');

  item = ok(await step(item, 'deliveries', { arrivedOn: '2026-01-19', complete: 'no', note: '30 kg' }, ben), 201);
  assert.equal(item.status, 'ordered');
  assert.equal(refused(await step(item, 'deliveries', { arrivedOn: '2099-01-01', complete: 'yes' }), 400).field, 'arrivedOn');
  item = ok(await step(item, 'deliveries', { arrivedOn: '2026-01-22', complete: 'yes' }, ben), 201);
  assert.deepEqual([item.status, item.deliveries.map((one) => one.arrivedOn)], ['received', ['2026-01-19', '2026-01-22']]);
  refused(await step(item, 'cancel', { reason: 'x' }), 409, 'PURCHASE_CLOSED');
  refused(await step(item, 'deliveries', { arrivedOn: '2026-01-23', complete: 'yes' }), 409, 'NOT_ORDERED');

  const history = async (one) => ok(await ben.get(at(`suppliers/${one.id}/history`)));
  assert.deepEqual(await history(north), { asked: 1, answered: 1, declined: 0, orders: 1, received: 1, onTime: 0, late: 1 });
  assert.deepEqual(await history(quiet), { asked: 1, answered: 1, declined: 1, orders: 0, received: 0, onTime: 0, late: 0 });
  assert.deepEqual(ok(await ada.get(at('purchases?search=north&status=received'))).items.map((one) => [one.id, one.asked, one.quote.amount]), [[item.id, 3, '120.50']]);
  const log = await actions();
  for (const action of ['supplier.created', 'purchase.created', 'quote.created', 'quote.answered', 'quote.declined', 'purchase.chosen', 'purchase.submitted', 'purchase.returned', 'purchase.approved', 'purchase.ordered', 'delivery.created', 'purchase.received']) assert.ok(log.includes(action), action);
});

test('order numbers have no gaps, and a double click counts once', async () => {
  const from = await supplier('East');
  const ready = [];
  for (let i = 0; i < 4; i++) {
    const item = await priced(await buy(), from, '10');
    ready.push(ok(await step(ok(await step(item, 'choose', { quoteId: quoteOf(item, from).id }), 201), 'approve'), 201));
  }
  const first = ok(await ada.get(at('purchases?status=received'))).items[0].number;
  const numbers = (await Promise.all(ready.map((item) => step(item, 'order')))).map((answer) => ok(answer, 201).number);
  assert.deepEqual(numbers.sort((a, b) => a - b), [1, 2, 3, 4].map((n) => first + n));

  const item = await buy();
  const twice = await Promise.all([1, 2].map(() => step(item, 'quotes', { supplierId: from.id, askedOn: '2026-01-02' })));
  assert.deepEqual(twice.map((answer) => answer.status).sort(), [201, 409]);
  const cancelled = ok(await step(ok(await ada.get(at(`purchases/${ready[0].id}`))), 'cancel', { reason: 'Mill closed' }), 201);
  assert.deepEqual([cancelled.status, cancelled.statusNote, typeof cancelled.number], ['cancelled', 'Mill closed', 'number']);
  assert.equal(refused(await add('purchases', { name: 'x', items: [] }), 400).field, 'items');
  assert.equal(refused(await add('purchases', { name: 'x', items: [{ description: 'x', quantity: '0' }] }), 400).field, 'quantity');
  assert.equal(refused(await add('purchases', { name: 'x', items: [{ description: 'x', quantity: '1' }], status: 'approved' }), 400).field, 'status');
});

test('the database keeps the rules without the server', async () => {
  const from = await supplier('West');
  const order = await ordered(from);
  const draft = await priced(await buy(), from, '10');
  const save = (person, id, data) => as(person, (t) => t.purchase.updateMany({ where: { id }, data }), ada);
  await assert.rejects(save(ada, order.id, { name: 'Other' }), /purchase_order_is_final|cannot be changed/);
  await assert.rejects(save(ada, order.id, { status: 'received' }), /everything arrived/);
  await assert.rejects(save(ben, order.id, { status: 'cancelled' }), /cannot decide/);
  await assert.rejects(save(ada, draft.id, { status: 'review' }), /purchase_needs_a_quote/);
  await assert.rejects(save(ada, draft.id, { quoteId: order.quoteId }), /violates foreign key|foreign key/i);
  const quote = quoteOf(draft, from);
  await assert.rejects(as(ada, (t) => t.quote.updateMany({ where: { id: quote.id }, data: { amountMinor: 1n } })), /answer cannot change/);
  await assert.rejects(as(ada, (t) => t.quote.updateMany({ where: { id: order.quoteId }, data: { archivedAt: new Date() } })), /quotes of an order/);
  await assert.rejects(as(ada, (t) => t.delivery.create({ data: { organizationId: ada.organizationId, purchaseId: draft.id, arrivedOn: new Date(), complete: true, createdById: ada.id } })), /nothing is on its way/);
  // A new purchase is always a draft, whatever was sent.
  const sneaky = await as(ben, (t) => t.purchase.create({ data: { organizationId: ada.organizationId, name: 'x', items: [], status: 'review', createdById: ben.id } }), ada);
  assert.equal(sneaky.status, 'draft');
  await save(ben, draft.id, { quoteId: quote.id });
  await assert.rejects(save(ben, draft.id, { status: 'approved' }), /cannot decide/);
  await assert.rejects(save(ada, draft.id, { status: 'ordered', number: 999, orderedAt: new Date(), buyerName: 'x', supplierName: 'x' }), /only an approved/);

  assert.equal(await as(cleo, (t) => t.purchase.count()), 0);
  assert.equal(await as(cleo, (t) => t.supplier.count({ where: { name: 'West' } })), 0);
  await role('viewer');
  ok(await ben.get(at('purchases')));
  refused(await add('purchases', { name: 'x', items: [{ description: 'x', quantity: '1' }] }, ben), 403, 'NOT_ALLOWED');
  await assert.rejects(as(ben, (t) => t.supplier.create({ data: { organizationId: ada.organizationId, name: 'x', createdById: ben.id } }), ada), /row-level security/);
  await role('purchasing_manager');
  ok(await step(ok(await ada.get(at(`purchases/${draft.id}`))), 'approve', {}, ben), 201);
  await role('member');
});
