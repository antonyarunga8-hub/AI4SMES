import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPassword } from '../tools/postgres.js';
import { createApp } from '../dist/app.js';
import { asMember, connect } from '../dist/database.js';
import { addUp } from '../dist/finance.js';
import { APP, browser, ok, refused } from './support/browser.js';
import { createTestDatabase } from './support/database.js';

const password = newPassword();
const sent = [];
let database;
let app;
let url;
let direct; // the business account, without the server in between
let ada; // owner of a bakery
let ben; // finance manager of the bakery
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

/** Adds shortcuts for the finance of one business. */
function workIn(person, organizationId) {
  const base = `/api/v1/businesses/${organizationId}`;
  return Object.assign(person, {
    organizationId, base,
    list: async (path) => ok(await person.get(`${base}/${path}`)),
    send: (path, values) => person.go('POST', `${base}/${path}`, values),
    draft: async (values) => ok(await person.go('POST', `${base}/invoices`, bill(values)), 201),
    act: (invoice, action, values) => person.go('POST', `${base}/invoices/${invoice.id}/${action}`, { updatedAt: invoice.updatedAt, ...values }),
    issued: async (values) => ok(await person.act(await person.draft(values), 'issue'), 201)
  });
}

const item = (values) => ({ description: 'Bread', quantity: '1', unitPrice: '100', taxRate: '0', ...values });
const bill = (values) => ({ customerName: 'Hotel Adler', currency: 'EUR', issuedOn: '2026-11-02', dueOn: '2026-11-30', lines: [item()], ...values });
const money = (values) => ({ amount: '10', paidOn: '2026-11-05', method: 'bank_transfer', ...values });

before(async () => {
  database = await createTestDatabase();
  app = await createApp({ appUrl: APP, secret: newPassword(), loginDatabaseUrl: database.loginUrl, appDatabaseUrl: database.appUrl, proxies: 1, send: async (m) => { sent.push(m); } });
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  direct = connect(database.appUrl, 2);
  [ada, ben, cleo] = [await register('ada'), await register('ben'), await register('cleo')];
  const create = async (person, name, countryCode, currency) => ok(await person.org('create', { name, slug: name, countryCode, currency })).id;
  workIn(ada, await create(ada, 'bakery', 'DE', 'EUR'));
  workIn(cleo, await create(cleo, 'studio', 'JP', 'JPY'));
  ok(await ada.org('invite-member', { email: ben.email, role: 'finance_manager', organizationId: ada.organizationId }));
  ok(await ben.org('accept-invitation', { invitationId: sent.findLast((m) => m.subject.includes('Join')).text.match(/invitation\?id=(\S+)/)[1] }));
  workIn(ben, ada.organizationId);
});

after(async () => {
  await direct?.$disconnect();
  await app?.close();
  await database?.stop();
});

const totals = (currency, ...lines) => {
  const { taxes, netMinor, taxMinor, totalMinor } = addUp(lines.map(([quantity, unitPrice, taxRate]) => ({ description: 'x', quantity, unitPrice, taxRate })), currency);
  return [netMinor, taxMinor, totalMinor, taxes.map((t) => `${t.rate}%:${t.tax}`).join(' ')];
};

