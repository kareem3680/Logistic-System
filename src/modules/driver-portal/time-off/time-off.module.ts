import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../communication/notifications/notifications.module.js';
import { FleetRepositoriesModule } from '../../fleet/fleet-repositories.module.js';
import { TimeOffRepository } from './repository/time-off.repository.js';
import { TimeOffRemindersService } from './time-off-reminders.service.js';
import { TimeOffController } from './time-off.controller.js';
import { TimeOffService } from './time-off.service.js';

@Module({
  imports: [FleetRepositoriesModule, NotificationsModule],
  controllers: [TimeOffController],
  providers: [TimeOffRepository, TimeOffService, TimeOffRemindersService],
})
export class TimeOffModule {}
