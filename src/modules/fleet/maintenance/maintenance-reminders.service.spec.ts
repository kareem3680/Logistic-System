import { beforeEach, describe, expect, it, vi } from 'vitest';
import { double, oid, record } from '../../../../test/support/unit.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import { MaintenanceRemindersService } from './maintenance-reminders.service.js';
import {
  MaintenancesRepository,
  type DueMaintenance,
} from './repository/maintenances.repository.js';

const NOW = new Date('2026-12-08T10:00:00.000Z');
type Entry = DueMaintenance['statusPerTruck'][number];

const entry = (fields: Partial<Entry> = {}): Entry =>
  record<Entry>({
    _id: oid(),
    truck: { _id: oid(), plateNumber: 'P1', totalMileage: 4600 },
    status: 'upcoming',
    nextDueDate: null,
    nextDueMile: null,
    lastReminderAt: null,
    lastReminderMile: null,
    ...fields,
  });

describe('MaintenanceRemindersService', () => {
  let maintenances: ReturnType<typeof double<MaintenancesRepository>>;
  let notifications: ReturnType<typeof double<NotificationsService>>;
  let service: MaintenanceRemindersService;
  const companyId = oid();

  const run = (list: DueMaintenance[]) => {
    maintenances.due = vi.fn(() =>
      (async function* () {
        yield* list;
      })(),
    );
    return service.sendReminders(NOW);
  };
  const maintenance = (fields: Partial<DueMaintenance>) =>
    record<DueMaintenance>({ _id: oid(), companyId, ...fields });
  const titles = () =>
    notifications.notify.mock.calls.map(([, note]) => note.title);

  beforeEach(() => {
    maintenances = double<MaintenancesRepository>({
      markEntry: vi.fn(async () => undefined),
    });
    notifications = double<NotificationsService>({
      notify: vi.fn(async () => record({})),
    });
    service = new MaintenanceRemindersService(maintenances, notifications);
  });

  it('by date: reminds inside the window once a day, and marks a passed due date overdue', async () => {
    const soon = entry({ nextDueDate: new Date('2026-12-10T00:00:00.000Z') });
    const remindedToday = entry({
      nextDueDate: new Date('2026-12-10T00:00:00.000Z'),
      lastReminderAt: NOW,
    });
    const tooEarly = entry({
      nextDueDate: new Date('2026-12-30T00:00:00.000Z'),
    });
    const passed = entry({ nextDueDate: new Date('2026-12-01T00:00:00.000Z') });
    const alreadyOverdue = entry({
      nextDueDate: new Date('2026-12-01T00:00:00.000Z'),
      status: 'overdue',
    });
    const noTruck = entry({
      truck: null,
      nextDueDate: new Date('2026-12-01T00:00:00.000Z'),
    });
    const sent = await run([
      maintenance({
        repeatBy: 'time',
        remindBeforeDays: 5,
        statusPerTruck: [
          soon,
          remindedToday,
          tooEarly,
          passed,
          alreadyOverdue,
          noTruck,
        ],
      }),
    ]);
    expect(sent).toBe(2);
    expect(titles()).toEqual(['Maintenance Reminder', 'Maintenance Overdue']);
    expect(notifications.notify).toHaveBeenCalledWith(
      String(companyId),
      expect.objectContaining({ toRole: ['admin'], module: 'maintenance' }),
    );
    expect(
      maintenances.markEntry.mock.calls.map(([, id, marks]) => [id, marks]),
    ).toEqual([
      [soon._id, { lastReminderAt: NOW }],
      [passed._id, { status: 'overdue' }],
    ]);
  });

  it('by mileage: reminds once per new reading and marks overdue at the due mileage', async () => {
    const near = entry({ nextDueMile: 5000 });
    const sameReading = entry({ nextDueMile: 5000, lastReminderMile: 4600 });
    const reached = entry({
      nextDueMile: 4000,
      truck: { _id: oid(), plateNumber: 'P2', totalMileage: 4600 },
    });
    const sent = await run([
      maintenance({
        repeatBy: 'mile',
        remindBeforeMile: 500,
        statusPerTruck: [near, sameReading, reached],
      }),
    ]);
    expect(sent).toBe(2);
    expect(titles()).toEqual([
      'Maintenance Reminder (Miles)',
      'Maintenance Overdue (Miles)',
    ]);
    expect(maintenances.markEntry).toHaveBeenCalledWith(
      expect.anything(),
      near._id,
      { lastReminderMile: 4600 },
    );
  });

  it('a failed notice records nothing, so the next run tries again, and the rest still go out', async () => {
    notifications.notify = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(record({}));
    const sent = await run([
      maintenance({
        repeatBy: 'time',
        remindBeforeDays: null,
        statusPerTruck: [
          entry({ nextDueDate: new Date('2026-12-01T00:00:00.000Z') }),
          entry({ nextDueDate: new Date('2026-12-02T00:00:00.000Z') }),
        ],
      }),
    ]);
    expect(sent).toBe(1);
    expect(maintenances.markEntry).toHaveBeenCalledTimes(1);
  });
});
