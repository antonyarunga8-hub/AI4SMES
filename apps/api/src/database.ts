import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from './generated/client.js';

// Prisma's connector ignores the database's time zone and assumes UTC, so every connection must use UTC.
export const connect = (connectionString: string, max = 10) =>
  new PrismaClient({
    adapter: new PrismaPg({ connectionString, max, options: '-c TimeZone=UTC' }),
    // Prisma gives up after 2 seconds by itself. A busy or waking database may need longer.
    transactionOptions: { maxWait: 10000, timeout: 15000 }
  });

export type Database = ReturnType<typeof connect>;
export type Transaction = Prisma.TransactionClient;
export type TransactionOptions = { isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number };

export class NotAMember extends Error {}

/**
 * The only way business code may reach the database.
 * Choosing the business, checking membership and doing the work share one transaction,
 * so a removed member is refused at once and nothing carries over to the next request.
 */
export function asMember<T>(
  database: Database,
  { organizationId, userId }: { organizationId: string; userId: string },
  work: (transaction: Transaction, role: string) => Promise<T>,
  options?: TransactionOptions
): Promise<T> {
  return database.$transaction(async (transaction) => {
    // The database reads the person for the activity log.
    await transaction.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true), set_config('app.actor_id', ${userId}, true)`;
    const member = await transaction.member.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { role: true }
    });
    if (!member) throw new NotAMember();
    return work(transaction, member.role);
  }, options);
}
