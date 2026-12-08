import { Module } from '@nestjs/common';
import { AuthModule } from '../../identity/auth/auth.module.js';
import { ChatModule } from '../chat/chat.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeGateway } from './realtime.gateway.js';
import {
  PresenceTracker,
  SocketRateLimiter,
  TypingTracker,
} from './socket-state.js';

@Module({
  imports: [AuthModule, ChatModule, NotificationsModule],
  providers: [
    RealtimeGateway,
    PresenceTracker,
    SocketRateLimiter,
    TypingTracker,
  ],
})
export class RealtimeModule {}
