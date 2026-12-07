import { z } from 'zod';
import { objectId } from '../../../../common/dto/common.schemas.js';
import { nameWithJobId } from '../../../../common/utils/sanitize.util.js';
import type { Notification } from '../../entities/notification.schema.js';

const userId = objectId('Invalid user ID');

export const createNotificationSchema = z.object({
  title: z
    .string({ error: 'Title is required' })
    .trim()
    .min(1, 'Title is required')
    .max(100, 'Title must be less than 100 characters'),
  message: z
    .string({ error: 'Message is required' })
    .trim()
    .min(1, 'Message is required')
    .max(500, 'Message must be less than 500 characters'),
  module: z
    .enum(['system', 'loads', 'trucks', 'drivers', 'identity'], {
      error: 'Invalid module type',
    })
    .optional(),
  importance: z
    .enum(['low', 'medium', 'high'], { error: 'Invalid importance' })
    .optional(),
  refId: objectId('Invalid reference ID').optional(),
  toRole: z
    .array(
      z.enum(['admin', 'employee', 'driver'], {
        error: 'Each role in toRole must be admin, employee or driver',
      }),
      {
        error: 'toRole must be an array',
      },
    )
    .max(3)
    .optional(),
  // express-validator's isMongoId accepted one id or an array of ids.
  toUser: z
    .union([userId.transform((id) => [id]), z.array(userId).max(500)], {
      error: 'Invalid user ID',
    })
    .optional(),
});
export type CreateNotificationDto = z.infer<typeof createNotificationSchema>;

/** The notification as the API returns it (the legacy `sanitizeNotification`), with this reader's read state. */
export function toNotificationResponse(
  notification: Notification,
  readerId?: string,
) {
  const read =
    notification.status === 'read' ||
    (!!readerId &&
      (notification.readBy ?? []).some((id) => String(id) === readerId));
  return {
    id: notification._id,
    title: notification.title,
    refId: notification.refId ?? undefined,
    message: notification.message,
    module: notification.module,
    importance: notification.importance,
    from: nameWithJobId(notification.from),
    toUser: (notification.toUser ?? [])
      .map(nameWithJobId)
      .filter((name) => name !== undefined),
    toRole: notification.toRole,
    status: read ? 'read' : 'unread',
    createdAt: notification.createdAt,
    updatedAt: notification.updatedAt,
  };
}
export type NotificationResponse = ReturnType<typeof toNotificationResponse>;
