import type { IncomingMessage, ServerResponse } from 'node:http';
import { ConflictException, Controller, ForbiddenException, Get, Inject, Param, Req, Res } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { csvLine, present } from './crm.js';
import { storageUsed } from './files.js';
import { Workspace, type CurrentSession, type Work } from './workspace.js';
import { MOST_ENTRIES, Packed, Zip } from './zip.js';

type Row = Record<string, any>;
type Table = { model: string; order?: string; query?: object; shape?: (row: Row) => Row };

/**
 * Everything a business has saved. A test compares this with the database, so that no new table is forgotten.
 * Left out on purpose: logins, and open invitations, because their links let someone in.
 */
export const TABLES: Record<string, Table> = {
  business: { model: 'organization', query: { select: { id: true, name: true, countryCode: true, currency: true } } },
  members: { model: 'member', query: { select: { id: true, userId: true, role: true, createdAt: true, user: { select: { name: true, email: true } } } }, shape: ({ user, ...row }) => ({ ...row, ...user }) },
  companies: { model: 'company' },
  contacts: { model: 'contact' },
  deals: { model: 'deal' },
  tasks: { model: 'task' },
  history: { model: 'note' },
  documents: { model: 'document', query: { omit: { data: true } }, shape: (row) => ({ ...row, savedAs: pathOf('documents', row) }) },
  quotes: { model: 'offer' },
  invoices: { model: 'invoice' },
  'recurring-invoices': { model: 'recurringInvoice' },
  // A payment is always in the currency of its invoice.
  payments: { model: 'payment', query: { include: { invoice: { select: { currency: true } } } }, shape: ({ invoice, ...row }) => ({ ...row, currency: invoice.currency }) },
  'credit-notes': { model: 'creditNote' },
  expenses: { model: 'expense' },
  'invoice-settings': { model: 'financeSettings', order: 'organizationId' },
  letterhead: { model: 'letterhead', order: 'organizationId' },
  suppliers: { model: 'supplier' },
  purchases: { model: 'purchase' },
  'supplier-quotes': { model: 'quote' },
  deliveries: { model: 'delivery' },
  'purchase-budgets': { model: 'purchaseBudget' },
  texts: { model: 'content' },
  'text-versions': { model: 'contentVersion' },
  website: { model: 'site', order: 'organizationId' },
  'published-texts': { model: 'publication', order: 'contentId' },
  files: { model: 'file', query: { omit: { data: true } }, shape: (row) => ({ ...row, savedAs: pathOf('files', row) }) },
  campaigns: { model: 'campaign' },
  posts: { model: 'post' },
  plans: { model: 'plan' },
  automations: { model: 'automation' },
  'automatic-tasks': { model: 'automatedTask' },
  'activity-log': { model: 'auditEvent' }
};

const PAGE = 1000;
/** Enough for 100 MB over a slow connection. */
const LONGEST = 30 * 60_000;
const ENDINGS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };

