import { Module } from '@nestjs/common';
import { DispatchRepositoriesModule } from '../../dispatch/dispatch-repositories.module.js';
import { FleetRepositoriesModule } from '../fleet-repositories.module.js';
import { TrucksController } from './trucks.controller.js';
import { TrucksService } from './trucks.service.js';

@Module({
  imports: [DispatchRepositoriesModule, FleetRepositoriesModule],
  controllers: [TrucksController],
  providers: [TrucksService],
})
export class TrucksModule {}
