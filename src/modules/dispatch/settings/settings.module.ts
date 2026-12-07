import { Module } from '@nestjs/common';
import { DispatchRepositoriesModule } from '../dispatch-repositories.module.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

@Module({
  imports: [DispatchRepositoriesModule],
  controllers: [SettingsController],
  providers: [SettingsService],
})
export class SettingsModule {}
