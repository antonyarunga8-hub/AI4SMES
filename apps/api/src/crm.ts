import { Body, ConflictException, Controller, ForbiddenException, Get, Header, Inject, NotFoundException, Param, Patch, Post, Query, type Type } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { Prisma } from './generated/client.js';
import { amount, asObject, country, currency, day, email, id, isId, line, oneOf, phone, read, refuse, text, website, type Rules } from './input.js';
import { fromMinor, toMinor } from './money.js';
import { Workspace, isManager, type CurrentSession, type Work } from './workspace.js';

export const STAGES = ['discovery', 'qualified', 'negotiation', 'won', 'lost'];
const PAGE = 50;
const SHOWN = 200; // related records on one screen

type Row = Record<string, any>;
type Kind = { model: 'company' | 'contact' | 'deal' | 'task' | 'note'; rules: Rules; search: (words: string) => object[]; order: object[]; include?: object; related?: object };

const contains = (words: string) => ({ contains: words, mode: 'insensitive' as const });
const named = { select: { id: true, name: true } };
const current = { where: { archivedAt: null }, take: SHOWN };
const name = { check: line(200), required: true };
const subjects = { companyId: { check: id }, contactId: { check: id }, dealId: { check: id } };
const byDue = [{ dueOn: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];
const tasks = { ...current, where: { archivedAt: null, doneAt: null }, orderBy: byDue };
const notes = { ...current, orderBy: { id: 'desc' } };
const deals = { ...current, orderBy: { id: 'desc' } };

const KINDS: Record<string, Kind> = {
  companies: {
    model: 'company',
    rules: { name, website: { check: website }, email: { check: email }, phone: { check: phone }, city: { check: line(100) }, countryCode: { check: country } },
    search: (words) => [{ name: contains(words) }, { email: contains(words) }, { phone: contains(words) }, { city: contains(words) }],
    order: [{ name: 'asc' }, { id: 'asc' }],
    related: { contacts: { ...current, orderBy: { name: 'asc' } }, deals, tasks, notes }
  },
  contacts: {
    model: 'contact',
    rules: { name, jobTitle: { check: line(100) }, email: { check: email }, phone: { check: phone }, source: { check: line(100) }, companyId: { check: id } },
    search: (words) => [{ name: contains(words) }, { email: contains(words) }, { phone: contains(words) }, { company: { name: contains(words) } }],
    order: [{ name: 'asc' }, { id: 'asc' }],
    include: { company: named },
    related: { deals, tasks, notes }
  },
  deals: {
    model: 'deal',
    rules: {
      name, stage: { check: oneOf(...STAGES), required: true }, amount: { check: amount }, currency: { check: currency }, expectedClose: { check: day },
      lostReason: { check: line(200) }, source: { check: line(100) }, ownerId: { check: line(100) }, companyId: { check: id }, contactId: { check: id }
    },
    search: (words) => [{ name: contains(words) }, { company: { name: contains(words) } }, { contact: { name: contains(words) } }],
    order: [{ id: 'desc' }],
    include: { company: named, contact: named },
    related: { tasks, notes }
  },
  tasks: {
    model: 'task',
    rules: { name, dueOn: { check: day }, assigneeId: { check: line(100) }, ...subjects },
    search: (words) => [{ name: contains(words) }],
    order: byDue,
    include: { company: named, contact: named, deal: named }
  },
  notes: {
    model: 'note',
    rules: { kind: { check: oneOf('note', 'call', 'meeting', 'email', 'message'), required: true }, text: { check: text(5000), required: true }, ...subjects },
    search: (words) => [{ text: contains(words) }],
    order: [{ id: 'desc' }]
  }
};
const LINKS = { companyId: 'company', contactId: 'contact', dealId: 'deal' };

/** Amounts leave the server as exact text with their currency, and days without a time. */
function present(value: any): any {
  if (Array.isArray(value)) return value.map(present);
  if (value instanceof Date || value === null || typeof value !== 'object') return value;
  const { organizationId: _, importKey: __, amountMinor, ...rest } = value;
  const shown = Object.fromEntries(Object.entries(rest).map(([key, item]) => [key, (key === 'dueOn' || key === 'expectedClose') && item instanceof Date ? item.toISOString().slice(0, 10) : present(item)]));
  if (amountMinor !== undefined) shown.amount = amountMinor === null ? null : fromMinor(amountMinor, value.currency);
  return shown;
}

/** Prisma types each table differently. Every use here goes through the checked fields above. */
const table = ({ t }: Work, model: string) => (t as any)[model] as Record<'findFirst' | 'findMany' | 'count' | 'create' | 'updateManyAndReturn', (query: object) => Promise<any>>;

async function find(work: Work, kind: Kind, recordId: string, include?: object): Promise<Row> {
  const found = isId(recordId) && await table(work, kind.model).findFirst({ where: { organizationId: work.organizationId, id: recordId }, include });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This record does not exist.' });
  return found;
}

/** Turns the fields a person sent into what is saved. */
async function prepare(work: Work, kind: Kind, values: Row, before?: Row): Promise<Row> {
  const { organizationId, t } = work;
  // The database refuses links into another business too. This gives a clear answer first.
  for (const [field, model] of Object.entries(LINKS)) {
    if (values[field] && !await table(work, model).findFirst({ where: { organizationId, id: values[field] } })) refuse('INVALID_FIELD', field, 'This record does not exist.');
  }
  for (const field of ['ownerId', 'assigneeId']) {
    if (values[field] && values[field] !== before?.[field] && !await t.member.findFirst({ where: { organizationId, userId: values[field] } })) refuse('INVALID_FIELD', field, 'This person is not a member.');
  }
  if (kind.model === 'note' || kind.model === 'task') {
    const count = Object.keys(LINKS).filter((field) => (field in values ? values[field] : before?.[field])).length;
    if (count > 1 || (kind.model === 'note' && !count)) refuse('INVALID_FIELD', 'companyId', 'Choose one company, contact or deal.');
  }
  if (kind.model === 'deal') {
    const { amount: given, currency: unit, ...rest } = values;
    values = rest;
    if (given) {
      if (!unit) refuse('MISSING_FIELD', 'currency', 'An amount needs a currency.');
      values.amountMinor = toMinor(given, unit) ?? refuse('INVALID_FIELD', 'amount', 'This currency has fewer decimals.');
      values.currency = unit;
    } else if (given === null) Object.assign(values, { amountMinor: null, currency: null });
    else if (unit) refuse('MISSING_FIELD', 'amount', 'A currency needs an amount.');

    const stage = values.stage ?? before?.stage ?? 'discovery';
    if (stage !== before?.stage) values.closedAt = stage === 'won' || stage === 'lost' ? new Date() : null;
    if (stage !== 'lost') values.lostReason = null;
  }
  return values;
}

/** Someone who may already be saved: the same email or phone number, or for a company the same name. */
async function twin({ t, organizationId }: Work, model: string, values: Row): Promise<Row | undefined> {
  const digits = values.phone?.replace(/\D/g, '') ?? null;
  const [found] = await t.$queryRaw<Row[]>`
    SELECT "id", "name" FROM ${Prisma.raw(model === 'company' ? '"company"' : '"contact"')}
    WHERE "organizationId" = ${organizationId} AND "archivedAt" IS NULL
      AND ("email" = ${values.email ?? null} OR regexp_replace("phone", '[^0-9]', '', 'g') = ${digits}
        OR (${model === 'company'} AND lower("name") = lower(${values.name})))
    ORDER BY "id" LIMIT 1`;
  return found;
}

function controllerFor(path: string): Type {
  const kind = KINDS[path];

  @Controller(`api/v1/businesses/:business/${path}`)
  class RecordController {
    constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

    @Get()
    list(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
      return this.workspace.run(session, business, async (work) => {
        const words = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
        const page = Math.min(Math.max(Number.parseInt(String(query.page ?? 1), 10) || 1, 1), 10_000);
        const where: Row = { organizationId: work.organizationId, archivedAt: query.archived === '1' ? { not: null } : null };
        // PostgreSQL cannot store this character, so nothing can match it.
        if (words) where.OR = kind.search(words.replaceAll('\0', '').replace(/[\\%_]/g, '\\$&'));
        if (kind.model === 'task') {
          where.doneAt = query.done === '1' ? { not: null } : null;
          if (query.mine === '1') where.assigneeId = work.userId;
        }
        const records = table(work, kind.model);
        const items = await records.findMany({ where, include: kind.include, orderBy: kind.order, skip: (page - 1) * PAGE, take: PAGE });
        return { items: present(items), total: await records.count({ where }), page, pageSize: PAGE };
      });
    }

    @Get(':id')
    one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') recordId: string) {
      return this.workspace.run(session, business, async (work) => present(await find(work, kind, recordId, { ...kind.include, ...kind.related })));
    }

    @Post()
    create(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
      return this.workspace.run(session, business, async (work) => {
        const { allowDuplicate, ...fields } = asObject(body);
        const values = await prepare(work, kind, read(kind.model === 'deal' ? { stage: 'discovery', ...fields } : fields, kind.rules, true));
        if (allowDuplicate !== true && (kind.model === 'company' || kind.model === 'contact')) {
          const existing = await twin(work, kind.model, values);
          if (existing) throw new ConflictException({ code: 'DUPLICATE', message: 'A similar record exists.', existing });
        }
        return present(await table(work, kind.model).create({ data: { ...values, organizationId: work.organizationId, createdById: work.userId } }));
      });
    }

    /** Changes the fields sent. `updatedAt` says which version the person was looking at. */
    @Patch(':id')
    change(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') recordId: string, @Body() body: unknown) {
      return this.workspace.run(session, business, async (work) => {
        const { updatedAt, archived, done, ...fields } = asObject(body);
        const before = await find(work, kind, recordId);
        const seen = new Date(typeof updatedAt === 'string' ? updatedAt : NaN);
        if (Number.isNaN(+seen)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
        const data = await prepare(work, kind, read(fields, kind.rules, false), before);
        if (typeof archived === 'boolean') {
          if (!isManager(work.role) && before.createdById !== work.userId) throw new ForbiddenException({ code: 'NOT_ALLOWED', message: 'Only its creator, an owner or an admin can archive or restore this.' });
          data.archivedAt = archived ? before.archivedAt ?? new Date() : null;
        } else if (before.archivedAt) throw new ConflictException({ code: 'ARCHIVED', message: 'Restore this record first.' });
        if (kind.model === 'task' && typeof done === 'boolean') data.doneAt = done ? before.doneAt ?? new Date() : null;
        // Two changes in the same millisecond must still count as two versions.
        data.updatedAt = new Date(Math.max(Date.now(), +before.updatedAt + 1));
        const [saved] = await table(work, kind.model).updateManyAndReturn({ where: { organizationId: work.organizationId, id: recordId, updatedAt: seen }, data });
        if (!saved) throw new ConflictException({ code: 'CHANGED_MEANWHILE', message: 'Someone else changed this record.' });
        return present(saved);
      });
    }
  }
  return RecordController;
}

@Controller('api/v1/businesses/:business')
class SalesController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /** Every stage with its number of deals, its exact totals per currency, and its newest deals. */
  @Get('pipeline')
  pipeline(@Session() session: CurrentSession, @Param('business') business: string, @Query('limit') limit?: string) {
    return this.workspace.run(session, business, async (work) => {
      const where = { organizationId: work.organizationId, archivedAt: null };
      const sums = await work.t.deal.groupBy({ by: ['stage', 'currency'], where, _count: true, _sum: { amountMinor: true }, orderBy: { currency: 'asc' } });
      const take = Math.min(Math.max(Number.parseInt(limit ?? '', 10) || PAGE, 1), 500);
      const stages = [];
      for (const stage of STAGES) {
        const mine = sums.filter((sum) => sum.stage === stage);
        stages.push({
          stage,
          count: mine.reduce((count, sum) => count + sum._count, 0),
          totals: mine.flatMap(({ currency: unit, _sum }) => (unit && _sum.amountMinor !== null ? [{ currency: unit, amount: fromMinor(_sum.amountMinor, unit) }] : [])),
          deals: present(await table(work, 'deal').findMany({ where: { ...where, stage }, include: KINDS.deals.include, orderBy: KINDS.deals.order, take }))
        });
      }
      return stages;
    });
  }

  /** All current records of one kind as a CSV file, for owners and admins. */
  @Get('export/:file')
  @Header('content-type', 'text/csv; charset=utf-8')
  export(@Session() session: CurrentSession, @Param('business') business: string, @Param('file') file: string) {
    return this.workspace.run(session, business, async (work) => {
      const columns = { 'companies.csv': ['name', 'website', 'email', 'phone', 'city', 'countryCode', 'createdAt'], 'contacts.csv': ['name', 'jobTitle', 'email', 'phone', 'source', 'company', 'createdAt'], 'deals.csv': ['name', 'stage', 'amount', 'currency', 'expectedClose', 'closedAt', 'lostReason', 'source', 'company', 'contact', 'createdAt'] }[file];
      if (!columns) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This file does not exist.' });
      if (!isManager(work.role)) throw new ForbiddenException({ code: 'NOT_ALLOWED', message: 'Only owners and admins can export.' });
      const kind = KINDS[file.slice(0, -4)];
      const rows: Row[] = present(await table(work, kind.model).findMany({ where: { organizationId: work.organizationId, archivedAt: null }, include: kind.include, orderBy: { id: 'asc' } }));
      // The first character tells Excel that the file is UTF-8.
      return `\uFEFF${[columns, ...rows.map((row) => columns.map((column) => row[column]))].map((cells) => cells.map(cell).join(',')).join('\r\n')}\r\n`;
    });
  }
}

function cell(value: any): string {
  let content = value instanceof Date ? value.toISOString() : String(value?.name ?? value ?? '');
  // A spreadsheet must not run what someone typed. A phone number such as +49 30 is harmless.
  if (/^[=+\-@\t\r]/.test(content) && !/^\+[\d\s()./-]+$/.test(content)) content = `'${content}`;
  return /[",\r\n]/.test(content) ? `"${content.replaceAll('"', '""')}"` : content;
}

export const crmControllers = [SalesController, ...Object.keys(KINDS).map(controllerFor)];
