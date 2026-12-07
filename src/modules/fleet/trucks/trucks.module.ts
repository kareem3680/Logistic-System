import { Module } from '@nestjs/common';
import { FleetRepositoriesModule } from '../fleet-repositories.module.js';
import { TrucksController } from './trucks.controller.js';
import { TrucksService } from './trucks.service.js';

@Module({
  imports: [FleetRepositoriesModule],
  controllers: [TrucksController],
  providers: [TrucksService],
})
export class TrucksModule {}
