import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
import { LARGEST_FILE, STORAGE, check } from '../dist/files.js';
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

const bytes = (...parts) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const u16 = (n) => [n >> 8, n & 255];
const segment = (marker, ...content) => { const inside = bytes(...content); return bytes([0xff, marker], u16(inside.length + 2), inside); };
const jpeg = ({ width = 40, height = 30, hidden = '', end = [0xff, 0xd9] } = {}) => bytes(
  [0xff, 0xd8], segment(0xe0, 'JFIF\0'), segment(0xe1, `Exif\0\0${hidden}`), segment(0xe2, 'ICC_PROFILE\0colours'), segment(0xe2, `MPF\0${hidden}`), segment(0xfe, hidden),
  segment(0xc0, [8], u16(height), u16(width), [1, 1, 0x11, 0]), segment(0xda, [1, 1, 0, 0, 63, 0]), [1, 2, 0xff, 0, 3, 0xff, 0xd0, 4], segment(0xc4, [0]), segment(0xda, [1, 1, 0, 0, 63, 0]), [5, 6], end, hidden
);
const part = (name, content) => { const inside = bytes(content); const size = Buffer.alloc(4); size.writeUInt32BE(inside.length); return bytes(size, name, inside, [0, 0, 0, 0]); };
const png = ({ width = 20, hidden = '' } = {}) => bytes([0x89], 'PNG\r\n\x1a\n', part('IHDR', [...[0, 0], ...u16(width), 0, 0, 0, 10, 8, 6, 0, 0, 0]), part('tEXt', hidden), part('eXIf', hidden), part('IDAT', [1, 2, 3]), part('IEND', []), hidden);
const pdf = '%PDF-1.7\n1 0 obj\nendobj\n%%EOF\n';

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
const at = (path, person = ada) => `/api/v1/businesses/${person.organizationId}/${path}`;
const add = (data, { name = 'photo.jpg', person = ada, to = ada, ...query } = {}) => person.go('POST', `${at('files', to)}?${new URLSearchParams({ name, ...query })}`, bytes(data), { 'content-type': 'application/octet-stream' });
const step = (item, name) => ada.go('POST', at(`content/${item.id}/${name}`), { updatedAt: item.updatedAt });
const write = async (values) => ok(await ada.go('POST', at('content'), { kind: 'page', ...values }), 201);
const publish = async (item) => ok(await step(ok(await step(item, 'approve'), 201), 'publish'), 201);
const visit = (path, headers) => browser(() => url).go('GET', `/site/berg-bakery/${path}`, undefined, headers);
const role = async (name) => {
  const { members } = ok(await ada.get('/api/business'));
  ok(await ada.org('update-member-role', { memberId: members.find((member) => member.userId === ben.id).id, role: name, organizationId: ada.organizationId }));
};
const as = (person, work, business = person) => asMember(direct, { organizationId: business.organizationId, userId: person.id }, work);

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
  ok(await ada.go('PUT', at('site'), { address: 'berg-bakery', name: 'Berg Bakery', language: 'de', online: true }));
});

after(async () => {
  await direct?.$disconnect();
  await app?.close();
  await database?.stop();
});

test('a picture keeps its image and colours, and loses everything a camera hid in it', () => {
  for (const [make, type] of [[jpeg, 'image/jpeg'], [png, 'image/png']]) {
    const found = check(make({ hidden: 'GPS 53.07 8.80' }));
    assert.equal(found.type, type);
    assert.ok(!found.data.includes('GPS'), type);
    // Cleaning it again changes nothing.
    assert.deepEqual(check(found.data), found);
  }
  const photo = check(jpeg({ hidden: 'x' }));
  assert.deepEqual([photo.width, photo.height], [40, 30]);
  assert.ok(photo.data.includes('ICC_PROFILE') && photo.data.includes(Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4])) && !photo.data.includes('MPF') && !photo.data.includes('Exif'));
  assert.deepEqual([check(png()).width, check(png()).height], [20, 10]);
});

