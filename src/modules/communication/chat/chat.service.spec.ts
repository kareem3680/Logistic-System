import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { double, hex, oid, record } from '../../../../test/support/unit.js';
import { UsersRepository } from '../../identity/users/repository/users.repository.js';
import type { Conversation } from '../entities/conversation.schema.js';
import type { Message } from '../entities/message.schema.js';
import { CHAT_MESSAGE_CREATED } from './chat.events.js';
import { ChatService, type ChatActor } from './chat.service.js';
import { ChatRepository } from './repository/chat.repository.js';

describe('ChatService', () => {
  let chat: ReturnType<typeof double<ChatRepository>>;
  let users: ReturnType<typeof double<UsersRepository>>;
  let events: ReturnType<typeof double<EventEmitter2>>;
  let service: ChatService;
  let actor: ChatActor;
  const other = hex();
  const conversationId = hex();

  const conversation = () =>
    record<Conversation>({
      _id: oid(),
      members: [oid(), oid()],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

  beforeEach(() => {
    actor = { id: hex(), name: 'Ann', companyId: hex() };
    chat = double<ChatRepository>();
    users = double<UsersRepository>({
      countInCompanyByIds: vi.fn(async () => 2),
    });
    events = double<EventEmitter2>({ emit: vi.fn(() => true) });
    service = new ChatService(chat, users, events);
  });

  describe('start', () => {
    it('refuses a conversation with yourself', async () => {
      await expect(service.start(actor, actor.id)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('refuses a user outside the company', async () => {
      users.countInCompanyByIds.mockResolvedValue(1);
      await expect(service.start(actor, other)).rejects.toThrow(
        'One or both users not found in your company',
      );
      expect(users.countInCompanyByIds).toHaveBeenCalledWith(
        [actor.id, other],
        actor.companyId,
      );
    });

    it('returns the existing conversation without creating another', async () => {
      const existing = conversation();
      chat.findBetween = vi.fn(async () => existing);
      chat.create = vi.fn();
      const result = await service.start(actor, other);
      expect(result.id).toBe(existing._id);
      expect(chat.create).not.toHaveBeenCalled();
    });

    it('creates the conversation the first time', async () => {
      const created = conversation();
      chat.findBetween = vi.fn(async () => null);
      chat.create = vi.fn(async () => created);
      expect((await service.start(actor, other)).id).toBe(created._id);
      expect(chat.create).toHaveBeenCalledWith(
        actor.id,
        other,
        actor.companyId,
      );
    });

    it('answers 404 if the new conversation cannot be read back', async () => {
      chat.findBetween = vi.fn(async () => null);
      chat.create = vi.fn(async () => null);
      await expect(service.start(actor, other)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('membership errors', () => {
    it('answers 404 for a conversation of no company of the actor, and 403 for a stranger', async () => {
      chat.membership = vi.fn(async () => ({ kind: 'missing' as const }));
      await expect(service.messages(actor, conversationId)).rejects.toThrow(
        'Conversation not found in your company',
      );
      chat.membership = vi.fn(async () => ({ kind: 'stranger' as const }));
      await expect(
        service.markSeen(actor, conversationId),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(chat.membership).toHaveBeenCalledWith(
        conversationId,
        actor.id,
        actor.companyId,
      );
    });
  });

  describe('send', () => {
    const members = () => [actor.id, other];

    beforeEach(() => {
      chat.membership = vi.fn(async () => ({
        kind: 'member' as const,
        members: members(),
      }));
    });

    it('stores the message and raises the delivery event', async () => {
      const stored = record<Message>({
        _id: oid(),
        conversationId: oid(),
        text: 'hello',
        sender: oid(),
        seen: false,
      });
      chat.addMessage = vi.fn(async () => stored);
      const message = await service.send(actor, conversationId, 'hello');
      expect(message).toMatchObject({ id: stored._id, text: 'hello' });
      expect(events.emit).toHaveBeenCalledWith(CHAT_MESSAGE_CREATED, {
        companyId: actor.companyId,
        conversationId,
        senderId: actor.id,
        senderName: 'Ann',
        memberIds: members(),
        text: 'hello',
        message,
      });
    });

    it('answers 403 when the sender left the conversation meanwhile', async () => {
      chat.addMessage = vi.fn(async () => null);
      await expect(
        service.send(actor, conversationId, 'hello'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(events.emit).not.toHaveBeenCalled();
    });
  });

  it("lists conversations, messages and partners within the actor's company", async () => {
    chat.listFor = vi.fn(async () => [conversation()]);
    chat.listMessages = vi.fn(async () => []);
    chat.partnersOf = vi.fn(async () => [other]);
    chat.markSeen = vi.fn(async () => 3);
    chat.membership = vi.fn(async () => ({
      kind: 'member' as const,
      members: [actor.id, other],
    }));
    expect(await service.conversations(actor)).toHaveLength(1);
    expect(await service.messages(actor, conversationId)).toEqual([]);
    expect(await service.partners(actor)).toEqual([other]);
    const messageId = hex();
    expect(await service.markSeen(actor, conversationId, messageId)).toBe(3);
    expect(chat.markSeen).toHaveBeenCalledWith(
      conversationId,
      actor.id,
      actor.companyId,
      messageId,
    );
    expect(chat.listFor).toHaveBeenCalledWith(actor.id, actor.companyId);
  });
});
