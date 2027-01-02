import type { IncomingMessage, ServerResponse } from 'node:http';
import { Body, ConflictException, Controller, Get, Inject, Param, Put } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Session } from '@thallesp/nestjs-better-auth';
import { present } from './crm.js';
import type { Database } from './database.js';
import { filesIn, sendFile, type Sendable } from './files.js';
import type { publication, site } from './generated/client.js';
import { asObject, id, isId, line, read, refuse, text, type Rules } from './input.js';
import { Count } from './limit.js';
import { Workspace, need, type CurrentSession } from './workspace.js';

const LANGUAGES = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' });
export const address = (value: string) => (/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value) && value.length >= 3 && value.length <= 50 ? value : undefined);
export const language = (value: string) => (/^[a-z]{2,3}(-[A-Z]{2})?$/.test(value) && LANGUAGES.of(value) ? value : undefined);
const rules: Rules = {
  address: { check: address, required: true },
  name: { check: line(100), required: true },
  description: { check: text(500) },
  language: { check: language, required: true },
  homeId: { check: id }
};

/** The settings of a business's public website. */
@Controller('api/v1/businesses/:business/site')
export class SiteController {
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  @Get()
  current(@Session() session: CurrentSession, @Param('business') business: string) {
    return this.workspace.run(session, business, async ({ t, organizationId }) => {
      const found = await t.site.findUnique({ where: { organizationId } });
      return { site: found && present(found), published: await t.publication.count({ where: { organizationId } }) };
    });
  }

  /** Saves all settings. `online` opens or closes the whole website. */
  @Put()
  async save(@Session() session: CurrentSession, @Param('business') business: string, @Body() body: unknown) {
    try {
      return await this.workspace.run(session, business, async (work) => {
        need(work, 'content.manage');
        const { t, organizationId } = work;
        const { online, updatedAt, ...fields } = asObject(body);
        if (typeof online !== 'boolean') return refuse('INVALID_FIELD', 'online', 'Send true or false.');
        const { address, name, language, description = null, homeId = null } = read(fields, rules, true);
        if (homeId && !await t.content.findFirst({ where: { organizationId, id: homeId, kind: 'page' } })) refuse('INVALID_FIELD', 'homeId', 'This page does not exist.');
        const data = { address, name, language, description: description?.replaceAll('\r\n', '\n') ?? null, homeId, online };
        const before = await t.site.findUnique({ where: { organizationId } });
        if (!before) return present(await t.site.create({ data: { ...data, organizationId } }));
        const { count } = await t.site.updateMany({ where: { organizationId, updatedAt: new Date(typeof updatedAt === 'string' ? updatedAt : 0) }, data: { ...data, updatedAt: new Date(Math.max(Date.now(), +before.updatedAt + 1)) } });
        if (!count) throw new ConflictException({ code: 'CHANGED_MEANWHILE', message: 'Someone else changed this.' });
        return present(await t.site.findUniqueOrThrow({ where: { organizationId } }));
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') refuse('ADDRESS_TAKEN', 'address', 'Another website has this address.');
      throw error;
    }
  }
}

type Request = IncomingMessage & { ip?: string; path: string; query: Record<string, unknown> };
/** HTML that is safe to send. Everything else is escaped. */
class Html {
  constructor(readonly code: string) {}
}
type Part = string | number | null | undefined | false | Html | Part[];

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const code = (part: Part): string => {
  if (part instanceof Html) return part.code;
  if (Array.isArray(part)) return part.map(code).join('');
  return part === null || part === undefined || part === false ? '' : String(part).replace(/[&<>"']/g, (sign) => ESCAPES[sign]);
};
const html = (texts: TemplateStringsArray, ...parts: Part[]) => new Html(texts.reduce((all, text, n) => all + code(parts[n - 1]) + text));

const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s()]+|[0-9a-f-]{36})\)/g;
const IMAGE = /^!\[([^\]\n]*)\]\(([0-9a-f-]{36})\)\s*$/;

