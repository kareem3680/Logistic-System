import { Module } from '@nestjs/common';
import { LocksModule as NestLocksModule } from '@nestjs/locks';
import { RedisLockStore } from './redis-lock.store.js';

@Module({
  imports: [
    NestLocksModule.forRoot({
      isGlobal: true,
      allowInMemoryStorage: process.env.NODE_ENV !== 'production',
    }),
  ],
  providers: [RedisLockStore],
})
export class LocksModule {}
