import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
import { suggest } from '../dist/starters.js';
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
const post = async (values, person = ada) => ok(await add('posts', { name: 'Rye bread', channel: 'instagram', format: 'image', text: 'Fresh today', ...values }, person), 201);
const step = (item, name, values, person = ada) => person.go('POST', at(`posts/${item.id}/${name}`), { updatedAt: item.updatedAt, ...values });
const change = (kind, item, values, person = ada) => person.go('PATCH', at(`${kind}/${item.id}`), { updatedAt: item.updatedAt, ...values });
const approved = async (values) => ok(await step(await post(values), 'approve'), 201);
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

after(async () => {
  await direct?.$disconnect();
  await app?.close();
  await database?.stop();
});

test('a campaign keeps its posts together', async () => {
  assert.equal(refused(await add('campaigns', { name: 'x', startsOn: '2030-02-01', endsOn: '2030-01-31' }), 400).field, 'endsOn');
  const campaign = ok(await add('campaigns', { name: 'Winter bread', objective: 'Sell more rye', startsOn: '2030-01-01', endsOn: '2030-01-31' }, ben), 201);
  assert.equal(campaign.startsOn, '2030-01-01');
  assert.equal(refused(await change('campaigns', campaign, { startsOn: '2030-02-02' }), 400).field, 'endsOn');
  const item = await post({ campaignId: campaign.id, plannedOn: '2030-01-05', plannedTime: '09:30' }, ben);
  assert.deepEqual([item.status, item.plannedOn, item.plannedTime], ['draft', '2030-01-05', '09:30']);
  await post({ name: 'Elsewhere' });
  assert.deepEqual(ok(await ada.get(at(`campaigns/${campaign.id}`))).posts.map((one) => one.id), [item.id]);
  assert.deepEqual(ok(await ada.get(at(`posts?campaignId=${campaign.id}`))).items.map((one) => one.campaign.name), ['Winter bread']);
  assert.deepEqual(ok(await ada.get(at('posts?undated=1'))).items.map((one) => one.name), ['Elsewhere']);

  for (const [values, field] of [[{ channel: 'myspace' }, 'channel'], [{ format: 'x' }, 'format'], [{ plannedTime: '09:30' }, 'plannedOn'], [{ plannedOn: '2030-01-05', plannedTime: '25:00' }, 'plannedTime'], [{ campaignId: ada.organizationId }, 'campaignId'], [{ assigneeId: cleo.id }, 'assigneeId'], [{ status: 'posted' }, 'status'], [{ postedOn: '2030-01-01' }, 'postedOn'], [{ planId: campaign.id }, 'planId']]) {
    assert.equal(refused(await add('posts', { name: 'x', channel: 'x', format: 'text', ...values }), 400).field, field, field);
  }
  // Without its day, a time says nothing.
  assert.equal(ok(await change('posts', item, { plannedOn: null })).plannedTime, null);
  const foreign = ok(await cleo.go('POST', at('campaigns', cleo), { name: 'Hers' }), 201);
  assert.equal(refused(await add('posts', { name: 'x', channel: 'x', format: 'text', campaignId: foreign.id }), 400).field, 'campaignId');
  // Members archive only what they added. Marketing managers archive everything.
  const hers = ok(await add('campaigns', { name: 'By Ada' }), 201);
  refused(await change('campaigns', hers, { archived: true }, ben), 403, 'NOT_ALLOWED');
  await role('marketing_manager');
  ok(await change('campaigns', hers, { archived: true }, ben));
  await role('member');
});

