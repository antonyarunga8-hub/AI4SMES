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

const item = (values) => ({ description: 'Bread', quantity: '1', unitPrice: '100', taxRate: '0', ...values });
const paper = (values) => ({ customerName: 'Hotel Adler', currency: 'EUR', issuedOn: '2026-11-02', validUntil: '2026-11-30', lines: [item()], ...values });
const bill = ({ validUntil: dueOn, ...values }) => ({ ...values, dueOn });
const draft = async (values, person = ada) => ok(await add('offers', paper(values), person), 201);
const act = (kind, record, action, values, person = ada) => person.go('POST', at(`${kind}/${record.id}/${action}`), { updatedAt: record.updatedAt, ...values });
const offer = (record, action, values, person) => act('offers', record, action, values, person);
const invoice = (record, action, values, person) => act('invoices', record, action, values, person);
const issued = async (values) => ok(await offer(await draft(values), 'issue'), 201);
const billed = async (values) => ok(await invoice(ok(await add('invoices', bill(paper(values))), 201), 'issue'), 201);
const money = (amount) => ({ amount, paidOn: '2026-11-05', method: 'cash' });
const credit = (values) => ({ issuedOn: '2026-11-10', reason: 'Broken', ...values });
const DAY = { decidedOn: '2026-11-04' };
const list = async (path, person = ada) => ok(await person.get(at(path)));

test('a quote from draft to invoice', async () => {
  ok(await ada.go('PATCH', at('finance/settings'), { sellerAddress: 'Marktplatz 1', taxNumber: 'DE123', taxName: 'VAT' }));
  const company = ok(await add('companies', { name: 'Hotel Adler' }), 201);
  const deal = ok(await add('deals', { name: 'Breakfast', companyId: company.id }), 201);
  await role('member');
  let quote = await draft({ customerName: '', companyId: company.id, dealId: deal.id, lines: [item({ quantity: '2.5', unitPrice: '10', taxRate: '7' }), item({ description: 'Cake', unitPrice: '30.5', taxRate: '19' })] }, ben);
  assert.deepEqual([quote.status, quote.number, quote.customerName, quote.net, quote.tax, quote.total, quote.validUntil], ['draft', null, 'Hotel Adler', '55.50', '7.55', '63.05', '2026-11-30']);
  refused(await add('offers', paper({ validUntil: '2026-11-01' })), 400, 'INVALID_FIELD');
  refused(await add('offers', paper({ lines: [] })), 400, 'MISSING_FIELD');
  refused(await add('offers', paper({ dealId: company.id })), 400, 'INVALID_FIELD');
  refused(await add('offers', paper({ number: '7' })), 400);
  const old = quote;
  quote = ok(await ben.go('PUT', at(`offers/${quote.id}`), paper({ updatedAt: quote.updatedAt, companyId: company.id, dealId: deal.id, message: 'Gladly', lines: [item({ taxRate: '19' })] })));
  refused(await ben.go('PUT', at(`offers/${quote.id}`), paper({ updatedAt: old.updatedAt })), 409, 'CHANGED_MEANWHILE');

  // A member writes, someone with the role decides.
  refused(await offer(quote, 'issue', {}, ben), 403, 'NOT_ALLOWED');
  refused(await offer(quote, 'accept', DAY), 409, 'NOT_OPEN');
  quote = ok(await offer(quote, 'issue'), 201);
  assert.deepEqual([quote.status, quote.number, quote.sellerName, quote.sellerAddress, quote.sellerTaxNumber, quote.taxName], ['open', 'Q-0001', 'bakery', 'Marktplatz 1', 'DE123', 'VAT']);
  refused(await ada.go('PUT', at(`offers/${quote.id}`), paper({ updatedAt: quote.updatedAt })), 409, 'OFFER_NOT_DRAFT');
  refused(await offer(quote, 'withdraw', {}, ben), 403, 'NOT_ALLOWED');
  refused(await offer(quote, 'invoice', { issuedOn: '2026-11-05', dueOn: '2026-12-05' }), 409, 'NOT_ACCEPTED');
  refused(await offer(quote, 'accept', { decidedOn: '2099-01-01' }), 400, 'INVALID_FIELD');
  quote = ok(await offer(quote, 'decline', { ...DAY, decisionNote: 'By phone' }, ben), 201);
  assert.deepEqual([quote.status, quote.decidedOn, quote.decisionNote], ['declined', '2026-11-04', 'By phone']);
  quote = ok(await offer(quote, 'reopen', {}, ben), 201);
  assert.deepEqual([quote.status, quote.decidedOn, quote.decisionNote], ['open', null, null]);
  quote = ok(await offer(quote, 'accept', DAY, ben), 201);

  const days = { issuedOn: '2026-11-05', dueOn: '2026-12-05' };
  refused(await offer(quote, 'invoice', days, ben), 403, 'NOT_ALLOWED');
  refused(await offer(quote, 'invoice', { ...days, dueOn: '2026-11-01' }), 400, 'INVALID_FIELD');
  const twice = await Promise.all([offer(quote, 'invoice', days), offer(quote, 'invoice', days)]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [201, 409], 'one quote makes one invoice');
  quote = await list(`offers/${quote.id}`);
  const made = await list(`invoices/${quote.invoiceId}`);
  assert.deepEqual([made.status, made.total, made.customerName, made.companyId, made.message, made.dueOn, made.lines, made.offers.length], ['draft', '119.00', 'Hotel Adler', company.id, 'Quote Q-0001', '2026-12-05', quote.lines, 1]);
  refused(await offer(quote, 'invoice', days), 409, 'HAS_INVOICE');
  refused(await offer(quote, 'reopen'), 409, 'HAS_INVOICE');
  // An invoice that was thrown away does not block the quote.
  ok(await invoice(made, 'void'), 201);
  quote = ok(await offer(quote, 'invoice', days), 201);
  assert.notEqual(quote.invoiceId, made.id);

  assert.deepEqual((await list(`offers?deal=${deal.id}`)).items.map((o) => o.number), ['Q-0001']);
  assert.equal((await list(`offers?deal=${company.id}`)).total, 0);
  const seen = (await actions()).filter((a) => a.startsWith('offer.')).reverse();
  assert.deepEqual(seen, ['offer.created', 'offer.updated', 'offer.issued', 'offer.declined', 'offer.reopened', 'offer.accepted', 'offer.invoiced', 'offer.invoiced']);
});