/** The files of the texts on one page. `at` is where visitors find them. */
type Files = { at: string; found: Map<string, { type: string; size: number; width: number | null; height: number | null }> };
const sizeOf = (bytes: number) => (bytes < 1_000_000 ? `${Math.ceil(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

/** Links are written as [words](https://address), or as [words](id) for a file. */
function words(given: string, files: Files): Part[] {
  const parts: Part[] = [];
  let end = 0;
  for (const match of given.matchAll(LINK)) {
    const file = files.found.get(match[2]);
    parts.push(given.slice(end, match.index));
    if (file) parts.push(html`<a href="${files.at}${match[2]}">${match[1]}</a> (${file.type === 'application/pdf' ? 'PDF' : 'image'}, ${sizeOf(file.size)})`);
    else if (match[2].startsWith('http')) parts.push(html`<a href="${match[2]}" rel="noopener noreferrer nofollow">${match[1]}</a>`);
    else parts.push(match[1]);
    end = match.index + match[0].length;
  }
  return [...parts, given.slice(end)];
}

/** The same rules as the preview in apps/app/src/blocks.jsx. */
function blocks(given: string, files: Files): Html[] {
  const found: { kind: string; lines: string[] }[] = [];
  let last = '';
  for (const row of given.split('\n')) {
    const kind = !row.trim() ? '' : row.startsWith('## ') ? 'heading' : row.startsWith('- ') ? 'list' : IMAGE.test(row) ? 'image' : 'paragraph';
    if (kind && (kind === 'heading' || kind === 'image' || kind !== last)) found.push({ kind, lines: [] });
    if (kind) found.at(-1)!.lines.push(kind === 'heading' ? row.slice(3) : kind === 'list' ? row.slice(2) : row);
    last = kind;
  }
  return found.map(({ kind, lines }) => {
    if (kind === 'heading') return html`<h2 dir="auto">${words(lines[0], files)}</h2>`;
    if (kind === 'image') {
      const [, description, fileId] = lines[0].match(IMAGE)!;
      const file = files.found.get(fileId);
      if (!file) return html``;
      if (!file.width) return html`<p dir="auto">${words(`[${description || 'PDF'}](${fileId})`, files)}</p>`;
      return html`<p><img src="${files.at}${fileId}" alt="${description}" width="${file.width}" height="${file.height}" loading="lazy"></p>`;
    }
    if (kind === 'list') return html`<ul dir="auto">${lines.map((item) => html`<li>${words(item, files)}</li>`)}</ul>`;
    return html`<p dir="auto">${words(lines.join('\n'), files)}</p>`;
  });
}

const STYLE = `:root{color-scheme:light dark;--text:#0f172a;--muted:#475569;--line:#e2e8f0;--back:#fff;--link:#065f46}
@media (prefers-color-scheme:dark){:root{--text:#f1f5f9;--muted:#94a3b8;--line:#1e293b;--back:#0a0e17;--link:#34d399}}
*{box-sizing:border-box}
body{margin:0;background:var(--back);color:var(--text);font:1.0625rem/1.65 system-ui,sans-serif;overflow-wrap:anywhere}
header,main,footer{max-width:46rem;margin:0 auto;padding:1.25rem}
header{display:flex;flex-wrap:wrap;gap:.5rem 1.5rem;align-items:baseline;border-bottom:1px solid var(--line)}
header .name{font-size:1.25rem;font-weight:700;color:var(--text);text-decoration:none}
nav{display:flex;flex-wrap:wrap;gap:0 1.25rem}
nav a{padding:.6rem 0}
nav a[aria-current]{color:var(--text);font-weight:700;text-decoration:none}
a{color:var(--link)}
a:focus-visible{outline:2px solid var(--link);outline-offset:3px}
h1{font-size:2rem;line-height:1.2;margin:1.5rem 0 .75rem}
h2{font-size:1.375rem;line-height:1.3;margin:2rem 0 .5rem}
p,main li{white-space:pre-line}
img{display:block;max-width:100%;height:auto;border-radius:.75rem}
.lead{font-size:1.25rem;color:var(--muted)}
.muted,footer{color:var(--muted);font-size:.9375rem}
.list{list-style:none;padding:0}
.list li{padding:1rem 0;border-bottom:1px solid var(--line);white-space:normal}
.list a{font-size:1.125rem;font-weight:600}
.list p{margin:.25rem 0 0}
.test{background:#fffbeb;color:#451a03;padding:.6rem 1.25rem;margin:0;text-align:center;font-size:.9375rem}
footer{border-top:1px solid var(--line);margin-top:3rem}`;
const STYLE_ADDRESS = '/site/-/style.css';
const PER_PAGE = 20;
const day = (date: Date, language: string) => new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' }).format(date);

type Page = { title: string; description?: string | null; here?: string; content: Part; status?: number };

/** One complete page. The words around the texts are English for now, and marked as such. */
function layout(shop: site | null, pages: { title: string; slug: string | null }[], { title, description, here, content }: Page): string {
  const link = (to: string, label: string, language?: string) => html`<a href="/site/${shop!.address}${to}"${here === to && html` aria-current="page"`}${language && html` lang="${language}"`}>${label}</a>`;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}${shop && title !== shop.name && ` | ${shop.name}`}</title>
${description && html`<meta name="description" content="${description}">
`}<link rel="stylesheet" href="${STYLE_ADDRESS}">
</head>
<body>
<p class="test"><strong>Test site.</strong> The texts here are invented.</p>
${shop && html`<header><a class="name" dir="auto" href="/site/${shop.address}">${shop.name}</a><nav aria-label="Main">${pages.map((page) => link(`/${encodeURIComponent(page.slug!)}`, page.title, shop.language))}${link('/articles', 'Articles')}${link('/questions', 'Questions')}</nav></header>
`}<main>${content}</main>
${shop && html`<footer dir="auto">${shop.name}</footer>
`}</body>
</html>
`.code;
}

const missing: Page = { title: 'Page not found', status: 404, content: html`<h1>Page not found</h1><p>This page does not exist, or it is not online any more.</p>` };

/** Finds what a visitor asked for. The database shows visitors only what open websites have published. */
async function visit(database: Database, path: string, query: Record<string, unknown>): Promise<{ status: number; body: string; file?: Sendable }> {
  const [address = '', slug = '', ...more] = path.split('/').slice(2).filter((part, n, all) => part || n < all.length - 1);
  const shop = /^[a-z0-9-]{3,50}$/.test(address) ? await database.site.findFirst({ where: { address, online: true } }) : null;
  const answer = (page: Page, menu: { title: string; slug: string | null }[] = []) => ({ status: page.status ?? 200, body: layout(shop, menu, page) });
  if (!shop) return answer(missing);

  const { organizationId, language } = shop;
  // No text can have this address.
  if (slug === '-' && more.length === 1 && isId(more[0])) {
    const where = { organizationId, id: more[0] };
    const file = await database.file.findFirst({ where, select: { id: true, name: true, type: true } });
    return { status: 404, body: '', ...(file && { file: { ...file, load: async () => (await database.file.findFirst({ where, select: { data: true } }))?.data } }) };
  }
  const filesOf = async (...texts: string[]): Promise<Files> => {
    const ids = filesIn(texts.join('\n'));
    const found = ids.length ? await database.file.findMany({ where: { organizationId, id: { in: ids } }, select: { id: true, type: true, size: true, width: true, height: true } }) : [];
    return { at: `/site/${address}/-/`, found: new Map(found.map((file) => [file.id, file])) };
  };
  const menu = await database.publication.findMany({ where: { organizationId, kind: 'page', contentId: { not: shop.homeId ?? undefined } }, select: { title: true, slug: true }, orderBy: { firstPublishedAt: 'asc' }, take: 20 });
  if (more.length) return answer(missing, menu);
  const show = async (item: publication, here: string): Promise<Page> => ({
    title: item.searchTitle ?? item.title, description: item.searchDescription ?? item.summary, here,
    content: html`<article lang="${language}"><h1 dir="auto">${item.title}</h1>${item.kind === 'article' && html`<p class="muted">${day(item.firstPublishedAt, language)}</p>`}${item.summary && html`<p class="lead" dir="auto">${item.summary}</p>`}${blocks(item.body, await filesOf(item.body))}</article>`
  });
  const articles = async (page: number, size: number) => {
    const where = { organizationId, kind: 'article' };
    const found = await database.publication.findMany({ where, select: { title: true, slug: true, summary: true, firstPublishedAt: true }, orderBy: [{ firstPublishedAt: 'desc' }, { contentId: 'desc' }], skip: (page - 1) * size, take: size + 1 });
    return {
      more: found.length > size,
      list: found.length > 0 && html`<ul class="list" lang="${language}">${found.slice(0, size).map((item) => html`<li><a dir="auto" href="/site/${address}/${encodeURIComponent(item.slug!)}">${item.title}</a><p class="muted">${day(item.firstPublishedAt, language)}</p>${item.summary && html`<p dir="auto">${item.summary}</p>`}</li>`)}</ul>`
    };
  };

  if (!slug) {
    const home = shop.homeId && await database.publication.findFirst({ where: { organizationId, contentId: shop.homeId } });
    const { list } = await articles(1, 5);
    const start: Page = home ? await show(home, '') : { title: shop.name, description: shop.description, here: '', content: html`<h1 dir="auto">${shop.name}</h1>${shop.description && html`<p class="lead" dir="auto" lang="${language}">${shop.description}</p>`}` };
    return answer({ ...start, content: html`${start.content}${list && html`<h2>New articles</h2>${list}`}${!home && !list && !menu.length && html`<p>Nothing is published here yet.</p>`}` }, menu);
  }
  if (slug === 'articles') {
    const page = Math.min(Math.max(Number.parseInt(String(query.page ?? 1), 10) || 1, 1), 1000);
    const { list, more: older } = await articles(page, PER_PAGE);
    return answer({ title: 'Articles', here: '/articles', content: html`<h1>Articles</h1>${list || html`<p>No articles ${page > 1 ? 'on this page' : 'yet'}.</p>`}<p>${page > 1 && html`<a href="?page=${page - 1}">Newer articles</a> `}${older && html`<a href="?page=${page + 1}">Older articles</a>`}</p>` }, menu);
  }
  if (slug === 'questions') {
    const found = await database.publication.findMany({ where: { organizationId, kind: 'question' }, orderBy: [{ category: { sort: 'asc', nulls: 'first' } }, { firstPublishedAt: 'asc' }], take: 200 });
    const files = await filesOf(...found.map((item) => item.body));
    return answer({ title: 'Questions', here: '/questions', content: html`<h1>Questions</h1>${found.length ? html`<div lang="${language}">${found.map((item) => html`<section><h2 dir="auto">${item.title}</h2>${item.category && html`<p class="muted" dir="auto">${item.category}</p>`}${blocks(item.body, files)}</section>`)}</div>` : html`<p>No questions yet.</p>`}` }, menu);
  }
  const item = slug.length <= 100 && !slug.includes('\0') && await database.publication.findFirst({ where: { organizationId, slug: slug.normalize() } });
  return answer(item ? await show(item, `/${encodeURIComponent(item.slug!)}`) : missing, menu);
}

/** The public websites. They are plain pages without scripts, cookies or requests to anyone else. */
export function deliverSites(app: NestExpressApplication, database: Database) {
  const visitors = new Count();
  app.use((request: Request, response: ServerResponse, next: () => void) => {
    if (!/^\/site(\/|$)/.test(request.path)) return next();
    const send = (status: number, type: string, body: string, headers: Record<string, string | number> = {}) => {
      response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache', 'content-length': Buffer.byteLength(body), ...headers });
      response.end(request.method === 'HEAD' ? undefined : body);
    };
    if (!['GET', 'HEAD'].includes(request.method ?? '')) return send(405, 'text/plain', 'Only reading is possible here.', { allow: 'GET, HEAD' });
    if (request.path === STYLE_ADDRESS) return send(200, 'text/css', STYLE, { 'cache-control': 'public, max-age=300' });
    const wait = visitors.add(request.ip ?? '');
    if (wait) return send(429, 'text/plain', 'Too many requests. Wait a minute, then try again.', { 'retry-after': wait });
    let path: string;
    try {
      path = decodeURIComponent(request.path);
    } catch {
      return send(404, 'text/html', layout(null, [], missing));
    }
    visit(database, path, request.query).then(({ status, body, file }) => (file ? sendFile(request, response, file) : body ? send(status, 'text/html', body) : send(status, 'text/plain', 'This file does not exist.'))).catch((error: Error) => {
      console.error(`A website page failed: ${error.message}`);
      if (!response.headersSent) send(500, 'text/plain', 'Something went wrong on our side. Please try again.');
    });
  });
}
