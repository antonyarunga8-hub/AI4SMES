import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { slugFrom } from '../dist/content.js';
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
let base;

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

const write = async (values, person = ada) => ok(await person.go('POST', base, { kind: 'page', title: 'About us', body: 'We bake.', ...values }), 201);
const read = async (item) => ok(await ada.get(`${base}/${item.id}`));
const change = (item, values, person = ada) => person.go('PATCH', `${base}/${item.id}`, { updatedAt: item.updatedAt, ...values });
const step = (item, name, values = {}, person = ada) => person.go('POST', `${base}/${item.id}/${name}`, { updatedAt: item.updatedAt, ...values });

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
  base = `/api/v1/businesses/${ada.organizationId}/content`;
});

after(async () => {
  await direct?.$disconnect();
  await app?.close();
  await database?.stop();
});

test('a web address is made from a title in any language', () => {
  for (const [title, slug] of [['  Über uns!  ', 'uber-uns'], ['Prices & more -- 2027', 'prices-more-2027'], ['من نحن', 'من-نحن'], ['हमारे बारे में', 'हमारे-बारे-में'], ['会社概要', '会社概要'], ['İstanbul’da', 'istanbul-da'], ['???', 'page'], [`${'a'.repeat(89)} bcd`, 'a'.repeat(89)]]) assert.equal(slugFrom(title), slug);
});

test('a page goes from draft to approval, and a changed text is a draft again', async () => {
  const page = await write({ title: 'Über uns', body: 'We bake.\r\n\r\n## Bread', tags: 'bread, rolls ,bread,', category: 'Company' }, ben);
  assert.deepEqual([page.slug, page.body, page.tags, page.status, page.version], ['uber-uns', 'We bake.\n\n## Bread', ['bread', 'rolls'], 'draft', 1]);
  assert.equal((await write({ title: 'Uber uns' })).slug, 'uber-uns-2');

  // Someone else decides.
  refused(await step(page, 'approve', {}, ben), 403, 'NOT_ALLOWED');
  const waiting = ok(await step(page, 'submit', {}, ben), 201);
  assert.equal(waiting.status, 'review');
  refused(await step(waiting, 'submit', {}, ben), 409, 'ALREADY_DONE');
  const back = ok(await step(waiting, 'return', { note: 'Name the baker.' }), 201);
  assert.deepEqual([back.status, back.statusNote, back.decidedById, back.version], ['draft', 'Name the baker.', ada.id, 1]);
  refused(await change(page, { body: 'Old screen' }, ben), 409, 'CHANGED_MEANWHILE');
  const better = ok(await change(back, { body: 'Ada bakes.' }, ben));
  assert.deepEqual([better.status, better.version, better.statusNote], ['draft', 2, 'Name the baker.']);
  const approved = ok(await step(ok(await step(better, 'submit', {}, ben), 201), 'approve'), 201);
  assert.deepEqual([approved.status, approved.decidedById, approved.statusNote], ['approved', ada.id, null]);

  // Saving without a change keeps the approval. A member cannot take it back, but a new text needs a new one.
  const same = ok(await change(approved, { body: 'Ada bakes.', title: 'Über uns', tags: 'bread,rolls' }, ben));
  assert.deepEqual([same.status, same.version], ['approved', 2]);
  refused(await step(same, 'return', {}, ben), 403, 'NOT_ALLOWED');
  const changed = ok(await change(same, { summary: 'Who we are' }, ben));
  assert.deepEqual([changed.status, changed.version], ['draft', 3]);
});

test('every text can be read again and put back', async () => {
  const first = await write({ kind: 'article', title: 'Rye', body: 'One', tags: 'a' });
  const second = ok(await change(first, { title: 'Rye bread', slug: 'rye-bread', body: 'Two', tags: '' }, ben));
  const approved = ok(await step(second, 'approve'), 201);
  assert.deepEqual(ok(await ada.get(`${base}/${first.id}/versions`)).map((v) => [v.number, v.title, v.savedById]), [[2, 'Rye bread', ben.id], [1, 'Rye', ada.id]]);
  assert.equal(ok(await ada.get(`${base}/${first.id}/versions/1`)).body, 'One');
  for (const number of ['3', '0', 'x', '99999999999']) refused(await ada.get(`${base}/${first.id}/versions/${number}`), 404);
  const restored = ok(await step(approved, 'restore', { number: 1 }), 201);
  assert.deepEqual([restored.title, restored.body, restored.tags, restored.slug, restored.version, restored.status], ['Rye', 'One', ['a'], 'rye-bread', 3, 'draft']);
  assert.equal(ok(await ada.get(`${base}/${first.id}/versions/2`)).body, 'Two');
});

test('wrong input is refused', async () => {
  const page = await write({ title: 'Prices' });
  for (const [values, field] of [[{ kind: 'poem' }, 'kind'], [{ title: '' }, 'title'], [{ title: 'a\nb' }, 'title'], [{ body: 'x'.repeat(30001) }, 'body'], [{ slug: 'No Spaces' }, 'slug'], [{ slug: '../x' }, 'slug'], [{ slug: 'a--b' }, 'slug'],
    [{ tags: Array.from({ length: 21 }, (_, n) => n).join() }, 'tags'], [{ tags: 'x'.repeat(51) }, 'tags'], [{ kind: 'question', slug: 'x' }, 'slug'], [{ status: 'approved' }, 'status']]) {
    assert.equal(refused(await ada.go('POST', base, { kind: 'page', title: 'x', ...values }), 400).field, field, JSON.stringify(values).slice(0, 80));
  }
  refused(await ada.go('POST', base, { kind: 'article', title: 'x', slug: 'prices' }), 400, 'SLUG_TAKEN');
  assert.equal(ok(await change(page, { slug: '' })).slug, 'prices', 'an address never disappears');
  const empty = await write({ title: 'Later', body: '' });
  refused(await step(empty, 'submit'), 400, 'MISSING_FIELD');
  refused(await step(empty, 'approve'), 400, 'MISSING_FIELD');
  refused(await step(empty, 'publish'), 404);
  refused(await ada.go('POST', `${base}/${empty.id}/submit`, {}), 400, 'MISSING_FIELD');
  // The longest text fits in one request, in any alphabet.
  assert.equal((await write({ title: '長', body: '長'.repeat(30000) })).body.length, 30000);
});

