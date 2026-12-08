import {
  HttpException,
  Logger,
  UseFilters,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { OnEvent } from '@nestjs/event-emitter';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import type { AuthUser } from '../../../common/interfaces/user.interface.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import { JwtAuthProvider } from '../../identity/auth/strategies/jwt-auth.provider.js';
import {
  CHAT_MESSAGE_CREATED,
  type ChatMessageCreatedEvent,
} from '../chat/chat.events.js';
import { ChatService, type ChatActor } from '../chat/chat.service.js';
import {
  conversationEventSchema,
  markSeenEventSchema,
  sendMessageEventSchema,
} from '../chat/dto/chat.dto.js';
import { PresenceRepository } from '../chat/repository/presence.repository.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  NOTIFICATION_CREATED,
  type NotificationCreatedEvent,
} from '../notifications/notification.events.js';
import { emitSocketError, SocketErrorFilter } from './socket-error.filter.js';
import {
  PresenceTracker,
  SocketRateLimiter,
  TypingTracker,
} from './socket-state.js';

/** How often connected sockets have their token checked again, so a revoked user stops receiving. */
export const REAUTH_INTERVAL_MS = 60_000;

const room = {
  user: (id: string) => `user_${id}`,
  role: (role: string, companyId: string) => `role_${role}_${companyId}`,
  company: (companyId: string) => `company_${companyId}`,
  conversation: (id: string) => `conversation_${id}`,
};

const SOCKET_MESSAGES = {
  authRequired: 'Authentication required',
  authFailed: 'Authentication failed',
  notFound: 'Conversation not found',
  accessDenied: 'Access denied',
  rateLimited: 'Too many messages, please slow down',
  sendFailed: 'Failed to send message',
  seenFailed: 'Failed to mark messages as seen',
} as const;

interface SocketData {
  token: string;
  user: AuthUser & { companyId: string };
}

type ClientSocket = Socket & { data: Partial<SocketData> };

const tokenOf = (socket: Socket): string | undefined => {
  const value: unknown =
    Reflect.get(socket.handshake.auth, 'token') ??
    socket.handshake.headers.authorization;
  if (typeof value !== 'string' || !value) return undefined;
  return value.startsWith('Bearer ') ? value.slice(7).trim() : value;
};

const firstIssue = (error: { issues: { message: string }[] }) =>
  error.issues[0]?.message ?? 'Invalid payload';

/**
 * The Socket.IO server of the chat and of live notifications. A socket connects with a valid token of a company user;
 * every message then goes through the global authentication and authorization guards again, so a deactivated user or a
 * changed password ends the connection at the next message, or at the next periodic check for a socket that only
 * listens. Every room is scoped to one user, one company or one conversation the socket has been let into.
 */
@WebSocketGateway()
@Can(RolesPolicy, 'staffOrDriver')
@UseFilters(SocketErrorFilter)
export class RealtimeGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnApplicationShutdown
{
  private readonly logger = new Logger(RealtimeGateway.name);
  private reauthTimer: NodeJS.Timeout | undefined;

  @WebSocketServer() private readonly server!: Server;

  constructor(
    private readonly auth: JwtAuthProvider,
    private readonly chat: ChatService,
    private readonly presence: PresenceRepository,
    private readonly notifications: NotificationsService,
    private readonly tracker: PresenceTracker,
    private readonly limiter: SocketRateLimiter,
    private readonly typing: TypingTracker,
  ) {}

