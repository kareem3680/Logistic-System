import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../src/config/env.js';
import { CacheService } from '../../src/shared/cache/cache.service.js';
import { RedisService } from '../../src/shared/cache/redis.service.js';
import { newId } from '../support/repositories.js';

describe.skipIf(!process.env.REDIS_URL)('CacheService on Redis', () => {
  let redis: RedisService;
  let cache: CacheService;
  const ns = `cache_it_${newId()}`;
  const companyA = newId();
  const companyB = newId();

  beforeAll(async () => {
    const config = new ConfigService<Env, true>({
      REDIS_URL: process.env.REDIS_URL,
      REDIS_CONNECT_TIMEOUT: 5000,
      CACHE_TTL: 60,
      NODE_ENV: 'test',
    });
    redis = new RedisService(config);
    await redis.onModuleInit();
    cache = new CacheService(redis, config);
  });
  afterAll(async () => {
    await cache.invalidate(companyA, ns);
    await cache.invalidate(companyB, ns);
    await redis.onApplicationShutdown();
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

  it('serves the second read from the cache', async () => {
    const load = vi.fn(async () => ({ n: 1 }));
    await cache.wrap(ns, companyA, 'k', load);
    await settle();
    await expect(cache.wrap(ns, companyA, 'k', load)).resolves.toEqual({
      n: 1,
    });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('never serves one company the entry of another under the same key', async () => {
    await cache.wrap(ns, companyA, 'same', async () => 'A');
    await settle();
    await expect(
      cache.wrap(ns, companyB, 'same', async () => 'B'),
    ).resolves.toBe('B');
  });

  it('invalidating one company leaves the other company cached', async () => {
    await cache.wrap(ns, companyA, 'x', async () => 'A1');
    await cache.wrap(ns, companyB, 'x', async () => 'B1');
    await settle();
    await cache.invalidate(companyA, ns);
    await expect(cache.wrap(ns, companyA, 'x', async () => 'A2')).resolves.toBe(
      'A2',
    );
    await expect(cache.wrap(ns, companyB, 'x', async () => 'B2')).resolves.toBe(
      'B1',
    );
  });

  it('does not cache an empty answer', async () => {
    await cache.wrap(ns, companyA, 'empty', async () => null);
    await settle();
    await expect(
      cache.wrap(ns, companyA, 'empty', async () => 'now'),
    ).resolves.toBe('now');
  });

  it('loads from the database when Redis is not configured', async () => {
    const config = new ConfigService<Env, true>({ CACHE_TTL: 60 });
    const offline = new CacheService(new RedisService(config), config);
    const load = vi.fn(async () => 'db');
    await expect(offline.wrap(ns, companyA, 'k', load)).resolves.toBe('db');
    await expect(offline.wrap(ns, companyA, 'k', load)).resolves.toBe('db');
    expect(load).toHaveBeenCalledTimes(2);
    await expect(offline.invalidate(companyA, ns)).resolves.toBeUndefined();
  });
});
