import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { present } from './crm.js';
import { NotAMember, asMember, type Database } from './database.js';
import { filesIn } from './files.js';
import type { content, Prisma } from './generated/client.js';
import { asObject, isId, line, oneOf, read, refuse, text, type Rules } from './input.js';
import { Workspace, can, need, type CurrentSession, type Work } from './workspace.js';

const PAGE = 50;
/** The website uses these addresses itself. */
const RESERVED = ['articles', 'questions'];
const publication = { select: { number: true, slug: true, publishedAt: true, firstPublishedAt: true } };
/** About 5,000 words. */
export const LONGEST_TEXT = 30_000;
const MOST_TAGS = 20;
const LONGEST_SLUG = 100;
const LONGEST_PLAN = 2 * 365 * 24 * 60 * 60 * 1000;
const MOMENT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/;
const DUE_AT_ONCE = 100;

/** Letters and digits of any language, with single hyphens between them. */
const SLUG = /^[\p{L}\p{M}\p{N}]+(-[\p{L}\p{M}\p{N}]+)*$/u;
const slug = (value: string) => (value.length <= LONGEST_SLUG && value === value.toLowerCase().normalize() && SLUG.test(value) ? value : undefined);
const tags = (value: string) => {
  const found = [...new Set(value.split(',').map((tag) => tag.trim()).filter(Boolean))];
  return found.length <= MOST_TAGS && found.every((tag) => line(50)(tag)) ? found : undefined;
};
const rules: Rules = {
  title: { check: line(200), required: true },
  slug: { check: slug },
  summary: { check: text(500) },
  body: { check: text(LONGEST_TEXT) },
  category: { check: line(100) },
  tags: { check: tags },
  searchTitle: { check: line(200) },
  searchDescription: { check: line(500) }
};

/** A web address made from a title: "Über uns!" becomes "uber-uns". Other alphabets keep their letters. */
export const slugFrom = (title: string) =>
  title.normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize().toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^[-\p{M}]+/u, '').slice(0, LONGEST_SLUG - 10).replace(/[\uD800-\uDBFF]$/, '').replace(/-+$/, '') || 'page';

const stop = (code: string, message: string): never => { throw new ConflictException({ code, message }); };
type Found = Awaited<ReturnType<typeof find>>;

async function find({ t, organizationId }: Work, contentId: string) {
  const found = isId(contentId) && await t.content.findFirst({ where: { organizationId, id: contentId }, include: { publication } });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This record does not exist.' });
  return found;
}

