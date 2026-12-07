import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../communication/notifications/notifications.module.js';
import { FleetRepositoriesModule } from '../../fleet/fleet-repositories.module.js';
import { DispatchRepositoriesModule } from '../dispatch-repositories.module.js';
import { LoadsController } from './loads.controller.js';
import { LoadsService } from './loads.service.js';

@Module({
  imports: [
    DispatchRepositoriesModule,
    FleetRepositoriesModule,
    NotificationsModule,
  ],
  controllers: [LoadsController],
  providers: [LoadsService],
})
export class LoadsModule {}
