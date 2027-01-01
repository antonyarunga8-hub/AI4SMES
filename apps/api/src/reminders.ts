import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { present } from './crm.js';
import { NotAMember, asMember, type Database } from './database.js';
import { utcToday } from './finance.js';
import { Prisma, type automation } from './generated/client.js';
import { asObject, day, isId, line, oneOf, read, refuse, type Rules } from './input.js';
import { Workspace, can, need, type CurrentSession, type Work } from './workspace.js';

const DAY = 86_400_000;
const SHOWN = 5;
const MOST_RULES = 20;
/** A rule that suddenly fits hundreds of records must not bury a team in tasks. */
export const MOST_A_DAY = 50;

const stop = (code: string, message: string): never => { throw new ConflictException({ code, message }); };
const whole = (value: string) => (/^\d{1,3}$/.test(value) && Number(value) <= 365 ? Number(value) : undefined);
const rules: Rules = {
  trigger: { check: oneOf('invoice_late', 'deal_won', 'deal_quiet', 'order_late', 'weekly', 'monthly'), required: true },
  days: { check: whole, required: true }, taskName: { check: line(120), required: true }, dueInDays: { check: whole }, assigneeId: { check: line(100) }
};
/** The smallest and largest number of days. For weekly the weekday, 0 is Sunday, and for monthly the day of the month. */
const LIMITS: Record<string, [number, number]> = { invoice_late: [1, 365], deal_won: [0, 365], deal_quiet: [1, 365], order_late: [1, 365], weekly: [0, 6], monthly: [1, 28] };

type Match = { key: string; about: string | null; dealId: string | null; supplierId: string | null; ownerId: string | null };

/**
 * What a rule should add a task for and has not yet. Every day here is a day in UTC.
 * `key` names the occasion, so that each one counts once.
 */
function matches({ t, organizationId }: Work, rule: automation, from: Date, limit: number): Promise<Match[]> {
  const { days } = rule;
  // What was already so before the rule began counts only if someone wanted that.
  const since = (began: Prisma.Sql) => (rule.older ? Prisma.sql`true` : Prisma.sql`${began} >= ${from}::timestamptz::date`);
  const found = {
    // Everyone sees tasks but not invoices, so a task gives only the number.
    invoice_late: () => Prisma.sql`
      SELECT i."id"::text AS "key", i."number" AS "about", NULL::uuid AS "dealId", NULL::uuid AS "supplierId", NULL AS "ownerId"
      FROM "invoice" i
      WHERE i."organizationId" = ${organizationId} AND i."issuedAt" IS NOT NULL AND i."voidedAt" IS NULL AND i."balanceMinor" > 0
        AND i."dueOn" + ${days}::int <= current_date AND ${since(Prisma.sql`i."dueOn" + ${days}::int`)}`,
    order_late: () => Prisma.sql`
      SELECT p."id"::text, 'order ' || p."number", NULL::uuid, q."supplierId", NULL
      FROM "purchase" p JOIN "quote" q ON q."organizationId" = p."organizationId" AND q."id" = p."quoteId"
      WHERE p."organizationId" = ${organizationId} AND p."status" = 'ordered'
        AND coalesce(q."deliverOn", p."neededOn") + ${days}::int <= current_date AND ${since(Prisma.sql`coalesce(q."deliverOn", p."neededOn") + ${days}::int`)}`,
    deal_won: () => Prisma.sql`
      SELECT d."id"::text, NULL, d."id", NULL::uuid, d."ownerId"
      FROM "deal" d
      WHERE d."organizationId" = ${organizationId} AND d."archivedAt" IS NULL AND d."stage" = 'won'
        AND d."closedAt"::date + ${days}::int <= current_date AND ${rule.older ? Prisma.sql`true` : Prisma.sql`d."closedAt" + make_interval(days => ${days}::int) >= ${from}::timestamptz`}`,
    // A new note or task about a deal also means that someone is working on it.
    deal_quiet: () => Prisma.sql`
      SELECT d."id" || ' ' || l."day", NULL, d."id", NULL::uuid, d."ownerId"
      FROM "deal" d CROSS JOIN LATERAL (
        SELECT greatest(d."updatedAt", (SELECT max(n."createdAt") FROM "note" n WHERE n."organizationId" = d."organizationId" AND n."dealId" = d."id"),
          (SELECT max(k."updatedAt") FROM "task" k WHERE k."organizationId" = d."organizationId" AND k."dealId" = d."id"))::date AS "day") l
      WHERE d."organizationId" = ${organizationId} AND d."archivedAt" IS NULL AND d."stage" NOT IN ('won', 'lost')
        AND l."day" + ${days}::int <= current_date AND ${since(Prisma.sql`l."day" + ${days}::int`)}
        AND NOT EXISTS (SELECT FROM "automated_task" a JOIN "task" k ON k."organizationId" = a."organizationId" AND k."id" = a."taskId"
          WHERE a."automationId" = ${rule.id}::uuid AND k."dealId" = d."id" AND k."doneAt" IS NULL AND k."archivedAt" IS NULL)`,
    // The latest such day, so that a server that was off for a day still adds its task.
    weekly: () => Prisma.sql`
      SELECT l."day"::text, NULL, NULL::uuid, NULL::uuid, NULL
      FROM (SELECT current_date - (extract(dow FROM current_date)::int - ${days}::int + 7) % 7 AS "day") l WHERE l."day" >= ${from}::timestamptz::date`,
    monthly: () => Prisma.sql`
      SELECT l."day"::text, NULL, NULL::uuid, NULL::uuid, NULL
      FROM (SELECT (date_trunc('month', current_date - ${days - 1}::int) + make_interval(days => ${days - 1}::int))::date AS "day") l WHERE l."day" >= ${from}::timestamptz::date`
  }[rule.trigger]!();
  return t.$queryRaw<Match[]>`
    SELECT * FROM (${found}) AS m("key", "about", "dealId", "supplierId", "ownerId")
    WHERE NOT EXISTS (SELECT FROM "automated_task" a WHERE a."automationId" = ${rule.id}::uuid AND a."key" = m."key")
    ORDER BY m."key" LIMIT ${limit}`;
}

