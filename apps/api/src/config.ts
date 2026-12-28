import type { Send } from './mail.js';

export type Config = {
  /** The one address people use. Requests from any other website cannot change data. */
  appUrl: string;
  secret: string;
  loginDatabaseUrl: string;
  appDatabaseUrl: string;
  /** How many of our own proxies stand in front of the server. 0 means none, so forwarded addresses are ignored. */
  proxies: number;
  send: Send;
};

/** Reads the settings, and stops with a clear message if one is missing or unsafe. */
export function readConfig(env: NodeJS.ProcessEnv, printMail: Send): Config {
  const need = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set. On your own computer, start the server with "npm run dev:api".`);
    return value;
  };
  const appUrl = new URL(need('APP_URL'));
  // Printed messages contain login links, so they are allowed only on a developer's own computer.
  if (env.NODE_ENV === 'production' || !['localhost', '127.0.0.1'].includes(appUrl.hostname)) {
    throw new Error('No email service is connected yet, so the server only runs on your own computer.');
  }
  const secret = need('AUTH_SECRET');
  if (secret.length < 32) throw new Error('AUTH_SECRET must have at least 32 characters.');
  const proxies = Number(env.PROXIES ?? 0);
  if (!Number.isInteger(proxies) || proxies < 0) throw new Error('PROXIES must be a whole number, 0 or more.');
  return { appUrl: appUrl.origin, secret, loginDatabaseUrl: need('DATABASE_LOGIN_URL'), appDatabaseUrl: need('DATABASE_APP_URL'), proxies, send: printMail };
}
