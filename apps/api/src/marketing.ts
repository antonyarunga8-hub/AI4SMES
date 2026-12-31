import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { CHANNELS, present } from './crm.js';
import { utcToday } from './finance.js';
import { asObject, day, isId, line, read, refuse, text, website, type Rules } from './input.js';
import { fromMinor } from './money.js';
import { DAYS, OBJECTIVES, THEMES, suggest } from './starters.js';
import { Workspace, can, need, type CurrentSession, type Work } from './workspace.js';

const DAY = 86_400_000;
const LONGEST_VIEW = 100;
const MOST_SHOWN = 1000;

const stop = (code: string, message: string): never => { throw new ConflictException({ code, message }); };
const dayOf = (value: unknown, field: string): Date => (typeof value === 'string' && day(value) as Date | undefined) || refuse('INVALID_FIELD', field, 'Send a day such as 2030-01-31.');
const later = (before: Date) => new Date(Math.max(Date.now(), +before + 1));

/** Numbers a person read somewhere and typed in. */
const NUMBERS = ['reach', 'reactions', 'clicks', 'enquiries'] as const;
const count = (value: string) => (/^\d{1,9}$/.test(value) ? Number(value) : undefined);
const resultRules: Rules = { ...Object.fromEntries(NUMBERS.map((name) => [name, { check: count }])), measuredOn: { check: day } };
const summed = { _count: { _all: true, measuredOn: true, reach: true, reactions: true, clicks: true, enquiries: true }, _sum: { reach: true, reactions: true, clicks: true, enquiries: true } } as const;
type Sums = { _count: Record<string, number>; _sum: Record<string, number | null> };
/** A number nobody typed in is unknown, not zero. */
const totals = ({ _count, _sum }: Sums): Record<string, number | null> => ({ posted: _count._all, measured: _count.measuredOn, ...Object.fromEntries(NUMBERS.map((name) => [name, _count[name] ? _sum[name] : null])) });

/** Exactly as many short texts as a plan has parts. */
function parts(value: unknown, count: number, field: string): string[] {
  if (!Array.isArray(value) || value.length !== count) return refuse('INVALID_FIELD', field, `Send ${count} texts.`);
  return value.map((item) => (typeof item === 'string' && item.length <= 300 ? line(300)(item.trim()) as string | undefined : undefined) ?? refuse('INVALID_FIELD', field, 'Send texts of up to 300 characters.'));
}

/** Current plans that share a day with these days. */
const plansBetween = ({ t, organizationId }: Work, from: Date, to: Date) =>
  t.plan.findMany({ where: { organizationId, archivedAt: null, startsOn: { gt: new Date(+from - DAYS * DAY), lte: to } }, orderBy: { startsOn: 'asc' } });

async function planOf({ t, organizationId }: Work, planId: string, updatedAt: unknown) {
  const found = isId(planId) && await t.plan.findFirst({ where: { organizationId, id: planId, archivedAt: null } });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This plan does not exist.' });
  if (found.updatedAt.toISOString() !== updatedAt) stop('CHANGED_MEANWHILE', 'Someone else changed this plan.');
  return found;
}

