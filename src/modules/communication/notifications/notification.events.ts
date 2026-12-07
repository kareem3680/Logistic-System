import type { NotificationResponse } from './dto/notification.dto.js';

/** In-process event (not durable) raised once a notification is stored; the realtime gateway delivers it. */
export const NOTIFICATION_CREATED = 'notification.created';

export interface NotificationCreatedEvent {
  companyId: string;
  /** Active users of the company the notification is addressed to, by id or role. */
  recipientIds: string[];
  notification: NotificationResponse;
}
