import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
import { nextDay, writeAllDue } from '../dist/recurring.js';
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
const actions = async () => ok(await ada.get('/api/business/activity')).map((entry) => entry.action);
const as = (person, work, business = person) => asMember(direct, { organizationId: business.organizationId, userId: person.id }, work);
const role = async (name) => {
  const { members } = ok(await ada.get('/api/business'));
  ok(await ada.org('update-member-role', { memberId: members.find((member) => member.userId === ben.id).id, role: name, organizationId: ada.organizationId }));
};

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

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const item = (values) => ({ description: 'Rent', quantity: '1', unitPrice: '100', taxRate: '19', ...values });
const plan = (values) => ({ customerName: 'Hotel Adler', currency: 'EUR', every: '1', unit: 'month', startsOn: today(), dueInDays: '14', lines: [item()], ...values });
const make = async (values, person = ada) => ok(await add('recurring-invoices', plan(values), person), 201);
const decide = (one, step, person = ada) => person.go('POST', at(`recurring-invoices/${one.id}/${step}`), { updatedAt: one.updatedAt });
const see = async (one) => ok(await ada.get(at(`recurring-invoices/${one.id}`)));
const list = async (path) => ok(await ada.get(at(path)));

test('days are counted from the first one', () => {
  const days = (startsOn, every, unit, count, endsOn) => {
    const schedule = { startsOn: new Date(startsOn), every, unit, endsOn: endsOn ? new Date(endsOn) : null };
    const found = [];
    let next = nextDay(schedule, schedule.startsOn);
    while (next && found.length < count) { found.push(next.toISOString().slice(0, 10)); next = nextDay(schedule, new Date(+next + 86_400_000)); }
    return found;
  };
  assert.deepEqual(days('2027-01-31', 1, 'month', 5), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  assert.deepEqual(days('2027-11-30', 3, 'month', 3), ['2027-11-30', '2028-02-29', '2028-05-30']);
  assert.deepEqual(days('2028-02-29', 12, 'month', 5), ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  assert.deepEqual(days('2026-12-28', 2, 'week', 3), ['2026-12-28', '2027-01-11', '2027-01-25']);
  assert.deepEqual(days('2027-01-15', 1, 'month', 9, '2027-03-15'), ['2027-01-15', '2027-02-15', '2027-03-15']);
  const old = { startsOn: new Date('1990-05-31'), every: 1, unit: 'month', endsOn: null };
  assert.equal(nextDay(old, new Date('2027-02-01')).toISOString().slice(0, 10), '2027-02-28');
  assert.equal(nextDay(old, new Date('2027-03-01')).toISOString().slice(0, 10), '2027-03-31');
});

test('it writes one draft for each day, which a person issues', async () => {
  let one = await make({ message: 'Thank you' });
  assert.deepEqual([one.enabled, one.total, one.nextOn, one.starts, one.over, one.dueInDays], [false, '119.00', null, today(), false, 14]);
  await writeAllDue(direct);
  assert.equal((await see(one)).written, 0, 'nothing happens while it is off');
  one = ok(await decide(one, 'start'), 201);
  assert.deepEqual([one.added, one.enabled, one.lastOn, one.resting], [1, true, today(), false]);
  assert.ok(one.nextOn > today());
  await Promise.all([writeAllDue(direct), writeAllDue(direct)]);
  one = await see(one);
  assert.equal(one.written, 1);

  const draft = await list(`invoices/${one.invoices[0].id}`);
  assert.deepEqual([draft.status, draft.number, draft.total, draft.issuedOn, draft.dueOn, draft.message, draft.recurring.id, draft.recurringOn], ['draft', null, '119.00', today(), inDays(14), 'Thank you', one.id, today()]);
  const waiting = async () => (await list(`attention?today=${today()}`)).find((group) => group.kind === 'recurring_drafts');
  assert.deepEqual((await waiting()).items, [{ id: draft.id, name: 'Hotel Adler', on: today() }]);
  const issued = ok(await ada.go('POST', at(`invoices/${draft.id}/issue`), { updatedAt: draft.updatedAt }), 201);
  assert.equal(issued.number, 'INV-0001');
  assert.equal(await waiting(), undefined);

  // Switched off and on again on the same day, it does not repeat that day.
  refused(await decide(one, 'start'), 409, 'ALREADY_DONE');
  refused(await ada.go('PUT', at(`recurring-invoices/${one.id}`), plan({ updatedAt: one.updatedAt })), 409, 'RECURRING_ON');
  one = ok(await decide(one, 'pause'), 201);
  assert.deepEqual([one.enabled, one.nextOn], [false, null]);
  one = ok(await ada.go('PUT', at(`recurring-invoices/${one.id}`), plan({ updatedAt: one.updatedAt, lines: [item({ unitPrice: '110' })] })));
  assert.deepEqual([one.total, one.message], ['130.90', null]);
  one = ok(await decide(one, 'start'), 201);
  assert.equal(one.added, 0);
  assert.equal((await list(`invoices/${draft.id}`)).total, '119.00', 'what was written stays');
  ok(await decide(one, 'remove'), 201);
  refused(await ada.get(at(`recurring-invoices/${one.id}`)), 404);
  assert.equal((await list(`invoices/${draft.id}`)).status, 'open');
  const seen = (await actions()).filter((a) => a.startsWith('recurring_invoice.') || a.startsWith('invoice.')).reverse();
  assert.deepEqual(seen, ['recurring_invoice.created', 'recurring_invoice.started', 'invoice.automated', 'invoice.issued', 'recurring_invoice.paused', 'recurring_invoice.updated', 'recurring_invoice.started', 'recurring_invoice.archived']);
});

test('a server that was away catches up, and days while it was off are left out', async () => {
  let one = await make({ every: '1', unit: 'week', startsOn: inDays(-21), endsOn: inDays(1) });
  assert.equal(one.starts, today(), 'earlier days are not written afterwards');
  one = ok(await decide(one, 'start'), 201);
  assert.deepEqual([one.added, one.nextOn, one.over], [1, null, true]);
  refused(await decide(ok(await decide(one, 'pause'), 201), 'start'), 409, 'RECURRING_OVER');

  let late = await make({ customerName: 'Late', every: '1', unit: 'week', startsOn: inDays(-28) });
  late = ok(await decide(late, 'start'), 201);
  // As if the server had stopped three weeks ago.
  const invoices = await as(ada, (t) => t.invoice.findMany({ where: { recurringId: late.id } }));
  await database.setup.query('ALTER TABLE "recurring_invoice" DISABLE TRIGGER USER');
  await as(ada, (t) => t.recurringInvoice.updateMany({ where: { id: late.id }, data: { nextOn: new Date(inDays(-21)), lastOn: new Date(inDays(-28)) } }));
  await database.setup.query('ALTER TABLE "recurring_invoice" ENABLE TRIGGER USER');
  await as(ada, (t) => t.invoice.updateMany({ where: { id: invoices[0].id }, data: { recurringOn: new Date(inDays(-28)) } }));
  await writeAllDue(direct);
  assert.deepEqual((await see(late)).invoices.map((i) => i.recurringOn), [0, -7, -14, -21, -28].map(inDays));
  assert.equal((await see(late)).nextOn, inDays(7));
});

test('it works with the rights of the person who switched it on, and only finance sees it', async () => {
  for (const bad of [{ every: '0' }, { every: '53' }, { unit: 'day' }, { dueInDays: '366' }, { endsOn: inDays(-1) }, { startsOn: '' }, { lines: [item({ unitPrice: '0' })] }, { enabled: 'true' }]) refused(await add('recurring-invoices', plan(bad)), 400);
  await role('member');
  refused(await ben.go('GET', at('recurring-invoices')), 403, 'NOT_ALLOWED');
  refused(await add('recurring-invoices', plan(), ben), 403, 'NOT_ALLOWED');
  assert.equal(await as(ben, (t) => t.recurringInvoice.count(), ada), 0);
  await role('finance_manager');
  let one = ok(await decide(await make({ customerName: 'By Ben', startsOn: inDays(1) }, ben), 'start', ben), 201);
  assert.equal(one.enabledById, ben.id);
  refused(await cleo.get(at('recurring-invoices')), 403);
  refused(await cleo.get(at(`recurring-invoices/${one.id}`, cleo)), 404);
  // Its day comes, but Ben may not see finance any more.
  await as(ada, (t) => t.recurringInvoice.updateMany({ where: { id: one.id }, data: { startsOn: new Date(today()) } })).then(() => assert.fail('it is on'), (error) => assert.match(error.message, /switch it off/));
  await database.setup.query('ALTER TABLE "recurring_invoice" DISABLE TRIGGER USER');
  await as(ada, (t) => t.recurringInvoice.updateMany({ where: { id: one.id }, data: { startsOn: new Date(today()), nextOn: new Date(today()) } }));
  await database.setup.query('ALTER TABLE "recurring_invoice" ENABLE TRIGGER USER');
  await role('sales_manager');
  await writeAllDue(direct);
  one = await see(one);
  assert.deepEqual([one.resting, one.written], [true, 0]);
  one = ok(await decide(ok(await decide(one, 'pause'), 201), 'start'), 201);
  assert.deepEqual([one.resting, one.added, one.enabledById], [false, 1, ada.id]);
  // With no business chosen, only what is switched on is visible, and nothing can be changed.
  assert.ok((await direct.recurringInvoice.findMany()).every((found) => found.enabled));
  assert.equal((await direct.recurringInvoice.updateMany({ data: { dueInDays: 1 } })).count, 0);
  await assert.rejects(as(ada, (t) => t.recurringInvoice.deleteMany()), /permission denied/);
});
