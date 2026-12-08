import { Injectable, Logger } from '@nestjs/common';
import { OnOneInstance, WithoutOverlapping } from '@nestjs/locks';
import { Cron } from '@nestjs/schedule';
import { startOfDayUtc } from '../../../common/utils/week-period.util.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import {
  TimeOffRepository,
  type EndingTimeOff,
} from './repository/time-off.repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/**
 * The legacy 10:00 reminder: staff of each company hear about approved time off that ends tomorrow or today. Runs on
 * one instance only; each reminder goes to the request's own company.
 */
@Injectable()
export class TimeOffRemindersService {
  private readonly logger = new Logger(TimeOffRemindersService.name);

  constructor(
    private readonly timeOffs: TimeOffRepository,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron('0 10 * * *', { name: 'time-off-reminders' })
  @OnOneInstance({ key: 'driver-portal:time-off-reminders' })
  @WithoutOverlapping()
  remind(): Promise<number> {
    return this.sendReminders(new Date());
  }

  async sendReminders(now: Date): Promise<number> {
    const today = startOfDayUtc(dayOf(now));
    const tomorrow = new Date(today.getTime() + DAY_MS);
    const ending = await this.timeOffs.approvedEndingBetween(
      today,
      new Date(tomorrow.getTime() + DAY_MS - 1),
    );

    let sent = 0;
    for (const timeOff of ending) {
      const endsToday = dayOf(timeOff.to) === dayOf(today);
      if (await this.send(timeOff, endsToday)) sent += 1;
    }
    this.logger.log(
      `TimeOff reminders: ${sent} of ${ending.length} sent for ${dayOf(today)}`,
    );
    return sent;
  }

  /** One failed reminder never stops the others. */
  private async send(timeOff: EndingTimeOff, endsToday: boolean) {
    const companyId = String(timeOff.companyId);
    const who = `${timeOff.driver?.name ?? 'Unknown'} (${timeOff.driver?.driverId ?? '-'})`;
    try {
      await this.notifications.notify(companyId, {
        title: endsToday ? 'TimeOff Ends Today' : 'TimeOff Ending Tomorrow',
        refId: String(timeOff._id),
        message: endsToday
          ? `TimeOff for driver ${who} ends today.`
          : `TimeOff for driver ${who} will end tomorrow.`,
        module: 'drivers',
        importance: endsToday ? 'high' : 'medium',
        toRole: ['employee', 'admin'],
      });
      return true;
    } catch (error) {
      this.logger.error(
        `TimeOff reminder ${String(timeOff._id)} failed in company ${companyId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
