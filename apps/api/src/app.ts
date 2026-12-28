import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Controller, ForbiddenException, Get, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AllowAnonymous, AuthModule, Session } from '@thallesp/nestjs-better-auth';
import { VISITOR_ADDRESS, createAuth } from './auth.js';
import type { Config } from './config.js';
import { NotAMember, asMember, connect, type Database } from './database.js';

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

  /** The business the person is working in, their role, and its members. */
  @Get()
  async current(@Session() { user, session }: CurrentSession) {
    try {
      return await asMember(this.database, { organizationId: session.activeOrganizationId ?? '', userId: user.id }, async (t, role) => {
        const business = await t.organization.findFirstOrThrow({ select: { id: true, name: true, countryCode: true, currency: true } });
        const members = await t.member.findMany({ select: { id: true, role: true, user: { select: { name: true, email: true } } }, orderBy: { createdAt: 'asc' } });
        return { ...business, role, members: members.map((m) => ({ id: m.id, role: m.role, ...m.user })) };
      });
    } catch (error) {
      if (error instanceof NotAMember) throw new ForbiddenException('Choose a business you belong to.');
      throw error;
    }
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
