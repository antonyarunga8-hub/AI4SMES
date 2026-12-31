import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { present } from './crm.js';
import { NotAMember, asMember, type Database } from './database.js';
import { customerRules, mustBe, readDraft, utcToday } from './finance.js';
import type { Prisma, recurringInvoice } from './generated/client.js';
import { asObject, day, isId, oneOf, refuse, type Rules } from './input.js';
import { Workspace, can, need, type CurrentSession, type Work } from './workspace.js';

const ABILITY = 'finance.manage';
const DAY = 86_400_000;
const MOST = 200;
/** After a long pause of the server the rest follows five minutes later. */
const MOST_AT_ONCE = 20;
const named = { select: { id: true, name: true } };

const whole = (least: number, most: number) => (value: string) => (/^\d{1,3}$/.test(value) && Number(value) >= least && Number(value) <= most ? Number(value) : undefined);
const rules: Rules = {
  ...customerRules, every: { check: whole(1, 52), required: true }, unit: { check: oneOf('week', 'month'), required: true },
  startsOn: { check: day, required: true }, endsOn: { check: day }, dueInDays: { check: whole(0, 365), required: true }
};

type Schedule = Pick<recurringInvoice, 'every' | 'unit' | 'startsOn' | 'endsOn'>;

/** Counted from the first day each time, so the 31st becomes the 28th in February and the 31st again in March. */
function nth({ every, unit, startsOn }: Schedule, n: number): Date {
  if (unit === 'week') return new Date(+startsOn + n * every * 7 * DAY);
  const [year, month] = [startsOn.getUTCFullYear(), startsOn.getUTCMonth() + n * every];
  return new Date(Date.UTC(year, month, Math.min(startsOn.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate())));
}

/** The first day of the schedule on or after `from`, or null if it is over by then. */
export function nextDay(schedule: Schedule, from: Date): Date | null {
  const days = (+from - +schedule.startsOn) / DAY;
  // A little too early, then step by step.
  let n = Math.max(0, Math.floor(days / (schedule.every * (schedule.unit === 'week' ? 7 : 31))) - 1);
  while (nth(schedule, n) < from) n += 1;
  const found = nth(schedule, n);
  return schedule.endsOn && found > schedule.endsOn ? null : found;
}
const after = (date: Date) => new Date(+date + DAY);

/** Writes the drafts that are due, with the rights of the person in `work`. Every day here is a day in UTC. */
async function writeDue(work: Work, recurringId: string): Promise<number> {
  const { t, organizationId, userId } = work;
  // Two servers may look at the same moment. The second waits here, and then finds nothing to do.
  await t.$queryRaw`SELECT "id" FROM "recurring_invoice" WHERE "id" = ${recurringId}::uuid FOR UPDATE`;
  const found = await t.recurringInvoice.findFirst({ where: { organizationId, id: recurringId, enabled: true } });
  if (!found) return 0;
  const today = utcToday();
  let [next, last, written] = [found.nextOn, found.lastOn, 0];
  const { currency, lines, taxes, netMinor, taxMinor, totalMinor, companyId, contactId, customerName, customerAddress, customerTaxNumber, message } = found;
  // The activity log says that these drafts were not written by hand.
  await t.$executeRaw`SELECT set_config('app.automation', 'on', true)`;
  while (next && next <= today && written < MOST_AT_ONCE) {
    await t.invoice.create({
      data: {
        organizationId, createdById: userId, recurringId, recurringOn: next, issuedOn: next, dueOn: new Date(+next + found.dueInDays * DAY), currency, lines: lines as object[], taxes: taxes as object[],
        netMinor, taxMinor, totalMinor, companyId, contactId, customerName, customerAddress, customerTaxNumber, message
      }
    });
    written += 1;
    last = next;
    next = nextDay(found, after(next));
  }
  await t.$executeRaw`SELECT set_config('app.automation', '', true)`;
  if (written) await t.recurringInvoice.updateMany({ where: { organizationId, id: recurringId }, data: { nextOn: next, lastOn: last } });
  return written;
}

/** Writes every draft that is due. One rests while the person who switched it on may not see finance. */
export async function writeAllDue(database: Database) {
  const due = await database.recurringInvoice.findMany({ where: { enabled: true, nextOn: { lte: utcToday() } }, select: { id: true, organizationId: true, enabledById: true }, orderBy: { id: 'asc' } });
  for (const { id, organizationId, enabledById } of due) {
    if (!enabledById) continue;
    try {
      await asMember(database, { organizationId, userId: enabledById }, async (t, role) => {
        const work = { t, role, organizationId, userId: enabledById };
        if (can(work, ABILITY)) await writeDue(work, id);
      });
    } catch (error) {
      if (!(error instanceof NotAMember)) console.error(`A recurring invoice could not be written: ${(error as Error).message}`);
    }
  }
}

async function draft(work: Work, body: unknown) {
  const values = await readDraft(work, body, rules, 'endsOn', 'startsOn');
  if (values.totalMinor <= 0n) refuse('INVALID_FIELD', 'lines', 'The total must be above zero.');
  return { ...values, endsOn: values.endsOn ?? null } as unknown as Omit<Prisma.recurringInvoiceUncheckedCreateInput, 'organizationId' | 'createdById'>;
}

