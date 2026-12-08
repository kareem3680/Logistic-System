import { z } from 'zod';
import { objectId } from '../../../../common/dto/common.schemas.js';
import { compact, refValue } from '../../../../common/utils/sanitize.util.js';
import type { Conversation } from '../../entities/conversation.schema.js';
import type { Message } from '../../entities/message.schema.js';

export const MAX_MESSAGE_LENGTH = 10_000;
export const MESSAGE_TOO_LONG = 'Message too long (max 10,000 characters)';

export const startConversationSchema = z.object({
  userId: z
    .string({ error: 'userId is required' })
    .min(1, 'userId is required')
    .pipe(objectId('Invalid userId format')),
});
export type StartConversationDto = z.infer<typeof startConversationSchema>;

const messageText = z
  .string({ error: 'Message text is required' })
  .min(1, 'Message text is required')
  .max(MAX_MESSAGE_LENGTH, MESSAGE_TOO_LONG);

export const sendMessageSchema = z.object({ text: messageText });
export type SendMessageDto = z.infer<typeof sendMessageSchema>;

/** The body is optional: clients send `PUT seen/:id` with none. */
export const markSeenSchema = z
  .object({ messageId: objectId('Invalid message ID').optional() })
  .default({});
export type MarkSeenDto = z.infer<typeof markSeenSchema>;

/** Socket payloads: the same rules, with the socket's own messages for the ids. */
export const conversationEventSchema = z.object({
  conversationId: objectId('Invalid conversation ID'),
});
export const sendMessageEventSchema = conversationEventSchema.extend({
  text: z
    .string({ error: 'Message text is required' })
    .trim()
    .min(1, 'Message text is required')
    .max(MAX_MESSAGE_LENGTH, MESSAGE_TOO_LONG),
  tempId: z.union([z.string().max(100), z.number()]).optional(),
});
export const markSeenEventSchema = conversationEventSchema.extend({
  messageId: objectId('Invalid message ID').optional(),
});

const person = (value: unknown) => {
  const id = refValue(value, '_id');
  return id ? { id, name: refValue(value, 'name') } : undefined;
};

/** The legacy `sanitizeConversation`. */
export function toConversationResponse(conversation: Conversation) {
  return compact(conversation, {
    id: (c) => c._id,
    members: (c) => c.members.map(person).filter(Boolean),
    lastMessage: (c) =>
      c.lastMessage?.text === undefined
        ? undefined
        : {
            text: c.lastMessage.text,
            sender: person(c.lastMessage.sender) ?? null,
            createdAt: c.lastMessage.createdAt,
          },
    createdAt: (c) => c.createdAt,
    updatedAt: (c) => c.updatedAt,
  });
}

/** The legacy `sanitizeMessage`, with the sender's name. */
export function toMessageResponse(message: Message) {
  return compact(message, {
    id: (m) => m._id,
    conversationId: (m) => m.conversationId,
    text: (m) => m.text,
    sender: (m) => person(m.sender) ?? { id: m.sender },
    seen: (m) => m.seen,
    createdAt: (m) => m.createdAt,
    updatedAt: (m) => m.updatedAt,
  });
}