test('totals are exact, with tax rounded once for each rate', () => {
  assert.deepEqual(totals('EUR', ['3', '0.10', '0']), [30n, 0n, 30n, '0%:0.00']);
  assert.deepEqual(totals('EUR', ['1.5', '19.99', '19']), [2999n, 570n, 3569n, '19%:5.70']); // 29.985 and 5.6981
  assert.deepEqual(totals('EUR', ['1', '0.05', '19'], ['1', '0.05', '19'], ['1', '0.05', '19.0']), [15n, 3n, 18n, '19%:0.03']);
  // Rounding each line by itself would lose this cent.
  assert.deepEqual(totals('EUR', ['1', '0.07', '7'], ['1', '0.07', '7'], ['1', '0.07', '7']), [21n, 1n, 22n, '7%:0.01']);
  assert.deepEqual(totals('USD', ['1', '100', '9.975'], ['1', '50', '5'], ['2', '-10', '5']), [13000n, 1148n, 14148n, '5%:1.50 9.975%:9.98']);
  assert.deepEqual(totals('JPY', ['0.5', '333', '10']), [167n, 17n, 184n, '10%:17']);
  assert.deepEqual(totals('KWD', ['0.001', '1.500', '5']), [2n, 0n, 2n, '5%:0.000']);
  assert.deepEqual(totals('EUR', ['1', '10', '0'], ['0.5', '-0.01', '0']), [999n, 0n, 999n, '0%:0.00']); // half a cent, away from zero
  // The largest amounts stay exact, far beyond what ordinary numbers can hold.
  assert.equal(totals('KES', ['1', '900000000000', '16'])[2], 104400000000000n);
  assert.throws(() => totals('KES', ['999999', '999999999999.99', '0']), /too large/);
});

test('an invoice from draft to paid', async () => {
  const company = ok(await ada.send('companies', { name: 'Hotel Adler' }), 201);
  ok(await ben.go('PATCH', `${ben.base}/finance/settings`, { sellerAddress: 'Marktplatz 1\nBremen', taxNumber: 'DE123', taxName: 'VAT', paymentDetails: 'IBAN DE00', numberPrefix: 'B-', nextNumber: '41' }));
  let invoice = await ben.draft({ customerName: '', companyId: company.id, lines: [item({ quantity: '2.50', unitPrice: '10', taxRate: '7.0' }), item({ description: 'Cake', unitPrice: '30.5', taxRate: '19' })] });
  assert.deepEqual([invoice.status, invoice.number, invoice.customerName, invoice.net, invoice.tax, invoice.total, invoice.due], ['draft', null, 'Hotel Adler', '55.50', '7.55', '63.05', '0.00']);
  assert.deepEqual(invoice.lines[0], { description: 'Bread', quantity: '2.5', unitPrice: '10.00', taxRate: '7', net: '25.00' });
  invoice = ok(await ben.go('PUT', `${ben.base}/invoices/${invoice.id}`, bill({ updatedAt: invoice.updatedAt, companyId: company.id, message: 'Thank you', lines: [item({ taxRate: '19' })] })));
  assert.deepEqual([invoice.total, invoice.message], ['119.00', 'Thank you']);
  refused(await ben.act(invoice, 'payments', money()), 409, 'NOT_ISSUED');

  invoice = ok(await ben.act(invoice, 'issue'), 201);
  assert.deepEqual([invoice.status, invoice.number, invoice.due, invoice.sellerName, invoice.sellerAddress, invoice.sellerTaxNumber, invoice.taxName, invoice.paymentDetails], ['open', 'B-0041', '119.00', 'bakery', 'Marktplatz 1\nBremen', 'DE123', 'VAT', 'IBAN DE00']);

  const first = ok(await ben.act(invoice, 'payments', money({ amount: '19.5' })), 201);
  assert.deepEqual([first.status, first.paid, first.due], ['open', '19.50', '99.50']);
  // Sending the same payment again changes nothing.
  refused(await ben.act(invoice, 'payments', money({ amount: '19.5' })), 409, 'CHANGED_MEANWHILE');
  refused(await ben.act(first, 'payments', money({ amount: '99.51' })), 409, 'TOO_MUCH');
  refused(await ben.act(first, 'payments', money({ amount: '0' })), 400, 'INVALID_FIELD');
  refused(await ben.act(first, 'payments', money({ paidOn: '2099-01-01' })), 400, 'INVALID_FIELD');
  refused(await ben.act(first, 'payments', money({ method: 'mpesa' })), 400, 'INVALID_FIELD');
  invoice = ok(await ben.act(first, 'payments', money({ amount: '99.50', method: 'cash' })), 201);
  assert.deepEqual([invoice.status, invoice.paid, invoice.due], ['paid', '119.00', '0.00']);
  refused(await ben.act(invoice, 'void', { reason: 'x' }), 409, 'HAS_PAYMENTS');

  // A payment entered by mistake is cancelled, and stays visible.
  invoice = ok(await ben.act(invoice, `payments/${invoice.payments[0].id}/cancel`), 201);
  assert.deepEqual([invoice.status, invoice.due, invoice.payments.length], ['open', '19.50', 2]);
  refused(await ben.act(invoice, `payments/${invoice.payments[0].id}/cancel`), 404);
  invoice = ok(await ben.act(invoice, `payments/${invoice.payments[1].id}/cancel`), 201);
  refused(await ben.act(invoice, 'void', {}), 400, 'MISSING_FIELD');
  invoice = ok(await ben.act(invoice, 'void', { reason: 'Wrong customer' }), 201);
  assert.deepEqual([invoice.status, invoice.number, invoice.due, invoice.voidReason], ['void', 'B-0041', '0.00', 'Wrong customer']);
  refused(await ben.act(invoice, 'payments', money()), 409, 'NOT_ISSUED');
  assert.equal((await ben.issued()).number, 'B-0042', 'a void number is not used again');

  ok(await ada.org('set-active', { organizationId: ada.organizationId }));
  const log = ok(await ada.get('/api/business/activity')).filter((e) => /^(invoice|payment|financeSettings|finance_settings)\./.test(e.action)).map((e) => e.action).reverse();
  assert.deepEqual(log, ['finance_settings.created', 'finance_settings.updated', 'invoice.created', 'invoice.updated', 'invoice.issued', 'payment.created', 'payment.created', 'payment.cancelled', 'payment.cancelled', 'invoice.voided', 'invoice.created', 'invoice.issued']);
});

