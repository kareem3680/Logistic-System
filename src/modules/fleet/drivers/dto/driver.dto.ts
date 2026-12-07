import { z } from 'zod';
import { CURRENCIES } from '../../../../common/constants/index.js';
import {
  booleanish,
  emailString,
  isoDate,
  numeric,
  objectId,
} from '../../../../common/dto/common.schemas.js';
import { compact, refValue } from '../../../../common/utils/sanitize.util.js';
import { DRIVER_STATUSES, type Driver } from '../../entities/driver.schema.js';

const name = z
  .string({ error: 'Driver name is required' })
  .trim()
  .min(3, 'Name must be at least 3 characters')
  .max(30, 'Name must be at most 30 characters');
const pricePerMile = numeric('Price per mile must be positive').refine(
  (n) => n > 0,
  'Price per mile must be positive',
);
const status = z.enum(DRIVER_STATUSES, { error: 'Invalid status value' });
const currency = z.enum(CURRENCIES, { error: 'Invalid currency type' });

export const createDriverSchema = z.object({
  name: z
    .string({ error: 'Driver name is required' })
    .trim()
    .min(1, 'Driver name is required')
    .pipe(name),
  email: emailString('Invalid email format').optional(),
  phone: z
    .string({ error: 'Phone number is required' })
    .trim()
    .min(1, 'Phone number is required'),
  licenseNumber: z
    .string({ error: 'License number is required' })
    .trim()
    .min(1, 'License number is required'),
  status: status.optional(),
  toggle: booleanish('Toggle must be boolean').optional(),
  pricePerMile,
  currency: currency.optional(),
  assignedTruck: objectId('Invalid Truck Id Format').optional(),
  user: objectId('Invalid user Format'),
  hireDate: isoDate('Invalid hire date format').optional(),
});
export type CreateDriverDto = z.infer<typeof createDriverSchema>;

/** Multipart or JSON: every field optional; documents come as files. */
export const updateDriverSchema = z.object({
  name: name.optional(),
  email: emailString('Invalid email format').optional(),
  phone: z.string().trim().min(1, 'Phone number cannot be empty').optional(),
  licenseNumber: z
    .string()
    .trim()
    .min(1, 'License number cannot be empty')
    .optional(),
  status: status.optional(),
  toggle: booleanish('Toggle must be boolean').optional(),
  pricePerMile: pricePerMile.optional(),
  currency: currency.optional(),
  assignedTruck: objectId('Invalid Truck Id Format').optional(),
  user: objectId('Invalid user Format').optional(),
  hireDate: isoDate('Invalid hire date format').optional(),
});
export type UpdateDriverDto = z.infer<typeof updateDriverSchema>;

/** The driver as the API returns it (the legacy `sanitizeDriver`). */
export function toDriverResponse(
  driver: Partial<Driver> & Pick<Driver, '_id'>,
) {
  return compact(driver, {
    id: (d) => d._id,
    driverId: (d) => d.driverId,
    name: (d) => d.name,
    email: (d) => d.email,
    phone: (d) => d.phone,
    pricePerMile: (d) => d.pricePerMile,
    currency: (d) => d.currency,
    licenseNumber: (d) => d.licenseNumber,
    documents: (d) => d.documents,
    status: (d) => d.status,
    toggle: (d) => d.toggle,
    assignedTruck: (d) => refValue(d.assignedTruck, 'plateNumber'),
    hireDate: (d) => d.hireDate,
    createdBy: (d) => refValue(d.createdBy, 'name'),
    updatedBy: (d) => refValue(d.updatedBy, 'name'),
    user: (d) => d.user,
  });
}
