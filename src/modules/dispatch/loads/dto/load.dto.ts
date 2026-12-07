import { z } from 'zod';
import { CURRENCIES } from '../../../../common/constants/index.js';
import {
  isoDate,
  numeric,
  objectId,
} from '../../../../common/dto/common.schemas.js';
import {
  compact,
  nameWithJobId,
  refValue,
} from '../../../../common/utils/sanitize.util.js';
import { LOAD_STATUSES, type Load } from '../../entities/load.schema.js';

const address = (required: string, type: string) =>
  z.object(
    {
      address: z.string({ error: type }).trim().min(1, required).max(300, type),
    },
    { error: required },
  );
const positive = (message: string) =>
  numeric(message).refine((n) => n >= 0.01, message);
const nonNegative = (message: string) =>
  numeric(message).refine((n) => n >= 0, message);
const amount = (message: string) => numeric(message);
const date = (message: string) => isoDate(message);
const truckType = z
  .string({ error: 'truckType is required' })
  .trim()
  .toLowerCase()
  .pipe(
    z.enum(['van', 'reefer'], {
      error: 'truckType must be one of [van, reefer]',
    }),
  );
const currency = z.enum(CURRENCIES, {
  error: 'currency must be one of [USD, EUR, EGP, GBP, SAR]',
});
const destination = z
  .array(
    address(
      'Each destination address is required',
      'Each destination address must be a string',
    ),
    {
      error: 'Destination must be a non-empty array',
    },
  )
  .min(1, 'Destination must be a non-empty array')
  .max(50);
const text = (message: string) =>
  z.string({ error: message }).trim().max(500, message);

/** A reefer needs a temperature; any other truck has none. */
const withTemperature = <T extends { truckType?: string; truckTemp?: number }>(
  load: T,
  ctx: z.RefinementCtx,
) => {
  if (load.truckType === 'reefer' && load.truckTemp === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['truckTemp'],
      message: 'truckTemp is required for reefer trucks',
    });
  }
};

export const createLoadSchema = z
  .object({
    origin: address(
      'Origin address is required',
      'Origin address must be a string',
    ),
    DHO: address('DHO address is required', 'DHO address must be a string'),
    destination,
    pickupAt: date('pickupAt must be a valid date'),
    completedAt: date('completedAt must be a valid date'),
    loadId: z
      .string({ error: 'loadId is required' })
      .trim()
      .min(1, 'loadId is required')
      .max(100),
    driverId: objectId('Invalid driverId'),
    truckId: objectId('Invalid truckId'),
    truckType,
    truckTemp: numeric('truckTemp must be a valid number').optional(),
    distanceMiles: positive('distanceMiles must be greater than 0'),
    pricePerMile: positive('pricePerMile must be greater than 0'),
    totalPrice: positive('totalPrice must be greater than 0'),
    bonus: amount('bonus must be a number').optional(),
    detention: amount('detention must be a number').optional(),
    deduction: amount('deduction must be a number').optional(),
    reason: text('reason must be a string').optional(),
    currency: currency.optional(),
    feesNumber: z
      .string({ error: 'feesNumber must be a string' })
      .trim()
      .max(100)
      .optional(),
  })
  .superRefine(withTemperature);
export type CreateLoadDto = z.infer<typeof createLoadSchema>;

/** Fields the legacy update refused by name: assignments and status change only through their own routes. */
export const RESTRICTED_LOAD_FIELDS = [
  'driverId',
  'truckId',
  'status',
  'deliveredAt',
  'cancelledAt',
] as const;

