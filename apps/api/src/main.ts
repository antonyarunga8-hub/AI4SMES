import { createApp } from './app.js';
import { readConfig } from './config.js';
import { printMail } from './mail.js';

// Reachable only from this computer unless HOST is set.
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3001);

const app = await createApp(readConfig(process.env, printMail));
await app.listen(port, host);
console.log(`API listening on http://${host}:${port}`);
