import { Module } from '@nestjs/common';
import { IdentityRepositoriesModule } from '../../identity/identity-repositories.module.js';
import {
  ConversationsController,
  MessagesController,
} from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { ChatRepository } from './repository/chat.repository.js';
import { PresenceRepository } from './repository/presence.repository.js';

@Module({
  imports: [IdentityRepositoriesModule],
  controllers: [ConversationsController, MessagesController],
  providers: [ChatService, ChatRepository, PresenceRepository],
  exports: [ChatService, PresenceRepository],
})
export class ChatModule {}