/** Adds the tasks of one rule, with the rights of the person in `work`. */
async function carryOut(work: Work, ruleId: string): Promise<number> {
  const { t, organizationId, userId } = work;
  // Two servers may look at the same moment. The second waits here, and then finds nothing to do.
  await t.$queryRaw`SELECT "id" FROM "automation" WHERE "id" = ${ruleId}::uuid FOR UPDATE`;
  const rule = await t.automation.findFirst({ where: { organizationId, id: ruleId, enabled: true, archivedAt: null } });
  if (!rule?.enabledAt) return 0;
  const left = MOST_A_DAY - await t.automatedTask.count({ where: { organizationId, automationId: rule.id, createdAt: { gt: new Date(Date.now() - DAY) } } });
  if (left <= 0) return 0;
  const found = await matches(work, rule, rule.enabledAt, left);
  if (!found.length) return 0;
  const members = new Set((await t.member.findMany({ select: { userId: true } })).map((member) => member.userId));
  // The activity log says that these tasks come from a rule.
  await t.$executeRaw`SELECT set_config('app.automation', 'on', true)`;
  for (const { key, about, dealId, supplierId, ownerId } of found) {
    const assigneeId = [rule.assigneeId, ownerId].find((one) => one && members.has(one)) ?? null;
    const task = await t.task.create({
      data: {
        organizationId, dealId, supplierId, assigneeId, createdById: userId,
        name: about ? `${rule.taskName} (${about})` : rule.taskName,
        dueOn: rule.dueInDays === null ? null : new Date(+utcToday() + rule.dueInDays * DAY)
      }
    });
    await t.automatedTask.create({ data: { organizationId, automationId: rule.id, key, taskId: task.id } });
  }
  await t.$executeRaw`SELECT set_config('app.automation', '', true)`;
  return found.length;
}

/** Carries out every rule that is switched on. A rule rests while the person who switched it on may not manage the business. */
export async function carryOutAll(database: Database) {
  const switchedOn = await database.automation.findMany({ where: { enabled: true }, select: { id: true, organizationId: true, enabledById: true }, orderBy: { id: 'asc' } });
  for (const { id, organizationId, enabledById } of switchedOn) {
    if (!enabledById) continue;
    try {
      await asMember(database, { organizationId, userId: enabledById }, async (t, role) => {
        const work = { t, role, organizationId, userId: enabledById };
        if (can(work, 'business.manage')) await carryOut(work, id);
      });
    } catch (error) {
      if (!(error instanceof NotAMember)) console.error(`A rule could not be carried out: ${(error as Error).message}`);
    }
  }
}