/** A name that Windows, Mac and Linux all accept. The id keeps two files with the same name apart. */
function pathOf(folder: string, { id, name, type }: Row) {
  const words = [...String(name).replace(/\.(jpe?g|png|webp|pdf)$/i, '').replace(/[\p{C}<>:"/\\|?*]/gu, ' ').replace(/\s+/g, ' ')].slice(0, 60).join('').replace(/^[. ]+|[. ]+$/g, '');
  return `${folder}/${words || 'file'} ${id}.${ENDINGS[type] ?? 'bin'}`;
}

/** Reads one table to its end, into a file for spreadsheets and one with the exact values. */
async function pack({ t }: Work, { model, order = 'id', query, shape = (row) => row }: Table, seen: (row: Row) => void) {
  let count = 0;
  const [sheet, exact] = [new Packed(), new Packed()];
  let columns: string[] = [];
  for (let skip = 0; ; skip += PAGE) {
    // The database shows only rows of this business, and every row of it to its owner.
    const rows: Row[] = await (t as any)[model].findMany({ ...query, orderBy: { [order]: 'asc' }, skip, take: PAGE });
    let [lines, items] = ['', ''];
    for (const found of rows) {
      // Which record of the demo's file this was, so that it is not brought over twice after reading this back.
      const row = { ...present(shape(found)), ...('importKey' in found && { importKey: found.importKey }) };
      if (!count) [columns, lines, items] = [Object.keys(row), `\uFEFF${csvLine(Object.keys(row))}`, '['];
      lines += csvLine(columns.map((column) => (row[column] && typeof row[column] === 'object' && !(row[column] instanceof Date) ? JSON.stringify(row[column]) : row[column])));
      items += `${count ? ',' : ''}\n${JSON.stringify(row)}`;
      count += 1;
      seen(row);
    }
    await sheet.add(lines);
    await exact.add(items);
    if (rows.length < PAGE) break;
  }
  await exact.add('\n]\n');
  return { count, sheet: await sheet.end(), exact: await exact.end() };
}

const plain = (text: string) => `\uFEFF${text.replaceAll('\n', '\r\n')}`;
const about = (name: string, when: Date, counts: [string, number][]) => plain(`Everything that ${name.replace(/\s+/g, ' ')} has saved in AI4SMEs
Made on ${when.toISOString().slice(0, 16).replace('T', ' ')} UTC

spreadsheets  One file for each kind of record. Open them with Excel or another spreadsheet.
data          The same records as JSON, with the exact values, for other programs.
files         Images and PDFs of texts and posts.
documents     Papers of customers, suppliers and purchases.

The column "savedAs" in files.csv and documents.csv says which file belongs to which record.
Archived records are included. Times are in UTC.
Passwords and open invitations are not included.
An owner can read this file back into a new, empty business: Settings, "Your data". Keep it as it is for that.
Only the folders data, files and documents are read then, so changes in the spreadsheets do not count.

Keep it in a safe place. It contains personal data and amounts, and is not encrypted.

Records:
${counts.map(([kind, count]) => `${kind}: ${count}`).join('\n')}
`);

function needOwner({ role }: Work) {
  if (role !== 'owner') throw new ForbiddenException({ code: 'NOT_ALLOWED', message: 'Only an owner can download everything.' });
}

@Controller('api/v1/businesses/:business/everything')
export class EverythingController {
  /** The businesses whose download is on its way. Each one takes time and memory. */
  private readonly running = new Set<string>();

  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  private needRoom(business: string) {
    if (this.running.has(business) || this.running.size >= 3) throw new ConflictException({ code: 'DOWNLOAD_RUNNING', message: 'Another download is still running.' });
  }

  /** Whether a download can start now, and how large its files are. */
  @Get()
  look(@Session() session: CurrentSession, @Param('business') business: string) {
    return this.workspace.run(session, business, async (work) => {
      needOwner(work);
      this.needRoom(business);
      const where = { organizationId: work.organizationId };
      return { files: await work.t.file.count({ where }) + await work.t.document.count({ where }), size: await storageUsed(work) };
    });
  }

  /** One zip file with everything. */
  @Get('download')
  async download(@Session() session: CurrentSession, @Param('business') business: string, @Req() request: IncomingMessage, @Res() response: ServerResponse) {
    await this.workspace.run(session, business, async (work) => needOwner(work));
    if (request.method === 'HEAD') { response.writeHead(200).end(); return; }
    this.needRoom(business);
    this.running.add(business);
    let latest: NodeJS.Timeout | undefined;
    try {
      const when = new Date();
      const files: { model: 'file' | 'document'; id: string; savedAs: string }[] = [];
      let name = '';
      // All records as they are at one moment, so that an invoice and its payments fit together.
      const packed = await this.workspace.run(session, business, async (work) => {
        const { t, organizationId, userId } = work;
        needOwner(work);
        await t.auditEvent.create({ data: { organizationId, actorType: 'user', actorId: userId, action: 'organization.downloaded', entityType: 'organization', entityId: organizationId, changedFields: [] }, select: { id: true } });
        const done: [string, Awaited<ReturnType<typeof pack>>][] = [];
        for (const [kind, table] of Object.entries(TABLES)) {
          done.push([kind, await pack(work, table, (row) => {
            if (table.model === 'organization') name = row.name;
            if (table.model === 'file' || table.model === 'document') files.push({ model: table.model, id: row.id, savedAs: row.savedAs });
          })]);
          if (files.length + 100 > MOST_ENTRIES) throw new ConflictException({ code: 'TOO_MANY_FILES', message: 'There are too many files for one download.' });
        }
        return done.filter(([, { count }]) => count);
      }, { isolationLevel: 'RepeatableRead', timeout: 60_000 });

      response.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="ai4smes-${when.toISOString().slice(0, 10)}.zip"` });
      // Someone who stops listening, or listens very slowly, does not keep the next download waiting.
      response.setTimeout(60_000, () => response.destroy());
      latest = setTimeout(() => response.destroy(), LONGEST);
      const zip = new Zip(response, when);
      const note = async (path: string, text: string) => { const part = new Packed(); await part.add(text); await zip.add(path, await part.end()); };
      await note('README.txt', about(name, when, packed.map(([kind, { count }]) => [kind, count])));
      for (const [kind, { sheet, exact }] of packed) {
        await zip.add(`spreadsheets/${kind}.csv`, sheet);
        await zip.add(`data/${kind}.json`, exact);
      }
      const gone: string[] = [];
      for (const { model, id, savedAs } of files) {
        // Each in its own short visit to the database, which checks again that this person is still an owner.
        const found = await this.workspace.run(session, business, async (work) => {
          needOwner(work);
          return (work.t[model] as any).findFirst({ where: { organizationId: work.organizationId, id }, select: { data: true } }) as Promise<{ data: Uint8Array } | null>;
        });
        if (found) await zip.add(savedAs, found.data);
        else gone.push(savedAs);
      }
      if (gone.length) await note('not-included.txt', plain(`Someone deleted these while the download was running:\n${gone.join('\n')}\n`));
      await zip.end();
    } catch (error) {
      if (!response.headersSent) throw error;
      // Half a file must not look like a whole one. The browser says that the download failed.
      response.destroy();
    } finally {
      clearTimeout(latest);
      this.running.delete(business);
    }
  }
}