async function find({ t, organizationId }: Work, recurringId: string) {
  const found = isId(recurringId) && await t.recurringInvoice.findFirst({ where: { organizationId, id: recurringId, archivedAt: null }, include: { company: named, contact: named } });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This recurring invoice does not exist.' });
  return found;
}

async function change({ t, organizationId }: Work, before: { id: string; updatedAt: Date }, seen: unknown, data: object) {
  const updatedAt = new Date(typeof seen === 'string' ? seen : NaN);
  if (Number.isNaN(+updatedAt)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
  const { count } = await t.recurringInvoice.updateMany({ where: { organizationId, id: before.id, updatedAt }, data: { ...data, updatedAt: new Date(Math.max(Date.now(), +before.updatedAt + 1)) } });
  if (!count) throw new ConflictException({ code: 'CHANGED_MEANWHILE', message: 'Someone else changed this recurring invoice.' });
}

/** `resting` means that the person who switched it on may no longer do so. `starts` is the day it would begin with if it were switched on now. */
async function show({ t, organizationId }: Work, found: recurringInvoice) {
  const person = found.enabledById && await t.member.findFirst({ where: { organizationId, userId: found.enabledById }, select: { role: true } });
  const starts = found.enabled ? null : firstDay(found);
  return { ...present(found), resting: found.enabled && !(person && can(person, ABILITY)), over: found.enabled ? !found.nextOn : !starts, starts: starts && starts.toISOString().slice(0, 10) };
}

/** Days that passed while it was switched off are left out, and no day counts twice. */
const firstDay = (found: recurringInvoice) => nextDay(found, new Date(Math.max(+utcToday(), found.lastOn ? +after(found.lastOn) : 0)));

@Controller('api/v1/businesses/:business/recurring-invoices')
export class RecurringController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  private run<T>(session: CurrentSession, business: string, work: (work: Work) => Promise<T>) {
    return this.workspace.run(session, business, async (given) => {
      need(given, ABILITY);
      return work(given);
    });
  }

  @Get()
  list(@Session() session: CurrentSession, @Param('business') business: string) {
    return this.run(session, business, async (work) => {
      const found = await work.t.recurringInvoice.findMany({ where: { organizationId: work.organizationId, archivedAt: null }, orderBy: [{ customerName: 'asc' }, { id: 'asc' }] });
      const items = [];
      for (const one of found) items.push(await show(work, one));
      return { items };
    });
  }

  /** One recurring invoice with the latest invoices it wrote. */
  @Get(':id')
  one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') recurringId: string) {
    return this.run(session, business, async (work) => {
      const found = await find(work, recurringId);
      const where = { organizationId: work.organizationId, recurringId: found.id };
      const invoices = await work.t.invoice.findMany({ where, select: { id: true, number: true, recurringOn: true, totalMinor: true, currency: true, issuedAt: true, voidedAt: true }, orderBy: { recurringOn: 'desc' }, take: 24 });
      return { ...await show(work, found), written: await work.t.invoice.count({ where }), invoices: present(invoices) };
    });
  }

  /** Adds one. It begins switched off. */
  @Post()
  add(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.run(session, business, async (work) => {
      const { t, organizationId, userId } = work;
      const values = await draft(work, body);
      mustBe(await t.recurringInvoice.count({ where: { organizationId, archivedAt: null } }) < MOST, 'TOO_MANY_RECURRING', `There can be at most ${MOST} recurring invoices.`);
      return show(work, await t.recurringInvoice.create({ data: { ...values, organizationId, createdById: userId } }));
    });
  }

  /** Saves all of it again. Invoices that were already written stay as they are. */
  @Put(':id')
  save(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') recurringId: string, @Body() body: unknown) {
    return this.run(session, business, async (work) => {
      const before = await find(work, recurringId);
      mustBe(!before.enabled, 'RECURRING_ON', 'Switch it off before you change it.');
      await change(work, before, asObject(body).updatedAt, await draft(work, body));
      return show(work, await find(work, recurringId));
    });
  }

  /** `start` switches it on and writes what is due today, `pause` switches it off, and `remove` takes it away. Its invoices stay. */
  @Post(':id/:step')
  decide(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') recurringId: string, @Param('step') step: string, @Body() body: unknown) {
    return this.run(session, business, async (work) => {
      if (!['start', 'pause', 'remove'].includes(step)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This step does not exist.' });
      const before = await find(work, recurringId);
      const { updatedAt } = asObject(body);
      if (step !== 'remove') mustBe(before.enabled !== (step === 'start'), 'ALREADY_DONE', 'This was already done.');
      const nextOn = step === 'start' ? firstDay(before) : null;
      if (step === 'start') mustBe(Boolean(nextOn), 'RECURRING_OVER', 'Its last day has passed.');
      await change(work, before, updatedAt, step === 'remove' ? { archivedAt: new Date() } : { enabled: step === 'start', nextOn });
      if (step === 'remove') return { removed: true };
      const written = step === 'start' ? await writeDue(work, before.id) : 0;
      return { ...await show(work, await find(work, before.id)), added: written };
    });
  }
}
