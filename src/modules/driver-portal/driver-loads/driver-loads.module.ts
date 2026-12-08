import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../communication/notifications/notifications.module.js';
import { DispatchRepositoriesModule } from '../../dispatch/dispatch-repositories.module.js';
import { FleetRepositoriesModule } from '../../fleet/fleet-repositories.module.js';
import { DriverLoadsController } from './driver-loads.controller.js';
import { DriverLoadsService } from './driver-loads.service.js';

@Module({
  imports: [
    DispatchRepositoriesModule,
    FleetRepositoriesModule,
    NotificationsModule,
  ],
  controllers: [DriverLoadsController],
  providers: [DriverLoadsService],
})
export class DriverLoadsModule {}