export const updateLoadSchema = z
  .object({
    origin: address(
      'Origin address is required if provided',
      'Origin address must be a string',
    ).optional(),
    DHO: address(
      'DHO address is required if provided',
      'DHO address must be a string',
    ).optional(),
    destination: destination.optional(),
    pickupAt: date('pickupAt must be a valid date').optional(),
    completedAt: date('completedAt must be a valid date').optional(),
    arrivalAtShipper: date('arrivalAtShipper must be a valid date').optional(),
    leftShipper: date('leftShipper must be a valid date').optional(),
    arrivalAtReceiver: date(
      'arrivalAtReceiver must be a valid date',
    ).optional(),
    leftReceiver: date('leftReceiver must be a valid date').optional(),
    loadId: z
      .string({ error: 'loadId must be a string' })
      .trim()
      .min(1, 'loadId must be a string')
      .max(100)
      .optional(),
    truckType: truckType.optional(),
    truckTemp: numeric('truckTemp must be a valid number').optional(),
    distanceMiles: nonNegative(
      'distanceMiles must be a positive number',
    ).optional(),
    pricePerMile: positive('pricePerMile must be positive').optional(),
    totalPrice: nonNegative('totalPrice must be positive').optional(),
    bonus: amount('bonus must be a number').optional(),
    detention: amount('detention must be a number').optional(),
    deduction: amount('deduction must be a number').optional(),
    reason: text('reason must be a string').optional(),
    currency: currency.optional(),
    feesNumber: z
      .string({ error: 'feesNumber must be a string' })
      .trim()
      .max(100)
      .optional(),
    // Present only so that the service can refuse them with the legacy message.
    driverId: z.unknown().optional(),
    truckId: z.unknown().optional(),
    status: z.unknown().optional(),
    deliveredAt: z.unknown().optional(),
    cancelledAt: z.unknown().optional(),
  })
  .superRefine(withTemperature);
export type UpdateLoadDto = z.infer<typeof updateLoadSchema>;

export const updateLoadStatusSchema = z.object({
  status: z
    .string({ error: 'Status is required' })
    .min(1, 'Status is required')
    .pipe(
      z.enum(LOAD_STATUSES, {
        error:
          'Status must be one of [pending, in_transit, delivered, cancelled]',
      }),
    ),
  deliveredAt: date('deliveredAt must be a valid date').optional(),
});
export type UpdateLoadStatusDto = z.infer<typeof updateLoadStatusSchema>;

const links = (docs: Load['documents'] | undefined) =>
  (docs ?? []).map((d) => ({
    viewLink: d.viewLink,
    downloadLink: d.downloadLink,
  }));

/** The load as the API returns it (the legacy `sanitizeLoad`), from a populated record. */
export function toLoadResponse(load: Load) {
  return compact(load, {
    id: (l) => l._id,
    loadId: (l) => l.loadId,
    origin: (l) => l.origin?.address,
    DHO: (l) => l.DHO?.address,
    destination: (l) => (l.destination ?? []).map((d) => d.address),
    pickupAt: (l) => l.pickupAt,
    completedAt: (l) => l.completedAt,
    arrivalAtShipper: (l) => l.arrivalAtShipper,
    leftShipper: (l) => l.leftShipper,
    arrivalAtReceiver: (l) => l.arrivalAtReceiver,
    leftReceiver: (l) => l.leftReceiver,
    deliveredAt: (l) => l.deliveredAt,
    cancelledAt: (l) => l.cancelledAt,
    truckType: (l) => l.truckType,
    truckTemp: (l) => l.truckTemp,
    distanceMiles: (l) => l.distanceMiles,
    pricePerMile: (l) => l.pricePerMile,
    totalPrice: (l) => l.totalPrice,
    bonus: (l) => l.bonus,
    detention: (l) => l.detention,
    deduction: (l) => l.deduction,
    reason: (l) => l.reason,
    feesNumber: (l) => l.feesNumber,
    currency: (l) => l.currency,
    status: (l) => l.status,
    driverId: (l) => {
      if (refValue(l.driverId, 'name') === undefined) return undefined;
      return {
        driverId: refValue(l.driverId, 'driverId'),
        name: nameWithJobId(l.driverId),
        phone: refValue(l.driverId, 'phone'),
        user: refValue(l.driverId, 'user'),
      };
    },
    truckId: (l) =>
      refValue(l.truckId, 'plateNumber') === undefined
        ? undefined
        : {
            truckId: refValue(l.truckId, 'truckId'),
            model: refValue(l.truckId, 'model'),
            plateNumber: refValue(l.truckId, 'plateNumber'),
          },
    comments: (l) =>
      (l.comments ?? []).map((c) => ({
        text: c.text,
        type: c.type,
        addedBy: nameWithJobId(c.addedBy),
        updatedBy: nameWithJobId(c.updatedBy),
        createdAt: c.createdAt,
      })),
    documents: (l) => links(l.documents),
    documentsForDriver: (l) => links(l.documentsForDriver),
    createdBy: (l) => nameWithJobId(l.createdBy),
    updatedBy: (l) => nameWithJobId(l.updatedBy),
  });
}
