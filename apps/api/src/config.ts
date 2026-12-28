import { fileURLToPath } from 'node:url';
import { resend, type Send } from './mail.js';

export type Config = {
  /** The one address people use. Requests from any other website cannot change data. */
  appUrl: string;
  secret: string;
  loginDatabaseUrl: string;
  appDatabaseUrl: string;
  /** How many of our own proxies stand in front of the server. 0 means none, so forwarded addresses are ignored. */
  proxies: number;
  send: Send;
  /** The only email addresses that can register, be invited or receive email. Without a list, everyone can. */
  testers?: ReadonlySet<string>;
  /** The folder with the built screens. Without it, the server answers only under /api. */
  screens?: string;
};

/** Reads the settings, and stops with a clear message if one is missing or unsafe. */
export function readConfig(env: NodeJS.ProcessEnv, printMail: Send): Config {
  const need = (name: string, help = 'On your own computer, start the server with "npm run dev:api".') => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`${name} is not set. ${help}`);
    return value;
  };
  const appUrl = new URL(need('APP_URL'));
  const local = appUrl.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(appUrl.hostname);
  if (!local && appUrl.protocol !== 'https:') throw new Error('APP_URL must start with https://, except on your own computer.');
  // Without an email service, login links are printed. That is allowed only on a developer's own computer.
  if (local && env.NODE_ENV === 'production') throw new Error('APP_URL is an address on your own computer, but NODE_ENV says this is a live server.');

  const secret = need('AUTH_SECRET');
  if (secret.length < 32) throw new Error('AUTH_SECRET must have at least 32 characters.');
  const proxies = Number(local ? env.PROXIES ?? 0 : need('PROXIES', 'Set it to the number of proxies in front of the server.'));
  if (!Number.isInteger(proxies) || proxies < 0) throw new Error('PROXIES must be a whole number, 0 or more.');
  const base = { appUrl: appUrl.origin, secret, loginDatabaseUrl: need('DATABASE_LOGIN_URL'), appDatabaseUrl: need('DATABASE_APP_URL'), proxies };
  if (local) return { ...base, send: printMail };

  const live = 'A live server needs it.';
  const testers = need('TESTERS', 'List the email addresses that may register, separated by commas.').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean);
  // The address itself is not shown, because this message ends up in the host's logs.
  if (!testers.length) throw new Error('TESTERS must contain at least one email address.');
  testers.forEach((email, i) => { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(`TESTERS: entry ${i + 1} is not an email address.`); });
  return {
    ...base,
    send: resend(need('RESEND_API_KEY', live), need('MAIL_FROM', live)),
    testers: new Set(testers),
    screens: fileURLToPath(new URL('../../app/dist/', import.meta.url))
  };
}
