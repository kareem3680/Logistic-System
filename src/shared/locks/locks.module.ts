import { Module } from '@nestjs/common';
import { LocksModule as NestLocksModule } from '@nestjs/locks';
import { RedisLockStore } from './redis-lock.store.js';

@Module({
  imports: [
    NestLocksModule.forRoot({
      isGlobal: true,
      // Without REDIS_URL the in-memory store applies, which is safe on one instance (as the Express app ran);
      // RedisLockStore replaces it whenever Redis is configured.
      allowInMemoryStorage: !process.env.REDIS_URL,
    }),
  ],
  providers: [RedisLockStore],
})
export class LocksModule {}
