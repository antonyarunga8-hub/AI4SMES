import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { abilitiesOf, type Ability } from './access.js';
import { NotAMember, asMember, type Database, type Transaction, type TransactionOptions } from './database.js';

export const DATABASE = Symbol('database');

export type CurrentSession = { user: { id: string }; session: { activeOrganizationId?: string | null } };
export type Work = { t: Transaction; role: string; organizationId: string; userId: string };

/** Runs work for one business, if the person belongs to it. */
@Injectable()
export class Workspace {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async run<T>({ user }: CurrentSession, organizationId: string, work: (work: Work) => Promise<T>, options?: TransactionOptions): Promise<T> {
    try {
      return await asMember(this.database, { organizationId, userId: user.id }, (t, role) => work({ t, role, organizationId, userId: user.id }), options);
    } catch (error) {
      if (error instanceof NotAMember) throw new ForbiddenException('Choose a business you belong to.');
      throw error;
    }
  }
}

export const can = ({ role }: { role: string }, ability: Ability) => abilitiesOf(role).includes(ability);

/** Stops with a clear answer if the person's role does not allow this. */
export function need(work: { role: string }, ability: Ability, message = 'Your role does not allow this.') {
  if (!can(work, ability)) throw new ForbiddenException({ code: 'NOT_ALLOWED', message });
}
