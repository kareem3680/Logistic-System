import { z } from 'zod';
import { numeric, objectId } from '../../../../common/dto/common.schemas.js';
import { compact, refValue } from '../../../../common/utils/sanitize.util.js';
import {
  TRUCK_SOURCES,
  TRUCK_TYPES,
  type Truck,
} from '../../entities/truck.schema.js';

const required = (message: string) =>
  z.string({ error: message }).trim().min(1, message);
const plateNumber = z
  .string({ error: 'Truck plate number is required' })
  .trim()
  .min(3, 'Plate number must be at least 3 characters')
  .max(15, 'Plate number must be at most 15 characters');
const model = z
  .string({ error: 'Truck model is required' })
  .trim()
  .min(2, 'Model must be at least 2 characters')
  .max(30, 'Model must be at most 30 characters');
const type = z.enum(TRUCK_TYPES, { error: 'Invalid truck type' });
const source = z.enum(TRUCK_SOURCES, { error: 'Invalid truck source' });
const year = numeric(
  'Year must be a valid number between 2010 and next year',
).refine(
  (n) => Number.isInteger(n) && n >= 2010 && n <= new Date().getFullYear() + 1,
  'Year must be a valid number between 2010 and next year',
);
const totalMileage = numeric('totalMileage must be a number').refine(
  (n) => n >= 0,
  'totalMileage must be greater than or equal to 0',
);
const status = z.enum(['available', 'inactive', 'busy'], {
  error: 'Invalid status value',
});

export const createTruckSchema = z.object({
  plateNumber: required('Truck plate number is required').pipe(plateNumber),
  model: required('Truck model is required').pipe(model),
  type: z
    .string({ error: 'Truck type is required' })
    .trim()
    .toLowerCase()
    .pipe(type),
  source: z
    .string({ error: 'Truck source is required' })
    .trim()
    .toLowerCase()
    .pipe(source),
  year,
  totalMileage,
  capacity: numeric('Truck capacity must be a number'),
  fuelPerMile: numeric('fuelPerMile must be a number'),
  status: status.optional(),
  assignedDriver: objectId('Invalid Driver Id Format').optional(),
});
export type CreateTruckDto = z.infer<typeof createTruckSchema>;

export const updateTruckSchema = z.object({
  plateNumber: plateNumber.optional(),
  model: model.optional(),
  type: z.string().trim().toLowerCase().pipe(type).optional(),
  source: z.string().trim().toLowerCase().pipe(source).optional(),
  year: year.optional(),
  totalMileage: totalMileage.optional(),
  capacity: numeric('Truck capacity must be a number').optional(),
  fuelPerMile: numeric('fuelPerMile must be a number').optional(),
  status: status.optional(),
  assignedDriver: objectId('Invalid Driver Id Format').optional(),
});
export type UpdateTruckDto = z.infer<typeof updateTruckSchema>;

/** The truck as the API returns it (the legacy `sanitizeTruck`). */
export function toTruckResponse(truck: Partial<Truck> & Pick<Truck, '_id'>) {
  return compact(truck, {
    id: (t) => t._id,
    truckId: (t) => t.truckId,
    plateNumber: (t) => t.plateNumber,
    model: (t) => t.model,
    type: (t) => t.type,
    source: (t) => t.source,
    year: (t) => t.year,
    totalMileage: (t) => t.totalMileage,
    capacity: (t) => t.capacity,
    fuelPerMile: (t) => t.fuelPerMile,
    status: (t) => t.status,
    assignedDriver: (t) => {
      const name = refValue(t.assignedDriver, 'name');
      return name === undefined
        ? undefined
        : { name, driverId: refValue(t.assignedDriver, 'driverId') };
    },
    createdBy: (t) => refValue(t.createdBy, 'name'),
    updatedBy: (t) => refValue(t.updatedBy, 'name'),
  });
}
