import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../communication/notifications/notifications.module.js';
import { FleetRepositoriesModule } from '../../fleet/fleet-repositories.module.js';
import { DispatchRepositoriesModule } from '../dispatch-repositories.module.js';
import { CommentsController } from './comments.controller.js';
import { CommentsService } from './comments.service.js';

@Module({
  imports: [
    DispatchRepositoriesModule,
    FleetRepositoriesModule,
    NotificationsModule,
  ],
  controllers: [CommentsController],
  providers: [CommentsService],
})
export class CommentsModule {}
