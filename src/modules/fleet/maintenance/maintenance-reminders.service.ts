import { Injectable, Logger } from '@nestjs/common';
import { OnOneInstance, WithoutOverlapping } from '@nestjs/locks';
import { Cron } from '@nestjs/schedule';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import type { NewNotification } from '../../communication/notifications/repository/notifications.repository.js';
import {
  MaintenancesRepository,
  type DueMaintenance,
  type EntryMarks,
} from './repository/maintenances.repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;

type Entry = DueMaintenance['statusPerTruck'][number];
type Note = Pick<NewNotification, 'title' | 'message' | 'importance'>;

/**
 * The legacy 10:00 maintenance check: admins of each company hear about schedules coming due (once a day by date,
 * once per mileage reading by miles) and about schedules that just became overdue. Runs on one instance only; each
 * notice goes to the maintenance's own company.
 */
@Injectable()
export class MaintenanceRemindersService {
  private readonly logger = new Logger(MaintenanceRemindersService.name);

  constructor(
    private readonly maintenances: MaintenancesRepository,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron('0 10 * * *', { name: 'maintenance-reminders' })
  @OnOneInstance({ key: 'fleet:maintenance-reminders' })
  @WithoutOverlapping()
  remind(): Promise<number> {
    return this.sendReminders(new Date());
  }

  async sendReminders(now: Date): Promise<number> {
    let checked = 0;
    let sent = 0;
    for await (const maintenance of this.maintenances.due(now)) {
      checked += 1;
      for (const entry of maintenance.statusPerTruck) {
        if (!entry.truck) continue;
        for (const [note, marks] of this.check(maintenance, entry, now)) {
          if (await this.send(maintenance, note)) {
            sent += 1;
            await this.maintenances.markEntry(
              maintenance._id,
              entry._id,
              marks,
            );
          }
        }
      }
    }
    this.logger.log(
      `Maintenance check: ${checked} maintenances, ${sent} notices sent`,
    );
    return sent;
  }

  /** The notices one truck entry calls for today, each with the bookkeeping that records it. */
  private check(
    m: DueMaintenance,
    entry: Entry,
    now: Date,
  ): Array<[Note, EntryMarks]> {
    const plate = entry.truck?.plateNumber ?? '';
    const out: Array<[Note, EntryMarks]> = [];

    if (m.repeatBy === 'time' && entry.nextDueDate) {
      const due = new Date(entry.nextDueDate);
      const remindedToday =
        entry.lastReminderAt &&
        new Date(entry.lastReminderAt).toDateString() === now.toDateString();
      if (m.remindBeforeDays && !remindedToday) {
        const remindFrom = new Date(
          due.getTime() - m.remindBeforeDays * DAY_MS,
        );
        if (now >= remindFrom && now < due)
          out.push([
            {
              title: 'Maintenance Reminder',
              message: `Maintenance for truck ${plate} will be due on ${due.toDateString()}`,
              importance: 'medium',
            },
            { lastReminderAt: now },
          ]);
      }
      if (now >= due && entry.status !== 'overdue')
        out.push([
          {
            title: 'Maintenance Overdue',
            message: `Maintenance overdue for truck ${plate} at ${due.toDateString()}`,
            importance: 'high',
          },
          { status: 'overdue' },
        ]);
    }

    if (m.repeatBy === 'mile' && entry.nextDueMile != null) {
      const mileage = entry.truck?.totalMileage ?? 0;
      if (
        m.remindBeforeMile &&
        (entry.lastReminderMile == null || entry.lastReminderMile < mileage)
      ) {
        const remindFrom = entry.nextDueMile - m.remindBeforeMile;
        if (mileage >= remindFrom && mileage < entry.nextDueMile)
          out.push([
            {
              title: 'Maintenance Reminder (Miles)',
              message: `Maintenance for truck ${plate} will be due at ${entry.nextDueMile} miles`,
              importance: 'medium',
            },
            { lastReminderMile: mileage },
          ]);
      }
      if (mileage >= entry.nextDueMile && entry.status !== 'overdue')
        out.push([
          {
            title: 'Maintenance Overdue (Miles)',
            message: `Maintenance overdue for truck ${plate} at ${entry.nextDueMile} miles`,
            importance: 'high',
          },
          { status: 'overdue' },
        ]);
    }
    return out;
  }

  /** One failed notice never stops the others; it is retried at the next run since nothing was recorded. */
  private async send(m: DueMaintenance, note: Note) {
    const companyId = String(m.companyId);
    try {
      await this.notifications.notify(companyId, {
        ...note,
        refId: String(m._id),
        module: 'maintenance',
        toRole: ['admin'],
      });
      return true;
    } catch (error) {
      this.logger.error(
        `Maintenance notice for ${String(m._id)} failed in company ${companyId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
