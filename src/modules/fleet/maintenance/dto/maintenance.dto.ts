import { z } from 'zod';
import {
  isoDate,
  numeric,
  objectId,
  requiredString,
} from '../../../../common/dto/common.schemas.js';
import { compact, refValue } from '../../../../common/utils/sanitize.util.js';
import type { Maintenance } from '../../entities/maintenance.schema.js';

const REPEAT_BY = ['time', 'mile'] as const;
const repeatBy = z.enum(REPEAT_BY, { error: 'repeatBy must be: time | mile' });
const count = (field: string) =>
  numeric(`${field} must be a number`).refine(
    (value) => value >= 0,
    `${field} must not be negative`,
  );

const truckEntry = z.object({
  truck: objectId('Invalid truck ID').optional(),
  lastDoneAt: isoDate('lastDoneAt must be a valid date').optional(),
  lastDoneMile: count('lastDoneMile').optional(),
});
const statusPerTruck = z
  .array(truckEntry, { error: 'statusPerTruck must be a non-empty array' })
  .min(1, 'statusPerTruck must be a non-empty array');

const optionalFields = {
  description: z.string().trim().max(1000).optional(),
  notes: z.string().trim().max(1000).optional(),
  cost: count('cost').optional(),
  intervalDays: count('intervalDays').optional(),
  remindBeforeDays: count('remindBeforeDays').optional(),
  intervalMile: count('intervalMile').optional(),
  remindBeforeMile: count('remindBeforeMile').optional(),
};

type Entries = z.infer<typeof statusPerTruck>;

/** The legacy per-truck rules: each entry names a truck and the last service its schedule counts from. */
function checkEntries(
  entries: Entries | undefined,
  mode: (typeof REPEAT_BY)[number] | undefined,
  ctx: z.RefinementCtx,
) {
  entries?.forEach((entry, idx) => {
    const issue = (message: string) =>
      ctx.addIssue({
        code: 'custom',
        message,
        path: ['statusPerTruck', idx],
      });
    if (!entry.truck) issue(`truck is required at index ${idx}`);
    if (mode === 'time' && !entry.lastDoneAt)
      issue(`lastDoneAt is required for truck at index ${idx}`);
    if (mode === 'mile' && entry.lastDoneMile === undefined)
      issue(`lastDoneMile is required for truck at index ${idx}`);
  });
}

export const createMaintenanceSchema = z
  .object({
    type: requiredString('type is required'),
    repeatBy: z.enum(REPEAT_BY, {
      error: (issue) =>
        issue.input === undefined
          ? 'repeatBy is required'
          : 'repeatBy must be: time | mile',
    }),
    statusPerTruck: z
      .array(truckEntry, {
        error: (issue) =>
          issue.input === undefined
            ? 'statusPerTruck is required'
            : 'statusPerTruck must be a non-empty array',
      })
      .min(1, 'statusPerTruck must be a non-empty array'),
    serviceCenter: objectId('Invalid service center ID').optional(),
    ...optionalFields,
  })
  .superRefine((body, ctx) => {
    const required = (field: keyof typeof body, mode: string) => {
      if (body[field] === undefined)
        ctx.addIssue({
          code: 'custom',
          message: `${field} is required when repeatBy = ${mode}`,
          path: [field],
        });
    };
    if (body.repeatBy === 'time') {
      required('intervalDays', 'time');
      required('remindBeforeDays', 'time');
    } else {
      required('intervalMile', 'mile');
      required('remindBeforeMile', 'mile');
    }
    checkEntries(body.statusPerTruck, body.repeatBy, ctx);
  });
export type CreateMaintenanceDto = z.infer<typeof createMaintenanceSchema>;

export const updateMaintenanceSchema = z
  .object({
    type: requiredString('type cannot be empty').optional(),
    repeatBy: repeatBy.optional(),
    statusPerTruck: statusPerTruck.optional(),
    serviceCenter: objectId('Invalid service center ID').nullable().optional(),
    ...optionalFields,
  })
  .superRefine((body, ctx) =>
    checkEntries(body.statusPerTruck, body.repeatBy, ctx),
  );
export type UpdateMaintenanceDto = z.infer<typeof updateMaintenanceSchema>;

/** The legacy `sanitizeMaintenance`: entries whose truck no longer exists are left out. */
export function toMaintenanceResponse(maintenance: Maintenance) {
  return compact(maintenance, {
    id: (m) => m._id,
    type: (m) => m.type,
    repeatBy: (m) => m.repeatBy,
    intervalDays: (m) => m.intervalDays,
    intervalMile: (m) => m.intervalMile,
    remindBeforeDays: (m) => m.remindBeforeDays,
    remindBeforeMile: (m) => m.remindBeforeMile,
    serviceCenter: (m) => refValue(m.serviceCenter, 'name'),
    createdBy: (m) => refValue(m.createdBy, 'name'),
    updatedBy: (m) => refValue(m.updatedBy, 'name'),
    statusPerTruck: (m) =>
      m.statusPerTruck.flatMap((entry) => {
        if (!entry.truck) return [];
        const row = {
          truckId: refValue(entry.truck, '_id'),
          plateNumber: refValue(entry.truck, 'plateNumber'),
          totalMileage: refValue(entry.truck, 'totalMileage'),
          status: entry.status,
          nextDueDate: entry.nextDueDate,
          nextDueMile: entry.nextDueMile,
          lastDoneAt: entry.lastDoneAt,
          lastDoneMile: entry.lastDoneMile,
        };
        return [
          Object.fromEntries(
            Object.entries(row).filter(
              ([, value]) => value !== undefined && value !== null,
            ),
          ),
        ];
      }),
    createdAt: (m) => m.createdAt,
    updatedAt: (m) => m.updatedAt,
  });
}
