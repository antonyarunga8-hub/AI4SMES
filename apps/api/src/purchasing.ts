import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { present } from './crm.js';
import type { Prisma } from './generated/client.js';
import { amount, asObject, currency, day, id, isId, line, oneOf, read, refuse, text, type Rules } from './input.js';
import { toMinor } from './money.js';
import { withUse } from './spending.js';
import { Workspace, need, type CurrentSession, type Work } from './workspace.js';

type Row = Record<string, any>;

const PAGE = 50;
const MOST_ITEMS = 100;
const STATES = ['draft', 'review', 'approved', 'ordered', 'received', 'cancelled'];
const ABILITY = 'purchasing.manage';

const purchaseRules: Rules = { name: { check: line(200), required: true }, reason: { check: text(2000) }, neededOn: { check: day }, deliverTo: { check: text(500) } };
const itemRules: Rules = {
  description: { check: line(300), required: true }, unit: { check: line(30) },
  quantity: { check: (value) => (/^\d{1,9}(\.\d{1,3})?$/.test(value) && Number(value) > 0 ? value : undefined), required: true }
};
const answerRules: Rules = {
  outcome: { check: oneOf('price', 'declined'), required: true }, answeredOn: { check: day, required: true }, amount: { check: amount }, currency: { check: currency },
  deliverOn: { check: day }, validUntil: { check: day }, terms: { check: text(2000) }
};
const deliveryRules: Rules = { arrivedOn: { check: day, required: true }, complete: { check: oneOf('yes', 'no'), required: true }, note: { check: text(1000) } };

const supplier = { select: { id: true, name: true, checkedOn: true, archivedAt: true, email: true, phone: true } };
const include = {
  quotes: { where: { archivedAt: null }, include: { supplier }, orderBy: { id: 'asc' as const } },
  deliveries: { orderBy: { id: 'asc' as const } },
  budget: true,
  // The database shows these only to people who may work with invoices and expenses.
  expenses: { where: { archivedAt: null }, select: { id: true, name: true, amountMinor: true, currency: true, spentOn: true }, orderBy: { id: 'asc' as const } }
};

const mustBe = (state: boolean, code: string, message: string) => {
  if (!state) throw new ConflictException({ code, message });
};

async function find({ t, organizationId }: Work, purchaseId: string) {
  const found = isId(purchaseId) && await t.purchase.findFirst({ where: { organizationId, id: purchaseId }, include });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This purchase does not exist.' });
  return found;
}
type Purchase = Awaited<ReturnType<typeof find>>;

