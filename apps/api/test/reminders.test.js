import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
import { MOST_A_DAY, carryOutAll } from '../dist/reminders.js';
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
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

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


const rule = async (values) => ok(await add('automations', { trigger: 'deal_won', days: '0', taskName: 'Say thank you', ...values }), 201);
const does = (item, name, person = ada) => person.go('POST', at(`automations/${item.id}/${name}`), { updatedAt: item.updatedAt });
const start = async (item) => ok(await does(item, 'start'), 201);
const rest = async (item) => ok(await does(ok(await ada.get(at(`automations/${item.id}`))), 'pause'), 201);
const tasksOf = async (item) => ok(await ada.get(at(`automations/${item.id}`))).tasks;
const look = () => carryOutAll(direct);
const make = async (kind, values, person = ada) => ok(await add(kind, values, person), 201);
async function invoice(dueIn) {
  const draft = await make('invoices', { currency: 'EUR', customerName: 'Secret Customer', issuedOn: inDays(-60), dueOn: inDays(dueIn), lines: [{ description: 'Bread', quantity: '1', unitPrice: '10', taxRate: '0' }] });
  return ok(await ada.go('POST', at(`invoices/${draft.id}/issue`), { updatedAt: draft.updatedAt }), 201);
}

test('a rule adds one task for each occasion, from the day it was switched on', async () => {
  const before = await make('deals', { name: 'Won before', ownerId: ben.id });
  ok(await change('deals', before, { stage: 'won' }));
  let mine = await rule({ dueInDays: '3' });
  assert.deepEqual([mine.enabled, mine.enabledById, mine.made], [false, null, 0]);
  await look();
  assert.equal((await tasksOf(mine)).length, 0);
  mine = await start(mine);
  assert.deepEqual([mine.enabled, mine.enabledById, mine.added, mine.resting], [true, ada.id, 0, false]);

  const deal = await make('deals', { name: 'Won now', ownerId: ben.id });
  const other = await make('deals', { name: 'Lost now' });
  ok(await change('deals', deal, { stage: 'won' }));
  ok(await change('deals', other, { stage: 'lost' }));
  // Two servers look at the same moment, and one of them again later.
  await Promise.all([look(), look()]);
  await look();
  const [task, ...more] = await tasksOf(mine);
  assert.equal(more.length, 0);
  assert.deepEqual([task.name, task.deal.name, task.assigneeId, task.dueOn, task.createdById], ['Say thank you', 'Won now', ben.id, inDays(3), ada.id]);
  assert.equal(ok(await ben.get(at('tasks?mine=1'))).items.filter((one) => one.id === task.id).length, 1);
  const log = await actions();
  for (const line of ['automation.created', 'automation.started', 'task.automated']) assert.ok(log.includes(line), line);
  await make('tasks', { name: 'By hand' });
  assert.equal((await actions())[0], 'task.created');

  refused(await change('automations', mine, { days: '2' }), 409, 'SWITCHED_ON');
  refused(await does(mine, 'start'), 409, 'ALREADY_DONE');
  mine = await rest(mine);
  // Someone may want what was already so.
  mine = ok(await change('automations', mine, { older: true, assigneeId: ada.id }));
  assert.equal(ok(await ada.get(at(`automations/${mine.id}`))).ready, 1);
  mine = await start(mine);
  assert.equal(mine.added, 1);
  assert.deepEqual((await tasksOf(mine)).map((one) => [one.deal.name, one.assigneeId]), [['Won before', ada.id], ['Won now', ben.id]]);
  ok(await does(mine, 'remove'), 201);
  refused(await ada.get(at(`automations/${mine.id}`)), 404, 'NOT_FOUND');
  assert.ok(ok(await ada.get(at('tasks'))).items.some((one) => one.id === task.id));
});

