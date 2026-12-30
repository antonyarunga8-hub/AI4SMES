import { Body, Controller, Inject, Param, Post } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { LONGEST_TEXT } from './content.js';
import { settingsOf, utcToday } from './finance.js';
import { amount, asObject, currency, day, line, oneOf, phone, read, refuse, text, type Rules } from './input.js';
import { fromMinor, toMinor } from './money.js';
import { Workspace, need, type CurrentSession, type Work } from './workspace.js';

const LARGEST_BATCH = 50;
const lead: Rules = {
  key: { check: line(300), required: true },
  company: { check: line(200), required: true },
  contact: { check: line(200) },
  phone: { check: line(100) },
  city: { check: line(100) },
  source: { check: line(100) },
  stage: { check: oneOf('discovery', 'qualified', 'negotiation', 'won'), required: true },
  amount: { check: amount },
  currency: { check: currency }
};
const invoice: Rules = {
  key: { check: line(300), required: true },
  number: { check: line(60), required: true },
  client: { check: line(200), required: true },
  phone: { check: line(100) },
  category: { check: line(200) },
  issuedOn: { check: day, required: true },
  paidOn: { check: day }, // empty if it is not paid
  amount: { check: amount, required: true },
  currency: { check: currency, required: true }
};
const question: Rules = {
  key: { check: line(300), required: true },
  question: { check: line(200), required: true },
  answer: { check: text(LONGEST_TEXT), required: true },
  category: { check: line(100) }
};
const campaign: Rules = {
  key: { check: line(300), required: true },
  platform: { check: line(100) },
  text: { check: text(10_000), required: true },
  savedOn: { check: day }
};
/** The demo's names for its channels. "Instagram & Facebook" was one choice there. */
const PLATFORMS: Record<string, [string, string]> = {
  'WhatsApp Status': ['whatsapp', 'story'], 'WhatsApp Status & Story': ['whatsapp', 'story'], 'Instagram & Facebook': ['instagram', 'image'], 'LinkedIn Business': ['linkedin', 'text']
};

/** The records of one batch, each checked. */
function batch(body: unknown, field: string, rules: Rules): Record<string, any>[] {
  const given = asObject(body)[field];
  if (!Array.isArray(given) || !given.length || given.length > LARGEST_BATCH) return refuse('INVALID_BODY', field, `Send 1 to ${LARGEST_BATCH} ${field}.`);
  return given.map((item) => read(asObject(item), rules, true));
}

const sameName = (name: string) => ({ equals: name.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const });

/** The company with this name, added if it is not there yet. */
async function companyFor({ t, organizationId, userId }: Work, name: string, details: { city?: string | null; phone?: string | null }) {
  return await t.company.findFirst({ where: { organizationId, archivedAt: null, name: sameName(name) }, orderBy: { id: 'asc' } })
    ?? await t.company.create({ data: { organizationId, createdById: userId, name, ...details } });
}