/** What is special about marketing. Posts and campaigns are saved like other records, in crm.ts. */
@Controller('api/v1/businesses/:business')
export class MarketingController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /** Everything between two days: posts, campaigns, plans, and texts that go online or did. */
  @Get('calendar')
  calendar(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async (work) => {
      const [from, to] = [dayOf(query.from, 'from'), dayOf(query.to, 'to')];
      if (+to < +from || +to - +from > LONGEST_VIEW * DAY) refuse('INVALID_FIELD', 'to', `Ask for up to ${LONGEST_VIEW} days.`);
      const { t, organizationId } = work;
      const mine = { organizationId, archivedAt: null };
      const posts = await t.post.findMany({ where: { ...mine, plannedOn: { gte: from, lte: to } }, omit: { text: true, direction: true, audience: true }, include: { campaign: { select: { id: true, name: true } } }, orderBy: [{ plannedOn: 'asc' }, { plannedTime: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }], take: MOST_SHOWN + 1 });
      const campaigns = await t.campaign.findMany({ where: { ...mine, startsOn: { lte: to }, OR: [{ endsOn: null }, { endsOn: { gte: from } }] }, select: { id: true, name: true, startsOn: true, endsOn: true }, orderBy: [{ startsOn: 'asc' }, { id: 'asc' }], take: 50 });
      // A moment can be on another day where the reader is, so the edges are generous.
      const near = { gte: new Date(+from - DAY), lt: new Date(+to + 2 * DAY) };
      const texts = await t.content.findMany({ where: { ...mine, OR: [{ publishAt: near }, { publication: { is: { firstPublishedAt: near } } }] }, select: { id: true, title: true, kind: true, publishAt: true, publication: { select: { firstPublishedAt: true } } }, orderBy: { id: 'asc' }, take: 200 });
      return present({ posts: posts.slice(0, MOST_SHOWN), more: posts.length > MOST_SHOWN, campaigns, texts, plans: await plansBetween(work, from, to) });
    });
  }

  /** What was posted between two days, by channel, with the numbers people typed in. */
  @Get('marketing/results')
  results(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async ({ t, organizationId }) => {
      const [from, to] = [dayOf(query.from, 'from'), dayOf(query.to, 'to')];
      if (+to < +from) refuse('INVALID_FIELD', 'to', 'The last day comes before the first.');
      const where = { organizationId, archivedAt: null, status: 'posted', postedOn: { gte: from, lte: to } };
      const channels = await t.post.groupBy({ by: ['channel'], where, ...summed, orderBy: { channel: 'asc' } });
      const waiting = await t.post.findMany({ where: { ...where, measuredOn: null }, select: { id: true, name: true, channel: true, postedOn: true }, orderBy: [{ postedOn: 'asc' }, { id: 'asc' }], take: 20 });
      return { channels: channels.map(({ channel, ...sums }) => ({ channel, ...totals(sums) })), all: totals(await t.post.aggregate({ where, ...summed })), waiting: present(waiting) };
    });
  }

  /**
   * What a campaign brought and cost, from what people wrote down: its posts, the deals that name it, and the expenses that name it.
   * Nothing is converted, so a comparison exists only if all its amounts have one currency.
   */
  @Get('campaigns/:id/results')
  campaignResults(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') campaignId: string) {
    return this.workspace.run(session, business, async (work) => {
      const { t, organizationId } = work;
      const campaign = isId(campaignId) && await t.campaign.findFirst({ where: { organizationId, id: campaignId } });
      if (!campaign) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This campaign does not exist.' });
      const where = { organizationId, campaignId: campaign.id, archivedAt: null };
      const posts = totals(await t.post.aggregate({ where: { ...where, status: 'posted' }, ...summed }));
      const deals = await t.deal.groupBy({ by: ['stage', 'currency'], where, _count: true, _sum: { amountMinor: true }, orderBy: { currency: 'asc' } });
      const wonDeals = deals.filter((row) => row.stage === 'won');
      const number = (rows: typeof deals) => rows.reduce((sum, row) => sum + row._count, 0);
      const won = wonDeals.flatMap((row) => (row.currency && row._sum.amountMinor !== null ? [{ currency: row.currency, minor: row._sum.amountMinor }] : []));
      const show = (rows: { currency: string; minor: bigint }[]) => rows.map(({ currency, minor }) => ({ currency, amount: fromMinor(minor, currency) }));
      const result = { posts, deals: number(deals), wonDeals: number(wonDeals), won: show(won) };
      // Expenses are for those who see finance. The others learn that, instead of seeing a zero.
      if (!can(work, 'finance.manage')) return { ...result, money: null };
      const spent = (await t.expense.groupBy({ by: ['currency'], where, _sum: { amountMinor: true }, orderBy: { currency: 'asc' } })).map((row) => ({ currency: row.currency, minor: row._sum.amountMinor ?? 0n }));
      const [only] = spent;
      const one = spent.length === 1 ? only.currency : null;
      const signed = (minor: bigint) => ({ currency: one as string, amount: fromMinor(minor, one as string) });
      const wonHere = won.length === 1 && won[0].currency === one ? won[0].minor : null;
      return {
        ...result,
        money: {
          spent: show(spent),
          budgetLeft: campaign.budgetMinor !== null && campaign.currency && spent.every((row) => row.currency === campaign.currency) ? { currency: campaign.currency, amount: fromMinor(campaign.budgetMinor - (only?.minor ?? 0n), campaign.currency) } : null,
          perDeal: one && result.deals ? signed((only.minor + BigInt(result.deals) / 2n) / BigInt(result.deals)) : null,
          perEnquiry: one && posts.enquiries ? signed((only.minor + BigInt(posts.enquiries) / 2n) / BigInt(posts.enquiries)) : null,
          difference: wonHere === null ? null : signed(wonHere - only.minor),
          // In percent of what was spent, without decimals.
          returned: wonHere === null ? null : Number((wonHere - only.minor) * 100n / only.minor)
        }
      };
    });
  }

  /** Saves the numbers of a posted post. Without any number, its results are removed. */
  @Post('posts/:id/results')
  measure(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') postId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      const { t, organizationId } = work;
      const { updatedAt, ...fields } = asObject(body);
      const values = { ...Object.fromEntries([...NUMBERS, 'measuredOn'].map((name) => [name, null])), ...read(fields, resultRules, false) } as Record<string, any>;
      const before = isId(postId) && await t.post.findFirst({ where: { organizationId, id: postId } });
      if (!before) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This post does not exist.' });
      if (before.archivedAt) stop('ARCHIVED', 'Restore this first.');
      if (before.status !== 'posted') stop('NOT_POSTED', 'Only a posted post has results.');
      if (NUMBERS.every((name) => values[name] === null)) values.measuredOn = null;
      else if (!values.measuredOn) refuse('MISSING_FIELD', 'measuredOn', 'Say from which day these numbers are.');
      else if (+values.measuredOn > +utcToday() + DAY || +values.measuredOn < +(before.postedOn as Date)) refuse('INVALID_FIELD', 'measuredOn', 'Send a day from when it was posted until today.');
      if (before.updatedAt.toISOString() !== updatedAt) stop('CHANGED_MEANWHILE', 'Someone else changed this.');
      const { count: saved } = await t.post.updateMany({ where: { organizationId, id: before.id, updatedAt: before.updatedAt }, data: { ...values, updatedAt: later(before.updatedAt) } });
      if (!saved) stop('CHANGED_MEANWHILE', 'Someone else changed this.');
      return present(await t.post.findUniqueOrThrow({ where: { id: before.id } }));
    });
  }

  @Get('plans')
  plans(@Session() session: CurrentSession, @Param('business') business: string) {
    return this.workspace.run(session, business, async ({ t, organizationId }) => {
      const plans = await t.plan.findMany({ where: { organizationId, archivedAt: null }, include: { _count: { select: { posts: { where: { archivedAt: null } } } } }, orderBy: { startsOn: 'desc' }, take: 50 });
      return { plans: plans.map(({ _count, ...plan }) => ({ ...present(plan), posts: _count.posts })), themes: THEMES, objectives: OBJECTIVES };
    });
  }

  /** Makes a plan for 90 days, with one suggested post for each chosen weekday. Every post is an ordinary draft without a text. */
  @Post('plans')
  addPlan(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'content.manage');
      const { t, organizationId, userId } = work;
      const given = asObject(body);
      const startsOn = dayOf(given.startsOn, 'startsOn');
      const themes = given.themes === undefined ? THEMES : parts(given.themes, 3, 'themes');
      const weekdays = Array.isArray(given.weekdays) && given.weekdays.every((n) => Number.isInteger(n) && n >= 0 && n <= 6) ? given.weekdays as number[] : refuse('INVALID_FIELD', 'weekdays', 'Send weekdays from 0, Sunday, to 6.');
      const channels = Array.isArray(given.channels) && given.channels.every((name) => CHANNELS.includes(name)) ? [...new Set(given.channels as string[])] : refuse('INVALID_FIELD', 'channels', 'Send channels.');
      if (weekdays.length && !channels.length) refuse('MISSING_FIELD', 'channels', 'Choose a channel.');
      // Two people who plan at the same moment wait for each other.
      await t.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`plan ${organizationId}`}, 0))`;
      if ((await plansBetween(work, startsOn, new Date(+startsOn + (DAYS - 1) * DAY))).length) stop('PLAN_EXISTS', 'Another plan covers some of these days.');
      const plan = await t.plan.create({ data: { organizationId, createdById: userId, startsOn, themes, objectives: OBJECTIVES } });
      const now = new Date();
      const posts = suggest(startsOn, weekdays, channels).map((post) => ({ ...post, organizationId, createdById: userId, planId: plan.id, createdAt: now, updatedAt: now }));
      if (posts.length) await t.post.createMany({ data: posts });
      return { ...present(plan), posts: posts.length };
    });
  }

  @Patch('plans/:id')
  changePlan(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') planId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'content.manage');
      const { updatedAt, themes, objectives } = asObject(body);
      const before = await planOf(work, planId, updatedAt);
      const data = { themes: parts(themes, 3, 'themes'), objectives: parts(objectives, 13, 'objectives'), updatedAt: later(before.updatedAt) };
      const { count } = await work.t.plan.updateMany({ where: { organizationId: work.organizationId, id: before.id, updatedAt: before.updatedAt }, data });
      if (!count) stop('CHANGED_MEANWHILE', 'Someone else changed this plan.');
      return present(await work.t.plan.findUniqueOrThrow({ where: { id: before.id } }));
    });
  }

  /** Archives a plan and its suggestions that nobody has changed. Everything else stays. */
  @Post('plans/:id/remove')
  removePlan(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') planId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'content.manage');
      const { t, organizationId } = work;
      const before = await planOf(work, planId, asObject(body).updatedAt);
      const archivedAt = new Date();
      const { count } = await t.plan.updateMany({ where: { organizationId, id: before.id, updatedAt: before.updatedAt }, data: { archivedAt, updatedAt: later(before.updatedAt) } });
      if (!count) stop('CHANGED_MEANWHILE', 'Someone else changed this plan.');
      const untouched = { organizationId, planId: before.id, archivedAt: null, updatedAt: { equals: t.post.fields.createdAt } };
      const { count: removed } = await t.post.updateMany({ where: untouched, data: { archivedAt, updatedAt: later(archivedAt) } });
      return { removed, kept: await t.post.count({ where: { organizationId, planId: before.id, archivedAt: null } }) };
    });
  }

  /**
   * `submit`, `approve` and `return` work as for content. `posted` writes down that a person posted it themselves,
   * with the day and perhaps a link. `unposted` takes that back. The app posts nothing.
   */
  @Post('posts/:id/:step')
  decide(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') postId: string, @Param('step') step: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      const status = { submit: 'review', approve: 'approved', return: 'draft', posted: 'posted', unposted: 'approved' }[step];
      if (!status) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This step does not exist.' });
      need(work, step === 'approve' ? 'content.manage' : 'records.write');
      const { t, organizationId, userId } = work;
      const { updatedAt, ...fields } = asObject(body);
      const values = read(fields, step === 'return' ? { note: { check: text(1000) } } : step === 'posted' ? { postedOn: { check: day, required: true }, postedLink: { check: website } } : {}, true);
      const before = isId(postId) && await t.post.findFirst({ where: { organizationId, id: postId } });
      if (!before) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This post does not exist.' });
      if (before.archivedAt) stop('ARCHIVED', 'Restore this first.');
      if ((step === 'unposted') !== (before.status === 'posted')) stop('ALREADY_DONE', 'This was already done.');
      if (step !== 'unposted' && (before.status === status || (step === 'submit' && before.status === 'approved'))) stop('ALREADY_DONE', 'This was already done.');
      if (step === 'unposted' && before.measuredOn) stop('HAS_RESULTS', 'Remove its results first.');
      if (step === 'posted') {
        if (before.status !== 'approved') stop('NOT_APPROVED', 'Only an approved post can be posted.');
        if (+values.postedOn > +utcToday() + DAY) refuse('INVALID_FIELD', 'postedOn', 'This day is still to come.');
      }
      if (['submit', 'approve'].includes(step) && !before.text && !before.images.length) refuse('MISSING_FIELD', 'text', 'There is no text or image yet.');
      // The author may take back what is waiting for a review.
      if (step === 'return' && !can(work, 'content.manage') && (before.status === 'approved' || before.createdById !== userId)) need(work, 'content.manage');
      const data = ['posted', 'unposted'].includes(step)
        ? { status, postedOn: values.postedOn ?? null, postedLink: values.postedLink ?? null }
        : { status, statusNote: values.note ?? null, decidedById: step === 'submit' ? null : userId };
      const seen = new Date(typeof updatedAt === 'string' ? updatedAt : NaN);
      if (Number.isNaN(+seen)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
      const { count } = await t.post.updateMany({ where: { organizationId, id: before.id, updatedAt: seen }, data: { ...data, updatedAt: later(before.updatedAt) } });
      if (!count) stop('CHANGED_MEANWHILE', 'Someone else changed this.');
      return present(await t.post.findUniqueOrThrow({ where: { id: before.id }, include: { campaign: { select: { id: true, name: true } } } }));
    });
  }
}
