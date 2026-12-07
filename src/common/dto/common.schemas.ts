import { z } from 'zod';
const OBJECT_ID = /^[a-f\d]{24}$/i;

export const objectId = (message = 'Invalid Id Format') =>
  z.string({ error: message }).regex(OBJECT_ID, message);

export const idParam = (message?: string) => objectId(message);

/** ISO 8601 date string (what express-validator's isISO8601 accepted), parsed to a Date. */
export const isoDate = (message = 'must be a valid date') =>
  z
    .string({ error: message })
    .refine((value) => !Number.isNaN(Date.parse(value)), message)
    .transform((value) => new Date(value));

/** A number sent as JSON number or numeric string (multipart forms send strings). */
export const numeric = (message = 'must be a number') =>
  z
    .union([z.number(), z.string().trim().min(1)], { error: message })
    .pipe(z.coerce.number({ error: message }))
    .refine((value) => Number.isFinite(value), message);

export const requiredString = (message: string) =>
  z.string({ error: message }).trim().min(1, message);

export const emailString = (message = 'Invalid email format') =>
  z
    .string({ error: message })
    .trim()
    .toLowerCase()
    .pipe(z.email({ error: message }));

/** A boolean sent as JSON boolean or as the strings express-validator's isBoolean accepted (multipart forms). */
export const booleanish = (message = 'must be boolean') =>
  z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])], {
      error: message,
    })
    .transform((value) => value === true || value === 'true' || value === '1');
