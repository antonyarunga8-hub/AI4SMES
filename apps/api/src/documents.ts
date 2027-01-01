import type { IncomingMessage, ServerResponse } from 'node:http';
import { ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, Post, Query, Req, Res } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { present } from './crm.js';
import { needSpace, receive, sendFile } from './files.js';
import { day, id, isId, line, oneOf, read, refuse, text, type Rules } from './input.js';
import { Workspace, can, need, type CurrentSession, type Work } from './workspace.js';

const MOST = 50;
const rules: Rules = {
  supplierId: { check: id }, purchaseId: { check: id }, name: { check: line(200), required: true }, note: { check: text(500) }, validUntil: { check: day },
  kind: { check: oneOf('contract', 'quote', 'order', 'delivery', 'invoice', 'certificate', 'other'), required: true }
};
const about = { supplier: { select: { id: true, name: true } }, purchase: { select: { id: true, name: true } } };
const omit = { data: true } as const;

async function find({ t, organizationId }: Work, documentId: string) {
  const found = isId(documentId) && await t.document.findFirst({ where: { organizationId, id: documentId }, omit, include: about });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This document does not exist.' });
  return found;
}

/** The one supplier or purchase that a document belongs to. */
function subject({ supplierId, purchaseId }: Record<string, unknown>): { supplierId: string } | { purchaseId: string } {
  if (isId(supplierId) && !purchaseId) return { supplierId };
  if (isId(purchaseId) && !supplierId) return { purchaseId };
  return refuse('MISSING_FIELD', 'supplierId', 'Choose one supplier or one purchase.');
}

/** Papers of suppliers and purchases. Everyone in the business can read them, as they can read the purchase. They are never public. */
@Controller('api/v1/businesses/:business/documents')
export class DocumentController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  @Get()
  list(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async ({ t, organizationId }) => ({
      items: present(await t.document.findMany({ where: { organizationId, ...subject(query) }, omit, orderBy: { id: 'desc' }, take: MOST }))
    }));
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
    const { supplierId: _, purchaseId: __, ...values } = read(query, rules, true);
    const owner = subject(query);
    // Checked before the server reads the file, and again below.
    const mayAdd = async (work: Work) => {
      need(work, 'records.write');
      const { t, organizationId } = work;
      const exists = 'supplierId' in owner ? await t.supplier.findFirst({ where: { organizationId, id: owner.supplierId, archivedAt: null } }) : await t.purchase.findFirst({ where: { organizationId, id: owner.purchaseId } });
      if (!exists) refuse('INVALID_FIELD', Object.keys(owner)[0], 'This record does not exist.');
      if (await t.document.count({ where: { organizationId, ...owner } }) >= MOST) throw new ConflictException({ code: 'TOO_MANY_DOCUMENTS', message: `There can be at most ${MOST} documents here.` });
    };
    await this.workspace.run(session, business, mayAdd);
    const { type, data } = await receive(request);
    return this.workspace.run(session, business, async (work) => {
      await mayAdd(work);
      await needSpace(work, data.length);
      const { t, organizationId, userId } = work;
      return present(await t.document.create({ data: { ...values, ...owner, type, data: new Uint8Array(data), size: data.length, organizationId, createdById: userId } as never, omit }));
    });
  }

  /** Deletes a document for good. */
  @Delete(':id')
  remove(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') documentId: string) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      const { id: found, createdById } = await find(work, documentId);
      if (createdById !== work.userId && !can(work, 'purchasing.manage')) need(work, 'purchasing.manage', 'Your role lets you delete only what you added.');
      await work.t.document.delete({ where: { id: found }, select: { id: true } });
      return { id: found };
    });
  }
}
