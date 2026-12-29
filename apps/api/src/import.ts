import { Body, Controller, ForbiddenException, Inject, Param, Post } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { amount, asObject, currency, line, oneOf, phone, read, refuse, type Rules } from './input.js';
import { toMinor } from './money.js';
import { Workspace, isManager, type CurrentSession } from './workspace.js';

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

@Controller('api/v1/businesses/:business/import')
export class ImportController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /**
   * Leads from the demo's data file. Each becomes a company, a contact and a deal.
   * A batch is saved completely or not at all, and sending it again adds nothing twice.
   */
  @Post('demo-leads')
  leads(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    return this.workspace.run(session, business, async ({ t, role, organizationId, userId }) => {
      if (!isManager(role)) throw new ForbiddenException({ code: 'NOT_ALLOWED', message: 'Only owners and admins can import.' });
      const { leads } = asObject(body);
      if (!Array.isArray(leads) || !leads.length || leads.length > LARGEST_BATCH) return refuse('INVALID_BODY', 'leads', `Send 1 to ${LARGEST_BATCH} leads.`);
      const owned = { organizationId, createdById: userId };
      let added = 0;
      for (const item of leads.map((given) => read(asObject(given), lead, true))) {
        if (item.amount && !item.currency) refuse('MISSING_FIELD', 'currency', 'An amount needs a currency.');
        if (await t.deal.findFirst({ where: { organizationId, importKey: item.key }, select: { id: true } })) continue;

        const same = (name: string) => ({ equals: name.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const });
        const company = await t.company.findFirst({ where: { organizationId, archivedAt: null, name: same(item.company) }, orderBy: { id: 'asc' } })
          ?? await t.company.create({ data: { ...owned, name: item.company, city: item.city } });
        const number = item.phone && phone(item.phone);
        const contact = item.contact && (await t.contact.findFirst({ where: { organizationId, archivedAt: null, companyId: company.id, name: same(item.contact) } })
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
}