test('invoices, orders and quiet deals count from the right day', async () => {
  const [late, sameDay] = [await invoice(-10), await invoice(0)];
  const names = async (values) => { const item = await rule({ taskName: 'Look', ...values }); const { added } = await start(item); const tasks = await tasksOf(item); assert.equal(added, tasks.length); await rest(item); return tasks; };
  const found = await names({ trigger: 'invoice_late', days: '1', older: true });
  // Everyone sees tasks, so the customer and the amount stay out of it.
  assert.deepEqual(found.map((one) => one.name), [`Look (${late.number})`]);
  assert.ok(!JSON.stringify(found).includes('Secret'));
  assert.deepEqual([(await names({ trigger: 'invoice_late', days: '11', older: true })).length, (await names({ trigger: 'invoice_late', days: '9' })).length, (await names({ trigger: 'invoice_late', days: '10' })).length], [0, 0, 1]);
  const paid = ok(await ada.get(at(`invoices/${late.id}`)));
  ok(await ada.go('POST', at(`invoices/${late.id}/payments`), { updatedAt: paid.updatedAt, amount: '10', method: 'cash', paidOn: inDays(0) }), 201);
  assert.equal((await names({ trigger: 'invoice_late', days: '1', older: true })).length, 0);
  assert.ok(sameDay.number);

  const mill = await supplier('Mill');
  const order = await ordered(mill, { deliverOn: inDays(-2) });
  await ordered(mill, { deliverOn: inDays(2) });
  const [order1, ...none] = await names({ trigger: 'order_late', days: '2' });
  assert.deepEqual([order1.name, order1.supplier.name, none.length], [`Look (order ${order.number})`, 'Mill', 0]);

  const [quiet, busy] = [await make('deals', { name: 'Quiet' }), await make('deals', { name: 'Busy' })];
  await as(ada, (t) => t.deal.updateMany({ where: { id: { in: [quiet.id, busy.id] } }, data: { updatedAt: new Date(Date.now() - 20 * 86_400_000) } }));
  await make('notes', { kind: 'call', text: 'Talked', dealId: busy.id });
  let nudge = await start(await rule({ trigger: 'deal_quiet', days: '7', older: true }));
  let [task] = await tasksOf(nudge);
  assert.deepEqual([nudge.added, task.deal.name], [1, 'Quiet']);
  // Its open task is enough. After that is done, and nothing happens again, there is another.
  const longAgo = { updatedAt: new Date(Date.now() - 8 * 86_400_000) };
  await as(ada, (t) => t.task.updateMany({ where: { id: task.id }, data: longAgo }));
  await look();
  assert.equal((await tasksOf(nudge)).length, 1);
  await as(ada, (t) => t.task.updateMany({ where: { id: task.id }, data: { ...longAgo, doneAt: new Date() } }));
  await look();
  await look();
  assert.equal((await tasksOf(nudge)).length, 2);
  await rest(nudge);
});

test('a rule for every week or month adds a task on its day', async () => {
  const now = new Date();
  const weekly = await start(await rule({ trigger: 'weekly', days: String(now.getUTCDay()), taskName: 'Count the stock', assigneeId: ben.id }));
  assert.equal(weekly.added, 1);
  const tomorrow = await start(await rule({ trigger: 'weekly', days: String((now.getUTCDay() + 1) % 7), taskName: 'Tomorrow' }));
  assert.equal(tomorrow.added, 0);
  const date = now.getUTCDate();
  const monthly = await start(await rule({ trigger: 'monthly', days: String(Math.min(date, 28)), taskName: 'Close the month' }));
  assert.equal(monthly.added, date <= 28 ? 1 : 0);
  await look();
  assert.deepEqual([(await tasksOf(weekly)).length, (await tasksOf(tomorrow)).length], [1, 0]);
  // After a week, its day comes again.
  await database.setup.query('ALTER TABLE "automation" DISABLE TRIGGER USER');
  try {
    await as(ada, (t) => t.automation.updateMany({ where: { id: { in: [weekly.id, tomorrow.id] } }, data: { enabledAt: new Date(Date.now() - 7 * 86_400_000) } }));
  } finally {
    await database.setup.query('ALTER TABLE "automation" ENABLE TRIGGER USER');
  }
  await look();
  assert.deepEqual([(await tasksOf(weekly)).length, (await tasksOf(tomorrow)).length], [1, 1]);
  for (const item of [weekly, tomorrow, monthly]) await rest(item);
});

test('a rule stops at a limit, and rests when its person may no longer do this', async () => {
  const many = Array.from({ length: MOST_A_DAY + 5 }, (_, n) => ({ organizationId: ada.organizationId, name: `Many ${n}`, stage: 'won', closedAt: new Date(Date.now() - 400 * 86_400_000), createdById: ada.id }));
  await as(ada, (t) => t.deal.createMany({ data: many }));
  const item = await rule({ days: '365', older: true });
  assert.equal(ok(await ada.get(at(`automations/${item.id}`))).ready, MOST_A_DAY + 1);
  assert.equal((await start(item)).added, MOST_A_DAY);
  await look();
  assert.equal(ok(await ada.get(at(`automations/${item.id}`))).made, MOST_A_DAY);
  await rest(item);

  await role('admin');
  const his = ok(await add('automations', { trigger: 'deal_won', days: '0', taskName: 'By Ben' }, ben), 201);
  ok(await does(his, 'start', ben), 201);
  await role('member');
  ok(await change('deals', await make('deals', { name: 'After Ben' }), { stage: 'won' }));
  await look();
  const seen = ok(await ada.get(at(`automations/${his.id}`)));
  assert.deepEqual([seen.resting, seen.made], [true, 0]);
  const again = await start(await rest(his));
  assert.deepEqual([again.resting, again.enabledById], [false, ada.id]);
  await rest(his);
});

