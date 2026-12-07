import { z } from 'zod';

/** The Express app's password rule: at least 5 characters with a letter and a digit. */
export const newPassword = (requiredMessage: string, lengthMessage: string) =>
  z
    .string({ error: requiredMessage })
    .min(1, requiredMessage)
    .min(5, lengthMessage)
    .max(128, 'password must be at most 128 characters')
    .refine(
      (value) => /(?=.*[a-zA-Z])(?=.*\d)/.test(value),
      'Password must contain at least one letter and one number',
    );
