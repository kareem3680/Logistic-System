import { Module } from '@nestjs/common';
import { FleetRepositoriesModule } from '../../fleet/fleet-repositories.module.js';
import { DispatchRepositoriesModule } from '../dispatch-repositories.module.js';
import { SummaryController } from './summary.controller.js';
import { SummaryService } from './summary.service.js';

@Module({
  imports: [DispatchRepositoriesModule, FleetRepositoriesModule],
  controllers: [SummaryController],
  providers: [SummaryService],
})
export class SummaryModule {}
