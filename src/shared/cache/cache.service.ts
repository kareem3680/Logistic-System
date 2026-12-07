import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.js';
import { RedisService } from './redis.service.js';

/**
 * Read-through cache on Redis. Every key is namespaced by environment, resource and company
 * (`<env>:<namespace>:<companyId>:<key>`), so one tenant's entries are never read or invalidated by another.
 * A Redis failure falls back to the database.
 */
@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private readonly prefix: string;
  private readonly ttl: number;

  constructor(
    private readonly redis: RedisService,
    config: ConfigService<Env, true>,
  ) {
    this.prefix =
      config.get('NODE_ENV', { infer: true }) === 'production' ? 'prod' : 'dev';
    this.ttl = config.get('CACHE_TTL', { infer: true });
  }

  private key(namespace: string, companyId: string, key: string) {
    return `${this.prefix}:${namespace}:${companyId}:${key}`;
  }

  async wrap<T>(
    namespace: string,
    companyId: string,
    key: string,
    load: () => Promise<T>,
    ttl = this.ttl,
  ): Promise<T> {
    const client = this.redis.client;
    if (!client?.isReady) return load();
    const fullKey = this.key(namespace, companyId, key);
    try {
      const cached = await client.get(fullKey);
      if (cached) return JSON.parse(cached) as T;
    } catch (error) {
      this.logger.warn(
        `cache read failed for ${namespace}: ${(error as Error).message}`,
      );
      return load();
    }
    const fresh = await load();
    if (fresh !== undefined && fresh !== null) {
      client
        .setEx(fullKey, ttl, JSON.stringify(fresh))
        .catch((error: Error) =>
          this.logger.warn(`cache write failed: ${error.message}`),
        );
    }
    return fresh;
  }

  /** Drops every entry of the given namespaces for one company. */
  async invalidate(companyId: string, ...namespaces: string[]): Promise<void> {
    const client = this.redis.client;
    if (!client?.isReady) return;
    for (const namespace of namespaces) {
      try {
        for await (const keys of client.scanIterator({
          MATCH: `${this.prefix}:${namespace}:${companyId}:*`,
          COUNT: 500,
        })) {
          if (keys.length) await client.del(keys);
        }
      } catch (error) {
        this.logger.warn(
          `cache invalidation failed for ${namespace}: ${(error as Error).message}`,
        );
      }
    }
  }
}
