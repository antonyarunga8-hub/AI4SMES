import type { IncomingMessage, ServerResponse } from 'node:http';
import { ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, Post, Query, Req, Res } from '@nestjs/common';
import { Session } from '@thallesp/nestjs-better-auth';
import { present } from './crm.js';
import type { Prisma } from './generated/client.js';
import { isId, line, read, refuse, text } from './input.js';
import { Workspace, can, need, type CurrentSession, type Work } from './workspace.js';

/** The database enforces both limits too. */
export const LARGEST_FILE = 5_000_000;
export const STORAGE = 100_000_000;
const PAGE = 24;
/** Unpacked, a small file can still fill the memory of a visitor's phone. */
const LONGEST_SIDE = 5000;

export type Checked = { type: string; data: Buffer; width: number | null; height: number | null };

const isPicture = (width: number, height: number) => width > 0 && height > 0 && width <= LONGEST_SIDE && height <= LONGEST_SIDE;

/** Copies a JPEG without what cameras hide in it, such as the place where a photo was taken. */
function jpeg(given: Buffer): Checked | null {
  const kept = [given.subarray(0, 2)];
  let [at, width, height, drawn] = [2, 0, 0, false];
  while (at + 2 <= given.length && given[at] === 0xff) {
    const marker = given[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd9) {
      kept.push(given.subarray(at, at + 2));
      return drawn && isPicture(width, height) ? { type: 'image/jpeg', data: Buffer.concat(kept), width, height } : null;
    }
    if (at + 4 > given.length) return null;
    let end = at + 2 + given.readUInt16BE(at + 2);
    if (end < at + 4 || end > given.length) return null;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame && end >= at + 9) [height, width] = [given.readUInt16BE(at + 5), given.readUInt16BE(at + 7)];
    if (marker === 0xda) {
      drawn = true;
      // The picture itself follows, until a marker that is neither data nor a restart.
      while (end + 1 < given.length && !(given[end] === 0xff && given[end + 1] !== 0 && !(given[end + 1] >= 0xd0 && given[end + 1] <= 0xd7))) end += 1;
    }
    // Of the extra parts, only the colour profile and Adobe's colour mark change how it looks.
    const isExtra = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    const matters = marker === 0xee || (marker === 0xe2 && given.toString('latin1', at + 4, at + 15) === 'ICC_PROFILE');
    if (!isExtra || matters) kept.push(given.subarray(at, end));
    at = end;
  }
  return null;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_PARTS = ['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs'];

/** Copies a PNG with only the parts that make up the picture. */
function png(given: Buffer): Checked | null {
  if (given.length < 33 || given.toString('latin1', 12, 16) !== 'IHDR') return null;
  const [width, height] = [given.readUInt32BE(16), given.readUInt32BE(20)];
  const kept = [given.subarray(0, 8)];
  let drawn = false;
  for (let at = 8; at + 12 <= given.length;) {
    const end = at + 12 + given.readUInt32BE(at);
    const part = given.toString('latin1', at + 4, at + 8);
    if (end > given.length) return null;
    if (PNG_PARTS.includes(part)) kept.push(given.subarray(at, end));
    if (part === 'IDAT') drawn = true;
    if (part === 'IEND') return drawn && isPicture(width, height) ? { type: 'image/png', data: Buffer.concat(kept), width, height } : null;
    at = end;
  }
  return null;
}

/** Finds out what a file really is. Its name and what the sender says about it do not count. */
export function check(given: Buffer): Checked | null {
  if (given[0] === 0xff && given[1] === 0xd8) return jpeg(given);
  if (given.subarray(0, 8).equals(PNG)) return png(given);
  if (/^%PDF-[12]\.\d/.test(given.toString('latin1', 0, 8)) && given.subarray(-1024).includes('%%EOF')) return { type: 'application/pdf', data: given, width: null, height: null };
  return null;
}

const FILE_ID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
/** The files a text shows: ![description](id) for an image, [words](id) for a link. */
export const filesIn = (body: string) => [...new Set([...body.matchAll(new RegExp(`\\]\\((${FILE_ID})\\)`, 'g'))].map((match) => match[1]))];

export type Sendable = { id: string; name: string; type: string; load: () => Promise<Uint8Array | undefined> };

/** Sends a file. The browser keeps a copy, but asks each time whether it may still show it. */
export async function sendFile(request: IncomingMessage, response: ServerResponse, { id, name, type, load }: Sendable) {
  const headers = { etag: `"${id}"`, 'cache-control': 'private, no-cache', 'content-security-policy': "default-src 'none'; sandbox" };
  if (request.headers['if-none-match'] === headers.etag) { response.writeHead(304, headers).end(); return; }
  const data = await load();
  if (!data) { response.writeHead(404, { 'cache-control': 'no-store' }).end(); return; }
  // A PDF is saved instead of opened here, because it can contain scripts and forms.
  const place = type === 'application/pdf' ? 'attachment' : 'inline';
  const safe = encodeURIComponent(name).replace(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);
  response.writeHead(200, { ...headers, 'content-type': type, 'content-length': data.length, 'content-disposition': `${place}; filename*=UTF-8''${safe}` });
  response.end(request.method === 'HEAD' ? undefined : data);
}

