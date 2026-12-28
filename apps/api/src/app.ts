import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Controller, ForbiddenException, Get, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AllowAnonymous, AuthModule, Session } from '@thallesp/nestjs-better-auth';
import { VISITOR_ADDRESS, createAuth } from './auth.js';
import type { Config } from './config.js';
import { NotAMember, asMember, connect, type Database, type Transaction } from './database.js';

const DATABASE = Symbol('database');

type CurrentSession = { user: { id: string }; session: { activeOrganizationId?: string | null } };

@Controller('api/health')
class HealthController {
  @AllowAnonymous()
  @Get()
  check() {
    return { status: 'ok' };
  }
}

@Controller('api/business')
class BusinessController {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  private async run<T>({ user, session }: CurrentSession, work: (transaction: Transaction, role: string) => Promise<T>) {
    try {
      return await asMember(this.database, { organizationId: session.activeOrganizationId ?? '', userId: user.id }, work);
    } catch (error) {
      if (error instanceof NotAMember) throw new ForbiddenException('Choose a business you belong to.');
      throw error;
    }
  }

  /** The business the person is working in, their role, and its members. */
  @Get()
  current(@Session() session: CurrentSession) {
    return this.run(session, async (t, role) => {
      const business = await t.organization.findFirstOrThrow({ select: { id: true, name: true, countryCode: true, currency: true } });
      const members = await t.member.findMany({ select: { id: true, role: true, user: { select: { name: true, email: true } } }, orderBy: { createdAt: 'asc' } });
      return { ...business, role, members: members.map((m) => ({ id: m.id, role: m.role, ...m.user })) };
    });
  }

  /** The latest entries in the activity log, for owners and admins. */
  @Get('activity')
  activity(@Session() session: CurrentSession) {
    return this.run(session, async (t, role) => {
      if (role !== 'owner' && role !== 'admin') throw new ForbiddenException('Only owners and admins can see the activity log.');
      // The ids are in order of time.
      const entries = await t.auditEvent.findMany({ orderBy: { id: 'desc' }, take: 100 });
      const people = await t.user.findMany({ select: { id: true, name: true } });
      // Someone who left has no name here any more.
      const name = (id: string | null) => people.find((person) => person.id === id)?.name ?? null;
      return entries.map(({ id, createdAt, action, actorType, actorId, entityType, entityId, changedFields }) => ({
        id, createdAt, action, actorType, changedFields, actor: name(actorId), subject: entityType === 'member' ? name(entityId) : null
      }));
    });
  }
}

export async function createApp(config: Config) {
  const loginDatabase = connect(config.loginDatabaseUrl);
  const appDatabase = connect(config.appDatabaseUrl);

  @Module({
    imports: [AuthModule.forRoot({ auth: createAuth(loginDatabase, config) })],
    controllers: [HealthController, BusinessController],
    providers: [{ provide: DATABASE, useValue: appDatabase }]
  })
  class AppModule implements OnApplicationShutdown {
    async onApplicationShutdown() {
      await Promise.all([loginDatabase.$disconnect(), appDatabase.$disconnect()]);
    }
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false, logger: ['error', 'warn'] });
  app.disable('x-powered-by');
  app.set('trust proxy', config.proxies);
  app.use((request: IncomingMessage & { ip?: string }, response: ServerResponse, next: () => void) => {
    // The login library protects only its own pages. This covers every page.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method ?? '') && request.headers.origin !== config.appUrl) {
      response.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ message: 'This request came from another website.' }));
      return;
    }
    request.headers[VISITOR_ADDRESS] = request.ip ?? '';
    next();
  });
  app.enableShutdownHooks();
  return app;
}
