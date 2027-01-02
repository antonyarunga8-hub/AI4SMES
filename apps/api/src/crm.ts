import { Body, ConflictException, Controller, Get, Header, Inject, NotFoundException, Param, Patch, Post, Query, type Type } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { Prisma } from './generated/client.js';
import { amount, asObject, country, currency, day, email, id, isId, line, oneOf, phone, read, refuse, text, website, type Rules } from './input.js';
import { fromMinor, toMinor } from './money.js';
import type { Ability } from './access.js';
import { Workspace, need, type CurrentSession, type Work } from './workspace.js';

export const CHANNELS = ['instagram', 'facebook', 'linkedin', 'tiktok', 'youtube', 'x', 'whatsapp', 'email', 'website', 'print', 'other'];
export const FORMATS = ['text', 'image', 'carousel', 'story', 'short_video', 'long_video', 'article', 'newsletter', 'infographic', 'advert', 'banner', 'other'];
export const STAGES = ['discovery', 'qualified', 'negotiation', 'won', 'lost'];
const PAGE = 50;
const MOST_IMAGES = 10; // the database refuses more too
const SHOWN = 200; // related records on one screen

type Row = Record<string, any>;
/** `ability` is needed for everything with this kind, if it is given. `manage` is needed to archive what others added. */
type Kind = { model: 'company' | 'contact' | 'deal' | 'task' | 'note' | 'expense' | 'campaign' | 'post' | 'supplier'; ability?: Ability; manage?: Ability; rules: Rules; search: (words: string) => object[]; order: object[]; include?: object; related?: object };

