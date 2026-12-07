import { Module } from '@nestjs/common';
import { CommentsModule } from './comments/comments.module.js';
import { LoadsModule } from './loads/loads.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { SummaryModule } from './summary/summary.module.js';

@Module({
  imports: [SettingsModule, LoadsModule, CommentsModule, SummaryModule],
})
export class DispatchModule {}
