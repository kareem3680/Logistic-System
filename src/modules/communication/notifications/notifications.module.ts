import { Module } from '@nestjs/common';
import { IdentityRepositoriesModule } from '../../identity/identity-repositories.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationRetentionService } from './notification-retention.service.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationsRepository } from './repository/notifications.repository.js';

@Module({
  imports: [IdentityRepositoriesModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationsRepository,
    NotificationRetentionService,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
