import type { Types } from 'mongoose';
import { z } from 'zod';
import { isoDate, objectId } from '../../../../common/dto/common.schemas.js';
import { listQuerySchema } from '../../../../common/dto/list-query.schema.js';
import {
  compact,
  nameWithJobId,
} from '../../../../common/utils/sanitize.util.js';
import type { TimeOff } from '../../entities/time-off.schema.js';

export const createTimeOffSchema = z.object({
  from: z
    .string({ error: 'Start date is required' })
    .min(1, 'Start date is required')
    .pipe(isoDate('Invalid date format')),
  to: z
    .string({ error: 'End date is required' })
    .min(1, 'End date is required')
    .pipe(isoDate('Invalid date format')),
  reason: z
    .string({ error: 'Reason must be a string' })
    .trim()
    .min(1, 'Reason is required')
    .max(1000, 'Reason must be at most 1000 characters'),
});
export type CreateTimeOffDto = z.infer<typeof createTimeOffSchema>;

export const timeOffDecisionSchema = z.object({
  status: z.enum(['approved', 'rejected'], {
    error: "Status must be 'approved' or 'rejected'",
  }),
  adminNote: z
    .string({ error: 'Admin note must be a string' })
    .trim()
    .max(1000, 'Admin note must be at most 1000 characters')
    .optional()
    .transform((note) => note || undefined),
});
export type TimeOffDecisionDto = z.infer<typeof timeOffDecisionSchema>;

const single = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

/** The legacy list validator: `status` is one of the three decisions, `driverId` an object id when given. */
export const timeOffListQuerySchema = listQuerySchema
  .refine(
    (query) => {
      const status = single(query.status);
      return (
        status === undefined ||
        ['pending', 'approved', 'rejected'].includes(status)
      );
    },
    { message: 'Invalid status', path: ['status'] },
  )
  .refine(
    (query) => {
      const driverId = single(query.driverId);
      return driverId === undefined || objectId().safeParse(driverId).success;
    },
    { message: 'Invalid driver ID', path: ['driverId'] },
  );

export interface DriverRef {
  _id?: Types.ObjectId;
  name?: string;
  driverId?: number;
  phone?: string;
  user?: Types.ObjectId;
}

/** The populated driver of a request; an unpopulated id has none of these fields. */
export const driverOf = (value: unknown): DriverRef =>
  value && typeof value === 'object' ? value : {};

/** The legacy `sanitizeTimeOff`. */
export function toTimeOffResponse(timeOff: TimeOff) {
  return compact(timeOff, {
    id: (t) => t._id,
    requestId: (t) => t.requestId,
    driver: (t) => {
      const { name, driverId } = driverOf(t.driver);
      if (!name) return undefined;
      return driverId ? `${name} (${driverId})` : name;
    },
    phone: (t) => driverOf(t.driver).phone,
    from: (t) => t.from,
    to: (t) => t.to,
    reason: (t) => t.reason,
    status: (t) => t.status,
    adminNote: (t) => t.adminNote,
    approvedBy: (t) => nameWithJobId(t.approvedBy),
    rejectedBy: (t) => nameWithJobId(t.rejectedBy),
    createdAt: (t) => t.createdAt,
    updatedAt: (t) => t.updatedAt,
  });
}
