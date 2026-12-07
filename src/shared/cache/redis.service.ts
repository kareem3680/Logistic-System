import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type RedisClientType } from 'redis';
import type { Env } from '../../config/env.js';

/** The app's Redis connection (cache, locks). Optional: without REDIS_URL the app runs without it (a warning in production). */
@Injectable()
export class RedisService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  readonly client: RedisClientType | null;

  constructor(config: ConfigService<Env, true>) {
    const url = config.get('REDIS_URL', { infer: true });
    this.client = url
      ? createClient({
          url,
          socket: {
            connectTimeout: config.get('REDIS_CONNECT_TIMEOUT', {
              infer: true,
            }),
          },
        })
      : null;
    this.client?.on('error', (error: Error) =>
      this.logger.error(`Redis error: ${error.message}`),
    );
  }

  get isReady(): boolean {
    return !!this.client?.isReady;
  }

  async onModuleInit() {
    if (!this.client) {
      this.logger.warn(
        'REDIS_URL not set: running without Redis (cache off; scheduled-job locks in memory, safe on a single instance only)',
      );
      return;
    }
    try {
      await this.client.connect();
    } catch (error) {
      this.logger.error(`Redis connection failed: ${(error as Error).message}`);
    }
  }

  async onApplicationShutdown() {
    if (!this.client?.isOpen) return;
    try {
      await this.client.quit();
    } catch {
      this.client.destroy();
    }
  }

  async ping(): Promise<boolean> {
    if (!this.client?.isReady) return false;
    return (await this.client.ping()) === 'PONG';
  }
}
