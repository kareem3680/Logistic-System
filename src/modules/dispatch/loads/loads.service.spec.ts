import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ClientSession, Types } from 'mongoose';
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
import { TransactionService } from '../../../shared/database/transaction.service.js';
import {
  GoogleDriveService,
  type StoredDocument,
  type UploadedFile,
} from '../../../shared/storage/google-drive.service.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import { TrucksRepository } from '../../fleet/trucks/repository/trucks.repository.js';
import type { Load } from '../entities/load.schema.js';
import { createLoadSchema, updateLoadSchema } from './dto/load.dto.js';
import { LoadsService } from './loads.service.js';
import {
  LoadsRepository,
  type LoadAssignment,
} from './repository/loads.repository.js';

type Claimed<R extends { claim: (...args: never[]) => unknown }> = NonNullable<
  Awaited<ReturnType<R['claim']>>
>;

const file: UploadedFile = {
  originalname: 'bol.pdf',
  mimetype: 'application/pdf',
  buffer: Buffer.from('%PDF'),
};
const stored: StoredDocument = {
  fileId: 'file-1',
  viewLink: 'view',
  downloadLink: 'download',
};

describe('LoadsService', () => {
  const session = record<ClientSession>({});
  let loads: ReturnType<typeof double<LoadsRepository>>;
  let drivers: ReturnType<typeof double<DriversRepository>>;
  let trucks: ReturnType<typeof double<TrucksRepository>>;
  let drive: ReturnType<typeof double<GoogleDriveService>>;
  let notifications: ReturnType<typeof double<NotificationsService>>;
  let cache: ReturnType<typeof passThroughCache>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let actorId: string;
  let service: LoadsService;
  let driverId: string;
  let truckId: string;
  let driverUser: Types.ObjectId;

  const body = () =>
    createLoadSchema.parse({
      origin: { address: '1 Origin Rd' },
      DHO: { address: '2 DHO St' },
      destination: [{ address: '3 Dest Ave' }],
      pickupAt: '2026-12-01T08:00:00.000Z',
      completedAt: '2026-12-02T08:00:00.000Z',
      loadId: 'L-1',
      driverId,
      truckId,
      truckType: 'van',
      truckTemp: 5,
      distanceMiles: 100,
      pricePerMile: 2,
      totalPrice: 200,
    });

  beforeEach(() => {
    driverId = hex();
    truckId = hex();
    driverUser = oid();
    const loadDoc = record<Load>({ _id: oid(), loadId: 'L-1' });
    loads = double<LoadsRepository>({
      loadIdTaken: vi.fn(async () => false),
      create: vi.fn(async () => loadDoc),
      findInCompany: vi.fn(async () => loadDoc),
      driverUserOf: vi.fn(async () => String(driverUser)),
      setStatus: vi.fn(async () => undefined),
    });
    drivers = double<DriversRepository>({
      claim: vi.fn(async () =>
        record<Claimed<DriversRepository>>({ _id: oid(), user: driverUser }),
      ),
      release: vi.fn(async () => undefined),
    });
    trucks = double<TrucksRepository>({
      claim: vi.fn(async () =>
        record<Claimed<TrucksRepository>>({ _id: oid() }),
      ),
      release: vi.fn(async () => undefined),
    });
    drive = double<GoogleDriveService>({
      upload: vi.fn(async () => [stored]),
      removeQuietly: vi.fn(async () => undefined),
    });
    notifications = double<NotificationsService>({
      notify: vi.fn(async () => record({})),
    });
    cache = passThroughCache();
    tenant = tenantOf({ role: 'employee' });
    companyId = tenant.companyId();
    actorId = tenant.user().id;
    const transactions = double<TransactionService>({
      run: vi.fn((work: (s: ClientSession) => Promise<unknown>) =>
        work(session),
      ) as ReturnType<typeof double<TransactionService>>['run'],
    });
    service = new LoadsService(
      loads,
      drivers,
      trucks,
      transactions,
      drive,
      notifications,
      cache,
      tenant,
    );
  });

  describe('create', () => {
    it('claims the driver and truck in the caller company inside one transaction', async () => {
      await service.create(body(), [file]);
      expect(drivers.claim).toHaveBeenCalledWith(
        driverId,
        companyId,
        truckId,
        actorId,
        session,
      );
      expect(trucks.claim).toHaveBeenCalledWith(
        truckId,
        companyId,
        driverId,
        actorId,
        session,
      );
      const [fields, scope] = loads.create.mock.calls[0] ?? [];
      expect(scope).toBe(companyId);
      expect(fields?.documents).toEqual([stored]);
      expect(fields?.truckTemp).toBeNull();
    });

    it('clears the loads, drivers and trucks caches and notifies the driver', async () => {
      await service.create(body(), []);
      for (const ns of [CACHE.loads, CACHE.drivers, CACHE.trucks])
        expect(cache.invalidate).toHaveBeenCalledWith(companyId, ns);
      expect(notifications.notify).toHaveBeenCalledWith(
        companyId,
        expect.objectContaining({
          title: 'New Load Assigned',
          toUser: [String(driverUser)],
          toRole: ['admin'],
        }),
      );
    });

    it('refuses a load id the company already has and removes the uploads', async () => {
      loads.loadIdTaken = vi.fn(async () => true);
      await expect(service.create(body(), [file])).rejects.toThrow(
        'This Load ID already exists in your company.',
      );
      expect(drive.removeQuietly).toHaveBeenCalledWith(['file-1']);
      expect(drivers.claim).not.toHaveBeenCalled();
    });

    it('refuses a driver who is not available', async () => {
      drivers.claim = vi.fn(async () => null);
      await expect(service.create(body(), [])).rejects.toThrow(
        'Driver not available in your company.',
      );
      expect(trucks.claim).not.toHaveBeenCalled();
      expect(cache.invalidate).not.toHaveBeenCalled();
    });

    it('refuses a truck that is not available, so the transaction rolls the driver back', async () => {
      trucks.claim = vi.fn(async () => null);
      await expect(service.create(body(), [file])).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(loads.create).not.toHaveBeenCalled();
      expect(drive.removeQuietly).toHaveBeenCalledWith(['file-1']);
    });

    it('a failed notification does not fail the load', async () => {
      notifications.notify = vi.fn(async () => {
        throw new Error('down');
      });
      await expect(service.create(body(), [])).resolves.toBeDefined();
    });
  });

  describe('update', () => {
    it('refuses restricted fields before uploading anything', async () => {
      await expect(
        service.update(hex(), updateLoadSchema.parse({ status: 'delivered' }), [
          file,
        ]),
      ).rejects.toThrow("You cannot modify 'status' field.");
      expect(drive.upload).not.toHaveBeenCalled();
    });

    it('answers 404 for a load outside the company and removes the uploads', async () => {
      loads.update = vi.fn(async () => null);
      await expect(
        service.update(hex(), updateLoadSchema.parse({ pricePerMile: 3 }), [
          file,
        ]),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(drive.removeQuietly).toHaveBeenCalledWith(['file-1']);
    });

    it('clears the truck temperature when the truck type is no longer reefer', async () => {
      const id = hex();
      loads.update = vi.fn(async () =>
        record<Load>({ _id: oid(), loadId: 'L-1' }),
      );
      await service.update(
        id,
        updateLoadSchema.parse({ truckType: 'van' }),
        [],
      );
      const [, scope, changes, docs, by] = loads.update.mock.calls[0] ?? [];
      expect(scope).toBe(companyId);
      expect(changes).toEqual({ truckType: 'van', truckTemp: null });
      expect(docs).toEqual([]);
      expect(by).toBe(actorId);
      expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.loads);
      expect(cache.invalidate).not.toHaveBeenCalledWith(
        companyId,
        CACHE.drivers,
      );
    });
  });

  describe('updateStatus', () => {
    const assignment = (
      over: Partial<LoadAssignment> = {},
    ): LoadAssignment => ({
      _id: oid(),
      loadId: 'L-1',
      status: 'pending',
      distanceMiles: 120,
      driverId: oid(),
      truckId: oid(),
      ...over,
    });

    it('answers 404 for a load outside the company', async () => {
      loads.findAssignment = vi.fn(async () => null);
      await expect(
        service.updateStatus(hex(), { status: 'delivered' }),
      ).rejects.toThrow('Load not found in your company');
    });

    it('refuses to move a closed load', async () => {
      loads.findAssignment = vi.fn(async () =>
        assignment({ status: 'cancelled' }),
      );
      await expect(
        service.updateStatus(hex(), { status: 'delivered' }),
      ).rejects.toThrow(
        'Cannot update status. Load is already delivered or cancelled.',
      );
      expect(loads.setStatus).not.toHaveBeenCalled();
    });

    it('delivering frees the driver and truck and adds the miles', async () => {
      const current = assignment();
      const deliveredAt = new Date('2026-12-03T00:00:00.000Z');
      loads.findAssignment = vi.fn(async () => current);
      await service.updateStatus(String(current._id), {
        status: 'delivered',
        deliveredAt,
      });
      expect(drivers.release).toHaveBeenCalledWith(
        current.driverId,
        companyId,
        actorId,
        session,
      );
      expect(trucks.release).toHaveBeenCalledWith(
        current.truckId,
        companyId,
        actorId,
        120,
        session,
      );
      expect(loads.setStatus).toHaveBeenCalledWith(
        current._id,
        companyId,
        { status: 'delivered', deliveredAt, cancelledAt: null },
        actorId,
        session,
      );
    });

    it('cancelling frees the truck without adding miles', async () => {
      loads.findAssignment = vi.fn(async () => assignment());
      await service.updateStatus(hex(), { status: 'cancelled' });
      expect(trucks.release.mock.calls[0]?.[3]).toBe(0);
      const change = loads.setStatus.mock.calls[0]?.[2];
      expect(change?.cancelledAt).toBeInstanceOf(Date);
      expect(change?.deliveredAt).toBeNull();
    });
  });
});