test('an issued invoice cannot be changed, even without the server', async () => {
  const invoice = await ada.issued();
  refused(await ada.go('PUT', `${ada.base}/invoices/${invoice.id}`, bill({ updatedAt: invoice.updatedAt })), 409, 'NOT_A_DRAFT');
  refused(await ada.act(invoice, 'issue'), 409, 'NOT_A_DRAFT');
  // Changed settings do not reach an invoice that was already sent.
  ok(await ada.go('PATCH', `${ada.base}/finance/settings`, { sellerAddress: 'Elsewhere' }));
  assert.equal((await ada.list(`invoices/${invoice.id}`)).sellerAddress, 'Marktplatz 1\nBremen');

  const who = { organizationId: ada.organizationId, userId: ada.id };
  const update = (data) => asMember(direct, who, (t) => t.invoice.updateMany({ where: { id: invoice.id }, data }));
  for (const data of [{ customerName: 'x' }, { totalMinor: 1n, netMinor: 1n }, { lines: [] }, { number: 'B-1' }, { issuedAt: null, number: null }, { issuedOn: new Date('2020-01-01') }]) await assert.rejects(update(data), /issued invoice cannot be changed|violates check/, JSON.stringify(Object.keys(data)));
  await assert.rejects(update({ paidMinor: 10000n }), /sum of the payments/);
  await assert.rejects(asMember(direct, who, (t) => t.payment.create({ data: { ...{ organizationId: who.organizationId, createdById: ada.id }, invoiceId: invoice.id, amountMinor: 10001n, paidOn: new Date('2026-11-05'), method: 'cash' } })), /more than is still owed/);
  await assert.rejects(asMember(direct, who, (t) => t.payment.updateMany({ data: { amountMinor: 1n } })), /permission denied/);
  for (const model of ['invoice', 'payment', 'expense', 'financeSettings']) await assert.rejects(asMember(direct, who, (t) => t[model].deleteMany()), /permission denied/, model);
  await assert.rejects(asMember(direct, who, (t) => t.financeSettings.updateMany({ data: { nextNumber: 1 } })), /cannot go down/);
  const voided = ok(await ada.act(invoice, 'void', { reason: 'x' }), 201);
  await assert.rejects(update({ voidedAt: null }), /void invoice cannot be changed/);
  refused(await ada.act(voided, 'void', { reason: 'x' }), 409, 'ALREADY_VOID');
});