test('a post is written, sent back, approved, and written down as posted', async () => {
  const empty = await post({ text: '' }, ben);
  assert.equal(refused(await step(empty, 'submit', {}, ben), 400).field, 'text');
  const waiting = ok(await step(ok(await change('posts', empty, { text: 'Hot\r\nrolls' }, ben)), 'submit', {}, ben), 201);
  assert.deepEqual([waiting.status, waiting.text], ['review', 'Hot\nrolls']);
  refused(await step(waiting, 'approve', {}, ben), 403, 'NOT_ALLOWED');
  refused(await step(waiting, 'posted', { postedOn: today() }), 409, 'NOT_APPROVED');
  const back = ok(await step(waiting, 'return', { note: 'Add the price' }), 201);
  assert.deepEqual([back.status, back.statusNote], ['draft', 'Add the price']);
  let item = ok(await step(back, 'approve'), 201);
  // Another day changes nothing about the text. Another text needs a new approval.
  item = ok(await change('posts', item, { plannedOn: '2030-03-01' }));
  assert.equal(item.status, 'approved');
  item = ok(await change('posts', item, { hashtags: '#rolls' }));
  assert.equal(item.status, 'draft');
  item = ok(await step(item, 'approve'), 201);
  refused(await step(item, 'approve'), 409, 'ALREADY_DONE');
  refused(await step(item, 'unposted'), 409, 'ALREADY_DONE');
  refused(await step(item, 'return', {}, ben), 403, 'NOT_ALLOWED');

  assert.equal(refused(await step(item, 'posted'), 400).field, 'postedOn');
  assert.equal(refused(await step(item, 'posted', { postedOn: '2099-01-01' }), 400).field, 'postedOn');
  assert.equal(refused(await step(item, 'posted', { postedOn: today(), postedLink: 'javascript:alert(1)' }), 400).field, 'postedLink');
  const done = ok(await step(item, 'posted', { postedOn: today(), postedLink: 'https://example.com/p/1' }, ben), 201);
  assert.deepEqual([done.status, done.postedOn, done.postedLink, done.postedById], ['posted', today(), 'https://example.com/p/1', ben.id]);
  refused(await change('posts', done, { text: 'Something else' }), 409, 'POSTED');
  refused(await step(done, 'return'), 409, 'ALREADY_DONE');
  refused(await step(item, 'posted', { postedOn: today() }), 409);
  const undone = ok(await step(done, 'unposted'), 201);
  assert.deepEqual([undone.status, undone.postedOn, undone.postedLink, undone.postedById], ['approved', null, null, null]);
  refused(await step(undone, 'publish'), 404);
  assert.deepEqual((await actions()).slice(0, 8), ['post.unposted', 'post.posted', 'post.approved', 'post.updated', 'post.updated', 'post.approved', 'post.returned', 'post.submitted']);
});

test('90 days are planned with suggestions that people can edit', async () => {
  const start = new Date('2031-01-06T00:00:00Z'); // a Monday
  const daily = suggest(start, [0, 1, 2, 3, 4, 5, 6], ['x', 'email']);
  assert.equal(daily.length, 90);
  assert.equal(daily.at(-1).plannedOn.toISOString().slice(0, 10), '2031-04-05');
  assert.equal(new Set(daily.map((one) => one.name)).size, 45);
  assert.deepEqual(daily.slice(0, 3).map((one) => one.channel), ['x', 'email', 'x']);

  const body = { startsOn: '2031-01-06', weekdays: [1, 4], channels: ['instagram', 'linkedin'] };
  refused(await add('plans', body, ben), 403, 'NOT_ALLOWED');
  for (const [values, field] of [[{ startsOn: 'soon' }, 'startsOn'], [{ weekdays: [7] }, 'weekdays'], [{ weekdays: 'all' }, 'weekdays'], [{ channels: ['myspace'] }, 'channels'], [{ channels: [] }, 'channels'], [{ themes: ['one'] }, 'themes']]) {
    assert.equal(refused(await add('plans', { ...body, ...values }), 400).field, field, field);
  }
  // Two people press the button at the same moment.
  const both = await Promise.all([add('plans', body), add('plans', body)]);
  assert.deepEqual(both.map((answer) => answer.status).sort(), [201, 409]);
  const plan = both.find((answer) => answer.status === 201).json;
  assert.equal(plan.posts, 26);
  refused(await add('plans', { ...body, startsOn: '2031-04-05' }), 409, 'PLAN_EXISTS');
  refused(await add('plans', { ...body, startsOn: '2030-10-09' }), 409, 'PLAN_EXISTS');
  ok(await add('plans', { ...body, startsOn: '2031-04-06', weekdays: [], channels: [] }), 201);
  assert.equal((await actions()).filter((action) => action === 'post.created' || action === 'plan.created').slice(0, 2).join(), 'plan.created,plan.created');

  const themes = ['One', '', 'Three'];
  const objectives = plan.objectives.with(12, 'Rest');
  const saved = ok(await ada.go('PATCH', at(`plans/${plan.id}`), { updatedAt: plan.updatedAt, themes, objectives }));
  assert.deepEqual([saved.themes, saved.objectives[12]], [themes, 'Rest']);
  refused(await ada.go('PATCH', at(`plans/${plan.id}`), { updatedAt: plan.updatedAt, themes, objectives }), 409, 'CHANGED_MEANWHILE');

  const view = ok(await ada.get(at('calendar?from=2031-01-01&to=2031-01-31')));
  assert.equal(view.posts.length, 8);
  assert.ok(view.posts.every((one) => one.status === 'draft' && one.plannedOn >= '2031-01-06' && !('text' in one)));
  assert.deepEqual(view.plans.map((one) => one.id), [plan.id]);
  // Removing the plan takes away only what nobody has touched.
  const mine = ok(await change('posts', view.posts[0], { text: 'Hello' }));
  refused(await ben.go('POST', at(`plans/${plan.id}/remove`), { updatedAt: saved.updatedAt }), 403, 'NOT_ALLOWED');
  assert.deepEqual(ok(await ada.go('POST', at(`plans/${plan.id}/remove`), { updatedAt: saved.updatedAt }), 201), { removed: 25, kept: 1 });
  const left = ok(await ada.get(at('calendar?from=2031-01-01&to=2031-04-05')));
  assert.deepEqual([left.posts.map((one) => one.id), left.plans], [[mine.id], []]);
  assert.deepEqual((await actions()).slice(0, 2), ['plan.archived', 'post.updated']);
  // What it took away can be restored one by one.
  const [gone] = ok(await ada.get(at('posts?archived=1&search=behind'))).items;
  ok(await change('posts', gone, { archived: false }));
  assert.equal((await actions())[0], 'post.restored');
  ok(await add('plans', body), 201);
});

