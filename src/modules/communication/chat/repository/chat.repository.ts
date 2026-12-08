import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import { MODEL } from '../../../../shared/database/models.js';
import type { Conversation } from '../../entities/conversation.schema.js';
import type { Message } from '../../entities/message.schema.js';

const MEMBERS = { path: 'members', select: 'name role avatar' };
const LAST_SENDER = { path: 'lastMessage.sender', select: 'name' };
const SENDER = { path: 'sender', select: 'name' };

const oid = (id: string) => new Types.ObjectId(id);

/** Where a user stands towards a conversation of their company. */
export type Membership =
  | { kind: 'member'; members: string[] }
  | { kind: 'stranger' }
  | { kind: 'missing' };

/** Conversations and their messages. Every method is scoped to one company. */
@Injectable()
export class ChatRepository {
  constructor(
    @InjectModel(MODEL.Conversation)
    private readonly conversations: Model<Conversation>,
    @InjectModel(MODEL.Message) private readonly messages: Model<Message>,
  ) {}

  async findBetween(a: string, b: string, companyId: string) {
    return this.conversations
      .findOne({
        members: { $all: [oid(a), oid(b)] },
        companyId: oid(companyId),
      })
      .populate([MEMBERS, LAST_SENDER])
      .lean<Conversation>();
  }

  async create(a: string, b: string, companyId: string) {
    const created = await this.conversations.create({
      members: [oid(a), oid(b)],
      companyId: oid(companyId),
    });
    return this.conversations
      .findById(created._id)
      .populate([MEMBERS, LAST_SENDER])
      .lean<Conversation>();
  }

  async listFor(userId: string, companyId: string) {
    return this.conversations
      .find({ members: oid(userId), companyId: oid(companyId) })
      .sort({ updatedAt: -1 })
      .populate([MEMBERS, LAST_SENDER])
      .lean<Conversation[]>();
  }

  async membership(
    conversationId: string,
    userId: string,
    companyId: string,
  ): Promise<Membership> {
    const conversation = await this.conversations
      .findOne({ _id: oid(conversationId), companyId: oid(companyId) })
      .select('members')
      .lean<Pick<Conversation, 'members'>>();
    if (!conversation) return { kind: 'missing' };
    const members = conversation.members.map(String);
    return members.includes(userId)
      ? { kind: 'member', members }
      : { kind: 'stranger' };
  }

  /** Every user who shares a conversation with this one, in the company. */
  async partnersOf(userId: string, companyId: string): Promise<string[]> {
    const ids = await this.conversations.distinct('members', {
      members: oid(userId),
      companyId: oid(companyId),
    });
    return ids.map(String).filter((id) => id !== userId);
  }

  /**
   * Takes the next sequence number and records the last message in one write that only a member can make, then stores
   * the message. Null when the sender is not (or no longer) a member.
   */
  async addMessage(
    conversationId: string,
    sender: string,
    text: string,
    companyId: string,
  ) {
    const conversation = await this.conversations
      .findOneAndUpdate(
        {
          _id: oid(conversationId),
          members: oid(sender),
          companyId: oid(companyId),
        },
        {
          $inc: { messageSequence: 1 },
          $set: {
            lastMessage: { text, sender: oid(sender), createdAt: new Date() },
          },
        },
        { new: true, projection: { messageSequence: 1 } },
      )
      .lean<Pick<Conversation, 'messageSequence'>>();
    if (!conversation) return null;
    const message = await this.messages.create({
      conversationId: oid(conversationId),
      sender: oid(sender),
      text,
      sequenceNumber: conversation.messageSequence,
      companyId: oid(companyId),
    });
    return this.messages.findById(message._id).populate(SENDER).lean<Message>();
  }

  async listMessages(conversationId: string, companyId: string) {
    return this.messages
      .find({ conversationId: oid(conversationId), companyId: oid(companyId) })
      .sort({ sequenceNumber: 1 })
      .populate(SENDER)
      .lean<Message[]>();
  }

  /**
   * Marks the other members' unseen messages as seen, up to `messageId` when it is a message of this conversation
   * (otherwise all of them, as the legacy code did). Returns how many changed.
   */
  async markSeen(
    conversationId: string,
    reader: string,
    companyId: string,
    messageId?: string,
  ): Promise<number> {
    const scope = {
      conversationId: oid(conversationId),
      companyId: oid(companyId),
    };
    let upTo: number | undefined;
    if (messageId) {
      const target = await this.messages
        .findOne({ ...scope, _id: oid(messageId) })
        .select('sequenceNumber')
        .lean<Pick<Message, 'sequenceNumber'>>();
      upTo = target?.sequenceNumber;
    }
    const result = await this.messages.updateMany(
      {
        ...scope,
        sender: { $ne: oid(reader) },
        seen: false,
        ...(upTo === undefined ? {} : { sequenceNumber: { $lte: upTo } }),
      },
      { $set: { seen: true } },
    );
    return result.modifiedCount;
  }
}