test('numbers have no gaps or repeats when many are issued at once', async () => {
  const { nextNumber } = await ada.list('finance/settings');
  const drafts = [];
  for (let n = 0; n < 8; n += 1) drafts.push(await ada.draft());
  // One is out of date and fails, which must not use up a number.
  const results = await Promise.all([ada.act({ ...drafts[0], updatedAt: '2020-01-01T00:00:00.000Z' }, 'issue'), ...drafts.map((d, n) => (n % 2 ? ada : ben).act(d, 'issue'))]);
  refused(results[0], 409, 'CHANGED_MEANWHILE');
  const numbers = results.slice(1).map((r) => ok(r, 201).number).sort();
  assert.deepEqual(numbers, Array.from({ length: 8 }, (_, n) => `B-${String(nextNumber + n).padStart(4, '0')}`));
  // The same draft issued twice at once gets one number.
  const twice = await ada.draft();
  assert.deepEqual((await Promise.all([ada.act(twice, 'issue'), ben.act(twice, 'issue')])).map((r) => r.status).sort(), [201, 409]);
  assert.equal((await ada.list('finance/settings')).nextNumber, nextNumber + 9);
  refused(await ada.go('PATCH', `${ada.base}/finance/settings`, { nextNumber: '3' }), 409, 'NUMBER_TOO_LOW');
});

test('two payments at once cannot exceed what is owed', async () => {
  const invoice = await ada.issued();
  const answers = await Promise.all([ada.act(invoice, 'payments', money({ amount: '60' })), ben.act(invoice, 'payments', money({ amount: '60' }))]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409]);
  // The database adds them up one after the other as well.
  const pay = (person, amountMinor) => asMember(direct, { organizationId: ada.organizationId, userId: person.id }, (t) => t.payment.create({ data: { organizationId: ada.organizationId, createdById: person.id, invoiceId: invoice.id, amountMinor, paidOn: new Date('2026-11-05'), method: 'cash' } }));
  const direct2 = await Promise.allSettled([pay(ada, 30n * 100n), pay(ben, 30n * 100n)]);
  assert.deepEqual(direct2.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal((await ada.list(`invoices/${invoice.id}`)).paid, '90.00');
});

test('wrong invoices are refused with the field they concern', async () => {
  for (const [values, code, field] of [
    [{ customerName: '' }, 'MISSING_FIELD', 'customerName'],
    [{ currency: '' }, 'MISSING_FIELD', 'currency'],
    [{ dueOn: '2026-11-01' }, 'INVALID_FIELD', 'dueOn'],
    [{ lines: [] }, 'MISSING_FIELD', 'lines'],
    [{ lines: 'x' }, 'MISSING_FIELD', 'lines'],
    [{ lines: Array(101).fill(item()) }, 'MISSING_FIELD', 'lines'],
    [{ lines: [item({ quantity: '0' })] }, 'INVALID_FIELD', 'quantity'],
    [{ lines: [item({ quantity: '-1' })] }, 'INVALID_FIELD', 'quantity'],
    [{ lines: [item({ quantity: '1.2345' })] }, 'INVALID_FIELD', 'quantity'],
    [{ lines: [item({ unitPrice: '1.234' })] }, 'INVALID_FIELD', 'unitPrice'],
    [{ lines: [item({ unitPrice: '--1' })] }, 'INVALID_FIELD', 'unitPrice'],
    [{ lines: [item({ taxRate: '101' })] }, 'INVALID_FIELD', 'taxRate'],
    [{ lines: [item({ taxRate: '' })] }, 'MISSING_FIELD', 'taxRate'],
    [{ lines: [item({ description: '' })] }, 'MISSING_FIELD', 'description'],
    [{ lines: [item({ unitPrice: '-5' })] }, 'INVALID_FIELD', 'lines'],
    [{ number: 'B-1' }, 'UNKNOWN_FIELD', 'number'],
    [{ paid: '5' }, 'UNKNOWN_FIELD', 'paid'],
    [{ status: 'paid' }, 'UNKNOWN_FIELD', 'status'],
    [{ companyId: '01900000-0000-7000-8000-000000000000' }, 'INVALID_FIELD', 'companyId']
  ]) assert.equal(refused(await ada.send('invoices', bill(values)), 400, code).field, field, JSON.stringify(values).slice(0, 80));
  const nothing = await ada.draft({ lines: [item({ unitPrice: '0' })] });
  refused(await ada.act(nothing, 'issue'), 400, 'INVALID_FIELD');
  const discarded = ok(await ada.act(nothing, 'void'), 201);
  assert.deepEqual([discarded.status, discarded.number], ['discarded', null]);
  refused(await ada.act(discarded, 'issue'), 409, 'NOT_A_DRAFT');
});

