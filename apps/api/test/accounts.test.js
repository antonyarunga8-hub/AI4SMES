import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
import { createTestDatabase } from './support/database.js';

const APP = 'http://localhost:3001';
const FOREIGN = { origin: 'https://evil.example' };
const password = newPassword();
const sent = [];

let database;
let app;
let url;
let reader; // the login account, to look at what was stored
let business; // the business account, to read the log
let visitor = 0;

const start = async (settings) => {
  const server = await createApp({
    appUrl: APP, secret: newPassword(), loginDatabaseUrl: database.loginUrl, appDatabaseUrl: database.appUrl,
    proxies: 1, send: async (message) => { sent.push(message); }, ...settings
  });
  await server.listen(0, '127.0.0.1');
  return [server, `http://127.0.0.1:${server.getHttpServer().address().port}`];
};

/** Someone's browser: it keeps cookies. Every request has its own address, so only the test about limits meets them. */
function browser(cookies = new Map()) {
  const go = async (method, path, body, headers = {}, server = url) => {
    const response = await fetch(server + path, {
      method,
      redirect: 'manual',
      headers: {
        origin: APP,
        cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        'x-forwarded-for': `10.0.${visitor >> 8}.${visitor++ & 255}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...headers
      },
      body: body && JSON.stringify(body)
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0].split(/=(.*)/s);
      if (/max-age=0/i.test(cookie)) cookies.delete(name);
      else cookies.set(name, value);
    }
    const text = await response.text();
    let json;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, json, headers: response.headers };
  };
  return {
    cookies,
    go,
    get: (path) => go('GET', path),
    auth: (path, body = {}, headers) => go('POST', `/api/auth${path}`, body, headers),
    org: (path, body = {}, headers) => go('POST', `/api/auth/organization/${path}`, body, headers)
  };
}

const lastMessage = (to, subject) => sent.findLast((m) => m.to === to && m.subject.includes(subject))?.text;
const linkIn = (text) => { const link = new URL(text.match(/http\S+/)[0]); return link.pathname + link.search; };
const ok = (result) => { assert.equal(result.status, 200, JSON.stringify(result.json)); return result.json; };
const refused = (result, status) => { assert.equal(result.status, status, JSON.stringify(result.json)); };

async function register(name) {
  const person = browser();
  person.email = `${name}@example.test`;
  ok(await person.auth('/sign-up/email', { name, email: person.email, password }));
  assert.ok((await person.get(linkIn(lastMessage(person.email, 'Confirm')))).status < 400);
  person.id = ok(await person.auth('/sign-in/email', { email: person.email, password })).user.id;
  return person;
}

let counter = 0;
const createBusiness = async (person, values) =>
  ok(await person.org('create', { name: 'Test business', slug: `business-${counter++}`, countryCode: 'DE', currency: 'EUR', ...values })).id;

async function invite(from, person, organizationId, role) {
  ok(await from.org('invite-member', { email: person.email, role, organizationId }));
  const invitationId = lastMessage(person.email, 'Join').match(/invitation\?id=(\S+)/)[1];
  return ok(await person.org('accept-invitation', { invitationId })).member.id;
}

const log = (organizationId, person) =>
  asMember(business, { organizationId, userId: person.id }, (t) => t.auditEvent.findMany({ orderBy: { createdAt: 'asc' } }));

let ada;
let ben;
let cleo;

before(async () => {
  database = await createTestDatabase();
  [app, url] = await start();
  reader = connect(database.loginUrl, 2);
  business = connect(database.appUrl, 2);
  [ada, ben, cleo] = [await register('ada'), await register('ben'), await register('cleo')];
});

after(async () => {
  await reader?.$disconnect();
  await business?.$disconnect();
  await app?.close();
  await database?.stop();
});

test('the health page is open, and everything else needs a login', async () => {
  const health = await browser().get('/api/health');
  assert.deepEqual(ok(health), { status: 'ok' });
  assert.equal(health.headers.get('x-powered-by'), null);
  refused(await browser().get('/api/business'), 401);
  refused(await browser().get('/api/business/activity'), 401);
  refused(await browser().get('/api/anything-else'), 404);
  refused(await browser().org('create', { name: 'X', slug: 'x', countryCode: 'DE', currency: 'EUR' }), 401);
});

test('an email must be confirmed before the first login', async () => {
  const dora = browser();
  const login = { email: 'dora@example.test', password };
  ok(await dora.auth('/sign-up/email', { name: 'dora', ...login }));
  refused(await dora.auth('/sign-in/email', login), 403);
  await dora.get(linkIn(lastMessage(login.email, 'Confirm')));
  ok(await dora.auth('/sign-in/email', login));
});

test('passwords need 10 characters and are stored scrambled', async () => {
  refused(await browser().auth('/sign-up/email', { name: 'x', email: 'short@example.test', password: 'ninechars' }), 400);
  const accounts = await reader.account.findMany();
  assert.ok(accounts.length >= 3 && accounts.every((a) => a.password && !a.password.includes(password)));
});

test('signing up twice does not reveal that the account exists', async () => {
  const attempt = (email) => browser().auth('/sign-up/email', { name: 'x', email, password });
  const [known, unknown] = [ok(await attempt(ada.email)), ok(await attempt('new@example.test'))];
  assert.deepEqual(Object.keys(known).sort(), Object.keys(unknown).sort());
  assert.equal(known.token, null);
});

test('a login lasts 7 days, its cookie is hidden from scripts, and no address is kept', async () => {
  const response = await browser().auth('/sign-in/email', { email: ada.email, password });
  const cookie = response.headers.getSetCookie().find((c) => c.includes('session_token'));
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  const sessions = await reader.session.findMany();
  assert.ok(sessions.length > 0 && sessions.every((s) => s.ipAddress === null));
  assert.ok(sessions.every((s) => Math.abs(s.expiresAt - s.createdAt - 7 * 86400000) < 60000));
});

test('a business needs a name, a country and a currency, and is saved with its owner and log', async () => {
  const id = await createBusiness(ada, { name: 'Ada Ltd', countryCode: 'KE', currency: 'KES' });
  const current = ok(await ada.get('/api/business'));
  assert.deepEqual([current.name, current.countryCode, current.currency, current.role], ['Ada Ltd', 'KE', 'KES', 'owner']);
  assert.deepEqual(current.members.map((m) => m.email), [ada.email]);
  assert.deepEqual((await log(id, ada)).map((e) => [e.action, e.actorType, e.actorId]), [['organization.created', 'user', ada.id], ['member.joined', 'user', ada.id]]);
  const total = await reader.organization.count();
  for (const wrong of [{ currency: undefined }, { countryCode: undefined }, { currency: 'ABC' }, { countryCode: 'de' }, { countryCode: 'QQ' }, { name: ' ' }, { logo: 'https://x.example' }, { metadata: { a: 1 } }]) {
    refused(await ada.org('create', { name: 'X', slug: 'wrong', countryCode: 'DE', currency: 'EUR', ...wrong }), 400);
  }
  assert.equal(await reader.organization.count(), total);
});

test('if the owner cannot be saved, neither is the business', async () => {
  const total = await reader.organization.count();
  await database.setup.query('REVOKE INSERT ON "member" FROM ai4smes_login');
  try {
    assert.ok((await ada.org('create', { name: 'Half', slug: 'half', countryCode: 'DE', currency: 'EUR' })).status >= 500);
  } finally {
    await database.setup.query('GRANT INSERT ON "member" TO ai4smes_login');
  }
  assert.equal(await reader.organization.count(), total);
});

test('one person can switch between businesses, but not into someone else\'s', async () => {
  const [first, second] = [await createBusiness(ada, { name: 'First' }), await createBusiness(ada, { name: 'Second', currency: 'USD', countryCode: 'US' })];
  for (const [id, name, currency] of [[first, 'First', 'EUR'], [second, 'Second', 'USD']]) {
    ok(await ada.org('set-active', { organizationId: id }));
    const current = ok(await ada.get('/api/business'));
    assert.deepEqual([current.name, current.currency], [name, currency]);
  }
  refused(await ben.org('set-active', { organizationId: first }), 403);
  refused(await ben.get('/api/business'), 403);
  refused(await ben.get(`/api/auth/organization/get-full-organization?organizationId=${first}`), 403);
  refused(await ben.get(`/api/auth/organization/list-members?organizationId=${first}`), 403);
});

test('an invitation works once, for 48 hours, and only for the invited person', async () => {
  const organizationId = await createBusiness(ada);
  ok(await ada.org('invite-member', { email: ben.email, role: 'member', organizationId }));
  const { id: invitationId, expiresAt, createdAt } = await reader.invitation.findFirst({ where: { organizationId } });
  assert.ok(Math.abs(expiresAt - createdAt - 2 * 86400000) < 60000);
  refused(await cleo.org('accept-invitation', { invitationId }), 403);
  await reader.invitation.update({ where: { id: invitationId }, data: { expiresAt: new Date(0) } });
  refused(await ben.org('accept-invitation', { invitationId }), 400);
  await reader.invitation.update({ where: { id: invitationId }, data: { expiresAt } });
  ok(await ben.org('accept-invitation', { invitationId }));
  refused(await ben.org('accept-invitation', { invitationId }), 400);
  assert.equal(ok(await ben.get('/api/business')).role, 'member');
});

test('each role can do exactly what was agreed', async () => {
  const organizationId = await createBusiness(ada);
  const admin = await invite(ada, ben, organizationId, 'admin');
  const member = await invite(ada, cleo, organizationId, 'member');
  const owner = (await reader.member.findFirst({ where: { organizationId, userId: ada.id } })).id;
  const rename = (who) => who.org('update', { organizationId, data: { name: 'Renamed' } });
  const setRole = (who, memberId, role) => who.org('update-member-role', { organizationId, memberId, role });
  const ask = (who, role) => who.org('invite-member', { organizationId, email: `guest-${counter++}@example.test`, role });
  const remove = (who, memberIdOrEmail) => who.org('remove-member', { organizationId, memberIdOrEmail });
  const no = async (attempt) => { const { status } = await attempt; assert.ok(status >= 400 && status < 500, String(status)); };

  // Member
  for (const attempt of [rename(cleo), ask(cleo, 'member'), remove(cleo, admin), remove(cleo, owner), setRole(cleo, member, 'admin'), setRole(cleo, member, 'owner')]) await no(attempt);
  // Admin
  ok(await rename(ben));
  ok(await ask(ben, 'member'));
  ok(await ask(ben, 'admin'));
  ok(await setRole(ben, member, 'admin'));
  ok(await setRole(ben, member, 'member'));
  for (const attempt of [ask(ben, 'owner'), setRole(ben, admin, 'owner'), setRole(ben, member, 'owner'), setRole(ben, owner, 'member'), remove(ben, owner)]) await no(attempt);
  // Nobody
  for (const who of [ada, ben, cleo]) await no(who.org('delete', { organizationId }));
  for (const role of ['superuser', 'owner,admin', ['admin', 'member'], '']) { await no(ask(ada, role)); await no(setRole(ada, member, role)); }
  for (const data of [{ slug: 'other' }, { logo: 'x' }, { name: '' }, { currency: 'ABC' }, { currency: null }, { countryCode: 'de' }, { name: 'X', currency: '' }]) refused(await ada.org('update', { organizationId, data }), 400);
  for (const data of [{ currency: 'USD' }, { countryCode: 'US' }, { name: 'X', currency: 'USD' }]) { await no(ben.org('update', { organizationId, data })); await no(cleo.org('update', { organizationId, data })); }
  // The activity log
  for (const [who, status] of [[ada, 200], [ben, 200], [cleo, 403]]) {
    ok(await who.org('set-active', { organizationId }));
    assert.equal((await who.get('/api/business/activity')).status, status);
  }
  // Owner
  ok(await ada.org('update', { organizationId, data: { countryCode: 'US', currency: 'USD' } }));
  ok(await setRole(ada, admin, 'owner'));
  ok(await setRole(ben, owner, 'member'));
  ok(await remove(ben, owner));
  const { currency, name } = await reader.organization.findUnique({ where: { id: organizationId } });
  assert.deepEqual([currency, name], ['USD', 'Renamed']);
  const [latest] = ok(await ben.get('/api/business/activity'));
  assert.deepEqual([latest.action, latest.actor, latest.subject], ['member.removed', 'ben', null], 'people who left have no name in the log');
});

test('the only owner cannot leave, step down or be removed', async () => {
  const organizationId = await createBusiness(ada);
  const { id } = await reader.member.findFirst({ where: { organizationId } });
  refused(await ada.org('leave', { organizationId }), 400);
  refused(await ada.org('update-member-role', { organizationId, memberId: id, role: 'admin' }), 400);
  refused(await ada.org('remove-member', { organizationId, memberIdOrEmail: id }), 400);
  await invite(ada, ben, organizationId, 'owner');
  const both = await Promise.all([ada, ben].map((who) => who.org('leave', { organizationId })));
  assert.equal(both.filter((r) => r.status === 200).length, 1, JSON.stringify(both.map((r) => r.status)));
  assert.equal(await reader.member.count({ where: { organizationId, role: 'owner' } }), 1);
});

test('a removed member loses access at once, and every step is in the log under the right name', async () => {
  const organizationId = await createBusiness(ada);
  const member = await invite(ada, ben, organizationId, 'member');
  await invite(ada, cleo, organizationId, 'member');
  ok(await ada.org('update-member-role', { organizationId, memberId: member, role: 'admin' }));
  ok(await ada.org('update', { organizationId, data: { name: 'Better name' } }));
  ok(await ben.get('/api/business'));
  ok(await ada.org('remove-member', { organizationId, memberIdOrEmail: member }));
  refused(await ben.get('/api/business'), 403);
  ok(await cleo.org('leave', { organizationId }));
  ok(await ada.org('invite-member', { organizationId, email: ben.email, role: 'member' }));
  const open = await reader.invitation.findFirst({ where: { organizationId, status: 'pending' } });
  ok(await ada.org('cancel-invitation', { invitationId: open.id }));

  const entries = await log(organizationId, ada);
  assert.deepEqual(entries.map((e) => [e.action, e.actorId, e.changedFields.join()]), [
    ['organization.created', ada.id, ''], ['member.joined', ada.id, ''],
    ['invitation.created', ada.id, ''], ['invitation.accepted', ben.id, 'status'], ['member.joined', ben.id, ''],
    ['invitation.created', ada.id, ''], ['invitation.accepted', cleo.id, 'status'], ['member.joined', cleo.id, ''],
    ['member.updated', ada.id, 'role'], ['organization.updated', ada.id, 'name'],
    ['member.removed', ada.id, ''], ['member.left', cleo.id, ''],
    ['invitation.created', ada.id, ''], ['invitation.canceled', ada.id, 'status']
  ]);
  assert.ok(entries.every((e) => e.actorType === 'user'));
  assert.equal(entries.find((e) => e.action === 'member.removed').entityId, ben.id);
  for (const secret of [ben.email, 'Better name']) assert.ok(!JSON.stringify(entries).includes(secret), 'the log holds no contents');
});

test('requests from other websites cannot change anything', async () => {
  const organizationId = await createBusiness(ada);
  const before = await reader.organization.findUnique({ where: { id: organizationId } });
  for (const headers of [FOREIGN, { origin: '' }, { origin: 'null' }, { origin: 'http://localhost:3001.evil.example' }]) {
    refused(await ada.org('update', { organizationId, data: { name: 'Forged' } }, headers), 403);
    refused(await ada.go('POST', '/api/business', {}, headers), 403);
  }
  assert.deepEqual(await reader.organization.findUnique({ where: { id: organizationId } }), before);
  refused(await ada.go('POST', '/api/business', {}), 404); // our own address passes the check
  const foreign = await ada.go('GET', '/api/business', undefined, FOREIGN);
  assert.notEqual(foreign.headers.get('access-control-allow-origin'), FOREIGN.origin);
});

test('an unusual address cannot skip the log', async () => {
  const organizationId = await createBusiness(ada);
  const before = (await log(organizationId, ada)).length;
  for (const path of ['//organization/update', '/organization//update', '/organization%2Fupdate', '/./organization/update', '/organization/update/', '/ORGANIZATION/update']) {
    await ada.auth(path, { organizationId, data: { name: `By ${path}` } });
  }
  const added = (await log(organizationId, ada)).slice(before);
  assert.ok(added.every((e) => e.actorId === ada.id), JSON.stringify(added));
});

test('a new password ends every login, and logging out ends one', async () => {
  const [phone, laptop] = [browser(), browser()];
  for (const device of [phone, laptop]) ok(await device.auth('/sign-in/email', { email: cleo.email, password }));
  const copy = browser(new Map(phone.cookies));
  ok(await phone.auth('/sign-out'));
  assert.equal((await copy.get('/api/auth/get-session')).json, null);
  assert.ok((await laptop.get('/api/auth/get-session')).json.user);

  ok(await browser().auth('/request-password-reset', { email: cleo.email, redirectTo: `${APP}/reset` }));
  ok(await browser().auth('/request-password-reset', { email: 'nobody@example.test' }));
  const token = lastMessage(cleo.email, 'Reset').match(/reset-password\/([^?\s]+)/)[1];
  const fresh = newPassword();
  ok(await browser().auth('/reset-password', { token, newPassword: fresh }));
  refused(await browser().auth('/reset-password', { token, newPassword: password }), 400);
  assert.equal((await laptop.get('/api/auth/get-session')).json, null);
  refused(await browser().auth('/sign-in/email', { email: cleo.email, password }), 401);
  ok(await browser().auth('/sign-in/email', { email: cleo.email, password: fresh }));
});

test('people cannot delete their account or change their email yet', async () => {
  refused(await ben.auth('/delete-user', { password }), 404);
  assert.ok((await ben.auth('/change-email', { newEmail: 'other@example.test' })).status >= 400);
  assert.equal((await reader.user.findUnique({ where: { id: ben.id } })).email, ben.email);
});

test('repeated login attempts are slowed down, and a made-up address does not help', async () => {
  const attempt = (address, server) => browser().go('POST', '/api/auth/sign-in/email', { email: ada.email, password: 'wrong-password' }, { 'x-forwarded-for': address, 'x-ai4smes-visitor': `10.9.9.${visitor++ & 255}` }, server);
  const statuses = [];
  for (let i = 0; i < 5; i++) statuses.push((await attempt('10.8.8.8')).status);
  assert.deepEqual(statuses, [401, 401, 401, 429, 429]);
  assert.equal((await attempt('10.8.8.9')).status, 401, 'someone else is not affected');
  // The visitor adds an address in front; our proxy adds the real one behind it.
  assert.equal((await attempt('1.2.3.4, 10.8.8.8')).status, 429);
  // With no proxy, forwarded addresses are ignored.
  const [direct, directUrl] = await start({ proxies: 0 });
  try {
    const seen = [];
    for (let i = 0; i < 5; i++) seen.push((await attempt(`10.7.7.${i}`, directUrl)).status);
    assert.deepEqual(seen, [401, 401, 401, 429, 429]);
  } finally {
    await direct.close();
  }
});

test('a failing email service does not undo a change or break the server', async () => {
  const organizationId = await createBusiness(ada);
  const [broken, brokenUrl] = await start({ send: async () => { throw new Error('email is down'); } });
  try {
    // The login cookie belongs to the usual server's secret, so log in again here.
    const person = browser();
    ok(await person.go('POST', '/api/auth/sign-in/email', { email: ada.email, password }, {}, brokenUrl));
    ok(await person.go('POST', '/api/auth/organization/invite-member', { organizationId, email: 'late@example.test', role: 'member' }, {}, brokenUrl));
    assert.equal(await reader.invitation.count({ where: { organizationId, email: 'late@example.test' } }), 1);
  } finally {
    await broken.close();
  }
});

test('many changes at once all finish', async () => {
  const organizationId = await createBusiness(ada);
  const before = (await log(organizationId, ada)).length;
  const started = Date.now();
  const results = await Promise.all(Array.from({ length: 40 }, (_, i) => ada.org('update', { organizationId, data: { name: `Name ${i}` } })));
  const leaving = await Promise.all(Array.from({ length: 40 }, () => ada.org('leave', { organizationId })));
  assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => r.status)));
  assert.ok(leaving.every((r) => r.status === 400), JSON.stringify(leaving.map((r) => r.status)));
  assert.equal((await log(organizationId, ada)).length, before + 40);
  assert.ok(Date.now() - started < 10000, `took ${Date.now() - started} ms`);
});
