import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { UsersRepository } from '../../identity/users/repository/users.repository.js';
import {
  CHAT_MESSAGE_CREATED,
  type ChatMessageCreatedEvent,
} from './chat.events.js';
import { toConversationResponse, toMessageResponse } from './dto/chat.dto.js';
import {
  ChatRepository,
  type Membership,
} from './repository/chat.repository.js';

/** Who acts: from the request (REST) or from the authenticated socket (gateway), never from a payload. */
export interface ChatActor {
  id: string;
  name: string;
  companyId: string;
}

/** The REST wording of the membership errors; the socket has its own. */
const NOT_FOUND = 'Conversation not found in your company';
const NOT_MEMBER = 'You are not a member of this conversation';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly chat: ChatRepository,
    private readonly users: UsersRepository,
    private readonly events: EventEmitter2,
  ) {}

  /** Returns the conversation of the two users, creating it the first time. */
  async start(actor: ChatActor, userId: string) {
    if (actor.id === userId)
      throw new BadRequestException('Cannot start conversation with yourself');
    if (
      (await this.users.countInCompanyByIds(
        [actor.id, userId],
        actor.companyId,
      )) !== 2
    ) {
      throw new NotFoundException(
        'One or both users not found in your company',
      );
    }
    const existing = await this.chat.findBetween(
      actor.id,
      userId,
      actor.companyId,
    );
    const conversation =
      existing ?? (await this.chat.create(actor.id, userId, actor.companyId));
    if (!conversation) throw new NotFoundException(NOT_FOUND);
    if (!existing)
      this.logger.log(
        `Conversation ${String(conversation._id)} created in company ${actor.companyId}`,
      );
    return toConversationResponse(conversation);
  }

  async conversations(actor: ChatActor) {
    const list = await this.chat.listFor(actor.id, actor.companyId);
    return list.map(toConversationResponse);
  }

  membership(actor: ChatActor, conversationId: string): Promise<Membership> {
    return this.chat.membership(conversationId, actor.id, actor.companyId);
  }

  /** Stores the message and raises the event that delivers it; the caller has checked membership or not. */
  async send(actor: ChatActor, conversationId: string, text: string) {
    const members = await this.requireMember(actor, conversationId);
    const stored = await this.chat.addMessage(
      conversationId,
      actor.id,
      text,
      actor.companyId,
    );
    if (!stored) throw new ForbiddenException(NOT_MEMBER);
    const message = toMessageResponse(stored);
    const event: ChatMessageCreatedEvent = {
      companyId: actor.companyId,
      conversationId,
      senderId: actor.id,
      senderName: actor.name,
      memberIds: members,
      text,
      message,
    };
    this.events.emit(CHAT_MESSAGE_CREATED, event);
    return message;
  }

  async messages(actor: ChatActor, conversationId: string) {
    await this.requireMember(actor, conversationId);
    const list = await this.chat.listMessages(conversationId, actor.companyId);
    return list.map(toMessageResponse);
  }

  async markSeen(actor: ChatActor, conversationId: string, messageId?: string) {
    await this.requireMember(actor, conversationId);
    return this.chat.markSeen(
      conversationId,
      actor.id,
      actor.companyId,
      messageId,
    );
  }

  /** The ids of everyone who shares a conversation with the actor. */
  partners(actor: ChatActor) {
    return this.chat.partnersOf(actor.id, actor.companyId);
  }

  private async requireMember(actor: ChatActor, conversationId: string) {
    const membership = await this.membership(actor, conversationId);
    if (membership.kind === 'missing') throw new NotFoundException(NOT_FOUND);
    if (membership.kind === 'stranger')
      throw new ForbiddenException(NOT_MEMBER);
    return membership.members;
  }
}
