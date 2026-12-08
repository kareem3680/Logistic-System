import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../communication/notifications/notifications.module.js';
import { FleetRepositoriesModule } from '../fleet-repositories.module.js';
import { ServiceCentersController } from './service-centers.controller.js';
import { ServiceCentersService } from './service-centers.service.js';

@Module({
  imports: [FleetRepositoriesModule, NotificationsModule],
  controllers: [ServiceCentersController],
  providers: [ServiceCentersService],
})
export class ServiceCentersModule {}
