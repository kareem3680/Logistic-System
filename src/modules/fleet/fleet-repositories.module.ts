import { Module } from '@nestjs/common';
import { DriversRepository } from './drivers/repository/drivers.repository.js';
import { MaintenancesRepository } from './maintenance/repository/maintenances.repository.js';
import { ServiceCentersRepository } from './service-centers/repository/service-centers.repository.js';
import { TrucksRepository } from './trucks/repository/trucks.repository.js';

const REPOSITORIES = [
  DriversRepository,
  TrucksRepository,
  MaintenancesRepository,
  ServiceCentersRepository,
];

/** The fleet domain's repositories, for its feature modules and the modules that read or cascade into fleet data. */
@Module({
  providers: REPOSITORIES,
  exports: REPOSITORIES,
})
export class FleetRepositoriesModule {}