test('quotes are found by state, and what has expired depends on the day', async () => {
  const open = await issued({ customerName: 'Café Findmich' });
  const gone = ok(await offer(await issued({ customerName: 'Findmich too' }), 'withdraw'), 201);
  refused(await offer(gone, 'accept', DAY), 409, 'NOT_OPEN');
  const thrown = ok(await offer(await draft({ customerName: 'Findmich draft' }), 'discard'), 201);
  const names = async (query) => (await list(`offers?search=findmich&${query}`)).items.map((o) => o.id);
  assert.deepEqual(await names('status=open&today=2026-11-30'), [open.id]);
  assert.deepEqual(await names('status=expired&today=2026-11-30'), []);
  assert.deepEqual(await names('status=expired&today=2026-12-01'), [open.id]);
  assert.deepEqual(await names('status=withdrawn'), [gone.id]);
  assert.deepEqual(await names('status=discarded'), [thrown.id]);
  assert.equal((await names('')).length, 2);
  assert.deepEqual((await list(`offers?search=${open.number}`)).items.map((o) => o.id), [open.id]);
  assert.equal((await list('offers')).items[0].lines, undefined);
});

test('numbers of quotes and credit notes have no gaps when many are given at once', async () => {
  const drafts = await Promise.all(Array.from({ length: 6 }, () => draft()));
  const results = await Promise.all([offer({ ...drafts[0], updatedAt: '2020-01-01T00:00:00.000Z' }, 'issue'), ...drafts.map((d) => offer(d, 'issue'))]);
  refused(results[0], 409, 'CHANGED_MEANWHILE');
  const count = (all) => all.map((n) => Number(n.split('-')[1])).sort((a, b) => a - b);
  const numbers = count(results.slice(1).map((r) => ok(r, 201).number));
  assert.deepEqual(numbers, numbers.map((_, i) => numbers[0] + i));
  const bills = [];
  for (let n = 0; n < 5; n += 1) bills.push(await billed());
  const credits = count((await Promise.all(bills.map((b) => invoice(b, 'credit-notes', credit({ whole: 'yes' }))))).map((r) => ok(r, 201).creditNotes[0].number));
  assert.deepEqual(credits, [1, 2, 3, 4, 5]);
});