  afterInit(server: Server): void {
    server.use((socket, next) => {
      void this.authenticate(socket).then(
        () => next(),
        (error: unknown) => {
          next(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
    this.reauthTimer = setInterval(() => {
      void this.reauthenticateAll();
    }, REAUTH_INTERVAL_MS);
    this.reauthTimer.unref();
  }

  async handleConnection(client: ClientSocket): Promise<void> {
    const user = client.data.user;
    if (!user) {
      client.disconnect(true);
      return;
    }
    const { id, role, companyId } = user;
    await client.join([
      room.user(id),
      room.role(role, companyId),
      room.company(companyId),
    ]);
    try {
      if (this.tracker.add(id, client.id) === 1) {
        await this.presence.setOnline(id, companyId);
        client.to(room.company(companyId)).emit('userOnline', {
          userId: id,
          companyId,
          timestamp: Date.now(),
        });
      }
      await this.sendPresenceList(client, this.actorOf(user));
    } catch (error) {
      this.logger.error(
        `Connection setup failed for user ${id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async handleDisconnect(client: ClientSocket): Promise<void> {
    this.limiter.clear(client.id);
    const user = client.data.user;
    if (!user) return;
    this.typing.clearUser(user.id);
    if (this.tracker.remove(user.id, client.id) > 0) return;
    const lastSeen = new Date();
    try {
      await this.presence.setOffline(user.id, user.companyId, lastSeen);
    } catch (error) {
      this.logger.error(
        `Could not record user ${user.id} offline`,
        error instanceof Error ? error.stack : String(error),
      );
    }
    this.server.to(room.company(user.companyId)).emit('userOffline', {
      userId: user.id,
      companyId: user.companyId,
      lastSeen: lastSeen.toISOString(),
      timestamp: Date.now(),
    });
  }

  @SubscribeMessage('joinConversation')
  async join(
    @ConnectedSocket() client: ClientSocket,
    @MessageBody() body: unknown,
  ) {
    const parsed = conversationEventSchema.safeParse(body);
    if (!parsed.success)
      return emitSocketError(client, firstIssue(parsed.error), 400);
    const { conversationId } = parsed.data;
    if (await this.refused(client, conversationId)) return;
    for (const name of client.rooms)
      if (name.startsWith('conversation_')) await client.leave(name);
    await client.join(room.conversation(conversationId));
    client.emit('conversationJoined', {
      conversationId,
      timestamp: Date.now(),
    });
  }

  @SubscribeMessage('leaveConversation')
  async leave(
    @ConnectedSocket() client: ClientSocket,
    @MessageBody() body: unknown,
  ) {
    const parsed = conversationEventSchema.safeParse(body);
    if (!parsed.success) return;
    const { conversationId } = parsed.data;
    await client.leave(room.conversation(conversationId));
    client.emit('conversationLeft', { conversationId, timestamp: Date.now() });
  }

  @SubscribeMessage('sendMessage')
  async send(
    @ConnectedSocket() client: ClientSocket,
    @MessageBody() body: unknown,
  ) {
    const tempId: unknown = Reflect.get(Object(body), 'tempId');
    const fail = (error: string, statusCode: number) => {
      emitSocketError(client, error, statusCode);
      return { success: false, error, tempId };
    };
    const parsed = sendMessageEventSchema.safeParse(body);
    if (!parsed.success) return fail(firstIssue(parsed.error), 400);
    if (!this.limiter.allow(client.id))
      return fail(SOCKET_MESSAGES.rateLimited, 429);
    const { conversationId, text } = parsed.data;
    const refused = await this.refused(client, conversationId);
    if (refused) return { success: false, error: refused, tempId };
    try {
      const message = await this.chat.send(
        this.actor(client),
        conversationId,
        text,
      );
      return { success: true, message, tempId };
    } catch (error) {
      if (error instanceof HttpException)
        return fail(error.message, error.getStatus());
      this.logger.error(
        'Socket message could not be stored',
        error instanceof Error ? error.stack : String(error),
      );
      return fail(SOCKET_MESSAGES.sendFailed, 500);
    }
  }

  @SubscribeMessage('markSeen')
  async markSeen(
    @ConnectedSocket() client: ClientSocket,
    @MessageBody() body: unknown,
  ) {
    const parsed = markSeenEventSchema.safeParse(body);
    if (!parsed.success) {
      const error = firstIssue(parsed.error);
      emitSocketError(client, error, 400);
      return { success: false, error };
    }
    const { conversationId, messageId } = parsed.data;
    const refused = await this.refused(client, conversationId);
    if (refused) return { success: false, error: refused };
    try {
      const actor = this.actor(client);
      const count = await this.chat.markSeen(actor, conversationId, messageId);
      client.to(room.conversation(conversationId)).emit('seenUpdate', {
        conversationId,
        userId: actor.id,
        lastSeenMessageId: messageId ?? null,
        timestamp: new Date().toISOString(),
        count,
      });
      client.emit('seenAcknowledged', {
        conversationId,
        lastSeenMessageId: messageId ?? null,
        count,
      });
      return { success: true, count };
    } catch (error) {
      this.logger.error(
        'Messages could not be marked as seen',
        error instanceof Error ? error.stack : String(error),
      );
      emitSocketError(client, SOCKET_MESSAGES.seenFailed, 500);
      return { success: false, error: SOCKET_MESSAGES.seenFailed };
    }
  }

  /** Typing reaches only a conversation the socket has joined, which it could only do as a member. */
  @SubscribeMessage('typing')
  typingStarted(
    @ConnectedSocket() client: ClientSocket,
    @MessageBody() body: unknown,
  ) {
    const conversationId = this.joinedConversation(client, body);
    if (!conversationId) return;
    const userId = this.actor(client).id;
    const target = room.conversation(conversationId);
    this.typing.start(conversationId, userId, () => {
      client.to(target).emit('stopTyping', {
        userId,
        timestamp: Date.now(),
        auto: true,
      });
    });
    client
      .to(target)
      .emit('typing', { userId, conversationId, timestamp: Date.now() });
  }

  @SubscribeMessage('stopTyping')
  typingStopped(
    @ConnectedSocket() client: ClientSocket,
    @MessageBody() body: unknown,
  ) {
    const conversationId = this.joinedConversation(client, body);
    if (!conversationId) return;
    const userId = this.actor(client).id;
    this.typing.stop(conversationId, userId);
    client.to(room.conversation(conversationId)).emit('stopTyping', {
      userId,
      conversationId,
      timestamp: Date.now(),
      auto: false,
    });
  }

  @SubscribeMessage('ping')
  ping(@ConnectedSocket() client: ClientSocket) {
    const actor = this.actor(client);
    return {
      message: 'pong',
      user: actor.id,
      company: actor.companyId,
      timestamp: Date.now(),
    };
  }

  /** Delivers a stored chat message, whichever way it was sent, and notifies the members with no socket open. */
  @OnEvent(CHAT_MESSAGE_CREATED)
  async deliverMessage(event: ChatMessageCreatedEvent): Promise<void> {
    this.server
      .to(event.memberIds.map(room.user))
      .emit('newMessage', event.message);
    const offline = event.memberIds.filter(
      (id) => id !== event.senderId && !this.tracker.isOnline(id),
    );
    if (!offline.length) return;
    try {
      await this.notifications.notify(event.companyId, {
        toUser: offline,
        title: `Message From ${event.senderName || 'Unknown'}`,
        message:
          event.text.length > 50 ? `${event.text.slice(0, 50)}...` : event.text,
        module: 'chat',
        importance: 'high',
        refId: event.conversationId,
        from: event.senderId,
      });
    } catch (error) {
      this.logger.error(
        `Chat notification failed in company ${event.companyId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  @OnEvent(NOTIFICATION_CREATED)
  deliverNotification(event: NotificationCreatedEvent): void {
    if (!event.recipientIds.length) return;
    this.server
      .to(event.recipientIds.map(room.user))
      .emit('newNotification', event.notification);
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.reauthTimer) clearInterval(this.reauthTimer);
    this.typing.clearAll();
    const sockets = this.server
      ? [...this.server.sockets.sockets.values()]
      : [];
    const at = new Date();
    await Promise.allSettled(
      sockets.map(async (socket: ClientSocket) => {
        const user = socket.data.user;
        if (user && this.tracker.remove(user.id, socket.id) === 0)
          await this.presence.setOffline(user.id, user.companyId, at);
      }),
    );
  }

  /** Checks every connected socket's token again; a socket whose user lost access is told and closed. */
  async reauthenticateAll(): Promise<void> {
    const sockets = [...this.server.sockets.sockets.values()];
    await Promise.allSettled(
      sockets.map(async (socket: ClientSocket) => {
        try {
          await this.authenticate(socket);
        } catch (error) {
          emitSocketError(
            socket,
            error instanceof Error ? error.message : SOCKET_MESSAGES.authFailed,
            401,
          );
          socket.disconnect(true);
        }
      }),
    );
  }

  private async authenticate(socket: ClientSocket): Promise<void> {
    const token = tokenOf(socket);
    if (!token) throw new Error(SOCKET_MESSAGES.authRequired);
    let user: AuthUser;
    try {
      user = await this.auth.resolve(token);
    } catch {
      throw new Error(SOCKET_MESSAGES.authFailed);
    }
    const { companyId } = user;
    if (!companyId) throw new Error(SOCKET_MESSAGES.authFailed);
    const previous = socket.data.user;
    if (
      previous &&
      (previous.id !== user.id || previous.companyId !== companyId)
    )
      throw new Error(SOCKET_MESSAGES.authFailed);
    socket.data.token = token;
    socket.data.user = { ...user, companyId };
  }

  /** Why the socket's user may not use this conversation (also sent as `socketError`), or undefined for a member. */
  private async refused(client: ClientSocket, conversationId: string) {
    const membership = await this.chat.membership(
      this.actor(client),
      conversationId,
    );
    if (membership.kind === 'member') return undefined;
    const [error, status] =
      membership.kind === 'missing'
        ? [SOCKET_MESSAGES.notFound, 404]
        : [SOCKET_MESSAGES.accessDenied, 403];
    emitSocketError(client, error, status);
    return error;
  }

  private joinedConversation(client: ClientSocket, body: unknown) {
    const parsed = conversationEventSchema.safeParse(body);
    if (!parsed.success) return undefined;
    const { conversationId } = parsed.data;
    return client.rooms.has(room.conversation(conversationId))
      ? conversationId
      : undefined;
  }

  private async sendPresenceList(client: ClientSocket, actor: ChatActor) {
    const partners = await this.chat.partners(actor);
    const stored = await this.presence.of(partners, actor.companyId);
    client.emit(
      'presenceList',
      partners.map((userId) => {
        const state = stored.get(userId);
        return {
          userId,
          isOnline: this.tracker.isOnline(userId) || state?.online === true,
          lastSeen: state?.lastSeen ?? null,
        };
      }),
    );
  }

  /** The socket's user as the handshake (and every later check) established it. */
  private actor(client: ClientSocket): ChatActor {
    const user = client.data.user;
    if (!user) throw new HttpException(SOCKET_MESSAGES.authFailed, 401);
    return this.actorOf(user);
  }

  private actorOf(user: SocketData['user']): ChatActor {
    return { id: user.id, name: user.name, companyId: user.companyId };
  }
}