test('only complete images and PDFs are accepted, whatever they are called', async () => {
  const wrong = {
    empty: '', text: 'hello', html: '<!doctype html><script>alert(1)</script>', svg: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', gif: 'GIF89a\x01\0\x01\0', 'half a JPEG': jpeg().subarray(0, 60),
    'JPEG without an end': jpeg({ end: [] }), 'huge JPEG': jpeg({ width: 60000 }), 'flat JPEG': jpeg({ height: 0 }), 'huge PNG': png({ width: 60000 }), 'half a PNG': png().subarray(0, 50), 'half a PDF': '%PDF-1.7\n', 'only a start': [0xff, 0xd8], 'long part': [0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, 1]
  };
  for (const [name, data] of Object.entries(wrong)) refused(await add(data, { name: 'x.jpg' }), 400, 'NOT_A_FILE');
  // Any cut and any wrong byte must end in an answer, not in a crash or an endless loop.
  for (const whole of [jpeg(), png()]) {
    for (let n = 0; n < whole.length; n += 1) {
      check(whole.subarray(0, n));
      for (const value of [0, 0xff, 0xd9]) { const broken = Buffer.from(whole); broken[n] = value; check(broken); }
    }
  }
  assert.equal(refused(await add(jpeg(), { name: '' }), 400, 'MISSING_FIELD').field, 'name');
  refused(await add(jpeg(), { colour: 'red' }), 400, 'UNKNOWN_FIELD');
  assert.equal((await add(Buffer.alloc(LARGEST_FILE + 1), {})).status, 413);
  assert.equal((await ada.go('POST', at('content'), { kind: 'page', title: 'x', body: 'x'.repeat(200_000) })).status, 413);

  const photo = ok(await add(jpeg(), { name: 'Über.png', description: 'Bread' }), 201);
  assert.deepEqual([photo.type, photo.name, photo.description, photo.width, photo.height, photo.size], ['image/jpeg', 'Über.png', 'Bread', 40, 30, check(jpeg()).data.length]);
  assert.ok(!('data' in photo) && !('organizationId' in photo));
  const list = ok(await ada.get(at('files?search=bread')));
  assert.deepEqual([list.items.map((item) => item.id), list.total, list.used, list.storage], [[photo.id], 1, photo.size, STORAGE]);
  assert.ok(!('data' in list.items[0]));
});

