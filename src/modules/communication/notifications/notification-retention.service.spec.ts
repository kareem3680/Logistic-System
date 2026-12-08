import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { double } from '../../../../test/support/unit.js';
import type { Env } from '../../../config/env.js';
import {
  NotificationRetentionService,
  RETENTION_BATCH,
} from './notification-retention.service.js';
import { NotificationsRepository } from './repository/notifications.repository.js';

const days = (n: number) => n * 24 * 60 * 60 * 1000;

describe('NotificationRetentionService', () => {
  const build = (retentionDays: number, batches: number[]) => {
    const notifications = double<NotificationsRepository>({
      deleteCreatedBefore: vi.fn(async () => batches.shift() ?? 0),
    });
    const config = double<ConfigService<Env, true>>({
      get: vi.fn(() => retentionDays) as never,
    });
    return {
      notifications,
      service: new NotificationRetentionService(notifications, config),
    };
  };

  it('deletes in full batches until a short one, with the configured period', async () => {
    const { notifications, service } = build(90, [
      RETENTION_BATCH,
      RETENTION_BATCH,
      7,
    ]);
    const now = new Date('2026-12-08T03:00:00Z');
    expect(await service.purgeOlderThanRetention(now)).toBe(
      2 * RETENTION_BATCH + 7,
    );
    expect(notifications.deleteCreatedBefore).toHaveBeenCalledTimes(3);
    expect(notifications.deleteCreatedBefore).toHaveBeenCalledWith(
      new Date(now.getTime() - days(90)),
      RETENTION_BATCH,
    );
  });

  it('stops after one call when nothing is old enough, and honours another period', async () => {
    const { notifications, service } = build(30, [0]);
    const now = new Date('2026-12-08T03:00:00Z');
    expect(await service.purgeOlderThanRetention(now)).toBe(0);
    expect(notifications.deleteCreatedBefore).toHaveBeenCalledOnce();
    expect(notifications.deleteCreatedBefore).toHaveBeenCalledWith(
      new Date(now.getTime() - days(30)),
      RETENTION_BATCH,
    );
  });
});
