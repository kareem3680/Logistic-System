import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import { ChatService, type ChatActor } from './chat.service.js';
import {
  markSeenSchema,
  sendMessageSchema,
  startConversationSchema,
  type MarkSeenDto,
  type SendMessageDto,
  type StartConversationDto,
} from './dto/chat.dto.js';

const conversationId = idParam('Invalid conversationId format');

abstract class ChatRoutes {
  constructor(
    protected readonly chat: ChatService,
    private readonly tenant: TenantService,
  ) {}

  protected actor(): ChatActor {
    const { id, name } = this.tenant.user();
    return { id, name, companyId: this.tenant.companyId() };
  }
}

@Controller('chat/conversations')
@Can(RolesPolicy, 'staffOrDriver')
export class ConversationsController extends ChatRoutes {
  constructor(chat: ChatService, tenant: TenantService) {
    super(chat, tenant);
  }

  @Post('start')
  async start(
    @Body({ schema: startConversationSchema }) body: StartConversationDto,
  ) {
    return {
      message: 'Conversation started successfully',
      data: await this.chat.start(this.actor(), body.userId),
    };
  }

  @Get()
  async list() {
    const data = await this.chat.conversations(this.actor());
    return {
      message: 'Conversations fetched successfully',
      results: data.length,
      data,
    };
  }
}

@Controller('chat/messages')
@Can(RolesPolicy, 'staffOrDriver')
export class MessagesController extends ChatRoutes {
  constructor(chat: ChatService, tenant: TenantService) {
    super(chat, tenant);
  }

  @Put('seen/:id')
  async markSeen(
    @Param('id', { schema: conversationId }) id: string,
    @Body({ schema: markSeenSchema }) body: MarkSeenDto,
  ) {
    await this.chat.markSeen(this.actor(), id, body.messageId);
    return { message: 'Messages marked as seen successfully' };
  }

  @Post(':id')
  async send(
    @Param('id', { schema: conversationId }) id: string,
    @Body({ schema: sendMessageSchema }) body: SendMessageDto,
  ) {
    return {
      message: 'Message sent successfully',
      data: await this.chat.send(this.actor(), id, body.text),
    };
  }

  @Get(':id')
  async list(@Param('id', { schema: conversationId }) id: string) {
    const data = await this.chat.messages(this.actor(), id);
    return {
      message: 'Messages fetched successfully',
      results: data.length,
      data,
    };
  }
}
