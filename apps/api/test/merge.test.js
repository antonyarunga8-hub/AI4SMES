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

const make = async (kind, values, person = ada) => ok(await add(kind, values, person), 201);
const one = async (kind, id) => ok(await ada.get(at(`${kind}/${id}`)));
const merge = (kind, keep, from, values, person = ada) => person.go('POST', at(`${kind}/${keep.id}/merge`), { fromId: from.id, updatedAt: keep.updatedAt, fromUpdatedAt: from.updatedAt, ...values });
const actions = async () => ok(await ada.get('/api/business/activity')).map((entry) => entry.action);

test('everything of one company moves to the other, and nothing is lost', async () => {
  const keep = await make('companies', { name: 'Berg Foods', email: 'info@berg.example', city: 'Berlin' });
  const from = await make('companies', { name: 'Berg Food Ltd', email: 'old@berg.example', phone: '030 111', city: 'Berlin' });
  const contact = await make('contacts', { name: 'Eva Lang', companyId: from.id });
  const deal = await make('deals', { name: 'Bread', stage: 'won', companyId: from.id });
  const closed = await make('tasks', { name: 'Call', companyId: from.id });
  ok(await ada.go('PATCH', at(`tasks/${closed.id}`), { updatedAt: closed.updatedAt, done: true }));
  await make('notes', { kind: 'call', text: 'Talked', companyId: from.id });
  const invoice = ok(await add('invoices', { companyId: from.id, issuedOn: '2026-12-01', dueOn: '2026-12-31', currency: 'EUR', lines: [{ description: 'Bread', quantity: '1', unitPrice: '10', taxRate: '0' }] }), 201);

  const look = ok(await ada.get(at(`companies/${keep.id}/merge?from=${from.id}`)));
  assert.deepEqual(look.moves, { contacts: 1, deals: 1, tasks: 1, notes: 1, documents: 0 });
  assert.deepEqual([look.keep.id, look.from.id], [keep.id, from.id]);
  assert.equal((await one('companies', from.id)).archivedAt, null);

  const before = (await actions()).length;
  const merged = ok(await merge('companies', keep, from, { take: ['phone'] }), 201);
  assert.deepEqual([merged.name, merged.email, merged.phone], ['Berg Foods', 'info@berg.example', '030 111']);
  // One entry for the merge, one for the phone number, one for the note. Not one for each record that moved.
  assert.deepEqual((await actions()).slice(0, (await actions()).length - before).sort(), ['company.merged', 'company.updated', 'note.created']);

  const now = await one('companies', keep.id);
  assert.deepEqual([now.contacts.map(({ id }) => id), now.deals.map(({ id }) => id)], [[contact.id], [deal.id]]);
  assert.deepEqual(now.notes.map(({ text }) => text), ['Merged with “Berg Food Ltd”, which is archived now.\nNot kept:\nName: Berg Food Ltd\nEmail: old@berg.example', 'Talked']);
  // A moved deal does not look as if someone worked on it.
  assert.equal(now.deals[0].updatedAt, deal.updatedAt);
  assert.equal((await one('tasks', closed.id)).companyId, keep.id);
  const old = await one('companies', from.id);
  assert.deepEqual([old.email, old.mergedInto, old.deals, Boolean(old.archivedAt)], ['old@berg.example', { id: keep.id, name: 'Berg Foods' }, [], true]);
  // The invoice stays as it was written.
  assert.equal(ok(await ada.get(at(`invoices/${invoice.id}`))).companyId, from.id);

  // A screen that was open before the merge still saves to the right place.
  const late = await make('deals', { name: 'Late', companyId: from.id });
  assert.equal(late.companyId, keep.id);
  // And a file with the old name does not bring the double back.
  const rows = [{ name: 'berg food ltd' }];
  assert.equal(ok(await ada.go('POST', at('import/companies/check'), { rows }), 201).items[0].same.id, from.id);
  assert.deepEqual(ok(await ada.go('POST', at('import/contacts'), { rows: [{ name: 'Tom', company: 'BERG FOOD LTD' }] }), 201), { added: 1, skipped: 0, companies: 0 });
  assert.equal((await one('companies', keep.id)).contacts.length, 2);

  // Restored, it stands on its own again.
  const back = ok(await ada.go('PATCH', at(`companies/${from.id}`), { updatedAt: old.updatedAt, archived: false }));
  assert.deepEqual([back.archivedAt, back.mergedIntoId], [null, null]);
  assert.equal((await one('companies', keep.id)).deals.length, 2);
});

test('contacts merge, with the company of the other if chosen', async () => {
  const company = await make('companies', { name: 'North Mill' });
  const other = await make('companies', { name: 'South Mill' });
  const keep = await make('contacts', { name: 'Tom', companyId: company.id });
  const from = await make('contacts', { name: 'Tom Lang', email: 'tom@example.test', companyId: other.id });
  await make('deals', { name: 'Flour', contactId: from.id, companyId: other.id });
  const merged = ok(await merge('contacts', keep, from, { take: ['name', 'email', 'companyId'] }), 201);
  assert.deepEqual([merged.name, merged.email, merged.companyId], ['Tom Lang', 'tom@example.test', other.id]);
  const now = await one('contacts', keep.id);
  assert.equal(now.deals.length, 1);
  assert.match(now.notes[0].text, /Not kept:\nName: Tom\nCompany: North Mill$/);
});

test('a merge is refused without the right, in another business, and when something changed', async () => {
  const [a, b] = [await make('contacts', { name: 'One' }), await make('contacts', { name: 'Two' })];
  const company = await make('companies', { name: 'Not a contact' });
  const foreign = ok(await cleo.go('POST', at('contacts', cleo), { name: 'Foreign' }), 201);
  for (const name of ['member', 'finance_manager', 'viewer']) {
    await role(name);
    refused(await merge('contacts', a, b, {}, ben), 403);
    refused(await ben.get(at(`contacts/${a.id}/merge?from=${b.id}`)), 403);
  }
  refused(await merge('contacts', a, b, {}, cleo), 403);
  for (const from of [foreign, company, { ...b, id: 'x' }]) refused(await merge('contacts', a, from), 404);
  refused(await merge('contacts', a, a), 400);
  refused(await merge('deals', a, b), 404);
  refused(await merge('constructor', a, b), 404);
  refused(await merge('contacts', a, b, { take: ['createdById'] }), 400);
  refused(await merge('contacts', a, b, { take: 'name' }), 400);
  refused(await merge('contacts', a, { ...b, updatedAt: '2026-01-01T00:00:00.000Z' }), 409, 'CHANGED_MEANWHILE');

  // Both ways at once: one wins, and neither record disappears into the other.
  await role('sales_manager');
  const answers = await Promise.all([merge('contacts', a, b), merge('contacts', b, a, {}, ben)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 409]);
  const both = [await one('contacts', a.id), await one('contacts', b.id)];
  assert.equal(both.filter(({ archivedAt }) => archivedAt).length, 1);
  refused(await merge('contacts', ...both), 409, 'ARCHIVED');
});
