/** In-process event (not durable) raised once a chat message is stored; the realtime gateway delivers it. */
export const CHAT_MESSAGE_CREATED = 'chat.message.created';

export interface ChatMessageCreatedEvent {
  companyId: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  /** Every member of the conversation, the sender included. */
  memberIds: string[];
  text: string;
  message: Record<string, unknown>;
}
