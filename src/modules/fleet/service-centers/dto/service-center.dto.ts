import { z } from 'zod';
import {
  booleanish,
  emailString,
} from '../../../../common/dto/common.schemas.js';
import { compact, refValue } from '../../../../common/utils/sanitize.util.js';
import type { ServiceCenter } from '../../entities/service-center.schema.js';

const COORDINATES = 'location.coordinates must be [longitude, latitude]';

const bounded = (field: string, min: number, max: number) =>
  z
    .string({ error: `${field} is required` })
    .trim()
    .min(1, `${field} is required`)
    .min(min, `${field} must be between ${min} and ${max} characters`)
    .max(max, `${field} must be between ${min} and ${max} characters`);

const location = z.object(
  {
    type: z.literal('Point').default('Point'),
    coordinates: z
      .array(z.number({ error: 'coordinates must be numbers' }), {
        error: 'location.coordinates is required and must be an array',
      })
      .length(2, COORDINATES)
      .refine(
        ([lng = 0, lat = 0]) =>
          lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90,
        'Invalid coordinates range',
      )
      .transform((value) => value as [number, number]),
  },
  {
    error: (issue) =>
      issue.input === undefined
        ? 'location is required'
        : 'location must be an object',
  },
);

const fields = {
  address: z
    .string()
    .trim()
    .min(5, 'address must be between 5 and 200 characters')
    .max(200, 'address must be between 5 and 200 characters'),
  phone: z
    .string({ error: 'phone is required' })
    .trim()
    .min(1, 'phone cannot be empty'),
  email: emailString('Please provide a valid email address'),
  active: booleanish('active must be a boolean value'),
  availability: z
    .string()
    .trim()
    .max(200, 'availability cannot exceed 200 characters'),
  services: z.array(
    z
      .string({ error: 'Each service must be a non-empty string' })
      .trim()
      .min(1, 'Each service must be a non-empty string'),
    { error: 'services must be an array' },
  ),
  notes: z.string().trim().max(500, 'notes cannot exceed 500 characters'),
};

export const createServiceCenterSchema = z.object({
  name: bounded('name', 3, 100),
  city: bounded('city', 2, 50),
  state: bounded('state', 2, 50),
  location,
  phone: fields.phone,
  address: fields.address.optional(),
  email: fields.email.optional(),
  active: fields.active.optional(),
  availability: fields.availability.optional(),
  services: fields.services.optional(),
  notes: fields.notes.optional(),
});
export type CreateServiceCenterDto = z.infer<typeof createServiceCenterSchema>;

export const updateServiceCenterSchema = z.object({
  name: bounded('name', 3, 100).optional(),
  city: bounded('city', 2, 50).optional(),
  state: bounded('state', 2, 50).optional(),
  location: location.optional(),
  phone: fields.phone.optional(),
  address: fields.address.optional(),
  email: fields.email.optional(),
  active: fields.active.optional(),
  availability: fields.availability.optional(),
  services: fields.services.optional(),
  notes: fields.notes.optional(),
});
export type UpdateServiceCenterDto = z.infer<typeof updateServiceCenterSchema>;

/** The legacy `sanitizeServiceCenter`. */
export function toServiceCenterResponse(center: ServiceCenter) {
  return compact(center, {
    id: (c) => c._id,
    name: (c) => c.name,
    city: (c) => c.city,
    state: (c) => c.state,
    address: (c) => c.address,
    location: (c) => c.location,
    phone: (c) => c.phone,
    email: (c) => c.email,
    active: (c) => c.active,
    availability: (c) => c.availability,
    services: (c) => c.services,
    notes: (c) => c.notes,
    createdBy: (c) => refValue(c.createdBy, 'name'),
    updatedBy: (c) => refValue(c.updatedBy, 'name'),
    createdAt: (c) => c.createdAt,
    updatedAt: (c) => c.updatedAt,
  });
}