test('a file arrives as it was sent, and cannot run anything', async () => {
  const photo = ok(await add(jpeg(), { name: 'Brot "1".jpg' }), 201);
  const cookie = [...ada.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  const answer = await fetch(url + at(`files/${photo.id}/data`), { headers: { cookie } });
  assert.deepEqual(Buffer.from(await answer.arrayBuffer()), check(jpeg()).data);
  const header = (name) => answer.headers.get(name);
  assert.deepEqual([header('content-type'), header('content-security-policy'), header('x-content-type-options'), header('cache-control')], ['image/jpeg', "default-src 'none'; sandbox", 'nosniff', 'private, no-cache']);
  assert.equal(header('content-disposition'), "inline; filename*=UTF-8''Brot%20%221%22.jpg");
  assert.equal((await ada.go('GET', at(`files/${photo.id}/data`), undefined, { 'if-none-match': header('etag') })).status, 304);
  const prices = ok(await add(pdf, { name: 'prices.pdf' }), 201);
  assert.match((await ada.get(at(`files/${prices.id}/data`))).headers.get('content-disposition'), /^attachment;/);

  assert.equal((await browser(() => url).get(at(`files/${photo.id}/data`))).status, 401);
  refused(await cleo.get(at(`files/${photo.id}/data`)), 403);
  refused(await cleo.get(at(`files/${photo.id}/data`, cleo)), 404, 'NOT_FOUND');
  refused(await cleo.go('GET', at(`files/${photo.id}/data`, cleo), undefined, { 'if-none-match': header('etag') }), 404);
  refused(await add(jpeg(), { person: cleo }), 403);
  assert.equal((await ada.go('POST', at('files?name=x'), bytes(jpeg()), { origin: 'https://evil.example' })).status, 403);
});

test('visitors see a file only while a published text shows it', async () => {
  const [photo, prices, secret] = [ok(await add(jpeg(), { name: 'a.jpg' }), 201), ok(await add(pdf, { name: 'prices.pdf' }), 201), ok(await add(png(), { name: 'b.png' }), 201)];
  const foreign = ok(await add(jpeg(), { person: cleo, to: cleo }), 201);
  refused(await visit(`-/${photo.id}`), 404);
  const body = `Hi\n![Rye "bread" <b>](${photo.id})\nMore [our prices](${prices.id}).\n![](${foreign.id})\n![Prices again](${prices.id})\n[x](${foreign.id})\n[bad](javascript:alert(1))`;
  const draft = await write({ title: 'Our bread', body: body.replaceAll(foreign.id, photo.id) });
  refused(await visit(`-/${photo.id}`), 404);
  const online = await publish(draft);
  const page = ok(await visit('our-bread'));
  assert.ok(page.includes(`<img src="/site/berg-bakery/-/${photo.id}" alt="Rye &quot;bread&quot; &lt;b&gt;" width="40" height="30" loading="lazy">`), page);
  assert.match(page, new RegExp(`<a href="/site/berg-bakery/-/${prices.id}">our prices</a> \\(PDF, 1 KB\\)`));
  assert.match(page, new RegExp(`<p dir="auto"><a href="/site/berg-bakery/-/${prices.id}">Prices again</a>`));
  const shown = await visit(`-/${photo.id}`);
  assert.deepEqual([shown.status, shown.headers.get('content-type')], [200, 'image/jpeg']);
  assert.equal((await visit(`-/${photo.id}`, { 'if-none-match': shown.headers.get('etag') })).status, 304);
  assert.match((await visit(`-/${prices.id}`)).headers.get('content-disposition'), /^attachment; filename\*=UTF-8''prices\.pdf$/);
  for (const path of [`-/${secret.id}`, `-/${foreign.id}`, '-/x', '-', `-/${photo.id}/x`]) refused(await visit(path), 404);
  assert.deepEqual((await direct.file.findMany({ select: { id: true } })).map((file) => file.id).sort(), [photo.id, prices.id].sort());

  // A text that names another business's file or a missing one cannot go online.
  const broken = await write({ title: 'Broken', body });
  refused(await step(ok(await step(broken, 'approve'), 201), 'publish'), 409, 'FILE_MISSING');
  await write({ kind: 'question', title: 'Which bread?', body: `![Rye](${secret.id})` }).then(publish);
  assert.match(ok(await visit('questions')), new RegExp(`<img src="/site/berg-bakery/-/${secret.id}"`));

  ok(await step(online, 'withdraw'), 201);
  assert.equal((await visit(`-/${photo.id}`, { 'if-none-match': shown.headers.get('etag') })).status, 404);
});

test('a file is deleted only by those who may, and never while a text shows it', async () => {
  const drop = (file, person = ada) => person.go('DELETE', at(`files/${file.id}`), {});
  const photo = ok(await add(jpeg()), 201);
  refused(await drop(photo, ben), 403, 'NOT_ALLOWED');
  const text = await publish(await write({ title: 'Shows it', body: `![](${photo.id})` }));
  // Visitors still see the older version.
  const draft = ok(await ada.go('PATCH', at(`content/${text.id}`), { updatedAt: text.updatedAt, body: 'Without it' }));
  refused(await drop(photo), 409, 'FILE_IN_USE');
  assert.deepEqual(ok(await ada.get(at(`files/${photo.id}`))).usedIn, [{ id: text.id, title: 'Shows it' }]);
  await assert.rejects(as(ada, (t) => t.file.deleteMany({ where: { id: photo.id } })), /still shows this file|file_in_use/);
  const off = ok(await step(draft, 'withdraw'), 201);
  ok(await drop(photo));
  refused(await drop(photo), 404, 'NOT_FOUND');
  const back = ok(await ada.go('POST', at(`content/${off.id}/restore`), { updatedAt: off.updatedAt, number: 1 }), 201);
  refused(await step(ok(await step(back, 'approve'), 201), 'publish'), 409, 'FILE_MISSING');

  const his = ok(await add(png(), { person: ben }), 201);
  ok(await drop(his, ben));
  await role('viewer');
  refused(await add(png(), { person: ben }), 403, 'NOT_ALLOWED');
  ok(await ben.get(at('files')));
  await role('member');
  const log = ok(await ada.get('/api/business/activity')).map((entry) => `${entry.actor} ${entry.action}`);
  for (const line of ['ada file.created', 'ada file.deleted', 'ben file.deleted']) assert.ok(log.includes(line), line);
});

test('a post shows images, which belong to its approval and stay while it needs them', async () => {
  const post = (path, values, person = ada) => person.go(path.includes('/') ? 'POST' : 'PATCH', at(`posts/${path}`), values);
  const [one, two] = [ok(await add(jpeg(), { description: 'Bread' }), 201), ok(await add(png(), { name: 'two.png' }), 201)];
  const paper = ok(await add(pdf), 201);
  const his = ok(await cleo.go('POST', `${at('files', cleo)}?name=x`, jpeg(), { 'content-type': 'application/octet-stream' }), 201);
  const make = (images) => ada.go('POST', at('posts'), { name: 'Rye', channel: 'instagram', format: 'image', images });
  for (const wrong of [[paper.id], [his.id], [one.id, one.id], ['x'], [null], 'x', Array(11).fill(one.id)]) assert.equal(refused(await make(wrong), 400).field, 'images', String(wrong));
  assert.deepEqual(ok(await make([]), 201).images, []);
  let item = ok(await make([two.id, one.id]), 201);
  const seen = ok(await ada.get(at(`posts/${item.id}`)));
  assert.deepEqual(seen.files.map((file) => [file.name, file.description, 'data' in file]), [['two.png', null, false], ['photo.jpg', 'Bread', false]]);
  assert.deepEqual(ok(await ada.get(at('files?images=1&search=photo'))).items.some((file) => file.id === paper.id), false);

  // An image needs no text. Another image, or another order, needs a new approval.
  item = ok(await post(`${item.id}/approve`, { updatedAt: item.updatedAt }), 201);
  item = ok(await post(item.id, { updatedAt: item.updatedAt, images: [two.id, one.id], plannedOn: '2030-01-01' }));
  assert.equal(item.status, 'approved');
  item = ok(await post(item.id, { updatedAt: item.updatedAt, images: [one.id, two.id] }));
  assert.equal(item.status, 'draft');
  const drop = (file) => ada.go('DELETE', at(`files/${file.id}`), {});
  refused(await drop(one), 409, 'FILE_IN_USE');
  assert.deepEqual(ok(await ada.get(at(`files/${one.id}`))).posts, [{ id: item.id, name: 'Rye' }]);
  await assert.rejects(as(ada, (t) => t.file.deleteMany({ where: { id: one.id } })), /still shows this file/);
  item = ok(await post(item.id, { updatedAt: item.updatedAt, images: [one.id] }));
  ok(await drop(two));
  item = ok(await post(`${item.id}/approve`, { updatedAt: item.updatedAt }), 201);
  item = ok(await post(`${item.id}/posted`, { updatedAt: item.updatedAt, postedOn: '2026-01-05' }), 201);
  refused(await post(item.id, { updatedAt: item.updatedAt, images: [] }), 409, 'POSTED');
  item = ok(await post(item.id, { updatedAt: item.updatedAt, images: [one.id], name: 'Rye bread' }));

  const set = (images) => as(ada, (t) => t.post.updateMany({ where: { id: item.id }, data: { images } }));
  await assert.rejects(set([]), /posted text cannot change/);
  await assert.rejects(set([his.id]), /does not exist/);
  // One person uses a file while another deletes it. Whoever is second is refused.
  for (let round = 0; round < 5; round++) {
    const file = ok(await add(jpeg()), 201);
    const both = await Promise.allSettled([as(ada, (t) => t.post.create({ data: { organizationId: ada.organizationId, name: 'x', channel: 'x', format: 'image', images: [file.id], createdById: ada.id } })), as(ada, (t) => t.file.deleteMany({ where: { id: file.id } }))]);
    assert.equal(both.filter((answer) => answer.status === 'fulfilled').length, 1);
  }
});

test('the database keeps the same rules without the server', async () => {
  const photo = ok(await add(jpeg()), 201);
  const row = (values, person = ada) => ({ data: { organizationId: ada.organizationId, name: 'x', type: 'application/pdf', size: 1, data: new Uint8Array(bytes(pdf)), createdById: person.id, ...values }, select: { id: true, size: true } });
  await assert.rejects(as(ada, (t) => t.file.updateMany({ data: { name: 'changed' } })), /permission denied/);
  assert.equal((await as(ben, (t) => t.file.deleteMany({ where: { id: photo.id } }), ada)).count, 0);
  assert.equal(await as(cleo, (t) => t.file.count({ where: { id: photo.id } })), 0);
  await assert.rejects(as(cleo, (t) => t.file.create(row({}, cleo))), /row-level security/);
  await assert.rejects(direct.file.create(row({})), /row-level security/);
  await assert.rejects(as(ada, (t) => t.file.create(row({ type: 'text/html' }))), /file_type|check constraint/);
  await role('viewer');
  await assert.rejects(as(ben, (t) => t.file.create(row({}, ben)), ada), /row-level security/);
  // The size is counted, not believed.
  assert.equal((await as(ada, (t) => t.file.create(row({ size: 4_000_000 })))).size, pdf.length);
});

test('the storage of a business has an end', async () => {
  const large = new Uint8Array(LARGEST_FILE);
  const row = () => ({ data: { organizationId: cleo.organizationId, name: 'x', type: 'application/pdf', size: 1, data: large, createdById: cleo.id }, select: { id: true } });
  for (let n = 1; n < STORAGE / LARGEST_FILE; n += 1) await as(cleo, (t) => t.file.create(row()));
  await assert.rejects(as(cleo, (t) => t.file.create(row())), /storage of this business is full|file_storage_full/);
  const { used } = ok(await cleo.get(at('files', cleo)));
  assert.ok(used < STORAGE);
  const rest = bytes('%PDF-1.7\n', Buffer.alloc(STORAGE - used), '%%EOF');
  refused(await add(rest, { person: cleo, to: cleo }), 409, 'STORAGE_FULL');
  ok(await add(jpeg()), 201);
});
