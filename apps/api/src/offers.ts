import { Body, ConflictException, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { present } from './crm.js';
import { dayOr, mustBe, numbered, offerRules, readDraft, utcToday } from './finance.js';
import type { Prisma } from './generated/client.js';
import { asObject, day, isId, line, read, refuse } from './input.js';
import { Workspace, can, need, type CurrentSession, type Work } from './workspace.js';

type Row = Record<string, any>;
const PAGE = 50;
const named = { select: { id: true, name: true } };

/** Quotes for customers. The database calls them offers, because a quote there is the price of a supplier. */
const show = (offer: Row): Row => ({ ...present(offer), number: offer.number && numbered('Q', offer.number) });

async function find({ t, organizationId }: Work, offerId: string) {
  // Whoever may not see invoices gets no more of one than that it exists.
  const found = isId(offerId) && await t.offer.findFirst({ where: { organizationId, id: offerId }, include: { company: named, contact: named, deal: named } });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This quote does not exist.' });
  return found;
}

/** Changes the quote if it is still the version the person was looking at. */
async function change({ t, organizationId }: Work, before: { id: string; updatedAt: Date }, seen: unknown, data: object) {
  const updatedAt = new Date(typeof seen === 'string' ? seen : NaN);
  if (Number.isNaN(+updatedAt)) refuse('MISSING_FIELD', 'updatedAt', 'Say which version you are changing.');
  const { count } = await t.offer.updateMany({ where: { organizationId, id: before.id, updatedAt }, data: { ...data, updatedAt: new Date(Math.max(Date.now(), +before.updatedAt + 1)) } });
  if (!count) throw new ConflictException({ code: 'CHANGED_MEANWHILE', message: 'Someone else changed this quote.' });
}

const mayDecide = (work: Work) => can(work, 'records.manage') || can(work, 'finance.manage');
const needDecision = (work: Work) => {
  if (!mayDecide(work)) throw new ForbiddenException({ code: 'NOT_ALLOWED', message: 'Your role cannot do this with quotes.' });
};

async function draft(work: Work, body: unknown) {
  const values = await readDraft(work, body, offerRules, 'validUntil');
  if (values.dealId && !await work.t.deal.findFirst({ where: { organizationId: work.organizationId, id: values.dealId } })) refuse('INVALID_FIELD', 'dealId', 'This record does not exist.');
  return { ...values, dealId: values.dealId ?? null } as unknown as Omit<Prisma.offerUncheckedCreateInput, 'organizationId' | 'createdById'>;
}

/** The answer of a customer, as someone heard or read it. */
const answer = (status: string) => async (work: Work, before: Row, fields: Row) => {
  need(work, 'records.write');
  mustBe(before.status === 'open', 'NOT_OPEN', 'This quote is not waiting for an answer.');
  const values = read(fields, { decidedOn: { check: day, required: true }, decisionNote: { check: line(300) } }, true);
  if (+values.decidedOn > +utcToday() + 86_400_000) refuse('INVALID_FIELD', 'decidedOn', 'The answer cannot be in the future.');
  return { status, decidedOn: values.decidedOn, decisionNote: values.decisionNote ?? null };
};

const STEPS: Record<string, (work: Work, before: Row, fields: Row) => Promise<object>> = {
  /** Gives the draft the next number and fixes it for good. */
  issue: async (work, before) => {
    const { t, organizationId } = work;
    needDecision(work);
    mustBe(before.status === 'draft', 'OFFER_NOT_DRAFT', 'Only a draft can be issued.');
    if (before.totalMinor <= 0n) refuse('INVALID_FIELD', 'lines', 'The total must be above zero.');
    await t.$executeRaw`INSERT INTO "letterhead" ("organizationId") VALUES (${organizationId}) ON CONFLICT DO NOTHING`;
    // Others wait here until this number is used or free again, so there are no gaps.
    const seller = await t.letterhead.update({ where: { organizationId }, data: { nextOffer: { increment: 1 } } });
    const { name } = await t.organization.findFirstOrThrow({ select: { name: true } });
    return {
      status: 'open', number: seller.nextOffer - 1, issuedAt: new Date(), sellerName: seller.sellerName ?? name, sellerAddress: seller.sellerAddress,
      sellerTaxNumber: seller.taxNumber, taxName: seller.taxName
    };
  },
  accept: answer('accepted'),
  decline: answer('declined'),
  /** For an answer written down by mistake. */
  reopen: async (work, before) => {
    need(work, 'records.write');
    mustBe(['accepted', 'declined'].includes(before.status), 'NOT_ANSWERED', 'This quote has no answer yet.');
    mustBe(!before.invoiceId, 'HAS_INVOICE', 'This quote already has an invoice.');
    return { status: 'open', decidedOn: null, decisionNote: null };
  },
  withdraw: async (work, before) => {
    needDecision(work);
    mustBe(before.status === 'open', 'NOT_OPEN', 'This quote is not waiting for an answer.');
    return { status: 'withdrawn' };
  },
  discard: async (work, before) => {
    need(work, 'records.write');
    if (before.createdById !== work.userId) needDecision(work);
    mustBe(before.status === 'draft', 'OFFER_NOT_DRAFT', 'Only a draft can be discarded.');
    return { status: 'discarded' };
  }
};

@Controller('api/v1/businesses/:business/offers')
export class OfferController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /** `today` is the person's own date. It decides what has expired. */
  @Get()
  list(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async ({ t, organizationId }) => {
      const page = Math.min(Math.max(Number.parseInt(String(query.page ?? 1), 10) || 1, 1), 10_000);
      const today = dayOr(query.today, utcToday());
      const states: Record<string, Prisma.offerWhereInput> = {
        open: { status: 'open', validUntil: { gte: today } }, expired: { status: 'open', validUntil: { lt: today } }, invoiced: { invoiceId: { not: null } }, accepted: { status: 'accepted', invoiceId: null },
        ...Object.fromEntries(['draft', 'declined', 'withdrawn', 'discarded'].map((status) => [status, { status }]))
      };
      const where: Prisma.offerWhereInput = { organizationId, ...(Object.hasOwn(states, String(query.status)) ? states[String(query.status)] : { status: { not: 'discarded' } }) };
      if (query.deal !== undefined) where.dealId = isId(query.deal) ? query.deal : refuse('INVALID_FIELD', 'dealId', 'This record does not exist.');
      const words = typeof query.search === 'string' ? query.search.trim().slice(0, 100).replaceAll('\0', '') : '';
      if (words) {
        const number = words.match(/^(?:Q-?)?0*(\d{1,9})$/i)?.[1];
        where.OR = [{ customerName: { contains: words.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } }, ...(number ? [{ number: Number(number) }] : [])];
      }
      const items = await t.offer.findMany({ where, omit: { lines: true, taxes: true }, orderBy: [{ issuedOn: 'desc' }, { id: 'desc' }], skip: (page - 1) * PAGE, take: PAGE });
      return { items: items.map(show), total: await t.offer.count({ where }), page, pageSize: PAGE };
    });
  }

  @Get(':id')
  one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') offerId: string) {
    return this.workspace.run(session, business, async (work) => {
      const offer = await find(work, offerId);
      const seller = await work.t.letterhead.findFirst({ where: { organizationId: work.organizationId }, omit: { organizationId: true, nextOffer: true } });
      return { ...show(offer), letterhead: seller };
    });
  }

  @Post()
  create(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      return show(await work.t.offer.create({ data: { ...await draft(work, body), organizationId: work.organizationId, createdById: work.userId } }));
    });
  }

  /** Saves the whole draft again. */
  @Put(':id')
  save(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') offerId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      const before = await find(work, offerId);
      mustBe(before.status === 'draft', 'OFFER_NOT_DRAFT', 'Only a draft can be changed.');
      await change(work, before, asObject(body).updatedAt, await draft(work, body));
      return show(await find(work, offerId));
    });
  }

  /** Makes a draft invoice with the same items. Only one, unless that one was discarded or made void. */
  @Post(':id/invoice')
  invoice(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') offerId: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      const { t, organizationId, userId } = work;
      need(work, 'finance.manage');
      const { updatedAt, ...fields } = asObject(body);
      const { issuedOn, dueOn } = read(fields, { issuedOn: { check: day, required: true }, dueOn: { check: day, required: true } }, true);
      if (dueOn < issuedOn) refuse('INVALID_FIELD', 'dueOn', 'The due date cannot be before the invoice date.');
      const before = await find(work, offerId);
      mustBe(before.status === 'accepted', 'NOT_ACCEPTED', 'Only an accepted quote can become an invoice.');
      // Whoever sends the same request twice stops here the second time.
      await change(work, before, updatedAt, {});
      if (before.invoiceId) mustBe(Boolean(await t.invoice.findFirst({ where: { organizationId, id: before.invoiceId, voidedAt: { not: null } } })), 'HAS_INVOICE', 'This quote already has an invoice.');
      const { currency, netMinor, taxMinor, totalMinor, companyId, contactId, customerName, customerAddress, customerTaxNumber } = before;
      const { id: invoiceId } = await t.invoice.create({
        data: {
          organizationId, createdById: userId, issuedOn, dueOn, currency, netMinor, taxMinor, totalMinor, companyId, contactId, customerName, customerAddress, customerTaxNumber,
          lines: before.lines as object[], taxes: before.taxes as object[], message: `Quote ${numbered('Q', before.number!)}`
        }
      });
      await t.offer.updateMany({ where: { organizationId, id: before.id }, data: { invoiceId } });
      return show(await find(work, offerId));
    });
  }

  @Post(':id/:step')
  step(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') offerId: string, @Param('step') step: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      if (!Object.hasOwn(STEPS, step)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This step does not exist.' });
      const { updatedAt, ...fields } = asObject(body);
      const before = await find(work, offerId);
      await change(work, before, updatedAt, await STEPS[step](work, before, fields));
      return show(await find(work, offerId));
    });
  }
}
