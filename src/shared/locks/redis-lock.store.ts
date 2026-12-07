import { Injectable } from '@nestjs/common';
import {
  LocksStorage,
  type LockAcquireResult,
  type LockStore,
} from '@nestjs/locks';
import { RedisService } from '../cache/redis.service.js';

const ACQUIRE = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
  return redis.call('INCR', KEYS[2])
end
return 0`;

const RENEW = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0`;

const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0`;

/**
 * `@nestjs/locks` store on Redis, so `@OnOneInstance()` jobs run once across instances. Registered only when
 * REDIS_URL is set; otherwise the package's in-memory store applies (refused in production by the env validation).
 */
@Injectable()
export class RedisLockStore implements LockStore {
  constructor(
    private readonly redis: RedisService,
    storage: LocksStorage,
  ) {
    if (redis.client) storage.registerSource(this);
  }

  private get client() {
    const client = this.redis.client;
    if (!client?.isReady) throw new Error('Redis is not connected');
    return client;
  }

  async acquire(
    key: string,
    owner: string,
    ttl: number,
  ): Promise<LockAcquireResult> {
    const token = Number(
      await this.client.eval(ACQUIRE, {
        keys: [`lock:${key}`, `lock:${key}:fence`],
        arguments: [owner, String(ttl)],
      }),
    );
    return token > 0
      ? { acquired: true, fencingToken: token }
      : { acquired: false };
  }

  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    return (
      Number(
        await this.client.eval(RENEW, {
          keys: [`lock:${key}`],
          arguments: [owner, String(ttl)],
        }),
      ) === 1
    );
  }

  async release(key: string, owner: string): Promise<boolean> {
    return (
      Number(
        await this.client.eval(RELEASE, {
          keys: [`lock:${key}`],
          arguments: [owner],
        }),
      ) === 1
    );
  }
}
