import { Body, ConflictException, Controller, Get, Header, Inject, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { csv, present } from './crm.js';
import { Prisma } from './generated/client.js';
import { amount, asObject, currency, day, id, isId, line, oneOf, read, refuse, text, type Rules } from './input.js';
import { fromMinor, toMinor } from './money.js';
import { Workspace, need, type CurrentSession, type Work } from './workspace.js';

type Row = Record<string, any>;
type Tax = { rate: string; net: string; tax: string };

const PAGE = 50;
const MOST_LINES = 100;
const LARGEST = 10n ** 15n; // keeps every sum inside what the database can store
const ABILITY = 'finance.manage';

const matches = (pattern: RegExp) => (value: string) => (pattern.test(value) ? value : undefined);
const invoiceRules: Rules = {
  currency: { check: currency, required: true }, issuedOn: { check: day, required: true }, dueOn: { check: day, required: true },
  companyId: { check: id }, contactId: { check: id }, customerName: { check: line(200) }, customerAddress: { check: text(500) }, customerTaxNumber: { check: line(50) },
  message: { check: text(2000) }
};
const lineRules: Rules = {
  description: { check: line(300), required: true },
  quantity: { check: matches(/^\d{1,6}(\.\d{1,3})?$/), required: true },
  // A discount is a line with a minus.
  unitPrice: { check: (value) => (amount(value.replace(/^-/, '')) ? value : undefined), required: true },
  taxRate: { check: matches(/^(\d{1,2}(\.\d{1,3})?|100)$/), required: true }
};
const paymentRules: Rules = {
  amount: { check: amount, required: true }, paidOn: { check: day, required: true }, reference: { check: line(100) },
  method: { check: oneOf('bank_transfer', 'cash', 'card', 'mobile_money', 'cheque', 'other'), required: true }
};
const settingsRules: Rules = {
  sellerName: { check: line(200) }, sellerAddress: { check: text(500) }, taxNumber: { check: line(50) }, taxName: { check: line(20), required: true }, paymentDetails: { check: text(1000) },
  numberPrefix: { check: line(20) }, nextNumber: { check: matches(/^[1-9]\d{0,8}$/), required: true }
};

/** "1.5" becomes 1500n. The rules above allow three decimals at most. */
const thousandths = (value: string) => {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(3, '0'));
};
/** 1500n becomes "1.5". */
const fromThousandths = (value: bigint) => `${value / 1000n}.${String(value % 1000n).padStart(3, '0')}`.replace(/\.?0+$/, '');
/** Rounds to the nearest whole number, and a half away from zero. */
const divide = (value: bigint, by: bigint): bigint => (value < 0n ? -divide(-value, by) : (value * 2n + by) / (by * 2n));

/** Works out an invoice in whole smallest units. Prices are without tax, and tax is rounded once for each rate. */
export function addUp(given: Row[], unit: string) {
  let netMinor = 0n;
  const rates = new Map<bigint, bigint>();
  const lines = given.map(({ description, quantity, unitPrice, taxRate }) => {
    const [count, rate] = [thousandths(quantity), thousandths(taxRate)];
    const size = toMinor(unitPrice.replace(/^-/, ''), unit) ?? refuse('INVALID_FIELD', 'unitPrice', 'This currency has fewer decimals.');
    if (!count) refuse('INVALID_FIELD', 'quantity', 'The quantity must be above zero.');
    const price = unitPrice.startsWith('-') ? -size : size;
    const net = divide(count * price, 1000n);
    if (net > LARGEST || net < -LARGEST) refuse('INVALID_FIELD', 'unitPrice', 'This amount is too large.');
    netMinor += net;
    rates.set(rate, (rates.get(rate) ?? 0n) + net);
    return { description, quantity: fromThousandths(count), unitPrice: fromMinor(price, unit), taxRate: fromThousandths(rate), net: fromMinor(net, unit) };
  });
  let taxMinor = 0n;
  const taxes: Tax[] = [...rates].sort(([a], [b]) => Number(a - b)).map(([rate, net]) => {
    const tax = divide(net * rate, 100_000n);
    taxMinor += tax;
    return { rate: fromThousandths(rate), net: fromMinor(net, unit), tax: fromMinor(tax, unit) };
  });
  const totalMinor = netMinor + taxMinor;
  if (totalMinor < 0n) refuse('INVALID_FIELD', 'lines', 'The total cannot be below zero.');
  if (totalMinor > LARGEST) refuse('INVALID_FIELD', 'lines', 'The total is too large.');
  return { lines, taxes, netMinor, taxMinor, totalMinor };
}

