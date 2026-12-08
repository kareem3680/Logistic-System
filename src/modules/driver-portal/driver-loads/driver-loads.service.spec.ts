import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  double,
  hex,
  oid,
  passThroughCache,
  record,
  tenantOf,
} from '../../../../test/support/unit.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import {
  GoogleDriveService,
  type StoredDocument,
  type UploadedFile,
} from '../../../shared/storage/google-drive.service.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import type { Load } from '../../dispatch/entities/load.schema.js';
import { LoadsRepository } from '../../dispatch/loads/repository/loads.repository.js';
import type { Driver } from '../../fleet/entities/driver.schema.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import { DriverLoadsService } from './driver-loads.service.js';
import { appointmentSchema } from './dto/driver-load.dto.js';

const file: UploadedFile = {
  originalname: 'pod.pdf',
  mimetype: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4'),
};
const stored: StoredDocument = {
  fileId: 'f1',
  viewLink: 'v',
  downloadLink: 'd',
};

describe('DriverLoadsService', () => {
  let loads: ReturnType<typeof double<LoadsRepository>>;
  let drivers: ReturnType<typeof double<DriversRepository>>;
  let drive: ReturnType<typeof double<GoogleDriveService>>;
  let notifications: ReturnType<typeof double<NotificationsService>>;
  let cache: ReturnType<typeof passThroughCache>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let driver: Driver;
  let service: DriverLoadsService;

  beforeEach(() => {
    driver = record<Driver>({ _id: oid(), name: 'Dan', driverId: 501 });
    loads = double<LoadsRepository>();
    drivers = double<DriversRepository>({
      idOfUser: vi.fn(async () => driver._id),
      findByUser: vi.fn(async () => driver),
    });
    drive = double<GoogleDriveService>({
      upload: vi.fn(async () => [stored]),
      removeQuietly: vi.fn(async () => undefined),
    });
    notifications = double<NotificationsService>({
      notify: vi.fn(async () => record({})),
    });
    cache = passThroughCache();
    tenant = tenantOf({ role: 'driver' });
    companyId = tenant.companyId();
    service = new DriverLoadsService(
      loads,
      drivers,
      drive,
      notifications,
      cache,
      tenant,
    );
  });

  describe('list', () => {
    it('lists the loads of the caller’s driver profile, cached per user and week', async () => {
      loads.listForDriver = vi.fn(async () => ({
        results: 1,
        data: [record<Load>({ _id: oid(), loadId: 'L1', totalPrice: 9 })],
        paginationResult: {
          currentPage: 1,
          limit: 10,
          totalDocs: 1,
          totalPages: 1,
        },
        filter: {},
      }));
      const result = await service.list({});
      const [scope, driverId, , window] =
        loads.listForDriver.mock.calls[0] ?? [];
      expect(scope).toBe(companyId);
      expect(driverId).toBe(driver._id);
      expect(window?.from.toISOString()).toBe(
        `${result.period.from}T00:00:00.000Z`,
      );
      expect(result.data[0]).not.toHaveProperty('totalPrice');
      expect(cache.wrap.mock.calls[0]?.[2]).toContain(
        `driver:${tenant.user().id}:${result.period.from}`,
      );
    });

    it('404 when the user has no driver profile in the company', async () => {
      drivers.idOfUser = vi.fn(async () => null);
      await expect(service.list({})).rejects.toThrow(
        'This user is not linked to any driver account in your company',
      );
    });
  });

  describe('addDocuments', () => {
    it('refuses a load not assigned to the caller before uploading', async () => {
      loads.isAssignedTo = vi.fn(async () => false);
      await expect(service.addDocuments(hex(), [file])).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(drive.upload).not.toHaveBeenCalled();
    });

    it('requires at least one file', async () => {
      loads.isAssignedTo = vi.fn(async () => true);
      await expect(service.addDocuments(hex(), [])).rejects.toThrow(
        'Please upload at least one document (PDF)',
      );
    });

    it('stores the documents on the caller’s load and tells the dispatchers', async () => {
      const id = hex();
      loads.isAssignedTo = vi.fn(async () => true);
      loads.addDriverDocuments = vi.fn(async () =>
        record<Load>({ _id: oid(), loadId: 'L1' }),
      );
      await service.addDocuments(id, [file]);
      expect(loads.addDriverDocuments).toHaveBeenCalledWith(
        id,
        companyId,
        driver._id,
        [stored],
        tenant.user().id,
      );
      expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.loads);
      expect(notifications.notify).toHaveBeenCalledWith(
        companyId,
        expect.objectContaining({
          title: 'Driver Uploaded Documents',
          toRole: ['admin', 'employee'],
        }),
      );
    });

    it('removes the uploads when the load was reassigned meanwhile', async () => {
      loads.isAssignedTo = vi.fn(async () => true);
      loads.addDriverDocuments = vi.fn(async () => null);
      await expect(service.addDocuments(hex(), [file])).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(drive.removeQuietly).toHaveBeenCalledWith(['f1']);
    });

    it('a failed notification does not fail the upload', async () => {
      loads.isAssignedTo = vi.fn(async () => true);
      loads.addDriverDocuments = vi.fn(async () =>
        record<Load>({ _id: oid(), loadId: 'L1' }),
      );
      notifications.notify = vi.fn(async () => {
        throw new Error('down');
      });
      await expect(service.addDocuments(hex(), [file])).resolves.toBeDefined();
    });
  });

  describe('updateAppointment', () => {
    const body = (input: Record<string, unknown>) =>
      appointmentSchema.parse(input);

    it('refuses fields other than the four appointment times', async () => {
      await expect(
        service.updateAppointment(hex(), body({ totalPrice: 1 })),
      ).rejects.toThrow("You cannot modify 'totalPrice' field.");
    });

    it('404 for a load outside the company', async () => {
      loads.commentContext = vi.fn(async () => null);
      await expect(
        service.updateAppointment(hex(), body({ leftShipper: '2026-12-08' })),
      ).rejects.toThrow('Load not found in your company');
    });

    it('403 for a load assigned to another driver', async () => {
      loads.commentContext = vi.fn(async () => ({
        _id: oid(),
        loadId: 'L1',
        driverId: oid(),
        comments: [],
      }));
      await expect(
        service.updateAppointment(hex(), body({ leftShipper: '2026-12-08' })),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('sets only the given times on the caller’s load', async () => {
      const id = hex();
      loads.commentContext = vi.fn(async () => ({
        _id: oid(),
        loadId: 'L1',
        driverId: new Types.ObjectId(String(driver._id)),
        comments: [],
      }));
      loads.setAppointment = vi.fn(async () =>
        record<Load>({ _id: oid(), loadId: 'L1' }),
      );
      await service.updateAppointment(
        id,
        body({ arrivalAtShipper: '2026-12-08T09:00:00.000Z' }),
      );
      expect(loads.setAppointment).toHaveBeenCalledWith(
        id,
        companyId,
        driver._id,
        { arrivalAtShipper: new Date('2026-12-08T09:00:00.000Z') },
        tenant.user().id,
      );
      expect(cache.invalidate).toHaveBeenCalledWith(
        companyId,
        CACHE.loads,
        CACHE.drivers,
      );
      expect(notifications.notify).toHaveBeenCalledWith(
        companyId,
        expect.objectContaining({
          title: 'Load Appointment Updated',
          message: 'Appointment updated for load L1 By Dan (501).',
        }),
      );
    });
  });
});