test('expenses, lists, and exact sums for a month', async () => {
  const expense = (values) => ({ name: 'Flour', category: 'goods', amount: '10.70', tax: '0.70', currency: 'JPY', spentOn: '2026-10-03', paidTo: 'Mill', ...values });
  for (const [values, field] of [[{}, 'amount'], [{ currency: 'EUR', tax: '10.70' }, 'tax'], [{ currency: 'EUR', amount: '0', tax: '' }, 'amount'], [{ currency: 'EUR', category: 'fun' }, 'category'], [{ currency: 'EUR', spentOn: '' }, 'spentOn']]) assert.equal(refused(await cleo.send('expenses', expense(values)), 400).field, field);
  let flour = ok(await cleo.send('expenses', expense({ currency: 'EUR' })), 201);
  assert.deepEqual([flour.amount, flour.tax, flour.spentOn], ['10.70', '0.70', '2026-10-03']);
  flour = ok(await cleo.go('PATCH', `${cleo.base}/expenses/${flour.id}`, { updatedAt: flour.updatedAt, reference: 'R-1' }));
  assert.deepEqual([flour.amount, flour.tax, flour.reference], ['10.70', '0.70', 'R-1']);
  refused(await cleo.go('PATCH', `${cleo.base}/expenses/${flour.id}`, { updatedAt: flour.updatedAt, tax: '1' }), 400, 'MISSING_FIELD');
  ok(await cleo.send('expenses', expense({ currency: 'EUR', name: 'Old', spentOn: '2026-09-30' })), 201);
  const wrong = ok(await cleo.send('expenses', expense({ currency: 'EUR', name: 'Wrong' })), 201);
  ok(await cleo.go('PATCH', `${cleo.base}/expenses/${wrong.id}`, { updatedAt: wrong.updatedAt, archived: true }));

  const dates = { issuedOn: '2026-10-05', dueOn: '2026-10-20' };
  const late = await cleo.issued({ ...dates, customerName: 'Late', lines: [item({ unitPrice: '0.10', taxRate: '10' })] });
  const paid = await cleo.issued({ ...dates, customerName: 'Paid', lines: [item({ unitPrice: '20' })] });
  ok(await cleo.act(paid, 'payments', money({ amount: '20', paidOn: '2026-10-31' })), 201);
  await cleo.issued({ ...dates, dueOn: '2026-10-31', customerName: 'Yen', currency: 'JPY', lines: [item({ unitPrice: '5000', taxRate: '10' })] });
  ok(await cleo.act(await cleo.issued({ ...dates, customerName: 'Void' }), 'void', { reason: 'x' }), 201);
  await cleo.draft({ ...dates, customerName: 'Draft' });

  assert.deepEqual(await cleo.list('finance/summary?today=2026-10-31&from=2026-10-01&to=2026-10-31'), [
    { currency: 'EUR', unpaid: '0.11', overdue: '0.11', toReturn: '0.00', invoiced: '20.11', invoicedTax: '0.01', credited: '0.00', creditedTax: '0.00', received: '20.00', spent: '10.70', spentTax: '0.70', difference: '9.30' },
    { currency: 'JPY', unpaid: '5500', overdue: '0', toReturn: '0', invoiced: '5500', invoicedTax: '500', credited: '0', creditedTax: '0', received: '0', spent: '0', spentTax: '0', difference: '0' }
  ]);
  assert.equal((await cleo.list('finance/summary?today=2026-10-31&from=2026-09-01&to=2026-09-30')).find((s) => s.currency === 'EUR').difference, '-10.70');
  const names = async (query) => (await cleo.list(`invoices?today=2026-10-31&${query}`)).items.map((i) => i.customerName).sort().join();
  assert.equal(await names(''), 'Draft,Late,Paid,Yen');
  assert.equal(await names('status=draft'), 'Draft');
  assert.equal(await names('status=open'), 'Late,Yen');
  assert.equal(await names('status=overdue'), 'Late');
  assert.equal(await names('status=paid'), 'Paid');
  assert.equal(await names('status=void'), 'Void');
  assert.equal(await names(`search=${late.number}`), 'Late');
  assert.equal(await names('search=%25'), '');

  const file = (await cleo.get(`${cleo.base}/export/invoices.csv`)).json;
  assert.match(file, /\r\nINV-0002,2026-10-05,2026-10-20,paid,Paid,,20\.00,0\.00,20\.00,0\.00,20\.00,0\.00,0\.00,EUR,\r\n/);
  assert.match(file, /\r\nINV-0004,[^\r]*,void,Void,/);
  assert.ok(!file.includes('Draft'));
  assert.match((await cleo.get(`${cleo.base}/export/expenses.csv`)).json, /\r\n2026-10-03,Flour,goods,Mill,10\.70,0\.70,EUR,R-1,20/);
});

