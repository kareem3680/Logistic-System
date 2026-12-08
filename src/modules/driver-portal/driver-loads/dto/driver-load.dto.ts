import { z } from 'zod';
import { isoDate } from '../../../../common/dto/common.schemas.js';
import { compact } from '../../../../common/utils/sanitize.util.js';
import type { Load } from '../../../dispatch/entities/load.schema.js';

export const APPOINTMENT_FIELDS = [
  'arrivalAtShipper',
  'leftShipper',
  'arrivalAtReceiver',
  'leftReceiver',
] as const;

/** Unknown keys are kept so the service can refuse them with the legacy message. */
export const appointmentSchema = z.looseObject({
  arrivalAtShipper: isoDate('arrivalAtShipper must be a valid date').optional(),
  leftShipper: isoDate('leftShipper must be a valid date').optional(),
  arrivalAtReceiver: isoDate(
    'arrivalAtReceiver must be a valid date',
  ).optional(),
  leftReceiver: isoDate('leftReceiver must be a valid date').optional(),
});
export type AppointmentDto = z.infer<typeof appointmentSchema>;

/** A load as its driver sees it (the legacy `sanitizeDriverLoad`): no prices, only driver comments. */
export function toDriverLoadResponse(load: Load) {
  return compact(load, {
    id: (l) => l._id,
    loadId: (l) => l.loadId,
    truckId: (l) => l.truckId,
    truckTemp: (l) => l.truckTemp,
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
    distanceMiles: (l) => l.distanceMiles,
    status: (l) => l.status,
    comments: (l) =>
      (l.comments ?? [])
        .filter((c) => c.type === 'driver')
        .map((c) => ({ text: c.text, createdAt: c.createdAt })),
    documentsForDriver: (l) =>
      (l.documentsForDriver ?? []).map((d) => ({
        viewLink: d.viewLink,
        downloadLink: d.downloadLink,
      })),
  });
}
