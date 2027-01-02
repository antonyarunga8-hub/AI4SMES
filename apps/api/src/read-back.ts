import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { ConflictException, Controller, ForbiddenException, Get, Inject, Param, Post, Req } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { CHANNELS, FORMATS } from './crm.js';
import { TABLES } from './everything.js';
import { LARGEST_FILE, STORAGE, check } from './files.js';
import { country, currency, day, id, oneOf, refuse, website } from './input.js';
import { fromMinor } from './money.js';
import { address, language } from './site.js';
import { Workspace, type CurrentSession, type Work } from './workspace.js';
import { unzip, type Entry } from './zip.js';

/** All the files a business may have, and the records beside them. */
export const LARGEST_DOWNLOAD = 150_000_000;
/** Unpacked, the records of a business. They go through the memory. */
const MOST_RECORDS = 60_000_000;
export const LONGEST_WAIT = 30 * 60_000;
const AT_ONCE = 500;

type Row = Record<string, any>;
/** Returns what is saved, or undefined if the value cannot be right. */
type Field = (value: unknown, row: Row) => unknown;

const bad = (kind: string, message = 'A part of this download is damaged or was changed.') => refuse('DOWNLOAD_DAMAGED', kind, message);

// The file may have been changed by anyone, so nothing in it is believed. But it must not be stricter than what
// the app itself can save, or an honest download could not be read. The database checks lengths, states and links.
const maybe = (field: Field): Field => (value, row) => (value === null || value === undefined ? null : field(value, row));
const words: Field = (value) => (typeof value === 'string' && value.length <= 100_000 && !value.includes('\0') ? value : undefined);
const as = (right: (value: string) => unknown): Field => (value) => (typeof value === 'string' ? right(value) : undefined);
const whole: Field = (value) => (Number.isInteger(value) && Math.abs(value as number) < 2 ** 31 ? value : undefined);
const flag: Field = (value) => (typeof value === 'boolean' ? value : undefined);
const time = as((value) => (/^(19|20)\d\d-\d\d-\d\dT[\d:.]{8,12}Z$/.test(value) && !Number.isNaN(Date.parse(value)) ? new Date(value) : undefined));
const date = as(day);
const unit = as(currency);
const link = as(id);
const list = (field: Field): Field => (value, row) => {
  const items = Array.isArray(value) && value.length <= 1000 ? value.map((item) => field(item, row)) : undefined;
  return items?.includes(undefined) ? undefined : items;
};
/** "12.50" EUR becomes 1250n, if the app would write the amount exactly like this. */
function minor(value: unknown, of: unknown): bigint | undefined {
  if (typeof value !== 'string' || !/^-?\d{1,16}(\.\d{1,4})?$/.test(value) || unit(of, {}) === undefined) return undefined;
  const found = BigInt(value.replace('.', ''));
  return fromMinor(found, of as string) === value ? found : undefined;
}
const money: Field = (value, row) => minor(value, row.currency);
/** A part of an invoice: an object with exactly these texts. */
const texts = (...names: string[]): Field => (value) => {
  if (typeof value !== 'object' || value === null || Object.keys(value).some((name) => !names.includes(name))) return undefined;
  const found = Object.fromEntries(names.filter((name) => name in value).map((name) => [name, maybe(words)((value as Row)[name], {})]));
  return Object.values(found).includes(undefined) ? undefined : found;
};
/** What someone did. The ids of people are replaced below. */
const person = as((value) => (/^[\w-]{1,100}$/.test(value) ? value : undefined));
/** Switched off or cleared, because nothing should happen by itself in the new business. */
const off: Field = () => false;
const empty: Field = () => null;

