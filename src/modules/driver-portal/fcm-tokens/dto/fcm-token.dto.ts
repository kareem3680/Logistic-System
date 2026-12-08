import { z } from 'zod';

export const saveFcmTokenSchema = z.object({
  fcmToken: z
    .string({
      error: (issue) =>
        issue.input === undefined
          ? 'FCM token is required'
          : 'FCM token must be a string',
    })
    .trim()
    .min(1, 'FCM token is required')
    .max(4096, 'FCM token is too long'),
});
export type SaveFcmTokenDto = z.infer<typeof saveFcmTokenSchema>;
