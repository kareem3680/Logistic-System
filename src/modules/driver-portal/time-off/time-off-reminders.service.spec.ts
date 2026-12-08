import { beforeEach, describe, expect, it, vi } from 'vitest';
import { double, oid, record } from '../../../../test/support/unit.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import {
  TimeOffRepository,
  type EndingTimeOff,
} from './repository/time-off.repository.js';
import { TimeOffRemindersService } from './time-off-reminders.service.js';

const NOW = new Date('2026-12-08T10:00:00.000Z');

describe('TimeOffRemindersService', () => {
  let timeOffs: ReturnType<typeof double<TimeOffRepository>>;
  let notifications: ReturnType<typeof double<NotificationsService>>;
  let service: TimeOffRemindersService;
  const alpha = oid();
  const beta = oid();

  const ending = (to: string, companyId = alpha) =>
    record<EndingTimeOff>({
      _id: oid(),
      to: new Date(to),
      companyId,
      driver: { _id: oid(), name: 'Dan', driverId: 501 },
    });

  beforeEach(() => {
    timeOffs = double<TimeOffRepository>();
    notifications = double<NotificationsService>({
      notify: vi.fn(async () => record({})),
    });
    service = new TimeOffRemindersService(timeOffs, notifications);
  });

  it('reads approved requests ending today or tomorrow, and notifies each one’s company', async () => {
    timeOffs.approvedEndingBetween = vi.fn(async () => [
      ending('2026-12-08T00:00:00.000Z'),
      ending('2026-12-09T00:00:00.000Z', beta),
    ]);
    expect(await service.sendReminders(NOW)).toBe(2);
    expect(timeOffs.approvedEndingBetween).toHaveBeenCalledWith(
      new Date('2026-12-08T00:00:00.000Z'),
      new Date('2026-12-09T23:59:59.999Z'),
    );
    expect(notifications.notify).toHaveBeenNthCalledWith(
      1,
      String(alpha),
      expect.objectContaining({
        title: 'TimeOff Ends Today',
        message: 'TimeOff for driver Dan (501) ends today.',
        importance: 'high',
        toRole: ['employee', 'admin'],
      }),
    );
    expect(notifications.notify).toHaveBeenNthCalledWith(
      2,
      String(beta),
      expect.objectContaining({
        title: 'TimeOff Ending Tomorrow',
        importance: 'medium',
      }),
    );
  });

  it('one failure does not stop the other reminders; a missing driver still reads', async () => {
    const orphan = record<EndingTimeOff>({
      ...ending('2026-12-09T00:00:00.000Z'),
      driver: null,
    });
    timeOffs.approvedEndingBetween = vi.fn(async () => [
      ending('2026-12-08T00:00:00.000Z'),
      orphan,
    ]);
    notifications.notify = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(record({}));
    expect(await service.sendReminders(NOW)).toBe(1);
    expect(notifications.notify).toHaveBeenLastCalledWith(
      String(alpha),
      expect.objectContaining({
        message: 'TimeOff for driver Unknown (-) will end tomorrow.',
      }),
    );
  });
});