/** Saves over exactly the version the person was looking at. */
async function change(work: Work, before: Found, seen: unknown, data: Prisma.contentUncheckedUpdateManyInput) {
  const { t, organizationId } = work;
  const updatedAt = new Date(typeof seen === 'string' ? seen : NaN);
  if (Number.isNaN(+updatedAt)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
  const { count } = await t.content.updateMany({ where: { organizationId, id: before.id, updatedAt }, data: { ...data, updatedAt: new Date(Math.max(Date.now(), +before.updatedAt + 1)) } });
  if (!count) stop('CHANGED_MEANWHILE', 'Someone else changed this.');
  return present(await find(work, before.id));
}

/** The text, if it can go online now. */
async function ready(work: Work, contentId: string) {
  const { t, organizationId } = work;
  const before = await find(work, contentId);
  if (before.archivedAt) stop('ARCHIVED', 'Restore this first.');
  if (before.status !== 'approved') stop('NOT_APPROVED', 'Only an approved text can be published.');
  // On a closed website nobody could read it, so it would not really be published.
  if (!(await t.site.findUnique({ where: { organizationId } }))?.online) stop('NO_WEBSITE', 'Open the website first.');
  if (before.publication?.number === before.version) stop('ALREADY_DONE', 'This is already online.');
  // An earlier version that was put back can show a file that was deleted since.
  const files = filesIn(before.body);
  if (files.length && await t.file.count({ where: { organizationId, id: { in: files } } }) < files.length) stop('FILE_MISSING', 'This text shows a file that does not exist.');
  return before;
}

/** Puts a text online. The database copies the text itself, and ends its plan. */
async function put(work: Work, before: Found, seen: unknown) {
  // Nobody can change the text between this and the copy.
  await change(work, before, seen, {});
  const empty = { number: 0, kind: '', title: '', body: '' };
  if (before.publication) await work.t.publication.update({ where: { contentId: before.id }, data: empty });
  else await work.t.publication.create({ data: { ...empty, organizationId: work.organizationId, contentId: before.id } });
  return present(await find(work, before.id));
}

/**
 * Publishes every text whose time has come, with the rights of the person who planned it.
 * What cannot go online yet stays planned, for example while that person has no right to publish.
 */
export async function publishDue(database: Database) {
  let last: string | undefined;
  for (;;) {
    const due = await database.content.findMany({
      where: { publishAt: { lte: new Date() }, publishById: { not: null }, ...(last && { id: { gt: last } }) },
      select: { id: true, organizationId: true, publishById: true }, orderBy: { id: 'asc' }, take: DUE_AT_ONCE
    });
    for (const { id, organizationId, publishById } of due) {
      const userId = publishById!;
      try {
        await asMember(database, { organizationId, userId }, async (t, role) => {
          const work = { t, role, organizationId, userId };
          if (!can(work, 'content.manage')) return;
          const before = await ready(work, id);
          // Someone may just have chosen another time.
          if (before.publishAt && +before.publishAt <= Date.now()) await put(work, before, before.updatedAt.toISOString());
        });
      } catch (error) {
        // Someone was faster, or the person has left. Neither is a fault.
        if (!(error instanceof NotAMember || error instanceof ConflictException)) console.error(`A planned text could not go online: ${(error as Error).message}`);
      }
    }
    if (due.length < DUE_AT_ONCE) return;
    last = due.at(-1)!.id;
  }
}

/** Does something now and then, never twice at once. The returned function stops that, after finishing what has begun. */
export function startClock(work: () => Promise<void>, every: number) {
  let running: Promise<void> | null = null;
  const look = () => {
    running ??= work()
      .catch((error: Error) => console.error(`Planned work could not be checked: ${error.message}`))
      .finally(() => { running = null; });
  };
  const timer = setInterval(look, every);
  look();
  return async () => { clearInterval(timer); await running; };
}

/** Turns the fields a person sent into what is saved. */
async function prepare({ t, organizationId }: Work, kind: string, fields: Record<string, unknown>, before?: content) {
  const values = read(fields, rules, !before);
  if ('body' in values) values.body = values.body?.replaceAll('\r\n', '\n') ?? '';
  if (values.summary) values.summary = values.summary.replaceAll('\r\n', '\n');
  if ('tags' in values) values.tags ??= [];
  if (kind === 'question') {
    if (values.slug) refuse('INVALID_FIELD', 'slug', 'A question has no address of its own.');
    delete values.slug;
    return values;
  }
  // The website may still use an address that its text no longer has.
  const taken = async (address: string) => RESERVED.includes(address)
    || await t.content.findFirst({ where: { organizationId, slug: address, ...(before && { id: { not: before.id } }) }, select: { id: true } })
    || await t.publication.findFirst({ where: { organizationId, slug: address, ...(before && { contentId: { not: before.id } }) }, select: { contentId: true } });
  if (values.slug) {
    if (await taken(values.slug)) refuse('SLUG_TAKEN', 'slug', 'Another page or article has this address.');
  } else if (!before) {
    const start = slugFrom(values.title);
    values.slug = start;
    for (let n = 2; await taken(values.slug); n += 1) values.slug = `${start}-${n}`;
  } else delete values.slug; // An address is never empty, so it stays.
  return values;
}

@Controller('api/v1/businesses/:business/content')
class ContentController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  @Get()
  list(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async ({ t, organizationId }) => {
      const page = Math.min(Math.max(Number.parseInt(String(query.page ?? 1), 10) || 1, 1), 10_000);
      const where: Prisma.contentWhereInput = { organizationId, archivedAt: query.archived === '1' ? { not: null } : null };
      if (typeof query.kind === 'string') where.kind = query.kind.slice(0, 20).replaceAll('\0', '');
      if (typeof query.status === 'string') where.status = query.status.slice(0, 20).replaceAll('\0', '');
      const words = typeof query.search === 'string' ? query.search.trim().slice(0, 100).replaceAll('\0', '') : '';
      if (words) {
        const has = { contains: words.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
        where.OR = [{ title: has }, { category: has }, { body: has }, { tags: { has: words } }];
      }
      const items = await t.content.findMany({ where, omit: { body: true }, include: { publication }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * PAGE, take: PAGE });
      return { items: present(items), total: await t.content.count({ where }), page, pageSize: PAGE };
    });
  }

  @Get(':id')
  one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') contentId: string) {
    return this.workspace.run(session, business, async (work) => present(await find(work, contentId)));
  }

  /** The newest 200 versions, without their text. */
  @Get(':id/versions')
  versions(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') contentId: string) {
    return this.workspace.run(session, business, async (work) => {
      const { id } = await find(work, contentId);
      return work.t.contentVersion.findMany({ where: { organizationId: work.organizationId, contentId: id }, select: { number: true, title: true, savedById: true, createdAt: true }, orderBy: { number: 'desc' }, take: 200 });
    });
  }

  @Get(':id/versions/:number')
  version(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') contentId: string, @Param('number') number: string) {
    return this.workspace.run(session, business, async (work) => present(await versionOf(work, await find(work, contentId), number)));
  }

  @Post()
  create(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      const { kind, ...fields } = asObject(body);
      if (typeof kind !== 'string' || !oneOf('page', 'article', 'question')(kind)) return refuse('INVALID_FIELD', 'kind', 'Send page, article or question.');
      const { title, ...values } = await prepare(work, kind, fields);
      return present(await work.t.content.create({ data: { ...values, title, kind, organizationId: work.organizationId, createdById: work.userId }, include: { publication } }));
    });
  }

  /** Changes the fields sent. A changed text is a draft again, and the database keeps the text before it. */
  @Patch(':id')
  save(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') contentId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      const { updatedAt, archived, ...fields } = asObject(body);
      const before = await find(work, contentId);
      const data: Prisma.contentUncheckedUpdateManyInput = await prepare(work, before.kind, fields, before);
      if (typeof archived === 'boolean') {
        if (before.createdById !== work.userId) need(work, 'content.manage', 'Your role lets you archive or restore only what you wrote.');
        if (archived && before.publication) stop('PUBLISHED', 'Take this off the website first.');
        data.archivedAt = archived ? before.archivedAt ?? new Date() : null;
      } else if (before.archivedAt) stop('ARCHIVED', 'Restore this first.');
      return change(work, before, updatedAt, data);
    });
  }

  /** Puts an earlier text back as a new version. The web address stays as it is. */
  @Post(':id/restore')
  restore(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') contentId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      const { updatedAt, number } = asObject(body);
      const before = await find(work, contentId);
      if (before.archivedAt) stop('ARCHIVED', 'Restore this first.');
      const { title, summary, body: words, category, tags: labels, searchTitle, searchDescription } = await versionOf(work, before, number);
      return change(work, before, updatedAt, { title, summary, body: words, category, tags: labels, searchTitle, searchDescription });
    });
  }

  /** Puts the approved text on the website, or takes it off. The database copies the text itself. */
  @Post(':id/publish')
  publish(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') contentId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'content.manage');
      return put(work, await ready(work, contentId), asObject(body).updatedAt);
    });
  }

  /** Plans when the approved text goes online by itself. Without `publishAt`, the plan is cancelled. */
  @Post(':id/schedule')
  schedule(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') contentId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'content.manage');
      const { publishAt = null, updatedAt } = asObject(body);
      if (publishAt === null) {
        const planned = await find(work, contentId);
        if (!planned.publishAt) stop('ALREADY_DONE', 'Nothing is planned.');
        return change(work, planned, updatedAt, { publishAt: null });
      }
      const at = typeof publishAt === 'string' && MOMENT.test(publishAt) ? new Date(publishAt) : new Date(NaN);
      if (!(+at > Date.now() && +at < Date.now() + LONGEST_PLAN)) refuse('INVALID_FIELD', 'publishAt', 'Send a time in the next two years, such as 2030-01-31T09:00:00Z.');
      return change(work, await ready(work, contentId), updatedAt, { publishAt: at });
    });
  }

  @Post(':id/withdraw')
  withdraw(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') contentId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'content.manage');
      const before = await find(work, contentId);
      if (!before.publication) stop('ALREADY_DONE', 'This is not online.');
      // It would be a surprise if it came back by itself.
      await change(work, before, asObject(body).updatedAt, { publishAt: null });
      await work.t.publication.delete({ where: { contentId: before.id } });
      return present(await find(work, contentId));
    });
  }

  /** `submit` asks for a review, `approve` accepts the text, and `return` makes it a draft again, with a `note`. */
  @Post(':id/:step')
  decide(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') contentId: string, @Param('step') step: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      const status = { submit: 'review', approve: 'approved', return: 'draft' }[step];
      if (!status) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This step does not exist.' });
      need(work, step === 'approve' ? 'content.manage' : 'records.write');
      const { updatedAt, ...fields } = asObject(body);
      const { note } = read(fields, step === 'return' ? { note: { check: text(1000) } } : {}, true);
      const before = await find(work, contentId);
      if (before.archivedAt) stop('ARCHIVED', 'Restore this first.');
      // A second click changes nothing.
      if (before.status === status || (step === 'submit' && before.status === 'approved')) stop('ALREADY_DONE', 'This was already done.');
      if (step !== 'return' && !before.body) refuse('MISSING_FIELD', 'body', 'There is no text yet.');
      const manages = can(work, 'content.manage');
      // The author may take back what is waiting for a review.
      if (step === 'return' && !manages && (before.status === 'approved' || before.createdById !== work.userId)) need(work, 'content.manage');
      return change(work, before, updatedAt, { status, statusNote: note ?? null, decidedById: step === 'submit' ? null : work.userId });
    });
  }
}

async function versionOf({ t, organizationId }: Work, { id }: content, number: unknown) {
  const wanted = /^\d{1,9}$/.test(String(number)) ? Number(number) : 0;
  const found = await t.contentVersion.findFirst({ where: { organizationId, contentId: id, number: wanted } });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This version does not exist.' });
  return found;
}

export const contentControllers = [ContentController];