test('content is found, filtered and archived', async () => {
  const question = await write({ kind: 'question', title: 'Do you deliver 100%?', body: 'Yes, to Bremen.', tags: 'Shipping' });
  assert.equal(question.slug, null);
  const list = async (query) => ok(await ada.get(`${base}?${query}`)).items.map((item) => item.title);
  for (const search of ['bremen', '100%25', 'Shipping']) assert.deepEqual(await list(`search=${search}`), ['Do you deliver 100%?'], search);
  assert.deepEqual(await list('kind=question&status=approved'), []);
  assert.equal(ok(await ada.get(`${base}?kind=question`)).items[0].body, undefined);
  refused(await change(question, { archived: true }, ben), 403, 'NOT_ALLOWED');
  const archived = ok(await change(question, { archived: true }));
  assert.equal(archived.version, 1);
  assert.deepEqual(await list('kind=question'), []);
  assert.deepEqual(await list('kind=question&archived=1'), ['Do you deliver 100%?']);
  refused(await change(archived, { title: 'x' }), 409, 'ARCHIVED');
  refused(await step(archived, 'approve'), 409, 'ARCHIVED');
  ok(await change(archived, { archived: false }));
});

test('questions from the demo arrive once, as drafts', async () => {
  const send = (faqs, person = ada) => person.go('POST', `/api/v1/businesses/${ada.organizationId}/import/demo-faqs`, { faqs });
  const one = (n, values) => ({ key: `demo|${n}`, question: `Question ${n}?`, answer: 'Yes.', category: 'Custom FAQ', ...values });
  refused(await send([one(1)], ben), 403, 'NOT_ALLOWED');
  refused(await send([one(1), one(2, { answer: '' })]), 400, 'MISSING_FIELD');
  assert.deepEqual(ok(await send([one(1), one(2), one(1)]), 201), { added: 2, skipped: 1 });
  assert.deepEqual(ok(await send([one(1), one(2)]), 201), { added: 0, skipped: 2 });
  const found = ok(await ada.get(`${base}?search=Question`)).items;
  assert.deepEqual(found.map((item) => [item.kind, item.status, item.category, item.importKey]), Array(2).fill(['question', 'draft', 'Custom FAQ', undefined]));
});

test('other businesses see nothing, and the database keeps the rules by itself', async () => {
  const page = await write({ title: 'Secret plan' }, ben);
  refused(await cleo.get(`${base}/${page.id}`), 403);
  const foreign = `/api/v1/businesses/${cleo.organizationId}/content`;
  refused(await cleo.get(`${foreign}/${page.id}`), 404);
  refused(await cleo.get(`${foreign}/${page.id}/versions`), 404);
  assert.equal(ok(await cleo.get(foreign)).total, 0);
  // The same address is free in another business.
  assert.equal(ok(await cleo.go('POST', foreign, { kind: 'page', title: 'Secret plan' }), 201).slug, 'secret-plan');

  const as = (person, work) => asMember(direct, { organizationId: ada.organizationId, userId: person.id }, work);
  const where = { id: page.id };
  await assert.rejects(as(ben, (t) => t.content.updateMany({ where, data: { status: 'approved' } })), /content_decision_needs_a_role|cannot decide/);
  await assert.rejects(as(ada, (t) => t.content.updateMany({ where, data: { kind: 'article' } })), /content_kind_is_final|cannot change/);
  await assert.rejects(as(ada, (t) => t.content.deleteMany({ where })), /permission denied/);
  await assert.rejects(as(ada, (t) => t.contentVersion.updateMany({ where: { contentId: page.id }, data: { body: 'x' } })), /permission denied/);
  await assert.rejects(as(ada, (t) => t.contentVersion.deleteMany({ where: { contentId: page.id } })), /permission denied/);
  // A made-up version is refused, and so is a status or number sent along with a new text.
  const forged = (number) => as(ada, (t) => t.$executeRaw`INSERT INTO "content_version" ("organizationId", "contentId", "number", "title", "body") VALUES (${ada.organizationId}, ${page.id}::uuid, ${number}, 'x', 'x')`);
  await assert.rejects(forged(1), /unique|23505/i);
  await assert.rejects(forged(2), /row-level security/);
  await as(ada, (t) => t.content.updateMany({ where, data: { body: 'New', status: 'approved', version: 9 } }));
  const now = await read(page);
  assert.deepEqual([now.status, now.version], ['draft', 2]);
  assert.equal(await as(cleo, async () => 1).catch((error) => error.constructor.name), 'NotAMember');

  const log = ok(await ada.get('/api/business/activity')).map((entry) => entry.action);
  for (const action of ['created', 'updated', 'submitted', 'approved', 'returned', 'archived', 'restored']) assert.ok(log.includes(`content.${action}`), action);
});
