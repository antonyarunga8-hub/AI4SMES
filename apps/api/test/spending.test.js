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

after(async () => {
  await direct?.$disconnect();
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

test('a budget counts what was approved and ordered', async () => {
  const from = await supplier('North');
  const pot = ok(await budget(), 201);
  assert.deepEqual([pot.amount, ...money(pot)], ['500.00', '0.00', '0.00', '500.00', 0]);
  let item = ok(await step(await priced(await buy(), from, '120.50'), 'budget', { budgetId: pot.id }), 201);
  item = ok(await step(item, 'choose', { quoteId: quoteOf(item, from).id }), 201);
  assert.equal(item.budget.id, pot.id);
  // A draft uses nothing yet.
  assert.deepEqual(money(await load(`purchase-budgets/${pot.id}`)), ['0.00', '0.00', '500.00', 0]);
  item = ok(await step(item, 'approve'), 201);
  assert.deepEqual(money(await load(`purchase-budgets/${pot.id}`)), ['120.50', '0.00', '379.50', 0]);
  item = ok(await step(item, 'order'), 201);
  assert.deepEqual(money((await load(`purchases/${item.id}`)).budget), ['0.00', '120.50', '379.50', 0]);

  // An order keeps its budget changeable, and nothing else. Another currency is counted, not converted.
  const other = await ordered(from, { currency: 'USD' });
  ok(await step(other, 'budget', { budgetId: pot.id }), 201);
  const large = ok(await step(await ordered(from, {}), 'budget', { budgetId: pot.id }), 201);
  assert.deepEqual(money(await load(`purchase-budgets/${pot.id}`)), ['0.00', '220.50', '279.50', 1]);
  ok(await step(large, 'cancel', { reason: 'Closed' }), 201);
  const now = await load(`purchase-budgets/${pot.id}`);
  assert.deepEqual([...money(now), now.purchaseCount, now.purchases.length], ['0.00', '120.50', '379.50', 1, 2, 2]);

  // It can be too small.
  const less = ok(await change('purchase-budgets', now, { amount: '100' }));
  assert.equal(less.left, '-20.50');
  ok(await change('purchase-budgets', less, { archived: true }));
  assert.deepEqual((await load('purchase-budgets')).items, []);
  assert.equal((await load('purchase-budgets?archived=1')).items.length, 1);
  assert.equal(refused(await step(await buy(), 'budget', { budgetId: pot.id }), 400).field, 'budgetId');
});

test('only those who approve purchases decide about budgets', async () => {
  const from = await supplier('East');
  const pot = ok(await budget({ name: 'Tools' }), 201);
  refused(await budget({}, ben), 403, 'NOT_ALLOWED');
  refused(await change('purchase-budgets', pot, { amount: '1' }, ben), 403, 'NOT_ALLOWED');
  // A member may say what a draft belongs to, and no longer after the approval.
  const draft = ok(await step(await buy({}, ben), 'budget', { budgetId: pot.id }, ben), 201);
  assert.equal(draft.budgetId, pot.id);
  const order = await ordered(from);
  refused(await step(order, 'budget', { budgetId: pot.id }, ben), 403, 'NOT_ALLOWED');
  for (const [field, values] of [['endsOn', { endsOn: '2025-12-31' }], ['amount', { amount: '0' }], ['amount', { amount: '1.005' }], ['currency', { currency: 'X' }], ['name', { name: '' }]]) assert.equal(refused(await budget(values), 400).field, field);
  assert.equal(refused(await change('purchase-budgets', pot, { currency: 'USD' }), 400).field, 'currency');
  refused(await change('purchase-budgets', { ...pot, updatedAt: '2020-01-01T00:00:00.000Z' }, { name: 'x' }), 409, 'CHANGED_MEANWHILE');
  refused(await cleo.get(at('purchase-budgets')), 403);
  refused(await cleo.get(at(`purchase-budgets/${pot.id}`, cleo)), 404);

  // The same without the server.
  const row = (person, values) => ({ data: { organizationId: ada.organizationId, name: 'x', startsOn: new Date(), endsOn: new Date(), amountMinor: 1n, currency: 'EUR', createdById: person.id, ...values } });
  await assert.rejects(as(ben, (t) => t.purchaseBudget.create(row(ben)), ada), /row-level security/);
  await assert.rejects(as(ben, (t) => t.purchase.updateMany({ where: { id: order.id }, data: { budgetId: pot.id } }), ada), /cannot decide/);
  await assert.rejects(as(ada, (t) => t.purchase.updateMany({ where: { id: order.id }, data: { budgetId: pot.id, name: 'Other' } })), /cannot be changed/);
  await assert.rejects(as(ada, (t) => t.purchaseBudget.updateMany({ where: { id: pot.id }, data: { currency: 'USD' } })), /cannot change/);
  await assert.rejects(as(ada, (t) => t.purchaseBudget.create(row(ada, { amountMinor: 0n }))), /amount_positive|check constraint/);
  assert.equal(await as(cleo, (t) => t.purchaseBudget.count()), 0);
  assert.ok((await actions()).includes('purchase_budget.created'));
});

test('the report adds up the orders of the chosen days', async () => {
  const person = cleo;
  const from = [];
  for (const name of ['Mill', 'Dairy']) from.push(ok(await person.go('POST', at('suppliers', cleo), { name }), 201));
  const order = async (supplierOf, amount, values) => {
    const go = async (item, name, more) => ok(await person.go('POST', at(`purchases/${item.id}/${name}`, cleo), { updatedAt: item.updatedAt, ...more }), 201);
    let item = ok(await person.go('POST', at('purchases', cleo), { name: '=Flour', items: [{ description: 'x', quantity: '1' }] }), 201);
    item = await go(item, 'quotes', { supplierId: supplierOf.id, askedOn: '2026-01-02' });
    item = await go(item, `quotes/${item.quotes[0].id}/answer`, { outcome: 'price', answeredOn: '2026-01-03', amount, currency: 'EUR', ...values });
    for (const [name, more] of [['choose', { quoteId: item.quotes[0].id }], ['approve'], ['order']]) item = await go(item, name, more);
    return { item, go };
  };
  const first = await order(from[0], '100.10', { deliverOn: '2026-01-10' });
  await first.go(first.item, 'deliveries', { arrivedOn: '2026-01-12', complete: 'yes' });
  await order(from[0], '50.05');
  await order(from[1], '10', { currency: 'USD' });
  const gone = await order(from[1], '999');
  await gone.go(gone.item, 'cancel', { reason: 'Too late' });
  ok(await person.go('POST', at('expenses', cleo), { name: 'Flour', amount: '40', currency: 'EUR', category: 'goods', spentOn: '2026-01-05', purchaseId: first.item.id }), 201);

  const range = `from=${today()}&to=${today()}`;
  const seen = ok(await person.get(at(`purchasing/report?${range}`, cleo)));
  assert.deepEqual(seen.totals, [{ currency: 'EUR', orders: 2, amount: '150.15' }, { currency: 'USD', orders: 1, amount: '10.00' }]);
  assert.deepEqual(seen.months.map(({ month, amount }) => [month, amount]), [[today().slice(0, 7), '150.15'], [today().slice(0, 7), '10.00']]);
  assert.deepEqual(seen.suppliers.map(({ name, orders, amount }) => [name, orders, amount]), [['Mill', 2, '150.15'], ['Dairy', 1, '10.00']]);
  assert.deepEqual([seen.received, seen.onTime, seen.late, seen.cancelled, seen.paid], [1, 0, 1, 1, [{ currency: 'EUR', amount: '40.00' }]]);
  const file = await person.get(at(`export/orders.csv?${range}`, cleo));
  const lines = file.json.split('\r\n');
  assert.equal(lines.length, 6);
  assert.match(lines[1], /^1,\d{4}-\d\d-\d\d,received,'=Flour,Mill,100\.10,EUR,$/);

  const early = ok(await person.get(at('purchasing/report?from=2020-01-01&to=2020-12-31', cleo)));
  assert.deepEqual([early.totals, early.months, early.suppliers, early.paid, early.cancelled, early.received], [[], [], [], [], 0, 0]);
  for (const days of ['from=2026-02-01&to=2026-01-01', 'from=2020-01-01&to=2026-01-01', 'from=x&to=2026-01-01', '']) refused(await person.get(at(`purchasing/report?${days}`, cleo)), 400);
  refused(await ben.get(at(`export/orders.csv?${range}`)), 403, 'NOT_ALLOWED');
  assert.equal(ok(await ben.get(at(`purchasing/report?${range}`))).paid, null);
});
