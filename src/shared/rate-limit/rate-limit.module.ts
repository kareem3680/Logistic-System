import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { AuthUser } from '../../common/interfaces/user.interface.js';
import type { Env } from '../../config/env.js';

/** Imported after AuthenticationModule: global guards run in module order, so signed-in callers are counted per user. */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [
          {
            ttl: config.get('THROTTLE_TTL', { infer: true }),
            limit: config.get('THROTTLE_LIMIT', { infer: true }),
          },
        ],
        getTracker: (req: { user?: AuthUser; ip?: string }) =>
          req.user ? `user:${req.user.id}` : `ip:${req.ip ?? 'unknown'}`,
      }),
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class RateLimitModule {}
