import { AsyncLocalStorage } from 'node:async_hooks';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError } from 'better-auth/api';
import { organization } from 'better-auth/plugins';
import { adminAc, memberAc, ownerAc } from 'better-auth/plugins/organization/access';
import { ROLES } from './access.js';
import type { Config } from './config.js';
import type { Database, Transaction } from './database.js';
import type { Message } from './mail.js';
import { CURRENCIES } from './money.js';

/** Set by our own server on every request, so a visitor cannot choose it. */
export const VISITOR_ADDRESS = 'x-ai4smes-visitor';

const DAY = 60 * 60 * 24;
const COUNTRIES = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });

const refuse = (code: string, message: string): never => {
  throw new APIError('BAD_REQUEST', { code, message });
};
const checkRole = (role: unknown) => {
  if (!ROLES.includes(String(role))) refuse('INVALID_ROLE', `The role must be one of these: ${ROLES.join(', ')}.`);
};
const checkName = (name: unknown) => {
  if (typeof name !== 'string' || !name.trim() || name.length > 100) refuse('INVALID_NAME', 'The business needs a name of up to 100 characters.');
};

const checkCountry = (code: unknown) => {
  if (!/^[A-Z]{2}$/.test(String(code)) || !COUNTRIES.of(String(code))) refuse('INVALID_COUNTRY', 'Choose a country, for example DE.');
};
const checkCurrency = (code: unknown) => {
  if (!CURRENCIES.has(String(code))) refuse('INVALID_CURRENCY', 'Choose a currency, for example EUR.');
};

/** The change being made to a business, if any: its transaction, and the messages to send once it is saved. */
const change = new AsyncLocalStorage<{ transaction: Transaction; messages: Message[] }>();

/**
 * The login library's connection. It starts its own transactions and sometimes reaches past them,
 * so during a change it always gets the change's own transaction.
 */
const forLibrary = (database: Database) =>
  new Proxy(database, {
    get(target, key) {
      const transaction = change.getStore()?.transaction;
      if (!transaction) return Reflect.get(target, key, target);
      if (key === '$transaction') return (work: (t: Transaction) => Promise<unknown>) => work(transaction);
      return Reflect.get(transaction, key, transaction);
    }
  });

class Refused extends Error {
  constructor(readonly response: Response) {
    super();
  }
}

export function createAuth(database: Database, { appUrl, secret, send, testers }: Pick<Config, 'appUrl' | 'secret' | 'send' | 'testers'>) {
  const isTester = (email: string) => !testers || testers.has(email.toLowerCase());
  const checkTester = (email: string) => {
    if (!isTester(email)) refuse('NOT_A_TESTER', 'Only email addresses on the test list can be used.');
  };
  // Nobody waits for this: a slower answer would show that an address has an account.
  const deliver = (message: Message) => {
    if (isTester(message.to)) send(message).catch((error: Error) => console.error(`An email could not be sent: ${error.message}`));
  };
  // During a change, a message waits until the change is really saved.
  const sendLater = async (message: Message) => {
    const messages = change.getStore()?.messages;
    if (messages) messages.push(message);
    else deliver(message);
  };

  const auth = betterAuth({
    baseURL: appUrl,
    basePath: '/api/auth',
    secret,
    trustedOrigins: [appUrl],
    telemetry: { enabled: false },
    logger: { level: 'error' },
    database: prismaAdapter(forLibrary(database), { provider: 'postgresql', transaction: true }),
    advanced: { ipAddress: { ipAddressHeaders: [VISITOR_ADDRESS] } },
    rateLimit: { enabled: true },
    session: { expiresIn: 7 * DAY, updateAge: DAY },
    databaseHooks: {
      user: { create: { before: async (user) => checkTester(user.email) } },
      // The address slows down repeated attempts, but it is not kept.
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null } }) } }
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url }) =>
        sendLater({ to: user.email, subject: 'Reset your AI4SMEs password', text: `Open this link to choose a new password:\n${url}\n\nIf you did not ask for this, ignore this message.` })
    },
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail: ({ user, url }) =>
        sendLater({ to: user.email, subject: 'Confirm your email for AI4SMEs', text: `Open this link to confirm your email:\n${url}` })
    },
    plugins: [
      organization({
        disableOrganizationDeletion: true,
        // Only owners and admins may change the business, its members and invitations.
        roles: { owner: ownerAc, admin: adminAc, sales_manager: memberAc, finance_manager: memberAc, marketing_manager: memberAc, purchasing_manager: memberAc, member: memberAc, viewer: memberAc },
        requireEmailVerificationOnInvitation: true,
        invitationExpiresIn: 2 * DAY,
        sendInvitationEmail: ({ id, email, inviter, organization }) =>
          sendLater({ to: email, subject: `Join ${organization.name} on AI4SMEs`, text: `${inviter.user.name} invited you to ${organization.name}:\n${appUrl}/invitation?id=${id}\n\nIt works for 48 hours, and only for this email address.` }),
        schema: {
          organization: {
            additionalFields: {
              countryCode: { type: 'string', required: true, input: true },
              currency: { type: 'string', required: true, input: true }
            }
          }
        },
        organizationHooks: {
          beforeCreateOrganization: async ({ organization }) => {
            const { name, countryCode, currency, logo, metadata } = organization;
            checkName(name);
            checkCountry(countryCode);
            checkCurrency(currency);
            if (logo != null || metadata != null) refuse('NOT_ALLOWED', 'Only a name, country and currency can be set.');
          },
          beforeUpdateOrganization: async ({ organization, member }) => {
            const allowed = member.role === 'owner' ? ['name', 'countryCode', 'currency'] : ['name'];
            if (Object.keys(organization).some((field) => !allowed.includes(field))) refuse('NOT_ALLOWED', 'Only an owner can change the country or currency.');
            if ('name' in organization) checkName(organization.name);
            if ('countryCode' in organization) checkCountry(organization.countryCode);
            if ('currency' in organization) {
              checkCurrency(organization.currency);
              // The database refuses this too. Here it gets a clear answer.
              const id = member.organizationId;
              const now = await forLibrary(database).organization.findUniqueOrThrow({ where: { id }, include: { moneyLock: true } });
              if (now.moneyLock && now.currency !== organization.currency) refuse('CURRENCY_FIXED', 'The currency is fixed once an amount is saved.');
            }
          },
          beforeCreateInvitation: async ({ invitation }) => {
            checkRole(invitation.role);
            checkTester(invitation.email);
          },
          beforeUpdateMemberRole: async ({ newRole }) => checkRole(newRole)
        }
      })
    ]
  });

  // A change to a business is saved completely, with its log entry, or not at all.
  const handler = async (request: Request): Promise<Response> => {
    if (request.method !== 'POST' || !new URL(request.url).pathname.startsWith('/api/auth/organization/')) return auth.handler(request);
    const session = await auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } });
    if (!session) return auth.handler(request);
    const messages: Message[] = [];
    try {
      const response = await database.$transaction(async (transaction) => {
        // The database reads this for the activity log.
        await transaction.$executeRaw`SELECT set_config('app.actor_id', ${session.user.id}, true)`;
        const response = await change.run({ transaction, messages }, () => auth.handler(request));
        if (!response.ok) throw new Refused(response);
        return response;
      });
      messages.forEach(deliver);
      return response;
    } catch (error) {
      if (error instanceof Refused) return error.response;
      throw error;
    }
  };

  return { ...auth, handler };
}
