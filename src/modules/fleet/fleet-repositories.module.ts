import { Module } from '@nestjs/common';
import { DriversRepository } from './drivers/repository/drivers.repository.js';
import { TrucksRepository } from './trucks/repository/trucks.repository.js';

/** The fleet domain's repositories, for its feature modules and the modules that read or cascade into fleet data. */
@Module({
  providers: [DriversRepository, TrucksRepository],
  exports: [DriversRepository, TrucksRepository],
})
export class FleetRepositoriesModule {}
