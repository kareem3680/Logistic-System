import { Module } from '@nestjs/common';
import { DriversModule } from './drivers/drivers.module.js';
import { MaintenanceModule } from './maintenance/maintenance.module.js';
import { ServiceCentersModule } from './service-centers/service-centers.module.js';
import { TrucksModule } from './trucks/trucks.module.js';

@Module({
  imports: [
    DriversModule,
    TrucksModule,
    MaintenanceModule,
    ServiceCentersModule,
  ],
})
export class FleetModule {}