@Controller('api/v1/businesses/:business/import')
export class ImportController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /**
   * Leads from the demo's data file. Each becomes a company, a contact and a deal.
   * A batch is saved completely or not at all, and sending it again adds nothing twice.
   */
  @Post('demo-leads')
  leads(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.manage');
      const { t, organizationId, userId } = work;
      const leads = batch(body, 'leads', lead);
      const owned = { organizationId, createdById: userId };
      let added = 0;
      for (const item of leads) {
        if (item.amount && !item.currency) refuse('MISSING_FIELD', 'currency', 'An amount needs a currency.');
        if (await t.deal.findFirst({ where: { organizationId, importKey: item.key }, select: { id: true } })) continue;

        const company = await companyFor(work, item.company, { city: item.city });
        const number = item.phone && phone(item.phone);
        const contact = item.contact && (await t.contact.findFirst({ where: { organizationId, archivedAt: null, companyId: company.id, name: sameName(item.contact) } })
          ?? await t.contact.create({ data: { ...owned, name: item.contact, companyId: company.id, phone: number || null, source: item.source } }));
        const deal = await t.deal.create({
          data: {
            ...owned, name: item.company, stage: item.stage, closedAt: item.stage === 'won' ? new Date() : null, source: item.source, importKey: item.key,
            companyId: company.id, contactId: contact ? contact.id : null,
            ...(item.amount ? { amountMinor: toMinor(item.amount, item.currency) ?? refuse('INVALID_FIELD', 'amount', 'This currency has fewer decimals.'), currency: item.currency } : {})
          }
        });
        // What could not be carried over exactly is written down, not lost.
        const remarks = ['Imported from the AI4SMEs demo.'];
        if (item.stage === 'won') remarks.push('The demo did not record when it was won.');
        if (item.phone && !number) remarks.push(`Phone as written there: ${item.phone}`);
        if (item.city && company.city !== item.city) remarks.push(`Location as written there: ${item.city}`);
        await t.note.create({ data: { ...owned, kind: 'note', text: remarks.join('\n'), dealId: deal.id } });
        added += 1;
      }
      return { added, skipped: leads.length - added };
    });
  }

  /**
   * Invoices from the demo's data file. They were written there, so each arrives issued, with its number and date.
   * The demo recorded no tax and no due date, and that is said, not filled in.
   */
  @Post('demo-invoices')
  invoices(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'finance.manage');
      const { t, organizationId, userId } = work;
      const items = batch(body, 'invoices', invoice);
      const owned = { organizationId, createdById: userId };
      const { sellerName, taxName } = await settingsOf(work);
      const { name } = await t.organization.findFirstOrThrow({ select: { name: true } });
      const renumbered: { from: string; to: string }[] = [];
      let added = 0;
      for (const item of items) {
        if (await t.invoice.findFirst({ where: { organizationId, importKey: item.key }, select: { id: true } })) continue;
        const totalMinor = toMinor(item.amount, item.currency) || refuse('INVALID_FIELD', 'amount', 'Send an amount above zero, with no more decimals than the currency has.');
        if (item.paidOn && +item.paidOn > +utcToday() + 86_400_000) refuse('INVALID_FIELD', 'paidOn', 'The payment cannot be in the future.');

        // The demo could use a number twice, and it may be used here too. Then it is marked, never replaced silently.
        let number = item.number;
        for (let n = 2; await t.invoice.findFirst({ where: { organizationId, number }, select: { id: true } }); n += 1) number = `${item.number} (${n})`;
        if (number !== item.number) renumbered.push({ from: item.number, to: number });

        const valid = item.phone && phone(item.phone);
        const company = await companyFor(work, item.client, { phone: valid || null });
        if (item.phone && company.phone !== item.phone) await t.note.create({ data: { ...owned, kind: 'note', text: `Phone on the demo's invoice ${item.number}: ${item.phone}`, companyId: company.id } });

        const total = fromMinor(totalMinor, item.currency);
        const { id: invoiceId } = await t.invoice.create({
          data: {
            ...owned, importKey: item.key, number, issuedAt: new Date(), issuedOn: item.issuedOn, currency: item.currency, companyId: company.id, customerName: item.client,
            lines: [{ description: item.category ?? 'Not described in the demo', quantity: '1', unitPrice: total, taxRate: null, net: total }], taxes: [], netMinor: totalMinor, taxMinor: 0n, totalMinor,
            sellerName: sellerName ?? name, taxName,
            message: `Brought over from the AI4SMEs demo, which recorded no tax and no due date.${number === item.number ? '' : ` Its number there was ${item.number}.`}`
          }
        });
        if (item.paidOn) await t.payment.create({ data: { ...owned, invoiceId, amountMinor: totalMinor, paidOn: item.paidOn, method: 'other', reference: 'Marked as paid in the demo' } });
        added += 1;
      }
      return { added, skipped: items.length - added, renumbered };
    });
  }

  /** Campaigns from the demo's data file. Each was one text for one channel, so it becomes one post, as a draft without a day. */
  @Post('demo-campaigns')
  campaigns(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'content.manage');
      const { t, organizationId, userId } = work;
      const items = batch(body, 'campaigns', campaign);
      let added = 0;
      for (const { key, platform, text: words, savedOn } of items) {
        if (await t.post.findFirst({ where: { organizationId, importKey: key }, select: { id: true } })) continue;
        const [channel, format] = (Object.hasOwn(PLATFORMS, platform ?? '') && PLATFORMS[platform]) || ['other', 'other'];
        const start: string = words.split('\n').find((row: string) => row.trim()).trim();
        const direction = ['Brought over from the AI4SMEs demo, which posted nothing.', platform && `Channel as written there: ${platform}`, savedOn && `Saved there on ${savedOn.toISOString().slice(0, 10)}`].filter(Boolean).join('\n');
        await t.post.create({ data: { organizationId, createdById: userId, importKey: key, name: [...start].slice(0, 80).join(''), channel, format, text: words.replaceAll('\r\n', '\n'), direction } });
        added += 1;
      }
      return { added, skipped: items.length - added };
    });
  }

  /** Questions and answers from the demo's data file. Each arrives as a draft, because nobody here has checked it. */
  @Post('demo-faqs')
  questions(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'content.manage');
      const { t, organizationId, userId } = work;
      const items = batch(body, 'faqs', question);
      let added = 0;
      for (const { key, question: title, answer, category } of items) {
        if (await t.content.findFirst({ where: { organizationId, importKey: key }, select: { id: true } })) continue;
        await t.content.create({ data: { organizationId, createdById: userId, importKey: key, kind: 'question', title, body: answer.replaceAll('\r\n', '\n'), category } });
        added += 1;
      }
      return { added, skipped: items.length - added };
    });
  }
}