test('invoices from the demo keep their number, date and amount, and nothing is made up', async () => {
  const id = ok(await ada.org('create', { name: 'imported', slug: 'imported', countryCode: 'KE', currency: 'KES' })).id;
  const base = `/api/v1/businesses/${id}`;
  const send = (invoices, person = ada) => person.go('POST', `${base}/import/demo-invoices`, { invoices });
  const one = (n, values) => ({ key: `demo|INV-2026-0${n}|x`, number: `INV-2026-0${n}`, client: 'Mia Ltd', phone: '+254 700 000 001', category: 'Consulting', issuedOn: '2026-08-10', paidOn: '', amount: '1500.5', currency: 'KES', ...values });
  const all = async (query = '') => ok(await ada.get(`${base}/invoices?today=2026-12-30&${query}`)).items.map((i) => [i.number, i.status, i.total, i.due, i.currency, i.issuedOn, i.dueOn]).sort();

  refused(await send([one(85)], cleo), 403);
  refused(await send([]), 400, 'INVALID_BODY');
  // One wrong invoice stops its whole batch.
  for (const [values, field] of [[{ currency: '' }, 'currency'], [{ amount: '0' }, 'amount'], [{ amount: '1.5', currency: 'UGX' }, 'amount'], [{ issuedOn: 'Today' }, 'issuedOn'], [{ paidOn: '2099-01-01' }, 'paidOn']]) assert.equal(refused(await send([one(85), one(86, values)]), 400).field, field);
  assert.deepEqual(await all(), []);
  assert.equal(ok(await ada.get(`${base}/companies`)).total, 0);

  const file = [one(85), one(86, { client: 'mia ltd', paidOn: '2026-08-12', currency: 'UGX', amount: '700', phone: 'ask Mia' }), one(86, { key: 'demo|INV-2026-086|y', client: 'Other', category: '' })];
  assert.deepEqual(ok(await send(file), 201), { added: 3, skipped: 0, renumbered: [{ from: 'INV-2026-086', to: 'INV-2026-086 (2)' }] });
  assert.deepEqual(ok(await send(file), 201), { added: 0, skipped: 3, renumbered: [] });
  assert.deepEqual(await all(), [
    ['INV-2026-085', 'open', '1500.50', '1500.50', 'KES', '2026-08-10', null],
    ['INV-2026-086 (2)', 'open', '1500.50', '1500.50', 'KES', '2026-08-10', null],
    ['INV-2026-086', 'paid', '700', '0', 'UGX', '2026-08-10', null]
  ]);
  assert.deepEqual(await all('status=overdue'), [], 'without a due date nothing is overdue');
  assert.deepEqual(ok(await ada.get(`${base}/finance/summary?today=2026-12-30&from=2026-08-01&to=2026-08-31`)).map((s) => [s.currency, s.unpaid, s.overdue, s.invoicedTax, s.received]), [['KES', '3001.00', '0.00', '0.00', '0.00'], ['UGX', '0', '0', '0', '700']]);
  const companies = ok(await ada.get(`${base}/companies`)).items;
  assert.deepEqual(companies.map((c) => [c.name, c.phone]), [['Mia Ltd', '+254 700 000 001'], ['Other', '+254 700 000 001']]);
  assert.match(ok(await ada.get(`${base}/companies/${companies[0].id}`)).notes[0].text, /INV-2026-086: ask Mia/);
  assert.equal(ok(await ada.get(`${base}/finance/settings`)).nextNumber, 1);

  // Brought over with the wrong currency, it can be made void and brought over again.
  const wrong = ok(await ada.get(`${base}/invoices?search=INV-2026-085`)).items[0];
  const act = (action, values) => ada.go('POST', `${base}/invoices/${wrong.id}/${action}`, { updatedAt: wrong.updatedAt, ...values });
  const opened = ok(await ada.get(`${base}/invoices/${wrong.id}`));
  assert.deepEqual([opened.lines[0].taxRate, opened.taxes, opened.lines[0].description], [null, [], 'Consulting']);
  assert.match(opened.message, /no tax and no due date/);
  ok(await act('void', { reason: 'Wrong currency' }), 201);
  assert.deepEqual(ok(await send([one(85, { currency: 'USD' })]), 201), { added: 1, skipped: 0, renumbered: [{ from: 'INV-2026-085', to: 'INV-2026-085 (2)' }] });
  ok(await ada.org('set-active', { organizationId: ada.organizationId }));
});