const made = { id: link, createdById: person, createdAt: time };
const changed = { ...made, updatedAt: time };
const kept = { ...changed, archivedAt: maybe(time) };
const sums = { currency: unit, lines: list(texts('description', 'quantity', 'unitPrice', 'taxRate', 'net')), taxes: list(texts('rate', 'net', 'tax')), netMinor: money, taxMinor: money, totalMinor: money };
const customer = { companyId: maybe(link), contactId: maybe(link), customerName: words, customerAddress: maybe(words), customerTaxNumber: maybe(words), message: maybe(words) };
const seller = { sellerName: maybe(words), sellerAddress: maybe(words), sellerTaxNumber: maybe(words), taxName: maybe(words) };
const subjects = { companyId: maybe(link), contactId: maybe(link), dealId: maybe(link), supplierId: maybe(link) };
const reached = { website: maybe(as(website)), email: maybe(words), phone: maybe(words), city: maybe(words), countryCode: maybe(as(country)) };
const written = { title: words, slug: maybe(as((value) => (/^[^\s/?#%&<>"'\\]{1,200}$/.test(value) ? value : undefined))), summary: maybe(words), body: words, category: maybe(words), tags: list(words), searchTitle: maybe(words), searchDescription: maybe(words) };
const stored = { name: words, type: words, size: whole };

/**
 * Every column of every kind of record, in an order in which each link finds its target. A test compares this
 * with the database. An amount stands in the file without "Minor" in its name.
 */
export const COLUMNS: Record<string, Record<string, Field>> = {
  campaigns: { ...kept, name: words, objective: maybe(words), audience: maybe(words), startsOn: maybe(date), endsOn: maybe(date), ownerId: maybe(person), budgetMinor: maybe(money), currency: maybe(unit) },
  suppliers: { ...kept, ...reached, name: words, category: maybe(words), offers: maybe(words), contactName: maybe(words), paymentTerms: maybe(words), checkedOn: maybe(date), checkNote: maybe(words) },
  companies: { ...kept, ...reached, name: words, mergedIntoId: maybe(link) },
  contacts: { ...kept, name: words, jobTitle: maybe(words), email: maybe(words), phone: maybe(words), source: maybe(words), companyId: maybe(link), mergedIntoId: maybe(link) },
  deals: {
    ...kept, name: words, stage: words, amountMinor: maybe(money), currency: maybe(unit), expectedClose: maybe(date), closedAt: maybe(time), lostReason: maybe(words), source: maybe(words), ownerId: maybe(person),
    importKey: maybe(words), companyId: maybe(link), contactId: maybe(link), campaignId: maybe(link)
  },
  files: { ...made, ...stored, description: maybe(words), width: maybe(whole), height: maybe(whole) },
  plans: { ...kept, startsOn: date, themes: list(words), objectives: list(words) },
  posts: {
    ...kept, name: words, channel: as(oneOf(...CHANNELS)), format: as(oneOf(...FORMATS)), text: words, callToAction: maybe(words), hashtags: maybe(words), images: list(link), audience: maybe(words), direction: maybe(words),
    plannedOn: maybe(date), plannedTime: maybe(words), dueOn: maybe(date), assigneeId: maybe(person), campaignId: maybe(link), planId: maybe(link), status: words, statusNote: maybe(words), decidedById: maybe(person),
    postedOn: maybe(date), postedLink: maybe(as(website)), postedById: maybe(person), reach: maybe(whole), reactions: maybe(whole), clicks: maybe(whole), enquiries: maybe(whole), measuredOn: maybe(date), measuredById: maybe(person), importKey: maybe(words)
  },
  tasks: { ...kept, ...subjects, name: words, dueOn: maybe(date), doneAt: maybe(time), assigneeId: maybe(person) },
  history: { ...kept, ...subjects, kind: words, text: words },
  'recurring-invoices': { ...kept, ...sums, ...customer, every: whole, unit: words, startsOn: date, endsOn: maybe(date), dueInDays: whole, lastOn: maybe(date), nextOn: empty, enabled: off, enabledAt: empty, enabledById: empty },
  invoices: {
    ...changed, ...sums, ...customer, ...seller, number: maybe(words), issuedOn: date, dueOn: maybe(date), paidMinor: money, creditedMinor: money, balanceMinor: money, paymentDetails: maybe(words),
    issuedAt: maybe(time), voidedAt: maybe(time), voidReason: maybe(words), importKey: maybe(words), recurringId: maybe(link), recurringOn: maybe(date)
  },
  payments: { ...changed, invoiceId: link, refund: flag, amountMinor: money, paidOn: date, method: words, reference: maybe(words), cancelledAt: maybe(time) },
  'credit-notes': { ...made, ...sums, invoiceId: link, number: whole, issuedOn: date, reason: words },
  'purchase-budgets': { ...kept, name: words, startsOn: date, endsOn: date, amountMinor: money, currency: unit },
  purchases: {
    ...changed, name: words, reason: maybe(words), neededOn: maybe(date), deliverTo: maybe(words), items: list(texts('description', 'quantity', 'unit')), status: words, quoteId: maybe(link), budgetId: maybe(link), choiceReason: maybe(words),
    statusNote: maybe(words), decidedById: maybe(person), number: maybe(whole), orderedAt: maybe(time), buyerName: maybe(words), supplierName: maybe(words)
  },
  'supplier-quotes': { ...kept, purchaseId: link, supplierId: link, askedOn: date, answeredOn: maybe(date), amountMinor: maybe(money), currency: maybe(unit), deliverOn: maybe(date), validUntil: maybe(date), terms: maybe(words) },
  deliveries: { ...made, purchaseId: link, arrivedOn: date, note: maybe(words), complete: flag },
  expenses: { ...kept, name: words, amountMinor: money, taxMinor: maybe(money), currency: unit, spentOn: date, category: words, paidTo: maybe(words), reference: maybe(words), campaignId: maybe(link), purchaseId: maybe(link) },
  quotes: {
    ...changed, ...sums, ...customer, ...seller, number: maybe(whole), status: words, issuedOn: date, validUntil: date, dealId: maybe(link), issuedAt: maybe(time), decidedOn: maybe(date), decisionNote: maybe(words), invoiceId: maybe(link)
  },
  texts: { ...kept, ...written, kind: words, status: words, statusNote: maybe(words), decidedById: maybe(person), publishAt: empty, publishById: empty, version: whole, importKey: maybe(words) },
  'text-versions': { ...written, id: link, contentId: link, number: whole, savedById: maybe(person), createdAt: time },
  'published-texts': { ...written, contentId: link, number: whole, kind: words, publishedById: maybe(person), firstPublishedAt: time, publishedAt: time },
  website: { address: as(address), name: words, description: maybe(words), language: as(language), online: off, homeId: maybe(link), updatedAt: time },
  automations: { ...kept, trigger: words, days: whole, older: flag, taskName: words, dueInDays: maybe(whole), assigneeId: maybe(person), enabled: off, enabledAt: empty, enabledById: empty },
  'automatic-tasks': { id: link, automationId: link, key: words, taskId: link, createdAt: time },
  documents: { ...made, ...stored, supplierId: maybe(link), purchaseId: maybe(link), companyId: maybe(link), contactId: maybe(link), kind: words, note: maybe(words), validUntil: maybe(date) },
  'invoice-settings': { sellerName: maybe(words), sellerAddress: maybe(words), taxNumber: maybe(words), taxName: words, paymentDetails: maybe(words), numberPrefix: words, nextNumber: whole, nextCredit: whole, updatedAt: time },
  letterhead: { sellerName: maybe(words), sellerAddress: maybe(words), taxNumber: maybe(words), taxName: words, nextOffer: whole }
};
/** What the download says besides the columns. */
const BESIDE: Record<string, string[]> = { files: ['savedAs'], documents: ['savedAs'], payments: ['currency'] };
/** Saved once every record of this kind and the next is there, because these records name each other. */
const LATER: Record<string, { after: string; before: Row; only: (row: Row) => boolean }> = {
  companies: { after: 'companies', before: { mergedIntoId: null }, only: (row) => row.mergedIntoId },
  contacts: { after: 'contacts', before: { mergedIntoId: null }, only: (row) => row.mergedIntoId },
  purchases: { after: 'supplier-quotes', before: { status: 'draft', quoteId: null, number: null, orderedAt: null, buyerName: null, supplierName: null }, only: (row) => row.status !== 'draft' || row.quoteId }
};
/** The log of the new business says what happened in it. The old one stays in the download, because nobody can vouch for it here. */
export const NOT_READ = ['business', 'members', 'activity-log'];
/** The first of these fixes the currency of a business. */
const WITH_MONEY = ['deals', 'expenses', 'invoices', 'quotes', 'purchase-budgets', 'supplier-quotes', 'recurring-invoices'];

/** The lines of an invoice and its totals say the same. */
function addsUp({ lines, taxes, currency: of, netMinor, taxMinor }: Row) {
  const sum = (items: Row[], name: string) => items.reduce<bigint | undefined>((total, item) => { const part = minor(item[name], of); return total === undefined || part === undefined ? undefined : total + part; }, 0n);
  return sum(lines, 'net') === netMinor && sum(taxes, 'tax') === taxMinor;
}

/** Whether the database refused the values themselves, and not, for example, lost its connection. */
function wasRefused(error: any) {
  const state = error?.meta?.driverAdapterError?.cause?.originalCode ?? error?.cause?.originalCode;
  return /^2[23]/.test(state ?? '') || ['P2000', 'P2002', 'P2003', 'P2004', 'P2011', 'P2020'].includes(error?.code);
}

type Contents = { entries: Map<string, Entry>; rows: (kind: string, change?: (text: string) => string) => Promise<Row[]>; ids: Map<string, string>; savedAs: Map<string, string>; gone: string };

/** Opens the file and gives every record an id of its own, so that the same download fits beside the business it came from. */
async function open(file: Buffer): Promise<Contents> {
  const entries = unzip(file);
  const parts = entries && [...entries.values()].filter(({ name }) => /^data\/[^/]+$/.test(name));
  if (!entries?.has('data/business.json') || !entries.has('data/members.json') || !parts) return refuse('NOT_A_DOWNLOAD', 'file', 'This is not a complete download of a business.');
  const unknown = parts.find(({ name }) => !Object.hasOwn(TABLES, name.slice(5).replace(/\.json$/, '')));
  if (unknown) refuse('DOWNLOAD_TOO_NEW', 'file', 'This download has records that this version does not know.');
  if (parts.reduce((sum, { size }) => sum + size, 0) > MOST_RECORDS) refuse('DOWNLOAD_TOO_LARGE', 'file', 'These are too many records to read at once.');

  const rows: Contents['rows'] = async (kind, change = (text) => text) => {
    const entry = entries.get(`data/${kind}.json`);
    if (!entry) return [];
    let found: unknown;
    try { found = JSON.parse(change((await entry.read()).toString())); } catch { bad(kind); }
    if (!Array.isArray(found) || found.some((row) => typeof row !== 'object' || row === null || Array.isArray(row))) bad(kind);
    return found as Row[];
  };
  const [ids, savedAs] = [new Map<string, string>(), new Map<string, string>()];
  for (const kind of Object.keys(COLUMNS)) {
    if (!('id' in COLUMNS[kind])) continue;
    for (const row of await rows(kind)) {
      if (link(row.id, row) === undefined || ids.has(row.id)) bad(kind);
      // The first part is the time. It keeps the records in their order.
      const fresh = row.id.slice(0, 18) + randomUUID().slice(18);
      ids.set(row.id, fresh);
      if (BESIDE[kind]?.includes('savedAs')) savedAs.set(fresh, String(row.savedAs));
    }
  }
  const note = entries.get('not-included.txt');
  return { entries, rows, ids, savedAs, gone: note && note.size < 10_000_000 ? (await note.read().catch(() => bad('files')) as Buffer).toString() : '' };
}

/** Reads one record. An unknown column means that a newer version wrote it. */
function convert(kind: string, row: Row, people: Map<string, string>, organizationId: string): Row {
  const columns = COLUMNS[kind];
  const values: Row = { organizationId };
  const seen = new Set(BESIDE[kind]);
  for (const [column, field] of Object.entries(columns)) {
    const name = column.replace(/Minor$/, '');
    seen.add(name);
    const value = field(row[name], row);
    if (value === undefined) bad(kind, `A record has no usable "${name}".`);
    values[column] = /(ById|ownerId|assigneeId)$/.test(column) ? people.get(value as string) ?? value : value;
  }
  if (Object.keys(row).some((name) => !seen.has(name))) refuse('DOWNLOAD_TOO_NEW', kind, 'This download has details that this version does not know.');
  if (values.lines && !addsUp(values)) bad(kind, 'The lines and the total of a record do not fit together.');
  return values;
}

/** Fills the empty business in `work`. All of it is saved, or nothing. */
async function fill(work: Work, { entries, rows, ids, savedAs, gone }: Contents) {
  const { t, organizationId, userId } = work;
  await t.$executeRaw`INSERT INTO "read_back" ("organizationId") VALUES (${organizationId})`;

  const [business] = await rows('business');
  const [countryCode, of] = [as(country)(business?.countryCode, {}), unit(business?.currency, {})];
  if (typeof business?.name !== 'string' || !countryCode || !of) return bad('business');
  const before = await t.organization.findFirstOrThrow({ where: { id: organizationId }, select: { countryCode: true, currency: true } });
  if (before.countryCode !== countryCode || before.currency !== of) await t.organization.updateMany({ where: { id: organizationId }, data: { countryCode: countryCode as string, currency: of as string } });

  // The same person has the same email address, here and there.
  const here = new Map((await t.member.findMany({ where: { organizationId }, select: { userId: true, user: { select: { email: true } } } })).map((member) => [member.user.email.toLowerCase(), member.userId]));
  const people = new Map<string, string>();
  const others: string[] = [];
  for (const member of await rows('members')) {
    const now = typeof member.email === 'string' ? here.get(member.email.toLowerCase()) : undefined;
    if (now && typeof member.userId === 'string') people.set(member.userId, now);
    else others.push(String(member.name ?? member.email).slice(0, 200));
  }

  const fresh = (text: string) => text.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (found) => ids.get(found) ?? found);
  const counts: Record<string, number> = {};
  const switchedOff = { automations: 0, recurring: 0, planned: 0, website: false };
  const site: { was: string | null; is: string | null } = { was: null, is: null };
  const [lost, images] = [new Set<string>(), new Set<string>()];
  let [size, missing, moneyFound] = [0, 0, false];
  const waiting: { kind: string; after: string; values: Row[]; before: Row }[] = [];

  for (const kind of Object.keys(COLUMNS)) {
    const model = (t as any)[TABLES[kind].model];
    const given = await rows(kind, fresh);
    const values = given.map((row) => convert(kind, row, people, organizationId));
    if (WITH_MONEY.includes(kind) && values.some((row) => row.currency)) moneyFound = true;
    if (kind === 'automations') switchedOff.automations = given.filter((row) => row.enabled === true).length;
    if (kind === 'recurring-invoices') switchedOff.recurring = given.filter((row) => row.enabled === true).length;
    if (kind === 'texts') switchedOff.planned = given.filter((row) => row.publishAt).length;
    if (kind === 'posts') for (const post of values) {
      // An image that was deleted during the download is not there.
      post.images = post.images.filter((image: string) => !lost.has(image));
      if (!post.images.every((image: string) => images.has(image))) bad(kind, 'A post shows an image that is not there.');
    }
    try {
      if (kind === 'files' || kind === 'documents') {
        for (const row of values) {
          const path = savedAs.get(row.id)!;
          const entry = entries.get(path);
          if (!entry && gone.split(/\r?\n/).includes(path)) { lost.add(row.id); missing += 1; continue; }
          if (!entry || !path.startsWith(`${kind}/`) || entry.size > LARGEST_FILE) { bad(kind, 'A file is missing or too large.'); continue; }
          size += entry.size;
          if (size > STORAGE) refuse('STORAGE_FULL', kind, 'These files are larger than the storage of a business.');
          // Checked like a new file: its bytes say what it is, and hidden details of a photo are left out.
          const found = check(await entry.read().catch(() => bad(kind)) as Buffer) ?? bad(kind, 'This is not a JPEG, PNG or PDF file.') as never;
          if (found.type !== 'application/pdf') images.add(row.id);
          const { type, data, width, height } = found;
          await model.create({ data: { ...row, type, data: new Uint8Array(data), size: data.length, ...(kind === 'files' && { width, height }) }, select: { id: true } });
          counts[kind] = (counts[kind] ?? 0) + 1;
        }
        continue;
      }
      if (kind === 'invoice-settings' || kind === 'letterhead') {
        // Someone may have looked at the invoices already. That creates these settings.
        for (const row of values) await model.upsert({ where: { organizationId }, create: row, update: row });
        continue;
      }
      if (kind === 'website') {
        for (const row of values) {
          switchedOff.website = given[0].online === true;
          // The business it came from may still have its address.
          site.was = row.address;
          for (let n = 1; !site.is; n += 1) {
            const next = n === 1 ? row.address : `${row.address.slice(0, 45)}-${n < 20 ? n : randomUUID().slice(0, 4)}`.replace('--', '-');
            if ((await model.createMany({ data: [{ ...row, address: next }], skipDuplicates: true })).count) site.is = next;
            else if (n > 30) bad(kind);
          }
        }
        continue;
      }
      const later = LATER[kind];
      for (let n = 0; n < values.length; n += AT_ONCE) await model.createMany({ data: values.slice(n, n + AT_ONCE).map((row) => ({ ...row, ...later?.before })) });
      if (values.length) counts[kind] = values.length;
      if (later) waiting.push({ kind, after: later.after, before: later.before, values: values.filter(later.only) });
      for (const { kind: of, before: fields, values: rest } of waiting.filter(({ after }) => after === kind)) {
        for (const row of rest) await (t as any)[TABLES[of].model].updateMany({ where: { organizationId, id: row.id }, data: { ...Object.fromEntries(Object.keys(fields).map((field) => [field, row[field]])), updatedAt: row.updatedAt } });
      }
    } catch (error) {
      if (wasRefused(error)) bad(kind);
      throw error;
    }
  }

  // The database adds these up itself in daily work. Here they arrive, so they are compared.
  const [{ wrong }] = await t.$queryRaw<{ wrong: number }[]>`
    SELECT count(*)::int AS "wrong" FROM "invoice" i WHERE i."organizationId" = ${organizationId} AND (
      i."paidMinor" <> (SELECT coalesce(sum(CASE WHEN p."refund" THEN -p."amountMinor" ELSE p."amountMinor" END), 0) FROM "payment" p WHERE p."organizationId" = i."organizationId" AND p."invoiceId" = i."id" AND p."cancelledAt" IS NULL)
      OR i."creditedMinor" <> (SELECT coalesce(sum(c."totalMinor"), 0) FROM "credit_note" c WHERE c."organizationId" = i."organizationId" AND c."invoiceId" = i."id" AND c."currency" = i."currency")
      OR i."balanceMinor" <> i."totalMinor" - i."paidMinor" - i."creditedMinor")`;
  if (wrong) bad('payments', 'The payments and credit notes do not fit the invoices.');
  if (moneyFound) await t.moneyLock.createMany({ data: [{ organizationId }], skipDuplicates: true });
  await t.auditEvent.create({ data: { organizationId, actorType: 'user', actorId: userId, action: 'organization.restored', entityType: 'organization', entityId: organizationId, changedFields: [] }, select: { id: true } });
  return { name: business.name.slice(0, 200), countryCode, currency: of, counts, size, missing, people: people.size, others: others.slice(0, 50), switchedOff, address: site };
}

/** Takes back what was only tried. */
class Undo<T> extends Error { constructor(readonly result: T) { super(); } }

/** Reads a whole file into memory. One that stops arriving does not keep the next one waiting. */
async function receive(request: IncomingMessage): Promise<Buffer> {
  // The size was checked before this, and the server accepts no more than it says.
  const file = Buffer.allocUnsafe(Number(request.headers['content-length']));
  request.setTimeout(60_000, () => request.destroy());
  const latest = setTimeout(() => request.destroy(), LONGEST_WAIT);
  let at = 0;
  try {
    for await (const part of request) at += (part as Buffer).copy(file, at);
  } catch {
    refuse('NOT_A_DOWNLOAD', 'file', 'The file did not arrive.');
  } finally {
    clearTimeout(latest);
    request.setTimeout(0);
  }
  return file.subarray(0, at);
}

/** Reads a download of a business back into a new one that has no records yet. */
@Controller('api/v1/businesses/:business/everything/read')
export class ReadBackController {
  /** One at a time, because a whole download is in memory meanwhile. */
  private busy = false;

  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  private async needEmpty({ t, role }: Work) {
    if (role !== 'owner') throw new ForbiddenException({ code: 'NOT_ALLOWED', message: 'Only an owner can read a download back in.' });
    const [{ empty: isEmpty }] = await t.$queryRaw<{ empty: boolean }[]>`SELECT business_is_empty() AS "empty"`;
    if (!isEmpty) throw new ConflictException({ code: 'BUSINESS_NOT_EMPTY', message: 'This business already has records.' });
  }
  private needRoom() {
    if (this.busy) throw new ConflictException({ code: 'READING_RUNNING', message: 'The server is reading another download.' });
  }

  /** Whether a file can be sent now. Asked first, because a large file should not travel in vain. */
  @Get()
  async look(@Session() session: CurrentSession, @Param('business') business: string) {
    await this.workspace.run(session, business, (work) => this.needEmpty(work));
    this.needRoom();
    return { largest: LARGEST_DOWNLOAD };
  }

  /** Tries everything, says what it found, and takes it all back. */
  @Post('check')
  check(@Session() session: CurrentSession, @Param('business') business: string, @Req() request: IncomingMessage) {
    return this.read(session, business, request, true);
  }

  @Post()
  save(@Session() session: CurrentSession, @Param('business') business: string, @Req() request: IncomingMessage) {
    return this.read(session, business, request, false);
  }

  private async read(session: CurrentSession, business: string, request: IncomingMessage, onlyTry: boolean) {
    await this.workspace.run(session, business, (work) => this.needEmpty(work));
    this.needRoom();
    this.busy = true;
    try {
      const contents = await open(await receive(request));
      return await this.workspace.run(session, business, async (work) => {
        await this.needEmpty(work);
        const result = await fill(work, contents);
        if (onlyTry) throw new Undo(result);
        return result;
      }, { timeout: 10 * 60_000 });
    } catch (error) {
      if (error instanceof Undo) return error.result;
      throw error;
    } finally {
      this.busy = false;
    }
  }
}