test('the calendar shows campaigns, and texts for the website', async () => {
  for (const query of ['', 'from=2030-01-01', 'from=2030-01-02&to=2030-01-01', 'from=2030-01-01&to=2030-12-31', 'from=x&to=y']) refused(await ada.get(at(`calendar?${query}`)), 400, 'INVALID_FIELD');
  const text = ok(await add('content', { kind: 'article', title: 'Rye', body: 'x' }), 201);
  const ready = ok(await ada.go('POST', at(`content/${text.id}/approve`), { updatedAt: text.updatedAt }), 201);
  ok(await ada.go('PUT', at('site'), { address: 'berg-bakery', name: 'Berg', language: 'de', online: true }));
  const publishAt = new Date(Date.now() + 5 * 86_400_000).toISOString();
  ok(await ada.go('POST', at(`content/${text.id}/schedule`), { updatedAt: ready.updatedAt, publishAt }), 201);
  const span = `from=${today()}&to=${publishAt.slice(0, 10)}`;
  assert.deepEqual(ok(await ada.get(at(`calendar?${span}`))).texts.map((one) => [one.title, one.publishAt]), [['Rye', publishAt]]);
  ok(await add('campaigns', { name: 'Open end', startsOn: today() }), 201);
  assert.deepEqual(ok(await ada.get(at(`calendar?${span}`))).campaigns.map((one) => one.name), ['Open end']);
  assert.deepEqual(ok(await cleo.get(at(`calendar?${span}`, cleo))), { posts: [], more: false, campaigns: [], texts: [], plans: [] });
  refused(await cleo.get(at(`calendar?${span}`)), 403);
});

test('campaigns from the demo become drafts, once', async () => {
  const send = (campaigns, person = ada) => person.go('POST', at('import/demo-campaigns'), { campaigns });
  const campaigns = [
    { key: 'demo|1', platform: 'Instagram & Facebook', text: '\nDiscover rye! ✨\n\n#rye', savedOn: '2026-12-01' },
    { key: 'demo|2', platform: 'constructor', text: '😀'.repeat(200) }
  ];
  refused(await send(campaigns, ben), 403, 'NOT_ALLOWED');
  refused(await send([{ key: 'x', text: '' }]), 400, 'MISSING_FIELD');
  assert.deepEqual(ok(await send(campaigns), 201), { added: 2, skipped: 0 });
  assert.deepEqual(ok(await send(campaigns), 201), { added: 0, skipped: 2 });
  const [first] = ok(await ada.get(at('posts?search=Discover'))).items;
  assert.deepEqual([first.name, first.channel, first.format, first.status, first.plannedOn], ['Discover rye! ✨', 'instagram', 'image', 'draft', null]);
  assert.match(first.direction, /Channel as written there: Instagram & Facebook\nSaved there on 2026-12-01/);
  const [second] = ok(await ada.get(at('posts?search=😀'))).items;
  assert.deepEqual([second.name, second.channel], ['😀'.repeat(80), 'other']);
});