/** Changes the purchase if it is still the version the person was looking at. Others wait until this work is done. */
async function change({ t, organizationId }: Work, before: Purchase, seen: unknown, data: object) {
  const updatedAt = new Date(typeof seen === 'string' ? seen : NaN);
  if (Number.isNaN(+updatedAt)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
  const { count } = await t.purchase.updateMany({ where: { organizationId, id: before.id, updatedAt }, data: { ...data, updatedAt: new Date(Math.max(Date.now(), +before.updatedAt + 1)) } });
  if (!count) throw new ConflictException({ code: 'CHANGED_MEANWHILE', message: 'Someone else changed this purchase.' });
}

const notOrdered = ({ status }: Row) => mustBe(!['ordered', 'received', 'cancelled'].includes(status), 'PURCHASE_CLOSED', 'This was already ordered or cancelled, so it stays as it is.');
/** It may already be tomorrow where the person is. */
const notInFuture = (field: string, value: Date) => { if (+value > Date.now() + 86_400_000) refuse('INVALID_FIELD', field, 'This day has not come yet.'); };

function readPurchase(body: unknown) {
  const { items: given, updatedAt: _, ...fields } = asObject(body);
  if (!Array.isArray(given) || !given.length || given.length > MOST_ITEMS) return refuse('MISSING_FIELD', 'items', `Send 1 to ${MOST_ITEMS} items.`);
  const items = given.map((item) => ({ unit: null, ...read(asObject(item), itemRules, true) }));
  // Fields that were left out are cleared, because a purchase is always saved as a whole.
  return { reason: null, neededOn: null, deliverTo: null, ...read(fields, purchaseRules, true), items } as unknown as Omit<Prisma.purchaseUncheckedCreateInput, 'organizationId' | 'createdById'>;
}

/** What a person may do with a purchase after it is written. The database checks the order of the steps and the role again. */
const STEPS: Record<string, (work: Work, before: Purchase, fields: Record<string, unknown>) => Promise<object> | object> = {
  submit(_, { status, quoteId }) {
    mustBe(status === 'draft', 'WRONG_STEP', 'Only a draft can be sent for approval.');
    mustBe(Boolean(quoteId), 'NO_QUOTE_CHOSEN', 'Choose a quote first.');
    return { status: 'review', statusNote: null };
  },
  approve(work, { status, quoteId }) {
    need(work, ABILITY);
    mustBe(status === 'draft' || status === 'review', 'WRONG_STEP', 'This was already approved.');
    mustBe(Boolean(quoteId), 'NO_QUOTE_CHOSEN', 'Choose a quote first.');
    return { status: 'approved', statusNote: null, decidedById: work.userId };
  },
  return(work, { status, createdById }, fields) {
    mustBe(status === 'review' || status === 'approved', 'WRONG_STEP', 'This is already a draft.');
    if (status === 'approved' || createdById !== work.userId) need(work, ABILITY);
    return { status: 'draft', statusNote: read(fields, { note: { check: line(300) } }, true).note ?? null };
  },
  async order(work, { status, quoteId, quotes }) {
    need(work, ABILITY);
    mustBe(status === 'approved', 'WRONG_STEP', 'Only an approved purchase can be ordered.');
    const { t, organizationId } = work;
    // Others wait here until this number is used or, if something fails, free again. So there are no gaps.
    await t.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`order ${organizationId}`}, 0))`;
    const { _max } = await t.purchase.aggregate({ where: { organizationId }, _max: { number: true } });
    const { name } = await t.organization.findFirstOrThrow({ select: { name: true } });
    return { status: 'ordered', number: (_max.number ?? 0) + 1, orderedAt: new Date(), buyerName: name, supplierName: quotes.find((quote) => quote.id === quoteId)!.supplier.name };
  },
  cancel(work, { status, createdById }, fields) {
    mustBe(status !== 'received' && status !== 'cancelled', 'PURCHASE_CLOSED', 'This has already ended.');
    if (status === 'approved' || status === 'ordered' || createdById !== work.userId) need(work, ABILITY);
    return { status: 'cancelled', statusNote: read(fields, { reason: { check: line(300), required: true } }, true).reason };
  },
  async choose({ t, organizationId }, before, fields) {
    notOrdered(before);
    const { quoteId, reason } = read(fields, { quoteId: { check: id, required: true }, reason: { check: line(300) } }, true);
    const chosen = before.quotes.find((quote) => quote.id === quoteId) ?? refuse('INVALID_FIELD', 'quoteId', 'This quote does not exist.');
    mustBe(chosen.amountMinor !== null, 'NO_PRICE', 'This supplier has not given a price.');
    const cheaper = await t.quote.count({ where: { organizationId, purchaseId: before.id, archivedAt: null, currency: chosen.currency, amountMinor: { lt: chosen.amountMinor! } } });
    if (cheaper && !reason) refuse('MISSING_FIELD', 'choiceReason', 'Say why, because another quote is cheaper.');
    return { quoteId, choiceReason: reason ?? null, statusNote: null };
  },
  /** Says which budget pays for it, or none. This is no part of the order, so it can also be corrected later. */
  async budget(work, before, fields) {
    if (before.status !== 'draft') need(work, ABILITY);
    const { budgetId = null } = read(fields, { budgetId: { check: id } }, true);
    if (budgetId && !await work.t.purchaseBudget.findFirst({ where: { organizationId: work.organizationId, id: budgetId, archivedAt: null } })) refuse('INVALID_FIELD', 'budgetId', 'This budget does not exist.');
    return { budgetId };
  }
};

@Controller('api/v1/businesses/:business')
export class PurchasingController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /** Runs one change of a purchase and answers with the whole purchase. */
  private change(session: CurrentSession, business: string, purchaseId: string, body: unknown, work: (work: Work, before: Purchase, fields: Record<string, unknown>) => Promise<object> | object) {
    return this.workspace.run(session, business, async (given) => {
      need(given, 'records.write');
      const { updatedAt, ...fields } = asObject(body);
      // Others who change the same purchase wait here, so the checks below see what they did.
      if (isId(purchaseId)) await given.t.$queryRaw`SELECT "id" FROM "purchase" WHERE "organizationId" = ${given.organizationId} AND "id" = ${purchaseId}::uuid FOR UPDATE`;
      const before = await find(given, purchaseId);
      await change(given, before, updatedAt, await work(given, before, fields));
      return present(await find(given, purchaseId));
    });
  }

  @Get('purchases')
  list(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async ({ t, organizationId }) => {
      const page = Math.min(Math.max(Number.parseInt(String(query.page ?? 1), 10) || 1, 1), 10_000);
      const where: Prisma.purchaseWhereInput = { organizationId, status: STATES.includes(String(query.status)) ? String(query.status) : { not: 'cancelled' } };
      const typed = typeof query.search === 'string' ? query.search.trim().slice(0, 100).replaceAll('\0', '') : '';
      const words = { contains: typed.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
      if (typed) where.OR = [{ name: words }, { supplierName: words }, { quote: { supplier: { name: words } } }, ...(/^\d{1,9}$/.test(typed) ? [{ number: Number(typed) }] : [])];
      const items = await t.purchase.findMany({
        where, omit: { items: true }, include: { quote: { include: { supplier: { select: { id: true, name: true } } } }, _count: { select: { quotes: { where: { archivedAt: null } } } } },
        orderBy: { id: 'desc' }, skip: (page - 1) * PAGE, take: PAGE
      });
      return { items: items.map(({ _count, ...purchase }) => ({ ...present(purchase), asked: _count.quotes })), total: await t.purchase.count({ where }), page, pageSize: PAGE };
    });
  }

  @Get('purchases/:id')
  one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') purchaseId: string) {
    return this.workspace.run(session, business, async (work) => {
      const { budget, ...purchase } = await find(work, purchaseId);
      return { ...present(purchase), budget: budget && (await withUse(work, [budget]))[0] };
    });
  }

  @Post('purchases')
  create(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      return present(await work.t.purchase.create({ data: { ...readPurchase(body), organizationId: work.organizationId, createdById: work.userId }, include }));
    });
  }

  /** Saves the whole purchase again. The database makes it a draft if something changed. */
  @Put('purchases/:id')
  save(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') purchaseId: string, @Body() body: unknown) {
    return this.change(session, business, purchaseId, body, (_, before, fields) => {
      notOrdered(before);
      return readPurchase(fields);
    });
  }

  /** Writes down that a supplier was asked for a price. It does not contact them. */
  @Post('purchases/:id/quotes')
  ask(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') purchaseId: string, @Body() body: unknown) {
    return this.change(session, business, purchaseId, body, async ({ t, organizationId, userId }, before, fields) => {
      notOrdered(before);
      const { supplierId, askedOn } = read(fields, { supplierId: { check: id, required: true }, askedOn: { check: day, required: true } }, true);
      notInFuture('askedOn', askedOn);
      if (!await t.supplier.findFirst({ where: { organizationId, id: supplierId, archivedAt: null } })) refuse('INVALID_FIELD', 'supplierId', 'This supplier does not exist.');
      mustBe(!before.quotes.some((quote) => quote.supplierId === supplierId), 'ALREADY_ASKED', 'This supplier is already on the list.');
      mustBe(before.quotes.length < MOST_ITEMS, 'TOO_MANY_SUPPLIERS', 'There are too many suppliers on the list.');
      await t.quote.create({ data: { organizationId, purchaseId, supplierId, askedOn, createdById: userId } });
      return {};
    });
  }

  /** Writes down what a supplier answered. It cannot be changed, only removed and entered again. */
  @Post('purchases/:id/quotes/:quote/answer')
  answer(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') purchaseId: string, @Param('quote') quoteId: string, @Body() body: unknown) {
    return this.change(session, business, purchaseId, body, async ({ t, organizationId }, before, fields) => {
      notOrdered(before);
      const quote = before.quotes.find((one) => one.id === quoteId) ?? refuse('INVALID_FIELD', 'quoteId', 'This quote does not exist.');
      mustBe(!quote.answeredOn, 'ALREADY_ANSWERED', 'This answer was already written down.');
      const { outcome, amount: given, currency: unit, ...values } = read(fields, answerRules, true);
      notInFuture('answeredOn', values.answeredOn);
      if (values.answeredOn < quote.askedOn) refuse('INVALID_FIELD', 'answeredOn', 'They cannot answer before they were asked.');
      if (outcome === 'declined') Object.assign(values, { deliverOn: null, validUntil: null });
      else {
        if (!given || !unit) refuse('MISSING_FIELD', given ? 'currency' : 'amount', 'Send the price and its currency together.');
        values.currency = unit;
        values.amountMinor = toMinor(given, unit) || refuse('INVALID_FIELD', 'amount', 'Send an amount above zero, with no more decimals than the currency has.');
      }
      await t.quote.updateMany({ where: { organizationId, id: quoteId }, data: values });
      return {};
    });
  }

  @Post('purchases/:id/quotes/:quote/remove')
  remove(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') purchaseId: string, @Param('quote') quoteId: string, @Body() body: unknown) {
    return this.change(session, business, purchaseId, body, async (work, before) => {
      notOrdered(before);
      const quote = before.quotes.find((one) => one.id === quoteId) ?? refuse('INVALID_FIELD', 'quoteId', 'This quote does not exist.');
      mustBe(before.quoteId !== quoteId, 'QUOTE_CHOSEN', 'Choose another quote first.');
      if (quote.createdById !== work.userId) need(work, ABILITY);
      await work.t.quote.updateMany({ where: { organizationId: work.organizationId, id: quoteId }, data: { archivedAt: new Date() } });
      return {};
    });
  }

  /** Writes down what someone saw arriving. */
  @Post('purchases/:id/deliveries')
  receive(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') purchaseId: string, @Body() body: unknown) {
    return this.change(session, business, purchaseId, body, async ({ t, organizationId, userId }, before, fields) => {
      mustBe(before.status === 'ordered', 'NOT_ORDERED', 'Nothing is on its way for this purchase.');
      const { complete, ...values } = read(fields, deliveryRules, true);
      notInFuture('arrivedOn', values.arrivedOn);
      await t.delivery.create({ data: { organizationId, purchaseId, createdById: userId, arrivedOn: values.arrivedOn, note: values.note ?? null, complete: complete === 'yes' } });
      return complete === 'yes' ? { status: 'received' } : {};
    });
  }

  @Post('purchases/:id/:step')
  step(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') purchaseId: string, @Param('step') step: string, @Body() body: unknown) {
    if (!Object.hasOwn(STEPS, step)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This step does not exist.' });
    return this.change(session, business, purchaseId, body, STEPS[step]);
  }

  /** How it went with one supplier so far, counted from what people wrote down. */
  @Get('suppliers/:id/history')
  history(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') supplierId: string) {
    return this.workspace.run(session, business, async ({ t, organizationId }) => {
      if (!isId(supplierId) || !await t.supplier.findFirst({ where: { organizationId, id: supplierId } })) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This record does not exist.' });
      const [counts] = await t.$queryRaw<Row[]>`
        SELECT count(*)::int AS "asked", count("answeredOn")::int AS "answered", (count("answeredOn") - count("amountMinor"))::int AS "declined",
          (count(*) FILTER (WHERE "status" IN ('ordered', 'received')))::int AS "orders", (count(*) FILTER (WHERE "status" = 'received'))::int AS "received",
          (count(*) FILTER (WHERE "arrivedOn" <= "deliverOn"))::int AS "onTime", (count(*) FILTER (WHERE "arrivedOn" > "deliverOn"))::int AS "late"
        FROM (
          SELECT q."answeredOn", q."amountMinor", q."deliverOn", p."status",
            (SELECT max(d."arrivedOn") FROM "delivery" d WHERE d."organizationId" = p."organizationId" AND d."purchaseId" = p."id" AND d."complete") AS "arrivedOn"
          FROM "quote" q LEFT JOIN "purchase" p ON p."organizationId" = q."organizationId" AND p."id" = q."purchaseId" AND p."quoteId" = q."id"
          WHERE q."organizationId" = ${organizationId} AND q."supplierId" = ${supplierId}::uuid AND q."archivedAt" IS NULL
        ) everything`;
      return counts;
    });
  }
}
