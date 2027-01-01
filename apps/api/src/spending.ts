import { Body, ConflictException, Controller, Get, Header, Inject, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { csv, present } from './crm.js';
import { Prisma, type purchaseBudget } from './generated/client.js';
import { amount, asObject, currency, day, isId, line, read, refuse, type Rules } from './input.js';
import { fromMinor, toMinor } from './money.js';
import { Workspace, can, need, type CurrentSession, type Work } from './workspace.js';

type Row = Record<string, any>;
const DAY = 86_400_000;
const ABILITY = 'purchasing.manage';
const MOST_BUDGETS = 200;
const LONGEST = 3 * 366;
const SHOWN = 50;

const rules: Rules = { name: { check: line(200), required: true }, startsOn: { check: day, required: true }, endsOn: { check: day, required: true }, amount: { check: amount, required: true } };

/**
 * Adds to each budget what its purchases use: `planned` is approved and not ordered yet.
 * Nothing is converted, so purchases in another currency are only counted.
 */
export async function withUse({ t, organizationId }: Work, budgets: purchaseBudget[]) {
  if (!budgets.length) return [];
  const rows = await t.$queryRaw<Row[]>`
    SELECT b."id",
      coalesce(sum(q."amountMinor") FILTER (WHERE q."currency" = b."currency" AND p."status" = 'approved'), 0)::bigint AS "planned",
      coalesce(sum(q."amountMinor") FILTER (WHERE q."currency" = b."currency" AND p."status" <> 'approved'), 0)::bigint AS "ordered",
      (count(*) FILTER (WHERE q."currency" <> b."currency"))::int AS "others"
    FROM "purchase_budget" b
    JOIN "purchase" p ON p."organizationId" = b."organizationId" AND p."budgetId" = b."id" AND p."status" IN ('approved', 'ordered', 'received')
    JOIN "quote" q ON q."organizationId" = p."organizationId" AND q."id" = p."quoteId"
    WHERE b."organizationId" = ${organizationId} AND b."id" IN (${Prisma.join(budgets.map(({ id }) => Prisma.sql`${id}::uuid`))})
    GROUP BY b."id"`;
  return budgets.map((budget) => {
    const { planned = 0n, ordered = 0n, others = 0 }: Row = rows.find(({ id }) => id === budget.id) ?? {};
    const show = (minor: bigint) => fromMinor(minor, budget.currency);
    return { ...present(budget), planned: show(planned), ordered: show(ordered), left: show(budget.amountMinor - planned - ordered), others };
  });
}

async function find({ t, organizationId }: Work, budgetId: string) {
  const found = isId(budgetId) && await t.purchaseBudget.findFirst({ where: { organizationId, id: budgetId } });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This budget does not exist.' });
  return found;
}

const minorOf = (given: string, unit: string) => toMinor(given, unit) || refuse('INVALID_FIELD', 'amount', 'Send an amount above zero, with no more decimals than the currency has.');
const inOrder = (startsOn: Date, endsOn: Date) => { if (endsOn < startsOn) refuse('INVALID_FIELD', 'endsOn', 'The last day comes before the first.'); };

/** The days of a report, both included. Every day here is a day in UTC. */
function range({ from, to }: Record<string, unknown>) {
  const [first, last] = [['from', from], ['to', to]].map(([field, value]) => (typeof value === 'string' && day(value) as Date | undefined) || refuse('INVALID_FIELD', field as string, 'Send a day like 2026-01-31.'));
  if (last < first || +last - +first > LONGEST * DAY) refuse('INVALID_FIELD', 'to', 'Choose a last day after the first, at most three years later.');
  return { start: first, end: new Date(+last + DAY) };
}

@Controller('api/v1/businesses/:business')
export class SpendingController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  @Get('purchase-budgets')
  list(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async (work) => {
      const where = { organizationId: work.organizationId, archivedAt: query.archived === '1' ? { not: null } : null };
      return { items: await withUse(work, await work.t.purchaseBudget.findMany({ where, orderBy: [{ endsOn: 'desc' }, { id: 'desc' }], take: MOST_BUDGETS })) };
    });
  }

  @Get('purchase-budgets/:id')
  one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') budgetId: string) {
    return this.workspace.run(session, business, async (work) => {
      const budget = await find(work, budgetId);
      const where = { organizationId: work.organizationId, budgetId: budget.id, status: { not: 'cancelled' } };
      const purchases = await work.t.purchase.findMany({ where, select: { id: true, name: true, status: true, number: true, quote: { select: { amountMinor: true, currency: true } } }, orderBy: { id: 'desc' }, take: SHOWN });
      return { ...(await withUse(work, [budget]))[0], purchases: present(purchases), purchaseCount: await work.t.purchase.count({ where }) };
    });
  }

  @Post('purchase-budgets')
  create(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, ABILITY);
      const { t, organizationId, userId } = work;
      const { amount: given, currency: unit, ...values } = read(asObject(body), { ...rules, currency: { check: currency, required: true } }, true) as Row;
      inOrder(values.startsOn, values.endsOn);
      if (await t.purchaseBudget.count({ where: { organizationId, archivedAt: null } }) >= MOST_BUDGETS) throw new ConflictException({ code: 'TOO_MANY_BUDGETS', message: `There can be at most ${MOST_BUDGETS} budgets.` });
      const data = { ...values, amountMinor: minorOf(given, unit), currency: unit, organizationId, createdById: userId } as Prisma.purchaseBudgetUncheckedCreateInput;
      return (await withUse(work, [await t.purchaseBudget.create({ data })]))[0];
    });
  }

  @Patch('purchase-budgets/:id')
  change(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') budgetId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, ABILITY);
      const { updatedAt, archived, ...fields } = asObject(body);
      const before = await find(work, budgetId);
      const seen = new Date(typeof updatedAt === 'string' ? updatedAt : NaN);
      if (Number.isNaN(+seen)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
      const { amount: given, ...data } = read(fields, rules, false) as Row;
      if (given) data.amountMinor = minorOf(given, before.currency);
      inOrder(data.startsOn ?? before.startsOn, data.endsOn ?? before.endsOn);
      if (typeof archived === 'boolean') data.archivedAt = archived ? before.archivedAt ?? new Date() : null;
      else if (before.archivedAt) throw new ConflictException({ code: 'ARCHIVED', message: 'Restore this budget first.' });
      data.updatedAt = new Date(Math.max(Date.now(), +before.updatedAt + 1));
      const [saved] = await work.t.purchaseBudget.updateManyAndReturn({ where: { organizationId: work.organizationId, id: before.id, updatedAt: seen }, data });
      if (!saved) throw new ConflictException({ code: 'CHANGED_MEANWHILE', message: 'Someone else changed this budget.' });
      return (await withUse(work, [saved]))[0];
    });
  }

  /** What was ordered between two days, from the orders themselves. Cancelled orders are only counted. */
  @Get('purchasing/report')
  report(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    const { start, end } = range(query);
    return this.workspace.run(session, business, async (work) => {
      const { t, organizationId } = work;
      const orders = Prisma.sql`
        FROM "purchase" p
        JOIN "quote" q ON q."organizationId" = p."organizationId" AND q."id" = p."quoteId"
        JOIN "supplier" s ON s."organizationId" = q."organizationId" AND s."id" = q."supplierId"
        WHERE p."organizationId" = ${organizationId} AND p."status" IN ('ordered', 'received') AND p."orderedAt" >= ${start} AND p."orderedAt" < ${end}`;
      const sums = Prisma.sql`q."currency", count(*)::int AS "orders", sum(q."amountMinor")::bigint AS "amountMinor"`;
      const totals = await t.$queryRaw<Row[]>`SELECT ${sums} ${orders} GROUP BY q."currency" ORDER BY q."currency"`;
      const months = await t.$queryRaw<Row[]>`SELECT to_char(p."orderedAt" AT TIME ZONE 'UTC', 'YYYY-MM') AS "month", ${sums} ${orders} GROUP BY 1, q."currency" ORDER BY 1 DESC, q."currency"`;
      const suppliers = await t.$queryRaw<Row[]>`SELECT s."id", s."name", ${sums} ${orders} GROUP BY s."id", s."name", q."currency" ORDER BY q."currency", sum(q."amountMinor") DESC, s."id" LIMIT ${SHOWN}`;
      const [delivered] = await t.$queryRaw<Row[]>`
        SELECT (count(*) FILTER (WHERE "status" = 'received'))::int AS "received", (count(*) FILTER (WHERE "arrivedOn" <= "deliverOn"))::int AS "onTime", (count(*) FILTER (WHERE "arrivedOn" > "deliverOn"))::int AS "late"
        FROM (SELECT p."status", q."deliverOn", (SELECT max(d."arrivedOn") FROM "delivery" d WHERE d."organizationId" = p."organizationId" AND d."purchaseId" = p."id" AND d."complete") AS "arrivedOn" ${orders}) everything`;
      const cancelled = await t.purchase.count({ where: { organizationId, status: 'cancelled', orderedAt: { gte: start, lt: end } } });
      // Expenses are for those who see finance. The others learn that, instead of seeing a zero.
      const paid = can(work, 'finance.manage') ? await t.$queryRaw<Row[]>`
        SELECT e."currency", sum(e."amountMinor")::bigint AS "amountMinor" FROM "expense" e
        WHERE e."organizationId" = ${organizationId} AND e."archivedAt" IS NULL AND e."purchaseId" IN (SELECT p."id" ${orders}) GROUP BY e."currency" ORDER BY e."currency"` : null;
      return { ...present({ totals, months, suppliers, paid }), ...delivered, cancelled };
    });
  }

  @Get('export/orders.csv')
  @Header('content-type', 'text/csv; charset=utf-8')
  export(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    const { start, end } = range(query);
    return this.workspace.run(session, business, async (work) => {
      need(work, ABILITY);
      const found = await work.t.purchase.findMany({ where: { organizationId: work.organizationId, number: { not: null }, orderedAt: { gte: start, lt: end } }, include: { quote: true, budget: true }, orderBy: { number: 'asc' } });
      const rows = found.map(({ quote, budget, ...purchase }) => ({ ...purchase, orderedOn: purchase.orderedAt!.toISOString().slice(0, 10), amount: fromMinor(quote!.amountMinor!, quote!.currency!), currency: quote!.currency, budget }));
      return csv(['number', 'orderedOn', 'status', 'name', 'supplierName', 'amount', 'currency', 'budget'], rows);
    });
  }
}
