import { Module } from '@nestjs/common';
import { DriversRepository } from './drivers/repository/drivers.repository.js';

/** The fleet domain's repositories, for its feature modules and the modules that cascade into it. */
@Module({
  providers: [DriversRepository],
  exports: [DriversRepository],
})
export class FleetRepositoriesModule {}
