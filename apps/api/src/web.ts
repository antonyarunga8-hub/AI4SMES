import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { VISITOR_ADDRESS } from './auth.js';
import type { Config } from './config.js';
import { LARGEST_FILE } from './files.js';
import { LARGEST_LIST } from './lists.js';
import { LARGEST_DOWNLOAD } from './read-back.js';

type Request = IncomingMessage & { ip?: string; path: string; protocol: string; host?: string };

const HEADERS = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=()',
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'x-robots-tag': 'noindex, nofollow'
};
/** Far more than any form needs. */
const LARGEST_REQUEST = 100_000;
/** Only here does someone send a whole file. */
const FILES = /^\/api\/v1\/businesses\/[^/]+\/(files|documents)$/;
/** Only here does someone send a long list. */
const LISTS = /^\/api\/v1\/businesses\/[^/]+\/import\/(companies|contacts)(\/check)?$/;

/** Only here does someone send a whole business. */
const DOWNLOADS = /^\/api\/v1\/businesses\/[^/]+\/everything\/read(\/check)?$/;
const LONGEST_REQUEST = 5 * 60_000;

/** Rules for every request, before it reaches the login library or our own pages. */
export function protect(app: NestExpressApplication, { appUrl, proxies }: Config) {
  const live = appUrl.startsWith('https:');
  app.disable('x-powered-by');
  app.set('trust proxy', proxies);
  app.use((request: Request, response: ServerResponse, next: () => void) => {
    for (const [name, value] of Object.entries(HEADERS)) response.setHeader(name, value);
    if (live) response.setHeader('strict-transport-security', 'max-age=2592000');
    const api = /^\/api(\/|$)/i.test(request.path);
    if (api) response.setHeader('cache-control', 'no-store');
    const refuse = (status: number, message: string) => {
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ message }));
    };

    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method ?? '')) {
      // The host also answers on an address of its own. The host's own health check arrives without ours.
      if (live && request.path !== '/api/health' && `${request.protocol}://${request.host}` !== appUrl) {
        // Joined as text, so that no address can lead to another website.
        response.writeHead(308, { location: appUrl + (request.url?.startsWith('/') ? request.url : '/') }).end();
        return;
      }
    } else {
      // The login library protects only its own pages. This covers every page.
      if (request.headers.origin !== appUrl) return refuse(403, 'This request came from another website.');
      const download = DOWNLOADS.test(request.path);
      const largest = download ? LARGEST_DOWNLOAD : FILES.test(request.path) ? LARGEST_FILE : LISTS.test(request.path) ? LARGEST_LIST : LARGEST_REQUEST;
      if (!(Number(request.headers['content-length'] ?? NaN) <= largest)) return refuse(413, 'This request is too large.');
      if (!download) {
        const late = setTimeout(() => { if (!request.complete) request.destroy(); }, LONGEST_REQUEST);
        response.on('close', () => clearTimeout(late));
      }
    }
    request.headers[VISITOR_ADDRESS] = request.ip ?? '';
    next();
  });
}

/** Delivers the built screens. Every address outside /api and /assets is a screen. */
export function deliverScreens(app: NestExpressApplication, folder: string) {
  let page: Buffer;
  try {
    page = readFileSync(join(folder, 'index.html'));
  } catch {
    throw new Error('The screens are not built. Run "npm run build" first.');
  }
  app.useStaticAssets(folder, {
    index: false,
    redirect: false,
    // The names of these files change with their contents.
    setHeaders: (response: ServerResponse, path: string) => {
      response.setHeader('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
    }
  });
  app.use((request: Request, response: ServerResponse, next: () => void) => {
    if (!['GET', 'HEAD'].includes(request.method ?? '') || /^\/(api|assets)(\/|$)/i.test(request.path)) return next();
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'content-length': page.length }).end(request.method === 'HEAD' ? undefined : page);
  });
}
