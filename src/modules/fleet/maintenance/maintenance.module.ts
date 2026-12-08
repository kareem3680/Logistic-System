import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../communication/notifications/notifications.module.js';
import { FleetRepositoriesModule } from '../fleet-repositories.module.js';
import { MaintenanceRemindersService } from './maintenance-reminders.service.js';
import { MaintenanceController } from './maintenance.controller.js';
import { MaintenanceService } from './maintenance.service.js';

@Module({
  imports: [FleetRepositoriesModule, NotificationsModule],
  controllers: [MaintenanceController],
  providers: [MaintenanceService, MaintenanceRemindersService],
})
export class MaintenanceModule {}
