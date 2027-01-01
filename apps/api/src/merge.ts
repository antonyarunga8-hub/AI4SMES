import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { KINDS, present } from './crm.js';
import { Prisma } from './generated/client.js';
import { asObject, isId, refuse } from './input.js';
import { Workspace, need, type CurrentSession, type Work } from './workspace.js';

type Row = Record<string, any>;

/** What belongs to a customer, and moves with it. Invoices and quotes stay as they were written, and carry the customer's name themselves. */
const MERGED = {
  companies: { model: 'company', field: 'companyId', moves: { contacts: 'contact', deals: 'deal', tasks: 'task', notes: 'note', documents: 'document' } },
  contacts: { model: 'contact', field: 'contactId', moves: { deals: 'deal', tasks: 'task', notes: 'note', documents: 'document' } }
} as const;
const LABELS: Row = { name: 'Name', website: 'Website', email: 'Email', phone: 'Phone', city: 'City', countryCode: 'Country', jobTitle: 'Job title', source: 'Source', company: 'Company' };

const quoted = (name: string) => Prisma.raw(`"${name}"`);

/** Both records, in the order asked for. `lock` keeps others from changing them until this is done. */
async function both({ t, organizationId }: Work, kind: string, keepId: string, fromId: unknown, lock: boolean) {
  const { model } = Object.hasOwn(MERGED, kind) ? MERGED[kind as keyof typeof MERGED] : missing();
  if (!isId(keepId) || !isId(fromId)) return missing();
  if (keepId === fromId) return refuse('INVALID_FIELD', 'fromId', 'Choose two different records.');
  // Always in the same order, so that two merges of the same records wait for each other.
  if (lock) await t.$queryRaw`SELECT "id" FROM ${quoted(model)} WHERE "organizationId" = ${organizationId} AND "id" IN (${keepId}::uuid, ${fromId}::uuid) ORDER BY "id" FOR UPDATE`;
  const found: Row[] = await (t[model] as any).findMany({ where: { organizationId, id: { in: [keepId, fromId] } }, include: KINDS[kind].include });
  const [keep, from] = [keepId, fromId].map((id) => found.find((record) => record.id === id) ?? missing());
  if (keep.archivedAt || from.archivedAt) throw new ConflictException({ code: 'ARCHIVED', message: 'Restore this record first.' });
  return { ...MERGED[kind as keyof typeof MERGED], keep, from };
}
function missing(): never {
  throw new NotFoundException({ code: 'NOT_FOUND', message: 'This record does not exist.' });
}

@Controller('api/v1/businesses/:business/:kind/:id/merge')
export class MergeController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /** What a merge would do. Changes nothing. */
  @Get()
  look(@Session() session: CurrentSession, @Param('business') business: string, @Param('kind') kind: string, @Param('id') id: string, @Query('from') fromId: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.manage');
      const { keep, from, field, moves } = await both(work, kind, id, fromId, false);
      const counts: Record<string, number> = {};
      for (const [name, model] of Object.entries(moves)) counts[name] = await (work.t[model] as any).count({ where: { organizationId: work.organizationId, [field]: from.id } });
      return present({ keep, from, moves: counts });
    });
  }

  /** Moves everything of one record to another, and archives the first. `take` names the values to take over from it. */
  @Post()
  merge(@Session() session: CurrentSession, @Param('business') business: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.manage');
      const { fromId, updatedAt, fromUpdatedAt, take = [] } = asObject(body);
      const { t, organizationId, userId } = work;
      const { keep, from, model, field, moves } = await both(work, kind, id, fromId, true);
      const fields = Object.keys(KINDS[kind].rules);
      if (!Array.isArray(take) || take.some((name) => !fields.includes(name))) return refuse('INVALID_FIELD', 'take', 'Name fields of this record.');
      if (keep.updatedAt.toISOString() !== updatedAt || from.updatedAt.toISOString() !== fromUpdatedAt) throw new ConflictException({ code: 'CHANGED_MEANWHILE', message: 'Someone else changed one of these records.' });

      const now = new Date(Math.max(Date.now(), +keep.updatedAt + 1, +from.updatedAt + 1));
      const records = t[model] as any;
      await records.update({ where: { id: from.id, organizationId }, data: { archivedAt: now, mergedIntoId: keep.id, updatedAt: now } });
      // Without a new time of change: a quiet deal stays quiet. The database records the merge, not each of these.
      for (const name of Object.values(moves)) await t.$executeRaw`UPDATE ${quoted(name)} SET ${quoted(field)} = ${keep.id}::uuid WHERE "organizationId" = ${organizationId} AND ${quoted(field)} = ${from.id}::uuid`;
      await records.update({ where: { id: keep.id, organizationId }, data: { ...Object.fromEntries(take.map((name) => [name, from[name]])), updatedAt: now } });

      // Every value that is given up stays readable in the history.
      const shown = (record: Row, name: string): string | null => (name === 'companyId' ? record.company?.name : record[name]) ?? null;
      const lost = fields.flatMap((name) => {
        const [old, other] = [shown(keep, name), shown(from, name)];
        const gone = take.includes(name) ? old : other;
        return gone && old !== other ? [`${LABELS[name === 'companyId' ? 'company' : name]}: ${gone}`] : [];
      });
      await t.note.create({ data: { organizationId, createdById: userId, kind: 'note', [field]: keep.id, text: [`Merged with “${from.name}”, which is archived now.`, ...(lost.length ? ['Not kept:', ...lost] : [])].join('\n') } as any });
      return present(await records.findFirst({ where: { organizationId, id: keep.id } }));
    });
  }
}