test('results are typed in, and only for what was posted', async () => {
  const measure = (item, values, person = ada) => person.go('POST', at(`posts/${item.id}/results`), { updatedAt: item.updatedAt, ...values });
  const ready = await approved({ channel: 'tiktok' });
  refused(await measure(ready, { reach: '10', measuredOn: today() }), 409, 'NOT_POSTED');
  const posted = ok(await step(ready, 'posted', { postedOn: today() }), 201);
  for (const [values, field] of [[{ reach: '1.5' }, 'reach'], [{ clicks: '-1' }, 'clicks'], [{ reach: '10' }, 'measuredOn'], [{ reach: '10', measuredOn: '2020-01-01' }, 'measuredOn'], [{ reach: '10', measuredOn: '2099-01-01' }, 'measuredOn'], [{ revenue: '5' }, 'revenue']]) assert.equal(refused(await measure(posted, values), 400).field, field);
  const first = ok(await measure(posted, { reach: '1200', enquiries: '0', measuredOn: today() }, ben), 201);
  assert.deepEqual([first.reach, first.reactions, first.enquiries, first.measuredOn, first.measuredById], [1200, null, 0, today(), ben.id]);
  assert.equal((await actions())[0], 'post.measured');
  refused(await measure(posted, { reach: '1', measuredOn: today() }), 409, 'CHANGED_MEANWHILE');
  refused(await step(first, 'unposted'), 409, 'HAS_RESULTS');
  // A second one without numbers stays unknown, and does not count as zero.
  const second = ok(await step(await approved({ name: 'No numbers', channel: 'tiktok' }), 'posted', { postedOn: today() }), 201);
  const view = ok(await ada.get(at(`marketing/results?from=${today()}&to=${today()}`)));
  assert.deepEqual(view.channels.find((one) => one.channel === 'tiktok'), { channel: 'tiktok', posted: 2, measured: 1, reach: 1200, reactions: null, clicks: null, enquiries: 0 });
  assert.ok(view.waiting.some((one) => one.id === second.id) && !view.waiting.some((one) => one.id === first.id));
  refused(await ada.get(at('marketing/results?from=2030-01-02&to=2030-01-01')), 400);
  const cleared = ok(await measure(first, {}), 201);
  assert.deepEqual([cleared.reach, cleared.measuredOn, cleared.measuredById], [null, null, null]);
  ok(await step(cleared, 'unposted'), 201);
  assert.deepEqual(ok(await cleo.get(at(`marketing/results?from=${today()}&to=${today()}`, cleo))).channels, []);
});