/** What is still owed and the status follow from the payments. Nobody sets them. */
function show(invoice: Row): Row {
  const { voidedAt, issuedAt, paidMinor, totalMinor, currency: unit } = invoice;
  const status = voidedAt ? (issuedAt ? 'void' : 'discarded') : !issuedAt ? 'draft' : paidMinor >= totalMinor ? 'paid' : 'open';
  // A payment is always in the currency of its invoice.
  const paid = invoice.payments && { payments: invoice.payments.map((payment: Row) => ({ ...payment, currency: unit })) };
  return { ...present({ ...invoice, ...paid, dueMinor: status === 'open' ? totalMinor - paidMinor : 0n }), status };
}

const payments = { payments: { orderBy: { id: 'asc' as const } } };

async function find({ t, organizationId }: Work, invoiceId: string) {
  const found = isId(invoiceId) && await t.invoice.findFirst({ where: { organizationId, id: invoiceId }, include: { ...payments, company: { select: { id: true, name: true } }, contact: { select: { id: true, name: true } } } });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This invoice does not exist.' });
  return found;
}

/** Changes the invoice if it is still the version the person was looking at. Others wait until this work is done. */
async function change({ t, organizationId }: Work, before: { id: string; updatedAt: Date }, seen: unknown, data: object) {
  const updatedAt = new Date(typeof seen === 'string' ? seen : NaN);
  if (Number.isNaN(+updatedAt)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
  const { count } = await t.invoice.updateMany({ where: { organizationId, id: before.id, updatedAt }, data: { ...data, updatedAt: new Date(Math.max(Date.now(), +before.updatedAt + 1)) } });
  if (!count) throw new ConflictException({ code: 'CHANGED_MEANWHILE', message: 'Someone else changed this invoice.' });
}

const mustBe = (state: boolean, code: string, message: string) => {
  if (!state) throw new ConflictException({ code, message });
};

async function draft({ t, organizationId }: Work, body: unknown) {
  const { lines: given, updatedAt: _, ...fields } = asObject(body);
  const { companyId, contactId, ...values } = read(fields, invoiceRules, true);
  if (!Array.isArray(given) || !given.length || given.length > MOST_LINES) return refuse('MISSING_FIELD', 'lines', `Send 1 to ${MOST_LINES} lines.`);
  if (values.dueOn < values.issuedOn) refuse('INVALID_FIELD', 'dueOn', 'The due date cannot be before the invoice date.');
  const company = companyId && (await t.company.findFirst({ where: { organizationId, id: companyId } }) ?? refuse('INVALID_FIELD', 'companyId', 'This record does not exist.'));
  const contact = contactId && (await t.contact.findFirst({ where: { organizationId, id: contactId } }) ?? refuse('INVALID_FIELD', 'contactId', 'This record does not exist.'));
  const customerName = values.customerName ?? company?.name ?? contact?.name ?? refuse('MISSING_FIELD', 'customerName', 'Say who the invoice is for.');
  const lines = given.map((item) => read(asObject(item), lineRules, true));
  // Fields that were left out are cleared, because a draft is always saved as a whole.
  return {
    customerAddress: null, customerTaxNumber: null, message: null, ...values, customerName, companyId: companyId ?? null, contactId: contactId ?? null,
    ...addUp(lines, values.currency)
  } as unknown as Omit<Prisma.invoiceUncheckedCreateInput, 'organizationId' | 'createdById'>;
}

export async function settingsOf({ t, organizationId }: Work) {
  // Two people may open finance for the first time at the same moment.
  await t.$executeRaw`INSERT INTO "finance_settings" ("organizationId") VALUES (${organizationId}) ON CONFLICT DO NOTHING`;
  return t.financeSettings.findUniqueOrThrow({ where: { organizationId } });
}

const dayOr = (value: unknown, otherwise: Date) => (typeof value === 'string' && (day(value) as Date | undefined)) || otherwise;
export const utcToday = () => new Date(new Date().toISOString().slice(0, 10));

@Controller('api/v1/businesses/:business/invoices')
class InvoiceController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  private run<T>(session: CurrentSession, business: string, work: (work: Work) => Promise<T>) {
    return this.workspace.run(session, business, async (given) => {
      need(given, ABILITY);
      return work(given);
    });
  }

  /** `today` is the person's own date. It decides what is overdue. */
  @Get()
  list(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.run(session, business, async ({ t, organizationId }) => {
      const page = Math.min(Math.max(Number.parseInt(String(query.page ?? 1), 10) || 1, 1), 10_000);
      const issued = { issuedAt: { not: null }, voidedAt: null };
      const open = { ...issued, paidMinor: { lt: t.invoice.fields.totalMinor } };
      const states: Record<string, Prisma.invoiceWhereInput> = {
        draft: { issuedAt: null, voidedAt: null }, open, overdue: { ...open, dueOn: { lt: dayOr(query.today, utcToday()) } },
        paid: { ...issued, paidMinor: { equals: t.invoice.fields.totalMinor } }, void: { voidedAt: { not: null } }
      };
      const where: Prisma.invoiceWhereInput = { organizationId, ...(Object.hasOwn(states, String(query.status)) ? states[String(query.status)] : { voidedAt: null }) };
      const words = typeof query.search === 'string' ? query.search.trim().slice(0, 100).replaceAll('\0', '').replace(/[\\%_]/g, '\\$&') : '';
      if (words) where.OR = [{ number: { contains: words, mode: 'insensitive' } }, { customerName: { contains: words, mode: 'insensitive' } }];
      const items = await t.invoice.findMany({ where, omit: { lines: true, taxes: true }, orderBy: [{ issuedOn: 'desc' }, { id: 'desc' }], skip: (page - 1) * PAGE, take: PAGE });
      return { items: items.map(show), total: await t.invoice.count({ where }), page, pageSize: PAGE };
    });
  }

  @Get(':id')
  one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') invoiceId: string) {
    return this.run(session, business, async (work) => show(await find(work, invoiceId)));
  }

  @Post()
  create(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.run(session, business, async (work) => {
      const values = await draft(work, body);
      return show(await work.t.invoice.create({ data: { ...values, organizationId: work.organizationId, createdById: work.userId } }));
    });
  }

  /** Saves the whole draft again. */
  @Put(':id')
  save(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') invoiceId: string, @Body() body: unknown) {
    return this.run(session, business, async (work) => {
      const before = await find(work, invoiceId);
      mustBe(!before.issuedAt && !before.voidedAt, 'NOT_A_DRAFT', 'Only a draft can be changed.');
      await change(work, before, asObject(body).updatedAt, await draft(work, body));
      return show(await find(work, invoiceId));
    });
  }

  /** Gives the draft the next number and fixes it for good. */
  @Post(':id/issue')
  issue(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') invoiceId: string, @Body() body: unknown) {
    return this.run(session, business, async (work) => {
      const { t, organizationId } = work;
      const before = await find(work, invoiceId);
      mustBe(!before.issuedAt && !before.voidedAt, 'NOT_A_DRAFT', 'Only a draft can be issued.');
      if (before.totalMinor <= 0n) refuse('INVALID_FIELD', 'lines', 'The total must be above zero.');
      await settingsOf(work);
      // Others wait here until this number is used or, if something fails, free again. So there are no gaps.
      const { nextNumber, ...settings } = await t.financeSettings.update({ where: { organizationId }, data: { nextNumber: { increment: 1 } } });
      const number = `${settings.numberPrefix}${String(nextNumber - 1).padStart(4, '0')}`;
      mustBe(!await t.invoice.findFirst({ where: { organizationId, number }, select: { id: true } }), 'NUMBER_TAKEN', 'This number is already used.');
      const { name } = await t.organization.findFirstOrThrow({ select: { name: true } });
      await change(work, before, asObject(body).updatedAt, {
        number, issuedAt: new Date(), sellerName: settings.sellerName ?? name, sellerAddress: settings.sellerAddress, sellerTaxNumber: settings.taxNumber,
        taxName: settings.taxName, paymentDetails: settings.paymentDetails
      });
      return show(await find(work, invoiceId));
    });
  }

  /** Cancels an issued invoice, which keeps its number, or throws a draft away. */
  @Post(':id/void')
  void(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') invoiceId: string, @Body() body: unknown) {
    return this.run(session, business, async (work) => {
      const { updatedAt, ...fields } = asObject(body);
      const before = await find(work, invoiceId);
      mustBe(!before.voidedAt, 'ALREADY_VOID', 'This invoice is already void.');
      mustBe(!before.paidMinor, 'HAS_PAYMENTS', 'Cancel its payments first.');
      const { reason } = read(fields, { reason: { check: line(300), required: Boolean(before.issuedAt) } }, true);
      await change(work, before, updatedAt, { voidedAt: new Date(), voidReason: reason ?? null, importKey: null });
      return show(await find(work, invoiceId));
    });
  }

  /** Writes down money that has arrived. It does not collect any. */
  @Post(':id/payments')
  pay(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') invoiceId: string, @Body() body: unknown) {
    return this.run(session, business, async (work) => {
      const { updatedAt, ...fields } = asObject(body);
      const { amount: given, ...values } = read(fields, paymentRules, true);
      const before = await find(work, invoiceId);
      mustBe(Boolean(before.issuedAt) && !before.voidedAt, 'NOT_ISSUED', 'Only an issued invoice can be paid.');
      const amountMinor = toMinor(given, before.currency) || refuse('INVALID_FIELD', 'amount', 'Send an amount above zero, with no more decimals than the currency has.');
      // It may already be tomorrow where the person is.
      if (+values.paidOn > +utcToday() + 86_400_000) refuse('INVALID_FIELD', 'paidOn', 'The payment cannot be in the future.');
      // The version makes sure that the same payment sent twice counts once.
      await change(work, before, updatedAt, {});
      mustBe(before.paidMinor + amountMinor <= before.totalMinor, 'TOO_MUCH', 'This is more than is still owed.');
      await work.t.payment.create({ data: { ...values, amountMinor, invoiceId, organizationId: work.organizationId, createdById: work.userId } as Prisma.paymentUncheckedCreateInput });
      return show(await find(work, invoiceId));
    });
  }

  /** For a payment entered by mistake. It stays visible. */
  @Post(':id/payments/:payment/cancel')
  cancel(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') invoiceId: string, @Param('payment') paymentId: string, @Body() body: unknown) {
    return this.run(session, business, async (work) => {
      const before = await find(work, invoiceId);
      if (!before.payments.some((payment) => payment.id === paymentId && !payment.cancelledAt)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This payment does not exist.' });
      await change(work, before, asObject(body).updatedAt, {});
      await work.t.payment.updateMany({ where: { organizationId: work.organizationId, id: paymentId }, data: { cancelledAt: new Date() } });
      return show(await find(work, invoiceId));
    });
  }
}

