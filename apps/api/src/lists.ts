import { Body, Controller, Inject, NotFoundException, Param, Post } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { KINDS } from './crm.js';
import { asObject, line, refuse, type Rules } from './input.js';
import { Workspace, need, type CurrentSession, type Work } from './workspace.js';

const MOST_ROWS = 1000;
/** Enough for that many rows with long texts. */
export const LARGEST_LIST = 1_000_000;

type Row = Record<string, any>;
type Checked = { values: Row; problems: string[] };
type Same = { id: string; name: string } | { row: number };

// In a file a contact's company is a name, not an id.
const { companyId, ...ofContact } = KINDS.contacts.rules;
const RULES: Record<string, Rules> = { companies: KINDS.companies.rules, contacts: { ...ofContact, company: { check: line(200) } } };

/** Checks one row, and says which fields cannot be used instead of stopping at the first. */
function checkRow(given: Row, rules: Rules): Checked {
  const values: Row = {};
  const problems: string[] = [];
  for (const field of Object.keys(given)) if (!Object.hasOwn(rules, field)) refuse('UNKNOWN_FIELD', field.slice(0, 50), 'This field does not exist.');
  for (const [field, rule] of Object.entries(rules)) {
    const value = given[field] ?? '';
    if (typeof value !== 'string') return refuse('INVALID_FIELD', field, 'Send text or null.');
    const clean = value.trim() === '' ? null : rule.check(value.trim());
    values[field] = clean ?? null;
    if (clean === undefined || (clean === null && rule.required)) problems.push(field);
  }
  return { values, problems };
}

const low = (text: string | null | undefined) => (text ?? '').toLowerCase();
const phoneMark = ({ name, phone }: Row) => `phone ${phone.replace(/\D/g, '')} ${low(name)}`;
const nameMark = ({ name, company }: Row) => `name ${JSON.stringify([low(name), low(company)])}`;
/** What a saved record is known by. */
const marksOf = (record: Row) => [nameMark(record), record.email && `email ${low(record.email)}`, record.phone && phoneMark(record)].filter(Boolean) as string[];
/**
 * What makes a row the same as a saved record: its email, or its phone number with its name, because colleagues share numbers.
 * A company is also known by its name. A contact is only if the row has nothing better, because people share names.
 */
const looksOf = (kind: string, row: Row) => marksOf(row).filter((mark) => kind === 'companies' || !mark.startsWith('name ') || !(row.email || row.phone));

/** For each row, the saved record or the earlier row that is the same. A record that was merged into another still counts. */
async function findSame({ t, organizationId }: Work, kind: string, checked: Checked[]): Promise<(Same | null)[]> {
  const rows = checked.map(({ values }) => values);
  const emails = rows.flatMap(({ email }) => email ?? []);
  const names = rows.flatMap(({ name }) => name ?? []);
  const saved = kind === 'companies'
    ? await t.$queryRaw<Row[]>`
      SELECT "id", "name", "email", "phone" FROM "company"
      WHERE "organizationId" = ${organizationId} AND ("archivedAt" IS NULL OR "mergedIntoId" IS NOT NULL)
        AND ("email" = ANY(${emails}::text[]) OR lower("name") IN (SELECT lower(x) FROM unnest(${names}::text[]) x)) ORDER BY "archivedAt" NULLS FIRST, "id"`
    : await t.$queryRaw<Row[]>`
      SELECT p."id", p."name", p."email", p."phone", c."name" AS "company" FROM "contact" p LEFT JOIN "company" c ON c."id" = p."companyId"
      WHERE p."organizationId" = ${organizationId} AND (p."archivedAt" IS NULL OR p."mergedIntoId" IS NOT NULL)
        AND (p."email" = ANY(${emails}::text[]) OR lower(p."name") IN (SELECT lower(x) FROM unnest(${names}::text[]) x)) ORDER BY p."archivedAt" NULLS FIRST, p."id"`;
  const known = new Map<string, Same>();
  const remember = (record: Row, same: Same) => { for (const mark of marksOf(record)) if (!known.has(mark)) known.set(mark, same); };
  for (const { id, name, ...rest } of saved) remember({ name, ...rest }, { id, name });
  return rows.map((row, n) => {
    if (!row.name) return null;
    const mark = looksOf(kind, row).find((look) => known.has(look));
    if (mark) return known.get(mark)!;
    // A row that cannot be used must not stop a correct one further down.
    if (!checked[n].problems.length) remember(row, { row: n });
    return null;
  });
}

