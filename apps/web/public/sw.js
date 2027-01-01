// Service worker for AI4SMEs.
// Pages come from the network first, so a new release shows on the next visit.
// The last complete release is kept for use offline.
const CACHE_PREFIX = 'ai4smes-cache-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const PAGE = new URL('./index.html', self.location).href;
const ROOT = new URL('./', self.location).href;
const ASSETS = new URL('./assets/', self.location).href;
const OTHER_FILES = ['./manifest.json', './favicon.svg', './icon.svg'];

const findSaved = (request) => caches.match(request, { cacheName: CACHE_NAME });

// Other apps can share this origin, so only this app's caches are removed.
async function deleteOldCaches() {
  const old = (await caches.keys()).filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME);
  await Promise.all(old.map((key) => caches.delete(key)));
  return old;
}

// Stores a page only after every file it needs is stored, then drops the previous release's files.
async function saveRelease(response) {
  const html = await response.clone().text();
  const files = [...new Set(html.match(/assets\/[\w.-]+/g) || [])].map((path) => new URL(path, ROOT).href);
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(files.map(async (url) => {
    if (!(await cache.match(url))) await cache.add(url);
  }));
  await cache.put(PAGE, response);
  const stored = await cache.keys();
  await Promise.all(stored
    .filter(({ url }) => url.startsWith(ASSETS) && !files.includes(url))
    .map((request) => cache.delete(request)));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(OTHER_FILES);
    const page = await fetch(PAGE, { cache: 'no-cache' });
    if (!page.ok) throw new Error(`Page returned ${page.status}`);
    await saveRelease(page);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const old = await deleteOldCaches();
    await self.clients.claim();

    // Version 1 always opened the previous release, whose files may be gone. Reload those pages once.
    if (old.includes(`${CACHE_PREFIX}v1`)) {
      const pages = await self.clients.matchAll({ type: 'window' });
      pages.forEach((page) => page.navigate(page.url).catch(() => {}));
    }
  })());
});

async function openPage(event) {
  // Version 1 can recreate its cache while it is being replaced, so check again here.
  event.waitUntil(deleteOldCaches());
  try {
    const response = await fetch(event.request, { cache: 'no-cache' });
    if (response.ok) event.waitUntil(saveRelease(response.clone()).catch(() => {}));
    return response;
  } catch (error) {
    const saved = await findSaved(PAGE);
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  const address = url.origin + url.pathname;
  if (request.mode === 'navigate') {
    if (address === ROOT || address === PAGE) event.respondWith(openPage(event));
  } else if (address.startsWith(ASSETS)) {
    // Built file names change whenever their content changes, so a stored copy is always right.
    event.respondWith(findSaved(request).then((saved) => saved || fetch(request)));
  } else {
    event.respondWith(fetch(request).catch(async (error) => {
      const saved = await findSaved(request);
      if (saved) return saved;
      throw error;
    }));
  }
});
