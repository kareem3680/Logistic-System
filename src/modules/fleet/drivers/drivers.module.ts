import { Module } from '@nestjs/common';
import { IdentityRepositoriesModule } from '../../identity/identity-repositories.module.js';
import { DispatchRepositoriesModule } from '../../dispatch/dispatch-repositories.module.js';
import { FleetRepositoriesModule } from '../fleet-repositories.module.js';
import { DriversController } from './drivers.controller.js';
import { DriversService } from './drivers.service.js';

@Module({
  imports: [
    DispatchRepositoriesModule,
    FleetRepositoriesModule,
    IdentityRepositoriesModule,
  ],
  controllers: [DriversController],
  providers: [DriversService],
})
export class DriversModule {}
