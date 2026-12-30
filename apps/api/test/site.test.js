import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { publishDue } from '../dist/content.js';
import { asMember, connect } from '../dist/database.js';
import { REQUESTS_PER_MINUTE } from '../dist/limit.js';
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
const visit = async (path, method = 'GET', headers) => browser(() => url).go(method, path, undefined, headers);
const page = async (path) => ok(await visit(path));
const settings = { address: 'berg-bakery', name: 'Berg <Bakery>', description: 'Bread & rolls', language: 'de', online: true };
const saveSite = async (values, person = ada, business = ada.organizationId) => {
  const { site } = ok(await person.get(`/api/v1/businesses/${business}/site`));
  return person.go('PUT', `/api/v1/businesses/${business}/site`, { ...settings, ...values, updatedAt: site?.updatedAt });
};
const step = (item, name, values = {}, person = ada) => person.go('POST', `${base}/${item.id}/${name}`, { updatedAt: item.updatedAt, ...values });
const approved = async (values) => ok(await step(ok(await ada.go('POST', base, { kind: 'page', title: 'About us', body: 'We bake.', ...values }), 201), 'approve'), 201);
const published = async (values) => ok(await step(await approved(values), 'publish'), 201);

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

test('a website is set up, and wrong settings are refused', async () => {
  const about = await approved();
  refused(await step(about, 'publish'), 409, 'NO_WEBSITE');
  refused(await visit('/site/berg-bakery'), 404);
  for (const [values, field] of [[{ address: 'Berg' }, 'address'], [{ address: 'ab' }, 'address'], [{ address: '-' }, 'address'], [{ address: 'a--b' }, 'address'], [{ name: '' }, 'name'], [{ language: 'xx' }, 'language'], [{ language: '"><x' }, 'language'], [{ online: 'yes' }, 'online'], [{ homeId: ada.organizationId }, 'homeId']]) {
    assert.equal(refused(await saveSite(values), 400).field, field, JSON.stringify(values));
  }
  refused(await saveSite({}, ben), 403, 'NOT_ALLOWED');
  ok(await saveSite({ online: false }));
  refused(await step(about, 'publish'), 409, 'NO_WEBSITE');
  refused(await visit('/site/berg-bakery'), 404);
  ok(await saveSite());
  const home = await page('/site/berg-bakery');
  assert.ok(home.includes('Berg &lt;Bakery&gt;') && home.includes('Bread &amp; rolls') && home.includes('Nothing is published here yet.') && !home.includes('<Bakery>'));
  refused(await saveSite({ address: 'berg-bakery' }, cleo, cleo.organizationId), 400, 'ADDRESS_TAKEN');
  refused(await ada.go('PUT', `/api/v1/businesses/${ada.organizationId}/site`, { ...settings, updatedAt: '2020-01-01T00:00:00Z' }), 409, 'CHANGED_MEANWHILE');
});

test('only the published text is online, until someone takes it off', async () => {
  const item = await approved({ title: 'Über uns', body: 'First text' });
  refused(await visit('/site/berg-bakery/uber-uns'), 404);
  refused(await step(item, 'publish', {}, ben), 403, 'NOT_ALLOWED');
  const online = ok(await step(item, 'publish'), 201);
  assert.equal(online.publication.number, 1);
  refused(await step(online, 'publish'), 409, 'ALREADY_DONE');
  assert.match(await page('/site/berg-bakery/uber-uns'), /First text/);
  assert.match(await page('/site/berg-bakery'), /href="\/site\/berg-bakery\/uber-uns"[^>]*>Über uns</);

  // A new draft changes nothing for visitors, not even its address.
  const draft = ok(await ada.go('PATCH', `${base}/${item.id}`, { updatedAt: online.updatedAt, body: 'Secret draft', slug: 'team' }));
  assert.deepEqual([draft.status, draft.version, draft.publication.number], ['draft', 2, 1]);
  assert.match(await page('/site/berg-bakery/uber-uns'), /First text/);
  assert.doesNotMatch(await page('/site/berg-bakery/uber-uns'), /Secret/);
  refused(await visit('/site/berg-bakery/team'), 404);
  refused(await step(draft, 'publish'), 409, 'NOT_APPROVED');
  // The address that is still online cannot go to another text.
  refused(await ada.go('POST', base, { kind: 'page', title: 'x', slug: 'uber-uns' }), 400, 'SLUG_TAKEN');
  const next = ok(await step(ok(await step(draft, 'approve'), 201), 'publish'), 201);
  assert.match(await page('/site/berg-bakery/team'), /Secret draft/);
  refused(await visit('/site/berg-bakery/uber-uns'), 404);

  refused(await ada.go('PATCH', `${base}/${item.id}`, { updatedAt: next.updatedAt, archived: true }), 409, 'PUBLISHED');
  refused(await step(next, 'withdraw', {}, ben), 403, 'NOT_ALLOWED');
  const off = ok(await step(next, 'withdraw'), 201);
  assert.equal(off.publication, null);
  refused(await visit('/site/berg-bakery/team'), 404);
  refused(await step(off, 'withdraw'), 409, 'ALREADY_DONE');
  // Closing the website closes everything at once.
  ok(await step(off, 'publish'), 201);
  ok(await saveSite({ online: false }));
  refused(await visit('/site/berg-bakery/team'), 404);
  refused(await visit('/site/berg-bakery'), 404);
  ok(await saveSite());
  await page('/site/berg-bakery/team');
  const log = ok(await ada.get('/api/business/activity')).map((entry) => entry.action);
  for (const action of ['publication.published', 'publication.withdrawn', 'site.created', 'site.opened', 'site.closed']) assert.ok(log.includes(action), action);
});

