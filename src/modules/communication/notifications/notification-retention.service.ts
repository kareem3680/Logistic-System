import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnOneInstance, WithoutOverlapping } from '@nestjs/locks';
import { Cron } from '@nestjs/schedule';
import type { Env } from '../../../config/env.js';
import { NotificationsRepository } from './repository/notifications.repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const RETENTION_BATCH = 1000;

/**
 * Deletes notifications older than NOTIFICATION_RETENTION_DAYS (90 by default), every night at 03:00 on one instance,
 * in batches so no single delete holds the collection for long. A run that stops early is finished by the next one.
 */
@Injectable()
export class NotificationRetentionService {
  private readonly logger = new Logger(NotificationRetentionService.name);
  private readonly days: number;

  constructor(
    private readonly notifications: NotificationsRepository,
    config: ConfigService<Env, true>,
  ) {
    this.days = config.get('NOTIFICATION_RETENTION_DAYS', { infer: true });
  }

  @Cron('0 3 * * *', { name: 'notification-retention' })
  @OnOneInstance({ key: 'communication:notification-retention' })
  @WithoutOverlapping()
  purge(): Promise<number> {
    return this.purgeOlderThanRetention(new Date());
  }

  async purgeOlderThanRetention(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - this.days * DAY_MS);
    let total = 0;
    let deleted: number;
    do {
      deleted = await this.notifications.deleteCreatedBefore(
        cutoff,
        RETENTION_BATCH,
      );
      total += deleted;
    } while (deleted === RETENTION_BATCH);
    this.logger.log(
      `Notification retention: ${total} deleted (created before ${cutoff.toISOString()}, ${this.days} days)`,
    );
    return total;
  }
}
