import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { ValidationPipe } from './common/pipes/validation.pipe.js';
import { validateEnv } from './config/env.js';
import { HealthModule } from './health/health.module.js';
import { CommunicationModule } from './modules/communication/communication.module.js';
import { CrmModule } from './modules/crm/crm.module.js';
import { DispatchModule } from './modules/dispatch/dispatch.module.js';
import { DriverPortalModule } from './modules/driver-portal/driver-portal.module.js';
import { FleetModule } from './modules/fleet/fleet.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { WorkspaceModule } from './modules/workspace/workspace.module.js';
import { ObserveModule } from './observe.js';
import { CacheModule } from './shared/cache/cache.module.js';
import { DatabaseModule } from './shared/database/database.module.js';
import { EmailModule } from './shared/email/email.module.js';
import { LocksModule } from './shared/locks/locks.module.js';
import { RateLimitModule } from './shared/rate-limit/rate-limit.module.js';
import { PushModule } from './shared/push/push.module.js';
import { StorageModule } from './shared/storage/storage.module.js';
import { TenantModule } from './shared/tenant/tenant.module.js';

@Module({
  imports: [
    // appKey and appSecret default to OBSERVE_APP_KEY and OBSERVE_APP_SECRET, read when this module is imported:
    // the start scripts load .env first (--env-file).
    ObserveModule.forRoot({
      serviceId: 'api',
      http: { ignore: ['/health', '/ready'] },
    }),
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
      // Tests configure the environment themselves and must never pick up a developer's .env.
      ignoreEnvFile: process.env.NODE_ENV === 'test',
    }),
    DatabaseModule,
    CacheModule,
    LocksModule,
    EmailModule,
    StorageModule,
    PushModule,
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    // Authentication before authorization and rate limiting: their global guards read the user it sets.
    AuthenticationModule.forRoot({}),
    AuthorizationModule.forRoot(),
    RateLimitModule,
    TenantModule,
    HealthModule,
    IdentityModule,
    FleetModule,
    CrmModule,
    WorkspaceModule,
    CommunicationModule,
    DispatchModule,
    DriverPortalModule,
  ],
  controllers: [AppController],
  providers: [
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_PIPE, useClass: ValidationPipe },
  ],
})
export class AppModule {}
