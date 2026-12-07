import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import {
  HealthCheck,
  HealthCheckService,
  MongooseHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { RedisService } from '../shared/cache/redis.service.js';
import { RedisHealthIndicator } from './redis.health.js';

@Public()
@SkipThrottle()
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly mongo: MongooseHealthIndicator,
    private readonly redisHealth: RedisHealthIndicator,
    private readonly redis: RedisService,
  ) {}

  /** Liveness: the process answers. No dependencies: a restart doesn't fix the database. */
  @Get('health')
  live() {
    return { status: 'ok' };
  }

  /** Readiness: MongoDB answers, and Redis when it is configured. */
  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.mongo.pingCheck('mongodb', { timeout: 1500 }),
      ...(this.redis.client ? [() => this.redisHealth.isHealthy('redis')] : []),
    ]);
  }
}