/** The ids of companies by their names. Those that are not there yet are added. */
async function companiesFor({ t, organizationId, userId }: Work, names: string[]) {
  const ids = new Map<string, string>();
  const keep = (found: { id: string; name: string }[]) => { for (const { id, name } of found) if (!ids.has(low(name))) ids.set(low(name), id); };
  // A company that was merged into another leads to that one.
  keep(await t.$queryRaw<{ id: string; name: string }[]>`
    WITH RECURSIVE found AS (
      SELECT "id", "name", "archivedAt", "mergedIntoId", 0 AS step FROM "company"
      WHERE "organizationId" = ${organizationId} AND lower("name") IN (SELECT lower(x) FROM unnest(${names}::text[]) x)
      UNION ALL
      SELECT c."id", f."name", c."archivedAt", c."mergedIntoId", f.step + 1 FROM found f JOIN "company" c ON c."id" = f."mergedIntoId"
    )
    SELECT "id", "name" FROM found WHERE "archivedAt" IS NULL ORDER BY step, "id"`);
  const missing = new Map<string, string>();
  for (const name of names) if (!ids.has(low(name)) && !missing.has(low(name))) missing.set(low(name), name);
  if (missing.size) keep(await t.company.createManyAndReturn({ data: [...missing.values()].map((name) => ({ organizationId, createdById: userId, name })), select: { id: true, name: true } }));
  return { ids, added: missing.size };
}

@Controller('api/v1/businesses/:business/import')
export class ListController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /** Companies or contacts from a list. Everything is saved or nothing. What is already there is skipped, never changed. */
  @Post(':kind')
  add(@Session() session: CurrentSession, @Param('business') business: string, @Param('kind') kind: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      const rows = open(work, kind, body);
      for (const [n, { problems: [field] }] of rows.entries()) if (field) refuse('INVALID_FIELD', field, `Row ${n + 1}: check the field "${field}".`);
      const { t, organizationId, userId } = work;
      // Two imports at once, for example after a lost connection, would not see each other's records.
      await t.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`import ${organizationId}`}, 0))`;
      const same = await findSame(work, kind, rows);
      const fresh = rows.flatMap(({ values }, n) => (same[n] ? [] : [values]));
      const owned = { organizationId, createdById: userId };
      let companies = 0;
      if (kind === 'companies') {
        await t.company.createMany({ data: fresh.map((values) => ({ ...owned, ...values }) as any) });
      } else {
        const { ids, added } = await companiesFor(work, fresh.flatMap(({ company }) => company ?? []));
        companies = added;
        await t.contact.createMany({ data: fresh.map(({ company, ...values }) => ({ ...owned, ...values, companyId: company ? ids.get(low(company)) : null }) as any) });
      }
      return { added: fresh.length, skipped: rows.length - fresh.length, companies };
    });
  }

  /** Says what would happen with each row. Saves nothing. */
  @Post(':kind/check')
  check(@Session() session: CurrentSession, @Param('business') business: string, @Param('kind') kind: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      const rows = open(work, kind, body);
      const same = await findSame(work, kind, rows);
      return { items: rows.map(({ problems }, n) => ({ problems, same: same[n] })) };
    });
  }
}

function open(work: Work, kind: string, body: unknown): Checked[] {
  if (!Object.hasOwn(RULES, kind)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This cannot be imported.' });
  need(work, 'records.manage');
  const { rows } = asObject(body);
  if (!Array.isArray(rows) || !rows.length || rows.length > MOST_ROWS) return refuse('INVALID_BODY', 'rows', `Send 1 to ${MOST_ROWS} rows.`);
  return rows.map((row) => checkRow(asObject(row), RULES[kind]));
}
