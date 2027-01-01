// Stops a release if the build holds anything other than the website's own files.
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const folder = process.argv[2];
const required = ['index.html', '404.html', 'manifest.json', 'favicon.svg', 'favicon.ico', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'social-card.jpg', 'sw.js'];
const files = readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => !entry.isDirectory())
  .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));

const unexpected = files.filter((file) => !required.includes(file) && !/^assets\/[\w-]+\.(js|css)$/.test(file));
const missing = required.filter((file) => !files.includes(file));

console.log(files.sort().join('\n'));
if (unexpected.length || missing.length) {
  console.error(`Unexpected: ${unexpected.join(', ') || 'none'}. Missing: ${missing.join(', ') || 'none'}.`);
  process.exit(1);
}