/** Reads a file that was sent as it is. The bytes decide what it is. */
export async function receive(request: IncomingMessage): Promise<Checked> {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return check(Buffer.concat(parts)) ?? refuse('NOT_A_FILE', 'file', 'Send a complete JPEG, PNG or PDF file.');
}

/** Files and documents share the storage of a business. */
export async function storageUsed({ t, organizationId }: Work) {
  const query = { where: { organizationId }, _sum: { size: true } } as const;
  return ((await t.file.aggregate(query))._sum.size ?? 0) + ((await t.document.aggregate(query))._sum.size ?? 0);
}
export async function needSpace(work: Work, size: number) {
  if (await storageUsed(work) + size > STORAGE) throw new ConflictException({ code: 'STORAGE_FULL', message: 'The storage of this business is full.' });
}

const withoutData = { data: true } as const;

async function find({ t, organizationId }: Work, fileId: string) {
  const found = isId(fileId) && await t.file.findFirst({ where: { organizationId, id: fileId }, omit: withoutData });
  if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This file does not exist.' });
  return found;
}

/** The texts that show a file now, in their current or published version. */
const usedIn = ({ t, organizationId }: Work, fileId: string) => t.content.findMany({
  where: { organizationId, OR: [{ body: { contains: fileId } }, { publication: { is: { body: { contains: fileId } } } }] },
  select: { id: true, title: true }, orderBy: { id: 'asc' }, take: 50
});

/** The posts that show an image. A posted one keeps it, because it says what went out. */
const postsWith = ({ t, organizationId }: Work, fileId: string) => t.post.findMany({ where: { organizationId, images: { has: fileId } }, select: { id: true, name: true }, orderBy: { id: 'asc' }, take: 50 });

@Controller('api/v1/businesses/:business/files')
export class FileController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  @Get()
  list(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>) {
    return this.workspace.run(session, business, async (work) => {
      const { t, organizationId } = work;
      const page = Math.min(Math.max(Number.parseInt(String(query.page ?? 1), 10) || 1, 1), 10_000);
      const words = typeof query.search === 'string' ? query.search.trim().slice(0, 100).replaceAll('\0', '') : '';
      const has = { contains: words.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
      const where: Prisma.fileWhereInput = { organizationId, ...(query.images === '1' && { type: { not: 'application/pdf' } }), ...(words && { OR: [{ name: has }, { description: has }] }) };
      const items = await t.file.findMany({ where, omit: withoutData, orderBy: { id: 'desc' }, skip: (page - 1) * PAGE, take: PAGE });
      return { items: present(items), total: await t.file.count({ where }), page, pageSize: PAGE, used: await storageUsed(work), storage: STORAGE };
    });
  }

  @Get(':id')
  one(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') fileId: string) {
    return this.workspace.run(session, business, async (work) => {
      const found = await find(work, fileId);
      return { ...present(found), usedIn: await usedIn(work, found.id), posts: await postsWith(work, found.id) };
    });
  }

  @Get(':id/data')
  async data(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') fileId: string, @Req() request: IncomingMessage, @Res() response: ServerResponse) {
    const { id, name, type } = await this.workspace.run(session, business, (work) => find(work, fileId));
    const load = () => this.workspace.run(session, business, async ({ t, organizationId }) => (await t.file.findFirst({ where: { organizationId, id }, select: { data: true } }))?.data);
    await sendFile(request, response, { id, name, type, load });
  }

  /** The body is the file itself. Its name and description are in the address. */
  @Post()
  async add(@Session() session: CurrentSession, @Param('business') business: string, @Query() query: Record<string, unknown>, @Req() request: IncomingMessage) {
    // Nobody can make the server read a file they may not add.
    await this.workspace.run(session, business, async (work) => need(work, 'records.write'));
    const { name, description = null } = read(query, { name: { check: line(200), required: true }, description: { check: text(500) } }, true);
    const checked = await receive(request);
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      const { t, organizationId, userId } = work;
      await needSpace(work, checked.data.length);
      const data = { ...checked, data: new Uint8Array(checked.data), size: checked.data.length, name, description, organizationId, createdById: userId };
      return present(await t.file.create({ data, omit: withoutData }));
    });
  }

  /** Deletes a file for good, unless a text or post still shows it. */
  @Delete(':id')
  remove(@Session() session: CurrentSession, @Param('business') business: string, @Param('id') fileId: string) {
    return this.workspace.run(session, business, async (work) => {
      need(work, 'records.write');
      const { id, createdById } = await find(work, fileId);
      if (createdById !== work.userId && !can(work, 'content.manage')) need(work, 'content.manage', 'Your role lets you delete only what you added.');
      if ((await usedIn(work, id)).length || (await postsWith(work, id)).length) throw new ConflictException({ code: 'FILE_IN_USE', message: 'A text or post still shows this file.' });
      await work.t.file.delete({ where: { id }, select: { id: true } });
      return { id };
    });
  }
}
