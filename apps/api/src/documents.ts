import type { IncomingMessage, ServerResponse } from 'node:http';
import { ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, Post, Query, Req, Res } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { present } from './crm.js';
import { needSpace, receive, sendFile } from './files.js';
import { day, id, isId, line, oneOf, read, refuse, text, type Rules } from './input.js';
import { Workspace, need, type CurrentSession, type Work } from './workspace.js';

const MOST = 50;
const rules: Rules = {
  supplierId: { check: id }, purchaseId: { check: id }, companyId: { check: id }, contactId: { check: id }, name: { check: line(200), required: true }, note: { check: text(500) }, validUntil: { check: day },
  kind: { check: oneOf('contract', 'quote', 'order', 'delivery', 'invoice', 'certificate', 'other'), required: true }
};
const named = { select: { id: true, name: true } };
const about = { supplier: named, purchase: named, company: named, contact: named };
/** What a document can belong to, and who may delete the documents that others added there. */
const OWNERS = {
  supplierId: { model: 'supplier', ability: 'purchasing.manage' },
  purchaseId: { model: 'purchase', ability: 'purchasing.manage' },
  companyId: { model: 'company', ability: 'records.manage' },
  contactId: { model: 'contact', ability: 'records.manage' }
} as const;
type Owner = keyof typeof OWNERS;
const omit = { data: true } as const;

async function find({ t, organizationId }: Work, documentId: string) {
  const found = isId(documentId) && await t.document.findFirst({ where: { organizationId, id: documentId }, omit, include: about });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This document does not exist.' });
  return found;
}

/** The one record that a document belongs to: the name of its field, and its id. */
function subject(query: Record<string, unknown>): [Owner, string] {
  const given = (Object.keys(OWNERS) as Owner[]).filter((field) => query[field]);
  const value = query[given[0]];
  if (given.length === 1 && isId(value)) return [given[0], value];
  return refuse('MISSING_FIELD', given[0] ?? 'supplierId', 'Choose one supplier, purchase, company or contact.');
}

/** Papers of suppliers, purchases and customers. Everyone in the business can read them, as they can read those records. They are never public. */
@Controller('api/v1/businesses/:business/documents')
export class DocumentController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  @Get()
  list(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async ({ t, organizationId }) => {
      const [field, value] = subject(query);
      // All of them: two customers that were merged can have more than the limit together.
      return { items: present(await t.document.findMany({ where: { organizationId, [field]: value }, omit, orderBy: { id: 'desc' } })) };
    });
  }

  @Get(':id')
  one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') documentId: string) {
    return this.workspace.run(session, business, async (work) => present(await find(work, documentId)));
  }

  @Get(':id/data')
  async data(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') documentId: string, @Req() request: IncomingMessage, @Res() response: ServerResponse) {
    const { id: found, name, type } = await this.workspace.run(session, business, (work) => find(work, documentId));
    const load = () => this.workspace.run(session, business, async ({ t, organizationId }) => (await t.document.findFirst({ where: { organizationId, id: found }, select: { data: true } }))?.data);
    await sendFile(request, response, { id: found, name, type, load });
  }

  /** The body is the file itself. What people say about it is in the address. */
  @Post()
  async add(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>, @Req() request: IncomingMessage) {
    const values = read(query, rules, true);
    const [field, value] = subject(query);
    // Checked before the server reads the file, and again below. Returns the id of the record.
    const mayAdd = async (work: Work): Promise<string> => {
      need(work, 'records.write');
      const { t, organizationId } = work;
      const look = (recordId: string) => (t[OWNERS[field].model] as any).findFirst({ where: { organizationId, id: recordId } });
      let owner = await look(value);
      // Someone may still have a screen open from before two customers were merged.
      while (owner?.mergedIntoId) owner = await look(owner.mergedIntoId);
      if (!owner || owner.archivedAt) return refuse('INVALID_FIELD', field, 'This record does not exist.');
      if (await t.document.count({ where: { organizationId, [field]: owner.id } }) >= MOST) throw new ConflictException({ code: 'TOO_MANY_DOCUMENTS', message: `There can be at most ${MOST} documents here.` });
      return owner.id;
    };
    await this.workspace.run(session, business, mayAdd);
    const { type, data } = await receive(request);
    return this.workspace.run(session, business, async (work) => {
      const ownerId = await mayAdd(work);
      await needSpace(work, data.length);
      const { t, organizationId, userId } = work;
      return present(await t.document.create({ data: { ...values, [field]: ownerId, type, data: new Uint8Array(data), size: data.length, organizationId, createdById: userId } as never, omit }));
    });
  }

  /** Deletes a document for good. */
  @Delete(':id')
  remove(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') documentId: string) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      const found = await find(work, documentId);
      const { ability } = OWNERS[(Object.keys(OWNERS) as Owner[]).find((field) => found[field])!];
      if (found.createdById !== work.userId) need(work, ability, 'Your role lets you delete only what you added.');
      await work.t.document.delete({ where: { id: found.id }, select: { id: true } });
      return { id: found.id };
    });
  }
}