test('finance is closed to other businesses and other roles, even without the server', async () => {
  const invoice = await ada.issued({ customerName: 'Secret' });
  const paths = ['invoices', `invoices/${invoice.id}`, 'expenses', 'finance/summary', 'finance/settings', 'export/invoices.csv', 'export/expenses.csv'];
  for (const path of paths) {
    refused(await cleo.get(`${ada.base}/${path}`), 403);
    refused(await browser(() => url).get(`${ada.base}/${path}`), 401);
  }
  refused(await cleo.get(`${cleo.base}/invoices/${invoice.id}`), 404);
  for (const action of ['issue', 'void', 'payments']) refused(await cleo.act(invoice, action, action === 'payments' ? money() : {}), 404);
  assert.ok(!JSON.stringify(await cleo.list('invoices')).includes('Secret'));

  const { id: memberId } = ok(await ada.get('/api/business')).members.find((m) => m.userId === ben.id);
  for (const role of ['sales_manager', 'member', 'viewer']) {
    ok(await ada.org('update-member-role', { organizationId: ada.organizationId, memberId, role }));
    for (const path of paths) refused(await ben.get(`${ada.base}/${path}`), 403, 'NOT_ALLOWED');
    refused(await ben.send('invoices', bill()), 403, 'NOT_ALLOWED');
    refused(await ben.send('expenses', { name: 'x' }), 403, 'NOT_ALLOWED');
    refused(await ben.send('import/demo-invoices', { invoices: [] }), 403, 'NOT_ALLOWED');
    for (const action of ['issue', 'void', 'payments']) refused(await ben.act(invoice, action, {}), 403, 'NOT_ALLOWED');
    refused(await ben.go('PATCH', `${ada.base}/finance/settings`, { taxName: 'x' }), 403, 'NOT_ALLOWED');
    const who = { organizationId: ada.organizationId, userId: ben.id };
    for (const model of ['invoice', 'payment', 'expense', 'financeSettings']) assert.equal(await asMember(direct, who, (t) => t[model].count()), 0, `${role} ${model}`);
    await assert.rejects(asMember(direct, who, (t) => t.expense.create({ data: { organizationId: who.organizationId, createdById: ben.id, name: 'x', amountMinor: 1n, currency: 'EUR', spentOn: new Date(), category: 'other' } })), /row-level security/);
  }
});