test('a credit note lowers what is owed, and money given back is written down', async () => {
  const lines = [item({ taxRate: '19' }), item({ description: 'Cake', unitPrice: '50', taxRate: '7' })];
  let owed = await billed({ customerName: 'Crediting', lines });
  assert.equal(owed.total, '172.50');
  refused(await invoice(owed, 'credit-notes', credit({ lines: [item({ taxRate: '5' })] })), 400, 'OTHER_TAX');
  refused(await invoice(owed, 'credit-notes', credit({ lines: [item({ unitPrice: '146', taxRate: '19' })] })), 409, 'TOO_MUCH_CREDIT');
  refused(await invoice(owed, 'credit-notes', credit({ lines: [item({ unitPrice: '-1', taxRate: '7' })] })), 400);
  refused(await invoice(owed, 'credit-notes', credit({ whole: 'yes', reason: '' })), 400, 'MISSING_FIELD');
  refused(await invoice(owed, 'credit-notes', credit({ whole: 'yes', issuedOn: '2026-11-01' })), 400, 'INVALID_FIELD');
  refused(await invoice(owed, 'credit-notes', credit({ whole: 'yes', issuedOn: '2099-11-01' })), 400, 'INVALID_FIELD');
  refused(await invoice(owed, 'refunds', money('1')), 409, 'TOO_MUCH_BACK');

  const twice = await Promise.all([1, 2].map(() => invoice(owed, 'credit-notes', credit({ lines: [lines[1]] }))));
  assert.deepEqual(twice.map((r) => r.status).sort(), [201, 409], 'the same one sent twice counts once');
  owed = await list(`invoices/${owed.id}`);
  assert.deepEqual([owed.status, owed.credited, owed.due, owed.creditNotes[0].total, owed.creditNotes[0].tax, owed.creditNotes[0].reason], ['open', '53.50', '119.00', '53.50', '3.50', 'Broken']);
  refused(await invoice(owed, 'void', { reason: 'x' }), 409, 'HAS_CREDIT');
  refused(await invoice(owed, 'credit-notes', credit({ whole: 'yes' })), 409, 'ALREADY_CREDITED');
  refused(await invoice(owed, 'payments', money('119.01')), 409, 'TOO_MUCH');
  owed = ok(await invoice(owed, 'payments', money('119')), 201);
  assert.deepEqual([owed.status, owed.due], ['paid', '0.00']);

  // Now the customer gets something back.
  owed = ok(await invoice(owed, 'credit-notes', credit({ lines: [item({ unitPrice: '50', taxRate: '19' })] })), 201);
  assert.deepEqual([owed.status, owed.due, owed.toReturn], ['refund', '0.00', '59.50']);
  assert.deepEqual((await list('invoices?status=refund')).items.map((i) => i.id), [owed.id]);
  const sums = async () => (await list('finance/summary?today=2026-12-31&from=2026-11-01&to=2026-11-30')).find((s) => s.currency === 'EUR');
  const before = await sums();
  assert.equal(before.toReturn, '59.50');
  refused(await invoice(owed, 'payments', money('1')), 409, 'TOO_MUCH');
  refused(await invoice(owed, 'refunds', money('59.51')), 409, 'TOO_MUCH_BACK');
  owed = ok(await invoice(owed, 'refunds', money('59.50')), 201);
  assert.deepEqual([owed.status, owed.paid, owed.toReturn, owed.payments[1].refund], ['paid', '59.50', '0.00', true]);
  const later = await sums();
  assert.deepEqual([later.toReturn, Number(before.received) - Number(later.received), later.invoiced, later.credited], ['0.00', 59.5, before.invoiced, before.credited]);
  // The payment cannot disappear from under the money given back.
  refused(await invoice(owed, `payments/${owed.payments[0].id}/cancel`), 409, 'HAS_REFUND');
  owed = ok(await invoice(owed, `payments/${owed.payments[1].id}/cancel`), 201);
  assert.equal(owed.status, 'refund');

  const whole = ok(await invoice(await billed({ customerName: 'Whole', lines }), 'credit-notes', credit({ whole: 'yes' })), 201);
  assert.deepEqual([whole.status, whole.due, whole.credited, whole.creditNotes[0].lines.length], ['credited', '0.00', '172.50', 2]);
  assert.ok((await list('invoices?status=credited')).items.some((i) => i.id === whole.id));
  assert.ok(!(await list('invoices?status=paid')).items.some((i) => i.id === whole.id));
  assert.ok(!(await list('invoices?status=overdue&today=2027-01-01')).items.some((i) => i.id === whole.id));
  const text = await list('export/credit-notes.csv');
  assert.match(text, /CN-0001/);
  assert.match(text, new RegExp(`${whole.creditNotes[0].number}.*${whole.number}.*Whole.*172\\.50.*EUR.*Broken`));
  const seen = await actions();
  for (const action of ['credit_note.created', 'payment.refunded', 'payment.cancelled']) assert.ok(seen.includes(action), action);
});