test('articles, questions and a chosen home page', async () => {
  for (const title of ['Rye', 'Wheat']) await published({ kind: 'article', title, summary: `About ${title}`, searchTitle: `${title} bread`, searchDescription: 'Say "hi"' });
  await published({ kind: 'question', title: 'Open on Sunday?', body: 'No.' });
  const list = await page('/site/berg-bakery/articles');
  assert.ok(list.indexOf('Wheat') < list.indexOf('Rye'), 'newest first');
  assert.match(list, /aria-current="page">Articles/);
  assert.match(await page('/site/berg-bakery/articles?page=9'), /No articles on this page/);
  const rye = await page('/site/berg-bakery/rye');
  assert.match(rye, /<title>Rye bread \| Berg &lt;Bakery&gt;<\/title>/);
  assert.match(rye, /<meta name="description" content="Say &quot;hi&quot;">/);
  assert.match(rye, /<article lang="de">/);
  assert.match(await page('/site/berg-bakery/questions'), /Open on Sunday\?/);
  assert.equal(ok(await ada.go('POST', base, { kind: 'page', title: 'Questions' }), 201).slug, 'questions-2');
  refused(await ada.go('POST', base, { kind: 'page', title: 'x', slug: 'articles' }), 400, 'SLUG_TAKEN');

  const home = await published({ title: 'Welcome', body: 'Come in' });
  ok(await saveSite({ homeId: home.id }));
  const start = await page('/site/berg-bakery/');
  assert.match(start, /<h1 dir="auto">Welcome/);
  assert.match(start, /New articles/);
  assert.doesNotMatch(start, /href="\/site\/berg-bakery\/welcome"/);
  // Without it, the website still has a home page.
  ok(await step(home, 'withdraw'), 201);
  assert.match(await page('/site/berg-bakery'), /<h1 dir="auto">Berg &lt;Bakery&gt;/);
});

