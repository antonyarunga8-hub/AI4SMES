// npm run db:setup
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Stop, setUp } from './hosted.js';

console.log('This prepares a database at a hosting company.\nPaste its external address and press Enter. It contains a password, so it is not shown.\n');
const nowhere = new Writable({ write: (_chunk, _encoding, done) => done() });
const input = createInterface({ input: process.stdin, output: nowhere, terminal: process.stdin.isTTY });
input.on('SIGINT', () => process.exit(1));
const address = await input.question('');
input.close();

try {
  const { file } = await setUp(address, fileURLToPath(new URL('../.hosted', import.meta.url)), (line) => console.log(line));
  console.log(`\nDONE. The server's private settings are in this file. Never share it or paste it into a chat:\n${file}`);
} catch (error) {
  console.log(`\nSTOPPED. ${error instanceof Stop ? error.message : `Something unexpected happened (${error.code ?? error.name}).`}`);
  process.exitCode = 1;
}