test('the database keeps quotes and credit notes as they were sent, even without the server', async () => {
  const sentQuote = await issued();
  const update = (id, data, person = ada) => as(person, (t) => t.offer.updateMany({ where: { id }, data }), ada);
  for (const data of [{ customerName: 'x' }, { totalMinor: 1n, netMinor: 1n }, { number: 99 }, { validUntil: new Date('2030-01-01') }]) await assert.rejects(update(sentQuote.id, data), /issued quote cannot be changed/);
  await assert.rejects(update(sentQuote.id, { status: 'draft' }), /cannot go this way/);
  await assert.rejects(update(sentQuote.id, { status: 'accepted' }), /offer_decided/);
  await role('member');
  await assert.rejects(update(sentQuote.id, { status: 'withdrawn' }, ben), /cannot decide about quotes/);
  await assert.rejects(update((await draft()).id, { status: 'open', number: 500, issuedAt: new Date(), sellerName: 'x', taxName: 'x' }, ben), /cannot decide about quotes/);
  await assert.rejects(as(ben, (t) => t.letterhead.updateMany({ data: { nextOffer: 900 } }), ada), /row-level security/);
  await assert.rejects(as(ada, (t) => t.letterhead.updateMany({ data: { nextOffer: 1 } })), /cannot go down/);

  const one = ok(await invoice(await billed(), 'credit-notes', credit({ lines: [item({ unitPrice: '40' })] })), 201);
  const note = (values) => as(ada, (t) => t.creditNote.create({ data: { organizationId: ada.organizationId, createdById: ada.id, invoiceId: one.id, number: 700, issuedOn: new Date('2026-11-10'), reason: 'x', currency: 'EUR', lines: [], taxes: [], netMinor: 6001n, taxMinor: 0n, totalMinor: 6001n, ...values } }));
  await assert.rejects(note(), /invoice_credited_in_range/);
  await assert.rejects(note({ netMinor: 1n, totalMinor: 1n, currency: 'USD' }), /in its own currency/);
  await assert.rejects(note({ netMinor: 1n, totalMinor: 1n, invoiceId: ok(await add('invoices', bill(paper())), 201).id }), /only an issued invoice/);
  await assert.rejects(as(ada, (t) => t.creditNote.updateMany({ data: { reason: 'y' } })), /permission denied/);
  await assert.rejects(as(ada, (t) => t.creditNote.deleteMany()), /permission denied/);
  await assert.rejects(as(ada, (t) => t.invoice.updateMany({ where: { id: one.id }, data: { creditedMinor: 0n } })), /sum of the credit notes/);
  // Nobody sets the balance: it is worked out again.
  await as(ada, (t) => t.invoice.updateMany({ where: { id: one.id }, data: { balanceMinor: 1n } }));
  assert.equal((await list(`invoices/${one.id}`)).due, '60.00');
  await assert.rejects(as(ada, (t) => t.payment.create({ data: { organizationId: ada.organizationId, createdById: ada.id, invoiceId: one.id, amountMinor: 1n, refund: true, paidOn: new Date('2026-11-10'), method: 'cash' } })), /more than the customer gets back/);
});

test('quotes stay inside the business and its roles', async () => {
  const quote = await issued({ customerName: 'Secret' });
  const owed = await billed();
  for (const path of ['offers', `offers/${quote.id}`, 'export/credit-notes.csv']) {
    refused(await cleo.get(at(path)), 403);
    refused(await browser(() => url).get(at(path)), 401);
  }
  refused(await cleo.get(at(`offers/${quote.id}`, cleo)), 404);
  refused(await cleo.go('POST', at(`offers/${quote.id}/accept`, cleo), { updatedAt: quote.updatedAt, ...DAY }), 404);
  assert.equal(await as(cleo, (t) => t.offer.count()), 0);
  refused(await offer(quote, 'toString'), 404);

  await role('viewer');
  assert.equal((await list(`offers/${quote.id}`, ben)).customerName, 'Secret');
  refused(await ben.go('POST', at('offers'), paper()), 403, 'NOT_ALLOWED');
  refused(await offer(quote, 'accept', DAY, ben), 403, 'NOT_ALLOWED');
  await assert.rejects(as(ben, (t) => t.offer.updateMany({ where: { id: quote.id }, data: { decisionNote: 'x' } }), ada), /row-level security/);

  await role('sales_manager');
  const own = ok(await ben.go('POST', at('offers'), paper()), 201);
  let mine = ok(await offer(own, 'issue', {}, ben), 201);
  assert.equal(mine.sellerAddress, 'Marktplatz 1', 'without seeing the invoice settings');
  mine = ok(await offer(mine, 'accept', DAY, ben), 201);
  refused(await offer(mine, 'invoice', { issuedOn: '2026-11-05', dueOn: '2026-12-05' }, ben), 403, 'NOT_ALLOWED');
  await assert.rejects(as(ben, (t) => t.offer.updateMany({ where: { id: mine.id }, data: { invoiceId: owed.id } }), ada), /cannot make an invoice/);
  refused(await invoice(owed, 'credit-notes', credit({ whole: 'yes' }), ben), 403, 'NOT_ALLOWED');
  refused(await ben.get(at('export/credit-notes.csv')), 403, 'NOT_ALLOWED');
  assert.equal(await as(ben, (t) => t.creditNote.count(), ada), 0);
});