test('nothing a person types can run on the website', async () => {
  const nasty = '<script>alert(1)</script> [x](javascript:alert(1)) [ok](https://example.com/?a=1&b="x\'onclick=)\n\n## <img src=x onerror=alert(1)>\n- [a](https://example.com/a)';
  await published({ title: '<script>1</script>', slug: 'nasty', summary: '"><script>2</script>', category: '<b>', body: nasty });
  await published({ kind: 'question', title: '<script>3</script>', category: '<script>4</script>', body: nasty });
  for (const path of ['nasty', 'questions', '']) {
    const body = await page(`/site/berg-bakery/${path}`);
    assert.doesNotMatch(body, /<script|<img|href="javascript|<b>/, path);
    for (const [, attribute] of body.matchAll(/<a [^>]*href="([^"]*)"/g)) assert.match(attribute, /^(\/site\/|https:\/\/example\.com)/);
    for (const [tag] of body.matchAll(/<[a-z][^>]*>/g)) assert.doesNotMatch(tag, /\son[a-z]+\s*=/, tag);
  }
  const answer = await visit('/site/berg-bakery/nasty');
  assert.match(answer.headers.get('content-security-policy'), /default-src 'none'; script-src 'self'/);
  assert.match(answer.headers.get('content-type'), /text\/html/);
  assert.equal(answer.headers.getSetCookie().length, 0);
  for (const path of ['/site', '/site/', '/site/%00', '/site/%', '/site/berg-bakery/%00', '/site/berg-bakery/%2e%2e', '/site/berg-bakery/a/b', '/site/BERG-BAKERY', `/site/berg-bakery/${'x'.repeat(3000)}`]) refused(await visit(path), 404);
  assert.equal((await visit('/site/berg-bakery', 'HEAD')).status, 200);
  assert.equal((await visit('/site/berg-bakery', 'POST')).status, 405);
  assert.match((await visit('/site/-/style.css')).headers.get('content-type'), /text\/css/);
});

test('visitors and other businesses can read only what is published, even without the server', async () => {
  const draft = await approved({ title: 'Not yet' });
  const { site } = ok(await cleo.get(`/api/v1/businesses/${cleo.organizationId}/site`));
  assert.equal(site, null);
  assert.equal(await direct.content.count(), 0);
  assert.equal(await direct.contentVersion.count(), 0);
  assert.ok(await direct.publication.count() > 0);
  assert.equal(await direct.publication.count({ where: { contentId: draft.id } }), 0);
  const as = (person, business, work) => asMember(direct, { organizationId: business.organizationId, userId: person.id }, work);
  assert.equal(await as(cleo, cleo, (t) => t.publication.count()), 0);
  assert.equal(await as(cleo, cleo, (t) => t.site.count()), 0);

  const row = (contentId, organizationId = ada.organizationId) => ({ data: { contentId, organizationId, number: 1, kind: 'page', title: 'Forged', body: 'Forged' } });
  await assert.rejects(as(ben, ada, (t) => t.publication.create(row(draft.id))), /row-level security/);
  await assert.rejects(as(ben, ada, (t) => t.site.updateMany({ data: { name: 'x' } })), /row-level security/);
  assert.equal((await as(ben, ada, (t) => t.publication.deleteMany())).count, 0);
  await assert.rejects(direct.publication.create(row(draft.id)));
  await assert.rejects(as(cleo, cleo, (t) => t.publication.create(row(draft.id, cleo.organizationId))), /only an approved text|publication_needs_approval/);
  const unapproved = ok(await ada.go('POST', base, { kind: 'page', title: 'Draft', body: 'x' }), 201);
  await assert.rejects(as(ada, ada, (t) => t.publication.create(row(unapproved.id))), /only an approved text|publication_needs_approval/);
  // Whatever is sent, the approved text is what appears.
  assert.equal((await as(ada, ada, (t) => t.publication.create(row(draft.id)))).title, 'Not yet');
  // A closed website hides its copies from visitors.
  ok(await saveSite({ online: false }));
  assert.equal(await direct.publication.count(), 0);
  assert.equal(await direct.site.count(), 0);
  ok(await saveSite());
});

const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const latest = async (item) => ok(await ada.get(`${base}/${item.id}`));
/** Plans a text, waits until its time has come, and lets the clock look. */
const soon = async (item, person = ada) => {
  const planned = ok(await step(item, 'schedule', { publishAt: inMs(700) }, person), 201);
  await new Promise((resolve) => { setTimeout(resolve, 900); });
  return planned;
};

test('a planned text goes online when its time comes', async () => {
  const item = await approved({ title: 'Winter hours' });
  for (const publishAt of [inMs(-1000), inMs(3 * 365 * 86_400_000), 'tomorrow', '2030-01-31', '2030-13-41T00:00:00Z', 5]) assert.equal(refused(await step(item, 'schedule', { publishAt }), 400, 'INVALID_FIELD').field, 'publishAt', String(publishAt));
  refused(await step(item, 'schedule', { publishAt: inMs(60_000) }, ben), 403, 'NOT_ALLOWED');
  refused(await step(item, 'schedule'), 409, 'ALREADY_DONE');
  const later = ok(await step(item, 'schedule', { publishAt: inMs(3_600_000) }), 201);
  assert.equal(later.publishById, ada.id);
  await publishDue(direct);
  refused(await visit('/site/berg-bakery/winter-hours'), 404);
  const cancelled = ok(await step(later, 'schedule', { publishAt: null }), 201);
  assert.deepEqual([cancelled.publishAt, cancelled.publishById], [null, null]);

  await soon(cancelled);
  // Two servers may look at the same moment.
  await Promise.all([publishDue(direct), publishDue(direct)]);
  await page('/site/berg-bakery/winter-hours');
  const online = await latest(item);
  assert.deepEqual([online.publishAt, online.publishById, online.publication.number], [null, null, 1]);
  const log = ok(await ada.get('/api/business/activity')).map((entry) => entry.action);
  assert.deepEqual(log.slice(0, 4), ['publication.published', 'content.scheduled', 'content.unscheduled', 'content.scheduled']);
  assert.equal(ok(await ada.get('/api/business/activity'))[0].actor, 'ada');
  refused(await step(online, 'schedule', { publishAt: inMs(60_000) }), 409, 'ALREADY_DONE');
});

test('a plan ends when the text changes, is sent back, archived, published or taken offline', async () => {
  const plan = async (item) => ok(await step(item, 'schedule', { publishAt: inMs(3_600_000) }), 201);
  const change = (values) => async (item) => ok(await ada.go('PATCH', `${base}/${item.id}`, { updatedAt: item.updatedAt, ...values }));
  const does = (name) => async (item) => ok(await step(item, name), 201);
  for (const [title, end] of [['Changed', change({ body: 'New' })], ['Returned', does('return')], ['Archived', change({ archived: true })], ['Published', does('publish')]]) {
    const ended = await end(await plan(await approved({ title })));
    assert.deepEqual([ended.publishAt, ended.publishById], [null, null], title);
  }
  // A member may still correct a planned text. It then needs a new approval.
  const planned = await plan(await approved({ title: 'Corrected' }));
  assert.equal(ok(await ben.go('PATCH', `${base}/${planned.id}`, { updatedAt: planned.updatedAt, body: 'Corrected' })).publishAt, null);
  const online = await published({ title: 'Twice' });
  const second = await plan(ok(await step(await change({ body: 'Second' })(online), 'approve'), 201));
  assert.equal(second.publication.number, 1);
  assert.equal((await does('withdraw')(second)).publishAt, null);
});

test('a due text waits while the website is closed or its planner may not publish', async () => {
  const item = await approved({ title: 'Waiting' });
  await soon(item);
  ok(await saveSite({ online: false }));
  await publishDue(direct);
  assert.equal(await direct.content.count(), 0);
  assert.ok((await latest(item)).publishAt);
  ok(await saveSite());
  await publishDue(direct);
  await page('/site/berg-bakery/waiting');

  const role = async (name) => {
    const { members } = ok(await ada.get('/api/business'));
    ok(await ada.org('update-member-role', { memberId: members.find((member) => member.userId === ben.id).id, role: name, organizationId: ada.organizationId }));
  };
  await role('marketing_manager');
  const his = await approved({ title: 'By Ben' });
  await soon(his, ben);
  await role('member');
  await publishDue(direct);
  refused(await visit('/site/berg-bakery/by-ben'), 404);
  // Even without the server, a member cannot plan, and nobody can plan in another person's name.
  const as = (person, work) => asMember(direct, { organizationId: ada.organizationId, userId: person.id }, work);
  await assert.rejects(as(ben, (t) => t.content.updateMany({ where: { id: his.id }, data: { publishAt: new Date(Date.now() + 1000) } })), /cannot plan|content_plan_needs_a_role/);
  const draft = ok(await ada.go('POST', base, { kind: 'page', title: 'Draft plan', body: 'x' }), 201);
  await assert.rejects(as(ada, (t) => t.content.updateMany({ where: { id: draft.id }, data: { publishAt: new Date() } })), /only an approved text|content_plan_needs_approval/);
  await as(ada, (t) => t.content.updateMany({ where: { id: his.id }, data: { publishAt: new Date(Date.now() + 3_600_000), publishById: ben.id } }));
  assert.equal((await latest(his)).publishById, ada.id);
});

test('one visitor cannot flood the websites', async () => {
  let [stopped, count] = [null, 0];
  while (!stopped && count < 2 * REQUESTS_PER_MINUTE + 20) {
    const answers = await Promise.all(Array.from({ length: 20 }, () => visit('/site/nobody', 'GET', { 'x-forwarded-for': '10.9.9.9' })));
    count += 20;
    stopped = answers.find((answer) => answer.status === 429);
  }
  assert.ok(stopped && count > REQUESTS_PER_MINUTE);
  assert.ok(Number(stopped.headers.get('retry-after')) >= 1);
  await page('/site/berg-bakery');
});