test('a campaign is compared with its deals and expenses, without guessing', async () => {
  refused(await add('campaigns', { name: 'x', budget: '10', currency: 'EUR' }, ben), 403, 'NOT_ALLOWED');
  for (const [values, field] of [[{ budget: '10' }, 'currency'], [{ currency: 'EUR' }, 'budget'], [{ budget: '0', currency: 'EUR' }, 'budget'], [{ budget: '1.5', currency: 'JPY' }, 'budget']]) assert.equal(refused(await add('campaigns', { name: 'x', ...values }), 400).field, field);
  let campaign = ok(await add('campaigns', { name: 'Spring', budget: '100.50', currency: 'EUR' }), 201);
  assert.deepEqual([campaign.budget, campaign.currency], ['100.50', 'EUR']);
  campaign = ok(await change('campaigns', campaign, { objective: 'More rye' }, ben));
  assert.equal(campaign.budget, '100.50');
  refused(await change('campaigns', campaign, { budget: null, currency: null }, ben), 403, 'NOT_ALLOWED');
  await assert.rejects(as(ben, (t) => t.campaign.updateMany({ where: { id: campaign.id }, data: { budgetMinor: 1n } }), ada), /cannot decide about budgets|budget_needs_a_role/);
  await assert.rejects(as(ada, (t) => t.campaign.updateMany({ where: { id: campaign.id }, data: { currency: null } })), /campaign_budget|check constraint/);

  const results = async (person = ada) => ok(await person.get(at(`campaigns/${campaign.id}/results`)));
  const none = await results();
  assert.deepEqual([none.deals, none.won, none.posts.reach, none.money], [0, [], null, { spent: [], budgetLeft: { currency: 'EUR', amount: '100.50' }, perDeal: null, perEnquiry: null, difference: null, returned: null }]);
  const link = { campaignId: campaign.id };
  ok(await add('deals', { name: 'Hotel', stage: 'won', amount: '300', currency: 'EUR', ...link }), 201);
  ok(await add('deals', { name: 'Cafe', ...link }), 201);
  ok(await add('deals', { name: 'Shop', ...link }), 201);
  const expense = ok(await add('expenses', { name: 'Flyers', amount: '120', currency: 'EUR', spentOn: today(), category: 'marketing', ...link }), 201);
  const item = ok(await step(ok(await step(await post(link), 'approve'), 201), 'posted', { postedOn: today() }), 201);
  ok(await ada.go('POST', at(`posts/${item.id}/results`), { updatedAt: item.updatedAt, enquiries: '7', measuredOn: today() }), 201);
  const full = await results();
  assert.deepEqual([full.deals, full.wonDeals, full.won], [3, 1, [{ currency: 'EUR', amount: '300.00' }]]);
  assert.deepEqual(full.money, { spent: [{ currency: 'EUR', amount: '120.00' }], budgetLeft: { currency: 'EUR', amount: '-19.50' }, perDeal: { currency: 'EUR', amount: '40.00' }, perEnquiry: { currency: 'EUR', amount: '17.14' }, difference: { currency: 'EUR', amount: '180.00' }, returned: 150 });
  // Whoever may not see finance learns that, and sees no amounts from it.
  assert.equal((await results(ben)).money, null);
  assert.deepEqual(ok(await ben.get(at(`campaigns/${campaign.id}`))).deals.length, 3);

  // A second currency cannot be compared, so nothing is.
  const yen = ok(await add('expenses', { name: 'Print', amount: '5000', currency: 'JPY', spentOn: today(), category: 'marketing', ...link }), 201);
  const mixed = (await results()).money;
  assert.deepEqual([mixed.spent.length, mixed.budgetLeft, mixed.perDeal, mixed.difference, mixed.returned], [2, null, null, null, null]);
  ok(await change('expenses', yen, { archived: true }));
  ok(await change('expenses', expense, { campaignId: null }));
  assert.deepEqual((await results()).money.spent, []);

  const hers = ok(await cleo.go('POST', at('campaigns', cleo), { name: 'Hers' }), 201);
  for (const [kind, values] of [['deals', { name: 'x' }], ['expenses', { name: 'x', amount: '1', currency: 'EUR', spentOn: today(), category: 'other' }]]) assert.equal(refused(await add(kind, { ...values, campaignId: hers.id }), 400).field, 'campaignId');
  refused(await cleo.get(at(`campaigns/${campaign.id}/results`, cleo)), 404);
  assert.match((await ada.get(at('export/deals.csv'))).json, /,Spring\r\n/);
});

test('the database keeps the same rules without the server', async () => {
  const item = await post();
  const set = (person, data) => as(person, (t) => t.post.updateMany({ where: { id: item.id }, data }), ada);
  await assert.rejects(set(ben, { status: 'approved' }), /cannot decide|post_decision_needs_a_role/);
  await assert.rejects(set(ada, { status: 'posted', postedOn: new Date() }), /only an approved post|post_needs_approval/);
  await set(ada, { status: 'approved' });
  await assert.rejects(set(ada, { status: 'posted' }), /post_posted|check constraint/);
  await set(ben, { status: 'posted', postedOn: new Date(), postedById: ada.id });
  assert.equal(ok(await ada.get(at(`posts/${item.id}`))).postedById, ben.id);
  await assert.rejects(set(ada, { text: 'Changed' }), /posted text cannot change|post_is_final/);
  const forged = await as(ada, (t) => t.post.create({ data: { organizationId: ada.organizationId, name: 'x', channel: 'x', format: 'text', status: 'posted', postedOn: new Date(), createdById: ada.id } }));
  assert.deepEqual([forged.status, forged.postedOn], ['draft', null]);

  await assert.rejects(as(ben, (t) => t.plan.create({ data: { organizationId: ada.organizationId, startsOn: new Date(), themes: ['', '', ''], objectives: Array(13).fill(''), createdById: ben.id } }), ada), /row-level security/);
  await role('viewer');
  await assert.rejects(as(ben, (t) => t.campaign.create({ data: { organizationId: ada.organizationId, name: 'x', createdById: ben.id } }), ada), /row-level security/);
  await assert.rejects(set(ben, { name: 'x' }), /row-level security/);
  ok(await ben.get(at(`calendar?from=${today()}&to=${today()}`)));
  refused(await add('posts', { name: 'x', channel: 'x', format: 'text' }, ben), 403, 'NOT_ALLOWED');
  for (const kind of ['campaign', 'post', 'plan']) {
    assert.equal(await as(cleo, (t) => t[kind].count({ where: { organizationId: ada.organizationId } })), 0, kind);
    assert.equal(await direct[kind].count(), 0, kind);
  }
});