test('only owners and admins decide about rules, and only valid ones are accepted', async () => {
  const body = { trigger: 'deal_won', days: '0', taskName: 'x' };
  refused(await add('automations', body, ben), 403, 'NOT_ALLOWED');
  for (const [values, field] of [[{ trigger: 'x' }, 'trigger'], [{ days: '366' }, 'days'], [{ days: '-1' }, 'days'], [{ trigger: 'weekly', days: '7' }, 'days'], [{ trigger: 'monthly', days: '29' }, 'days'], [{ trigger: 'invoice_late' }, 'days'], [{ taskName: '' }, 'taskName'], [{ taskName: 'x'.repeat(121) }, 'taskName'], [{ dueInDays: '1.5' }, 'dueInDays'], [{ assigneeId: cleo.id }, 'assigneeId'], [{ older: 'yes' }, 'older'], [{ enabled: 'true' }, 'enabled']]) {
    assert.equal(refused(await add('automations', { ...body, ...values }), 400).field, field, JSON.stringify(values));
  }
  const item = await rule();
  for (const name of ['start', 'pause', 'remove']) refused(await does(item, name, ben), 403, 'NOT_ALLOWED');
  refused(await does(item, 'explode'), 404, 'NOT_FOUND');
  assert.equal(ok(await ben.get(at(`automations/${item.id}`))).ready, null);
  refused(await cleo.get(at('automations')), 403);
  refused(await cleo.get(at(`automations/${item.id}`, cleo)), 404, 'NOT_FOUND');

  // The database keeps the same rules without the server.
  const row = { data: { organizationId: ada.organizationId, trigger: 'deal_won', days: 0, taskName: 'x', enabled: true, enabledById: cleo.id, createdById: ada.id } };
  await assert.rejects(as(ben, (t) => t.automation.create(row), ada), /row-level security/);
  await assert.rejects(as(cleo, (t) => t.automation.create(row)), /row-level security/);
  const made = await as(ada, (t) => t.automation.create(row));
  assert.deepEqual([made.enabled, made.enabledById], [false, null]);
  await assert.rejects(as(ben, (t) => t.automation.updateMany({ where: { id: made.id }, data: { enabled: true } }), ada), /row-level security/);
  await assert.rejects(as(ada, (t) => t.automation.create({ data: { ...row.data, trigger: 'weekly', days: 7 } })), /automation_days/);
  await as(ada, (t) => t.automation.updateMany({ where: { id: made.id }, data: { enabled: true, enabledById: ben.id } }));
  // Without a business, only what is switched on can be seen.
  const open = await direct.automation.findMany();
  assert.ok(open.length && open.every((one) => one.enabled));
  assert.equal(open.find((one) => one.id === made.id).enabledById, ada.id);
  assert.equal(await direct.automatedTask.count(), 0);
  assert.equal((await direct.automation.updateMany({ data: { enabled: false } })).count, 0);
  const left = 20 - ok(await ada.get(at('automations'))).items.length;
  for (let n = 0; n < left; n++) await rule();
  refused(await add('automations', body), 409, 'TOO_MANY_RULES');
});

test('everyone is reminded of what waits for them, and of nothing they may not see', async () => {
  const waits = async (person, day) => Object.fromEntries(ok(await person.get(at(`attention${day ? `?today=${day}` : ''}`))).map((group) => [group.kind, group]));
  const own = { assigneeId: ben.id };
  await make('tasks', { name: 'Late task', dueOn: inDays(-1), ...own });
  await make('tasks', { name: 'Later task', dueOn: inDays(5), ...own });
  const post = await make('posts', { name: 'Due post', channel: 'x', format: 'text', text: 'Hi', plannedOn: inDays(0), ...own });
  await make('posts', { name: 'Nobody yet', channel: 'x', format: 'text', plannedOn: inDays(-1) });
  await make('deals', { name: 'Slow deal', ownerId: ben.id, expectedClose: inDays(-1) });
  const text = await make('content', { kind: 'page', title: 'His page', body: 'x' }, ben);
  const sent = ok(await ben.go('POST', at(`content/${text.id}/submit`), { updatedAt: text.updatedAt }), 201);
  let his = await waits(ben);
  assert.deepEqual([his.tasks.items, his.posts.items.map((one) => one.name), his.deals.items.map((one) => one.name)], [[{ id: his.tasks.items[0].id, name: 'Late task', on: inDays(-1) }], ['Due post'], ['Slow deal']]);
  for (const kind of ['review_texts', 'review_posts', 'review_purchases', 'late_orders']) assert.equal(his[kind], undefined, kind);
  let hers = await waits(ada);
  assert.deepEqual([hers.review_texts.items.map((one) => one.name), hers.posts.items.map((one) => one.name), hers.late_orders.total], [['His page'], ['Nobody yet'], 1]);

  ok(await ada.go('POST', at(`content/${sent.id}/return`), { updatedAt: sent.updatedAt, note: 'Longer, please' }), 201);
  ok(await change('posts', post, { plannedOn: inDays(3) }));
  [his, hers] = [await waits(ben), await waits(ada)];
  assert.deepEqual([his.returned_texts.items[0].name, his.posts, hers.review_texts], ['His page', undefined, undefined]);
  await role('viewer');
  assert.equal((await waits(ben)).returned_texts, undefined);
  await role('member');
  // The day is the one where the person is.
  assert.equal((await waits(ben, inDays(1))).tasks.total, 1);
  for (const day of ['x', inDays(3), '2020-01-01']) refused(await ben.get(at(`attention?today=${day}`)), 400);
  refused(await cleo.get(at('attention')), 403);
  assert.deepEqual(ok(await cleo.get(at('attention', cleo))), []);
});
