import { Module } from '@nestjs/common';
import { ChatModule } from './chat/chat.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';

@Module({
  imports: [NotificationsModule, ChatModule, RealtimeModule],
})
export class CommunicationModule {}