/** Turns the fields a person sent into what is saved. */
async function prepare({ t, organizationId }: Work, body: Record<string, unknown>, before?: automation) {
  const { older, ...fields } = body;
  const values = read(fields, rules, !before);
  if (older !== undefined && typeof older !== 'boolean') refuse('INVALID_FIELD', 'older', 'Send true or false.');
  const { trigger, days } = { ...before, ...values } as automation;
  const [least, most] = LIMITS[trigger];
  if (days < least || days > most) refuse('INVALID_FIELD', 'days', `Send a number from ${least} to ${most}.`);
  if (values.assigneeId && values.assigneeId !== before?.assigneeId && !await t.member.findFirst({ where: { organizationId, userId: values.assigneeId } })) refuse('INVALID_FIELD', 'assigneeId', 'This person is not a member.');
  return { ...values, ...(older !== undefined && { older }) } as Record<string, any>;
}

async function ruleOf({ t, organizationId }: Work, ruleId: string) {
  const found = isId(ruleId) && await t.automation.findFirst({ where: { organizationId, id: ruleId, archivedAt: null } });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This rule does not exist.' });
  return found;
}

async function save({ t, organizationId }: Work, before: automation, updatedAt: unknown, data: Prisma.automationUncheckedUpdateManyInput) {
  const seen = new Date(typeof updatedAt === 'string' ? updatedAt : NaN);
  if (Number.isNaN(+seen)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
  const { count } = await t.automation.updateMany({ where: { organizationId, id: before.id, updatedAt: seen }, data: { ...data, updatedAt: new Date(Math.max(Date.now(), +before.updatedAt + 1)) } });
  if (!count) stop('CHANGED_MEANWHILE', 'Someone else changed this rule.');
}

/** A rule as people see it. `resting` means that the person who switched it on may no longer do so. */
async function shown(work: Work, rule: automation) {
  const { t, organizationId } = work;
  const person = rule.enabledById && await t.member.findFirst({ where: { organizationId, userId: rule.enabledById }, select: { role: true } });
  return { ...present(rule), resting: rule.enabled && !(person && can(person, 'business.manage')), made: await t.automatedTask.count({ where: { organizationId, automationId: rule.id } }) };
}

@Controller('api/v1/businesses/:business')
export class ReminderController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /** What waits for this person, worked out from the records at this moment. `today` is the day where they are. */
  @Get('attention')
  attention(@Session() session: CurrentSession, @Param('business') business: string, @Query('today') given?: string) {
    return this.workspace.run(session, business, async (work) => {
      const { t, organizationId, userId } = work;
      const today = (given === undefined ? utcToday() : day(given)) as Date | undefined;
      if (!today || Math.abs(+today - +utcToday()) > DAY) return refuse('INVALID_FIELD', 'today', 'Send the current day.');
      const mine = { organizationId, archivedAt: null };
      const [content, purchasing, writes] = [can(work, 'content.manage'), can(work, 'purchasing.manage'), can(work, 'records.write')];
      const groups: { kind: string; total: number; items: { id: string; name: string; on: Date | null }[] }[] = [];
      // Each of these is a different table, which Prisma types differently.
      const add = async (kind: string, table: 'task' | 'deal' | 'content' | 'post' | 'purchase' | 'invoice' | 'document', where: object, on?: string) => {
        const [title, records] = [{ content: 'title', invoice: 'customerName' }[table as string] ?? 'name', t[table] as any];
        const total: number = await records.count({ where });
        if (!total) return;
        const items = await records.findMany({ where, select: { id: true, [title]: true, ...(on && { [on]: true }) }, orderBy: [...(on ? [{ [on]: 'asc' }] : []), { id: 'asc' }], take: SHOWN });
        groups.push({ kind, total, items: items.map((item: any) => ({ id: item.id, name: item[title], on: on ? item[on].toISOString().slice(0, 10) : null })) });
      };
      await add('tasks', 'task', { ...mine, assigneeId: userId, doneAt: null, dueOn: { lte: today } }, 'dueOn');
      await add('posts', 'post', { ...mine, status: { not: 'posted' }, plannedOn: { lte: today }, OR: [{ assigneeId: userId }, ...(content ? [{ assigneeId: null }] : [])] }, 'plannedOn');
      await add('deals', 'deal', { ...mine, ownerId: userId, stage: { notIn: ['won', 'lost'] }, expectedClose: { lt: today } }, 'expectedClose');
      if (can(work, 'finance.manage')) await add('recurring_drafts', 'invoice', { organizationId, recurringId: { not: null }, issuedAt: null, voidedAt: null }, 'issuedOn');
      if (writes) {
        const returned = { organizationId, createdById: userId, status: 'draft', statusNote: { not: null } };
        await add('returned_texts', 'content', { ...returned, archivedAt: null });
        await add('returned_posts', 'post', { ...returned, archivedAt: null });
        await add('returned_purchases', 'purchase', returned);
      }
      if (content) {
        await add('review_texts', 'content', { ...mine, status: 'review' });
        await add('review_posts', 'post', { ...mine, status: 'review' });
      }
      const soon = new Date(+today + 30 * DAY);
      const ending = { organizationId, validUntil: { gte: today, lte: soon } };
      if (purchasing) {
        await add('review_purchases', 'purchase', { organizationId, status: 'review' });
        // The day a supplier promised counts more than the day it was needed.
        await add('late_orders', 'purchase', { organizationId, status: 'ordered', OR: [{ quote: { is: { deliverOn: { lt: today } } } }, { neededOn: { lt: today }, quote: { is: { deliverOn: null } } }] });
        await add('ending_documents', 'document', { ...ending, OR: [{ supplier: { is: { archivedAt: null } } }, { purchase: { is: { status: { not: 'cancelled' } } } }] }, 'validUntil');
      }
      if (can(work, 'records.manage')) await add('ending_customer_documents', 'document', { ...ending, OR: [{ company: { is: { archivedAt: null } } }, { contact: { is: { archivedAt: null } } }] }, 'validUntil');
      return groups;
    });
  }

  @Get('automations')
  list(@Session() session: CurrentSession, @Param('business') business: string) {
    return this.workspace.run(session, business, async (work) => {
      const found = await work.t.automation.findMany({ where: { organizationId: work.organizationId, archivedAt: null }, orderBy: { id: 'asc' } });
      const items = [];
      for (const rule of found) items.push(await shown(work, rule));
      return { items };
    });
  }

  /** One rule with its latest tasks. `ready` is how many it would add at once if it were switched on now, for those who may do that. */
  @Get('automations/:id')
  one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') ruleId: string) {
    return this.workspace.run(session, business, async (work) => {
      const rule = await ruleOf(work, ruleId);
      const latest = await work.t.automatedTask.findMany({ where: { organizationId: work.organizationId, automationId: rule.id }, include: { task: { include: { deal: { select: { id: true, name: true } }, supplier: { select: { id: true, name: true } } } } }, orderBy: { id: 'desc' }, take: 20 });
      const ready = !rule.enabled && can(work, 'business.manage') ? (await matches(work, rule, new Date(), MOST_A_DAY + 1)).length : null;
      return { ...await shown(work, rule), ready, tasks: latest.map(({ task }) => present(task)) };
    });
  }

  /** Adds a rule. It begins switched off. */
  @Post('automations')
  add(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'business.manage');
      const { t, organizationId, userId } = work;
      const values = await prepare(work, asObject(body));
      if (await t.automation.count({ where: { organizationId, archivedAt: null } }) >= MOST_RULES) stop('TOO_MANY_RULES', `There can be at most ${MOST_RULES} rules.`);
      return shown(work, await t.automation.create({ data: { ...values, organizationId, createdById: userId } as Prisma.automationUncheckedCreateInput }));
    });
  }

  @Patch('automations/:id')
  change(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') ruleId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'business.manage');
      const { updatedAt, ...fields } = asObject(body);
      const before = await ruleOf(work, ruleId);
      if (before.enabled) stop('SWITCHED_ON', 'Switch the rule off before you change it.');
      await save(work, before, updatedAt, await prepare(work, fields, before));
      return shown(work, await ruleOf(work, before.id));
    });
  }

  /** `start` switches a rule on and carries it out at once, `pause` switches it off, and `remove` takes it away. Its tasks stay. */
  @Post('automations/:id/:step')
  decide(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') ruleId: string, @Param('step') step: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      if (!['start', 'pause', 'remove'].includes(step)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This step does not exist.' });
      need(work, 'business.manage');
      const before = await ruleOf(work, ruleId);
      const { updatedAt } = asObject(body);
      if (step !== 'remove' && before.enabled === (step === 'start')) stop('ALREADY_DONE', 'This was already done.');
      await save(work, before, updatedAt, step === 'remove' ? { archivedAt: new Date() } : { enabled: step === 'start' });
      if (step === 'remove') return { removed: true };
      const added = step === 'start' ? await carryOut(work, before.id) : 0;
      return { ...await shown(work, await ruleOf(work, before.id)), added };
    });
  }
}
