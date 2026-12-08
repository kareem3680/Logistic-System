import { Module } from '@nestjs/common';
import { DispatchRepositoriesModule } from '../../dispatch/dispatch-repositories.module.js';
import { FleetRepositoriesModule } from '../../fleet/fleet-repositories.module.js';
import { PayCheckController } from './pay-check.controller.js';
import { PayCheckService } from './pay-check.service.js';

@Module({
  imports: [DispatchRepositoriesModule, FleetRepositoriesModule],
  controllers: [PayCheckController],
  providers: [PayCheckService],
})
export class PayCheckModule {}
