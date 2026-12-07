import { Module } from '@nestjs/common';
import { DriversModule } from './drivers/drivers.module.js';
import { TrucksModule } from './trucks/trucks.module.js';

@Module({
  imports: [DriversModule, TrucksModule],
})
export class FleetModule {}
