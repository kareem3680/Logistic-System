import { z } from 'zod';

const isoString = (message: string) =>
  z
    .string({ error: message })
    .refine((value) => !Number.isNaN(Date.parse(value)), message);

/** `from` and `to` stay strings: the response echoes them, and each summary reads them as the legacy one did. */
export const truckPeriodSchema = z.object({
  from: isoString("Invalid date format for 'from'").optional(),
  to: isoString("Invalid date format for 'to'").optional(),
});
export const driverPeriodSchema = z.object({
  from: isoString('from date must be a valid ISO8601 date').optional(),
  to: isoString('to date must be a valid ISO8601 date').optional(),
});
export type PeriodQuery = z.infer<typeof truckPeriodSchema>;
