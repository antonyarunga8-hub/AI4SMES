// Starts everything the server needs on a developer's own computer: a lasting database, then the server.
// With --app, the screens in apps/app start too.
// The data and its random passwords stay in apps/api/.local, which Git ignores. Delete that folder to start again.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCOUNTS, newPassword, prepareDatabase, startPostgres } from './postgres.js';

const folder = process.env.DEV_FOLDER ?? fileURLToPath(new URL('../.local/', import.meta.url));
const passwordFile = join(folder, 'passwords.json');
const data = join(folder, 'data');

await mkdir(folder, { recursive: true });
if (!existsSync(passwordFile)) {
  if (existsSync(data)) throw new Error(`The passwords for the database in ${folder} are missing. Restore passwords.json, or delete the folder to start again.`);
  const passwords = Object.fromEntries(['postgres', ...ACCOUNTS, 'secret'].map((name) => [name, newPassword()]));
  await writeFile(passwordFile, JSON.stringify(passwords, null, 2), { mode: 0o600 });
}
const passwords = JSON.parse(await readFile(passwordFile, 'utf8'));
// A first start that was interrupted leaves an unusable folder with no database in it.
if (existsSync(data) && !existsSync(join(data, 'global', 'pg_control'))) await rm(data, { recursive: true });

const screens = process.argv.includes('--app');
const postgres = await startPostgres(data, passwords.postgres);
let code = 1;
try {
  const { loginUrl, appUrl } = await prepareDatabase(postgres.url, 'ai4smes', passwords);
  const port = process.env.PORT ?? '3001';
  const programs = [spawn(process.execPath, [fileURLToPath(new URL('../dist/main.js', import.meta.url))], {
    stdio: 'inherit',
    env: { ...process.env, PORT: port, APP_URL: process.env.APP_URL ?? `http://localhost:${screens ? 3002 : port}`, AUTH_SECRET: passwords.secret, DATABASE_LOGIN_URL: loginUrl, DATABASE_APP_URL: appUrl }
  })];
  if (screens) {
    const app = fileURLToPath(new URL('../../app/', import.meta.url));
    const vite = join(createRequire(join(app, 'package.json')).resolve('vite/package.json'), '../bin/vite.js');
    programs.push(spawn(process.execPath, [vite], { cwd: app, stdio: 'inherit', env: { ...process.env, API_URL: `http://127.0.0.1:${port}` } }));
  }
  const stopAll = (signal) => programs.forEach((program) => program.kill(signal));
  // Ctrl+C reaches the programs too. When one ends, end the other, then stop the database.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stopAll(signal));
  const ended = programs.map((program) => new Promise((resolve) => program.once('exit', (exitCode) => resolve(exitCode ?? 0))));
  code = await Promise.race(ended);
  stopAll();
  await Promise.all(ended);
} finally {
  await postgres.stop();
}
process.exit(code);