const contains = (words: string) => ({ contains: words, mode: 'insensitive' as const });
const named = { select: { id: true, name: true } };
const current = { where: { archivedAt: null }, take: SHOWN };
const name = { check: line(200), required: true };
const subjects = { companyId: { check: id }, contactId: { check: id }, dealId: { check: id }, supplierId: { check: id } };
const byDue = [{ dueOn: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];
const byPlan = [{ plannedOn: { sort: 'asc', nulls: 'last' } }, { plannedTime: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }];
const tasks = { ...current, where: { archivedAt: null, doneAt: null }, orderBy: byDue };
const notes = { ...current, orderBy: { id: 'desc' } };
const deals = { ...current, orderBy: { id: 'desc' } };

export const KINDS: Record<string, Kind> = {
  companies: {
    model: 'company',
    rules: { name, website: { check: website }, email: { check: email }, phone: { check: phone }, city: { check: line(100) }, countryCode: { check: country } },
    search: (words) => [{ name: contains(words) }, { email: contains(words) }, { phone: contains(words) }, { city: contains(words) }],
    order: [{ name: 'asc' }, { id: 'asc' }],
    related: { contacts: { ...current, orderBy: { name: 'asc' } }, deals, tasks, notes, mergedInto: named }
  },
  contacts: {
    model: 'contact',
    rules: { name, jobTitle: { check: line(100) }, email: { check: email }, phone: { check: phone }, source: { check: line(100) }, companyId: { check: id } },
    search: (words) => [{ name: contains(words) }, { email: contains(words) }, { phone: contains(words) }, { company: { name: contains(words) } }],
    order: [{ name: 'asc' }, { id: 'asc' }],
    include: { company: named },
    related: { deals, tasks, notes, mergedInto: named }
  },
  deals: {
    model: 'deal',
    rules: {
      name, stage: { check: oneOf(...STAGES), required: true }, amount: { check: amount }, currency: { check: currency }, expectedClose: { check: day },
      lostReason: { check: line(200) }, source: { check: line(100) }, ownerId: { check: line(100) }, companyId: { check: id }, contactId: { check: id }, campaignId: { check: id }
    },
    search: (words) => [{ name: contains(words) }, { company: { name: contains(words) } }, { contact: { name: contains(words) } }],
    order: [{ id: 'desc' }],
    include: { company: named, contact: named, campaign: named },
    related: { tasks, notes }
  },
  tasks: {
    model: 'task',
    rules: { name, dueOn: { check: day }, assigneeId: { check: line(100) }, ...subjects },
    search: (words) => [{ name: contains(words) }],
    order: byDue,
    include: { company: named, contact: named, deal: named, supplier: named }
  },
  notes: {
    model: 'note',
    rules: { kind: { check: oneOf('note', 'call', 'meeting', 'email', 'message'), required: true }, text: { check: text(5000), required: true }, ...subjects },
    search: (words) => [{ text: contains(words) }],
    order: [{ id: 'desc' }]
  },
  expenses: {
    model: 'expense',
    ability: 'finance.manage',
    rules: {
      name, amount: { check: amount, required: true }, currency: { check: currency, required: true }, tax: { check: amount }, spentOn: { check: day, required: true },
      category: { check: oneOf('goods', 'rent', 'pay', 'supplies', 'travel', 'marketing', 'software', 'utilities', 'fees', 'taxes', 'other'), required: true }, paidTo: { check: line(200) }, reference: { check: line(100) }, campaignId: { check: id }, purchaseId: { check: id }
    },
    search: (words) => [{ name: contains(words) }, { paidTo: contains(words) }, { reference: contains(words) }],
    order: [{ spentOn: 'desc' }, { id: 'desc' }],
    include: { campaign: named, purchase: { select: { id: true, name: true, number: true } } }
  },
  campaigns: {
    model: 'campaign',
    manage: 'content.manage',
    rules: { name, objective: { check: text(1000) }, audience: { check: text(1000) }, startsOn: { check: day }, endsOn: { check: day }, ownerId: { check: line(100) }, budget: { check: amount }, currency: { check: currency } },
    search: (words) => [{ name: contains(words) }, { objective: contains(words) }, { audience: contains(words) }],
    order: [{ startsOn: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
    related: { posts: { ...current, orderBy: byPlan }, deals }
  },
  posts: {
    model: 'post',
    manage: 'content.manage',
    rules: {
      name, channel: { check: oneOf(...CHANNELS), required: true }, format: { check: oneOf(...FORMATS), required: true }, text: { check: text(10_000) }, callToAction: { check: line(300) }, hashtags: { check: line(500) },
      audience: { check: text(1000) }, direction: { check: text(2000) }, plannedOn: { check: day }, plannedTime: { check: (value) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : undefined) }, dueOn: { check: day },
      assigneeId: { check: line(100) }, campaignId: { check: id }
    },
    search: (words) => [{ name: contains(words) }, { text: contains(words) }, { hashtags: contains(words) }, { campaign: { name: contains(words) } }],
    order: byPlan,
    include: { campaign: named }
  },
  suppliers: {
    model: 'supplier',
    manage: 'purchasing.manage',
    rules: {
      name, category: { check: line(100) }, offers: { check: text(2000) }, contactName: { check: line(200) }, website: { check: website }, email: { check: email }, phone: { check: phone },
      city: { check: line(100) }, countryCode: { check: country }, paymentTerms: { check: line(300) }, checkedOn: { check: day }, checkNote: { check: line(300) }
    },
    search: (words) => ['name', 'category', 'offers', 'contactName', 'email', 'phone', 'city'].map((field) => ({ [field]: contains(words) })),
    order: [{ name: 'asc' }, { id: 'asc' }],
    related: { tasks, notes, quotes: { ...current, orderBy: { id: 'desc' }, include: { purchase: { select: { id: true, name: true, status: true, number: true, quoteId: true } } } } }
  }
};
/** Reads what a person sent. The images of a post are a list, everything else is text. */
function readFor(kind: Kind, body: Record<string, unknown>, isNew: boolean): Row {
  if (kind.model !== 'post' || !('images' in body)) return read(body, kind.rules, isNew);
  const { images, ...fields } = body;
  if (!Array.isArray(images) || images.length > MOST_IMAGES || !images.every(isId) || new Set(images).size !== images.length) return refuse('INVALID_FIELD', 'images', `Send up to ${MOST_IMAGES} different images.`);
  return { ...read(fields, kind.rules, isNew), images };
}
const LINKS = { companyId: 'company', contactId: 'contact', dealId: 'deal', campaignId: 'campaign', supplierId: 'supplier', purchaseId: 'purchase' };

const DAYS = ['dueOn', 'expectedClose', 'spentOn', 'issuedOn', 'paidOn', 'plannedOn', 'startsOn', 'endsOn', 'postedOn', 'measuredOn', 'checkedOn', 'neededOn', 'askedOn', 'answeredOn', 'deliverOn', 'validUntil', 'arrivedOn', 'decidedOn', 'nextOn', 'lastOn', 'recurringOn'];
const MINOR = /Minor$/;

/** Amounts leave the server as exact text with their currency, and days without a time. */
export function present(value: any): any {
  if (Array.isArray(value)) return value.map(present);
  if (value instanceof Date || value === null || typeof value !== 'object') return value;
  const { organizationId: _, importKey: __, ...rest } = value;
  return Object.fromEntries(Object.entries(rest).map(([key, item]) => {
    if (MINOR.test(key)) return [key.replace(MINOR, ''), item === null ? null : fromMinor(item as bigint, value.currency)];
    return [key, DAYS.includes(key) && item instanceof Date ? item.toISOString().slice(0, 10) : present(item)];
  }));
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
    if (!values[field]) continue;
    let linked = await table(work, model).findFirst({ where: { organizationId, id: values[field] } });
    // Someone may still have a screen open from before two records were merged.
    while (linked?.mergedIntoId) linked = await table(work, model).findFirst({ where: { organizationId, id: linked.mergedIntoId } });
    values[field] = linked?.id ?? refuse('INVALID_FIELD', field, 'This record does not exist.');
  }
  for (const field of ['ownerId', 'assigneeId']) {
    if (values[field] && values[field] !== before?.[field] && !await t.member.findFirst({ where: { organizationId, userId: values[field] } })) refuse('INVALID_FIELD', field, 'This person is not a member.');
  }
  if (kind.model === 'note' || kind.model === 'task') {
    const count = Object.keys(subjects).filter((field) => (field in values ? values[field] : before?.[field])).length;
    if (count > 1 || (kind.model === 'note' && !count)) refuse('INVALID_FIELD', 'companyId', 'Choose one company, contact, deal or supplier.');
  }
  if (kind.model === 'supplier' && ('checkedOn' in values || 'checkNote' in values)) {
    const [on, how] = ['checkedOn', 'checkNote'].map((field) => (field in values ? values[field] : before?.[field]) ?? null);
    if (+(on ?? 0) !== +(before?.checkedOn ?? 0) || how !== (before?.checkNote ?? null)) need(work, 'purchasing.manage', 'Your role cannot note that a supplier was checked.');
    if (Boolean(on) !== Boolean(how)) refuse('MISSING_FIELD', on ? 'checkNote' : 'checkedOn', 'Say when the supplier was checked, and how.');
    if (on && +on > Date.now() + 86_400_000) refuse('INVALID_FIELD', 'checkedOn', 'This day has not come yet.');
  }
  if (kind.model === 'campaign') {
    const [start, end] = ['startsOn', 'endsOn'].map((field) => (field in values ? values[field] : before?.[field]));
    if (start && end && end < start) refuse('INVALID_FIELD', 'endsOn', 'A campaign cannot end before it starts.');
    if ('budget' in values || 'currency' in values) {
      need(work, 'content.manage', 'Your role cannot decide about budgets.');
      const { budget, currency: unit, ...rest } = values;
      if (Boolean(budget) !== Boolean(unit)) refuse('MISSING_FIELD', budget ? 'currency' : 'budget', 'Send the budget and its currency together.');
      values = { ...rest, currency: unit ?? null, budgetMinor: budget ? toMinor(budget, unit) || refuse('INVALID_FIELD', 'budget', 'Send an amount above zero, with no more decimals than the currency has.') : null };
    }
  }
  if (kind.model === 'post') {
    if (values.images?.length && await t.file.count({ where: { organizationId, id: { in: values.images }, type: { not: 'application/pdf' } } }) !== values.images.length) refuse('INVALID_FIELD', 'images', 'One of these images does not exist.');
    if ('text' in values) values.text = values.text?.replaceAll('\r\n', '\n') ?? '';
    if (!('plannedOn' in values ? values.plannedOn : before?.plannedOn)) {
      if (values.plannedTime) refuse('MISSING_FIELD', 'plannedOn', 'A time needs a day.');
      values.plannedTime = null;
    }
  }
  if (kind.model === 'expense' && values.purchaseId && !await t.purchase.findFirst({ where: { organizationId, id: values.purchaseId, number: { not: null } } })) refuse('INVALID_FIELD', 'purchaseId', 'This was not ordered yet.');
  if (kind.model === 'expense' && ('amount' in values || 'currency' in values || 'tax' in values)) {
    // These belong together, so a change sends all of them.
    const { amount: given, currency: unit, tax, ...rest } = values;
    if (!given || !unit) refuse('MISSING_FIELD', given ? 'currency' : 'amount', 'Send the amount, its currency and the tax in it together.');
    const amountMinor = toMinor(given, unit) || refuse('INVALID_FIELD', 'amount', 'Send an amount above zero, with no more decimals than the currency has.');
    const taxMinor = tax ? toMinor(tax, unit) ?? refuse('INVALID_FIELD', 'tax', 'This currency has fewer decimals.') : null;
    if (taxMinor !== null && taxMinor >= amountMinor) refuse('INVALID_FIELD', 'tax', 'The tax is part of the amount, so it must be smaller.');
    values = { ...rest, amountMinor, taxMinor, currency: unit };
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

/** Someone who may already be saved: the same email or phone number, or for a company or supplier the same name. */
async function twin({ t, organizationId }: Work, model: string, values: Row): Promise<Row | undefined> {
  const digits = values.phone?.replace(/\D/g, '') ?? null;
  const [found] = await t.$queryRaw<Row[]>`
    SELECT "id", "name" FROM ${Prisma.raw(`"${model}"`)}
    WHERE "organizationId" = ${organizationId} AND "archivedAt" IS NULL
      AND ("email" = ${values.email ?? null} OR regexp_replace("phone", '[^0-9]', '', 'g') = ${digits}
        OR (${model !== 'contact'} AND lower("name") = lower(${values.name})))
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
        if (kind.ability) need(work, kind.ability);
        const words = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
        const page = Math.min(Math.max(Number.parseInt(String(query.page ?? 1), 10) || 1, 1), 10_000);
        const where: Row = { organizationId: work.organizationId, archivedAt: query.archived === '1' ? { not: null } : null };
        // PostgreSQL cannot store this character, so nothing can match it.
        if (words) where.OR = kind.search(words.replaceAll('\0', '').replace(/[\\%_]/g, '\\$&'));
        if (kind.model === 'task') {
          where.doneAt = query.done === '1' ? { not: null } : null;
          if (query.mine === '1') where.assigneeId = work.userId;
        }
        if (kind.model === 'post') {
          if (isId(query.campaignId)) where.campaignId = query.campaignId;
          if (typeof query.status === 'string') where.status = query.status.slice(0, 20).replaceAll('\0', '');
          if (query.undated === '1') where.plannedOn = null;
        }
        const records = table(work, kind.model);
        const items = await records.findMany({ where, include: kind.include, orderBy: kind.order, skip: (page - 1) * PAGE, take: PAGE });
        return { items: present(items), total: await records.count({ where }), page, pageSize: PAGE };
      });
    }

    @Get(':id')
    one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') recordId: string) {
      return this.workspace.run(session, business, async (work) => {
        if (kind.ability) need(work, kind.ability);
        // Prisma refuses an empty list of related records.
        const found = await find(work, kind, recordId, kind.include || kind.related ? { ...kind.include, ...kind.related } : undefined);
        if (kind.model !== 'post') return present(found);
        const files = found.images.length ? await work.t.file.findMany({ where: { organizationId: work.organizationId, id: { in: found.images } }, omit: { data: true } }) : [];
        return present({ ...found, files: found.images.map((image: string) => files.find((file) => file.id === image)) });
      });
    }

    @Post()
    create(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
      return this.workspace.run(session, business, async (work) => {
        need(work, kind.ability ?? 'records.write');
        const { allowDuplicate, ...fields } = asObject(body);
        const values = await prepare(work, kind, readFor(kind, kind.model === 'deal' ? { stage: 'discovery', ...fields } : fields, true));
        if (allowDuplicate !== true && ['company', 'contact', 'supplier'].includes(kind.model)) {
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
        need(work, kind.ability ?? 'records.write');
        const { updatedAt, archived, done, ...fields } = asObject(body);
        const before = await find(work, kind, recordId);
        const seen = new Date(typeof updatedAt === 'string' ? updatedAt : NaN);
        if (Number.isNaN(+seen)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
        const data = await prepare(work, kind, readFor(kind, fields, false), before);
        if (typeof archived === 'boolean') {
          if (!kind.ability && before.createdById !== work.userId) need(work, kind.manage ?? 'records.manage', 'Your role lets you archive or restore only what you added.');
          data.archivedAt = archived ? before.archivedAt ?? new Date() : null;
          // A restored record stands on its own again. What was moved stays where it is.
          if (!archived && before.mergedIntoId) data.mergedIntoId = null;
        } else if (before.archivedAt) throw new ConflictException({ code: 'ARCHIVED', message: 'Restore this record first.' });
        if (before.status === 'posted' && ['channel', 'format', 'text', 'callToAction', 'hashtags', 'images'].some((field) => field in data && String(data[field] ?? '') !== String(before[field] ?? ''))) throw new ConflictException({ code: 'POSTED', message: 'This was posted, so its text and images stay.' });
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

  /** All current records of one kind as a CSV file. */
  @Get('export/:file')
  @Header('content-type', 'text/csv; charset=utf-8')
  export(@Session() session: CurrentSession, @Param('business') business: string, @Param('file') file: string) {
    return this.workspace.run(session, business, async (work) => {
      const columns = { 'companies.csv': ['name', 'website', 'email', 'phone', 'city', 'countryCode', 'createdAt'], 'contacts.csv': ['name', 'jobTitle', 'email', 'phone', 'source', 'company', 'createdAt'], 'deals.csv': ['name', 'stage', 'amount', 'currency', 'expectedClose', 'closedAt', 'lostReason', 'source', 'company', 'contact', 'createdAt', 'campaign'], 'expenses.csv': ['spentOn', 'name', 'category', 'paidTo', 'amount', 'tax', 'currency', 'reference', 'createdAt', 'campaign'], 'suppliers.csv': ['name', 'category', 'offers', 'contactName', 'website', 'email', 'phone', 'city', 'countryCode', 'paymentTerms', 'checkedOn', 'checkNote', 'createdAt'] }[file];
      if (!columns) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This file does not exist.' });
      const kind = KINDS[file.slice(0, -4)];
      need(work, kind.ability ?? kind.manage ?? 'records.manage');
      const rows: Row[] = present(await table(work, kind.model).findMany({ where: { organizationId: work.organizationId, archivedAt: null }, include: kind.include, orderBy: { id: 'asc' } }));
      return csv(columns, rows);
    });
  }
}

/** The first character tells Excel that the file is UTF-8. */
export const csv = (columns: string[], rows: Row[]) =>
  `\uFEFF${[columns, ...rows.map((row) => columns.map((column) => row[column]))].map(csvLine).join('')}`;
export const csvLine = (cells: unknown[]) => `${cells.map(cell).join(',')}\r\n`;

function cell(value: any): string {
  let content = value instanceof Date ? value.toISOString() : String(value?.name ?? value ?? '');
  // A spreadsheet must not run what someone typed. A phone number such as +49 30 is harmless.
  if (/^[=+\-@\t\r]/.test(content) && !/^\+[\d\s()./-]+$/.test(content)) content = `'${content}`;
  return /[",\r\n]/.test(content) ? `"${content.replaceAll('"', '""')}"` : content;
}

export const crmControllers = [SalesController, ...Object.keys(KINDS).map(controllerFor)];
