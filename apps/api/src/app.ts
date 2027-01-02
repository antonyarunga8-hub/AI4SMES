import 'reflect-metadata';
import { Controller, Get, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_INTERCEPTOR, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AllowAnonymous, AuthModule, Session } from '@thallesp/nestjs-better-auth';
import { abilitiesOf } from './access.js';
import { createAuth } from './auth.js';
import type { Config } from './config.js';
import { LARGEST_LIST, ListController } from './lists.js';
import { MergeController } from './merge.js';
import { contentControllers, publishDue, startClock } from './content.js';
import { crmControllers } from './crm.js';
import { connect } from './database.js';
import { EverythingController } from './everything.js';
import { financeControllers } from './finance.js';
import { OfferController } from './offers.js';
import { DocumentController } from './documents.js';
import { FileController } from './files.js';
import { ImportController } from './import.js';
import { RequestLimit } from './limit.js';
import { LONGEST_WAIT, ReadBackController } from './read-back.js';
import { MarketingController } from './marketing.js';
import { PurchasingController } from './purchasing.js';
import { RecurringController, writeAllDue } from './recurring.js';
import { ReminderController, carryOutAll } from './reminders.js';
import { SiteController, deliverSites } from './site.js';
import { SpendingController } from './spending.js';
import { deliverScreens, protect } from './web.js';
import { DATABASE, Workspace, need, type CurrentSession } from './workspace.js';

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
  constructor(@Inject(Workspace) private readonly workspace: Workspace) {}

  /** The business the person is working in, their role, what it allows, and the members. */
  @Get()
  current(@Session() session: CurrentSession) {
    return this.workspace.run(session, session.session.activeOrganizationId ?? '', async ({ t, role }) => {
      const business = await t.organization.findFirstOrThrow({ select: { id: true, name: true, countryCode: true, currency: true } });
      const members = await t.member.findMany({ select: { id: true, userId: true, role: true, user: { select: { name: true, email: true } } }, orderBy: { createdAt: 'asc' } });
      return { ...business, currencyFixed: (await t.moneyLock.count()) > 0, role, can: abilitiesOf(role), members: members.map((m) => ({ id: m.id, userId: m.userId, role: m.role, ...m.user })) };
    });
  }

  /** The latest entries in the activity log, for owners and admins. */
  @Get('activity')
  activity(@Session() session: CurrentSession) {
    return this.workspace.run(session, session.session.activeOrganizationId ?? '', async ({ t, role }) => {
      need({ role }, 'business.manage', 'Only owners and admins can see the activity log.');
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

  // Emails on their way. The server finishes them before it stops.
  const underway = new Set<Promise<void>>();
  let stopClocks = async () => {};
  const send: Config['send'] = (message) => {
    const sending = config.send(message);
    underway.add(sending);
    return sending.finally(() => underway.delete(sending));
  };

  @Module({
    imports: [AuthModule.forRoot({ auth: createAuth(loginDatabase, { ...config, send }), bodyParser: { json: { limit: LARGEST_LIST } } })],
    controllers: [HealthController, BusinessController, SpendingController, ...financeControllers, OfferController, RecurringController, ...contentControllers, SiteController, FileController, DocumentController, MarketingController, PurchasingController, ReminderController, ...crmControllers, ImportController, ListController, MergeController, EverythingController, ReadBackController],
    providers: [{ provide: DATABASE, useValue: appDatabase }, Workspace, { provide: APP_INTERCEPTOR, useClass: RequestLimit }]
  })
  class AppModule implements OnApplicationShutdown {
    async onApplicationShutdown() {
      await Promise.allSettled([...underway, stopClocks()]);
      await Promise.all([loginDatabase.$disconnect(), appDatabase.$disconnect()]);
    }
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false, logger: ['error', 'warn'] });
  protect(app, config);
  deliverSites(app, appDatabase);
  if (config.screens) deliverScreens(app, config.screens);
  // A large download may take longer than the five minutes that Node allows. Other requests get no more (see protect).
  app.getHttpServer().requestTimeout = LONGEST_WAIT + 60_000;
  const clocks = [startClock(() => publishDue(appDatabase), 15_000), startClock(() => carryOutAll(appDatabase), 5 * 60_000), startClock(() => writeAllDue(appDatabase), 5 * 60_000)];
  stopClocks = async () => { await Promise.all(clocks.map((stop) => stop())); };
  app.enableShutdownHooks();
  return app;
}
