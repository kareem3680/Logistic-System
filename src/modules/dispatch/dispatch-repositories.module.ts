import { Module } from '@nestjs/common';
import { LoadsRepository } from './loads/repository/loads.repository.js';
import { SettingsRepository } from './settings/repository/settings.repository.js';

/** The dispatch domain's repositories, shared by loads, comments, settings and summaries. */
@Module({
  providers: [LoadsRepository, SettingsRepository],
  exports: [LoadsRepository, SettingsRepository],
})
export class DispatchRepositoriesModule {}