@Controller('api/v1/businesses/:business')
class FinanceController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  @Get('finance/settings')
  settings(@Session() session: CurrentSession, @Param('business') business: string) {
    return this.workspace.run(session, business, async (work) => {
      need(work, ABILITY);
      return present(await settingsOf(work));
    });
  }

  @Patch('finance/settings')
  change(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, ABILITY);
      const values = read(asObject(body), settingsRules, false);
      if (values.numberPrefix === null) values.numberPrefix = '';
      if (values.nextNumber) {
        values.nextNumber = Number(values.nextNumber);
        await settingsOf(work);
        const [now] = await work.t.$queryRaw<{ nextNumber: number }[]>`SELECT "nextNumber" FROM "finance_settings" WHERE "organizationId" = ${work.organizationId} FOR UPDATE`;
        mustBe(values.nextNumber >= now.nextNumber, 'NUMBER_TOO_LOW', 'The next number can only go up.');
      }
      await settingsOf(work);
      return present(await work.t.financeSettings.update({ where: { organizationId: work.organizationId }, data: values }));
    });
  }

  /** What is owed now, and what happened between two days, for each currency. Nothing is converted. */
  @Get('finance/summary')
  summary(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async (work) => {
      need(work, ABILITY);
      const today = dayOr(query.today, utcToday());
      const from = dayOr(query.from, new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)));
      const to = dayOr(query.to, today);
      const { organizationId } = work;
      // Sums are read as text, because they may be larger than JavaScript's numbers.
      const rows = await work.t.$queryRaw<{ currency: string; name: string; sum: string }[]>`
        WITH "sums" AS (
          SELECT "currency", 'unpaid' AS "name", "totalMinor" - "paidMinor" AS "minor" FROM "invoice" WHERE "organizationId" = ${organizationId} AND "issuedAt" IS NOT NULL AND "voidedAt" IS NULL
          UNION ALL SELECT "currency", 'overdue', "totalMinor" - "paidMinor" FROM "invoice" WHERE "organizationId" = ${organizationId} AND "issuedAt" IS NOT NULL AND "voidedAt" IS NULL AND "dueOn" < ${today}::date
          UNION ALL SELECT "currency", v."name", v."minor" FROM "invoice", LATERAL (VALUES ('invoiced', "totalMinor"), ('invoicedTax', "taxMinor")) v("name", "minor")
            WHERE "organizationId" = ${organizationId} AND "issuedAt" IS NOT NULL AND "voidedAt" IS NULL AND "issuedOn" BETWEEN ${from}::date AND ${to}::date
          UNION ALL SELECT i."currency", 'received', p."amountMinor" FROM "payment" p JOIN "invoice" i ON i."organizationId" = p."organizationId" AND i."id" = p."invoiceId"
            WHERE p."organizationId" = ${organizationId} AND p."cancelledAt" IS NULL AND p."paidOn" BETWEEN ${from}::date AND ${to}::date
          UNION ALL SELECT "currency", v."name", v."minor" FROM "expense", LATERAL (VALUES ('spent', "amountMinor"), ('spentTax', coalesce("taxMinor", 0))) v("name", "minor")
            WHERE "organizationId" = ${organizationId} AND "archivedAt" IS NULL AND "spentOn" BETWEEN ${from}::date AND ${to}::date
        )
        SELECT "currency", "name", sum("minor")::text AS "sum" FROM "sums" GROUP BY 1, 2 ORDER BY 1`;
      return [...new Set(rows.map((row) => row.currency))].map((unit) => {
        const sum = (name: string) => BigInt(rows.find((row) => row.currency === unit && row.name === name)?.sum ?? 0);
        const names = ['unpaid', 'overdue', 'invoiced', 'invoicedTax', 'received', 'spent', 'spentTax'];
        return { currency: unit, ...Object.fromEntries(names.map((name) => [name, fromMinor(sum(name), unit)])), difference: fromMinor(sum('received') - sum('spent'), unit) };
      });
    });
  }

  /** Issued invoices, including void ones, so that every number appears. */
  @Get('export/invoices.csv')
  @Header('content-type', 'text/csv; charset=utf-8')
  export(@Session() session: CurrentSession, @Param('business') business: string) {
    return this.workspace.run(session, business, async (work) => {
      need(work, ABILITY);
      const invoices = await work.t.invoice.findMany({ where: { organizationId: work.organizationId, issuedAt: { not: null } }, orderBy: { issuedAt: 'asc' } });
      return csv(['number', 'issuedOn', 'dueOn', 'status', 'customerName', 'customerTaxNumber', 'net', 'tax', 'total', 'paid', 'due', 'currency', 'voidReason'], invoices.map(show));
    });
  }
}

export const financeControllers = [FinanceController, InvoiceController];
