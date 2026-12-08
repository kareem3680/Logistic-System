import { ConflictException, NotFoundException } from '@nestjs/common';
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
import { UsersRepository } from '../../identity/users/repository/users.repository.js';
import type { Driver } from '../entities/driver.schema.js';
import { LoadsRepository } from '../../dispatch/loads/repository/loads.repository.js';
import { TrucksRepository } from '../trucks/repository/trucks.repository.js';
import { DriversService } from './drivers.service.js';
import { DriversRepository } from './repository/drivers.repository.js';

type UserRecord = NonNullable<
  Awaited<ReturnType<UsersRepository['findInCompany']>>
>;

const driver = (over: Partial<Driver> = {}) =>
  record<Driver>({ _id: oid(), name: 'Dan', status: 'available', ...over });

const file: UploadedFile = {
  originalname: 'licence.pdf',
  mimetype: 'application/pdf',
  buffer: Buffer.from('%PDF'),
};
const stored: StoredDocument = {
  fileId: 'file-1',
  viewLink: 'view',
  downloadLink: 'download',
};

describe('DriversService', () => {
  let drivers: ReturnType<typeof double<DriversRepository>>;
  let trucks: ReturnType<typeof double<TrucksRepository>>;
  let users: ReturnType<typeof double<UsersRepository>>;
  let drive: ReturnType<typeof double<GoogleDriveService>>;
  let loads: ReturnType<typeof double<LoadsRepository>>;
  let cache: ReturnType<typeof passThroughCache>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let service: DriversService;

  const createBody = (
    over: Partial<Parameters<DriversService['create']>[0]> = {},
  ) =>
    ({
      name: 'Dan',
      phone: '1',
      licenseNumber: 'LIC-1',
      pricePerMile: 1,
      user: hex(),
      ...over,
    }) as Parameters<DriversService['create']>[0];

  beforeEach(() => {
    drivers = double<DriversRepository>({ taken: vi.fn(async () => false) });
    trucks = double<TrucksRepository>();
    users = double<UsersRepository>({
      findInCompany: vi.fn(async () => record<UserRecord>({ role: 'driver' })),
    });
    drive = double<GoogleDriveService>();
    loads = double<LoadsRepository>({
      countReferencing: vi.fn(async () => 0),
    });
    cache = passThroughCache();
    tenant = tenantOf({ role: 'admin' });
    companyId = tenant.companyId();
    service = new DriversService(
      drivers,
      trucks,
      users,
      drive,
      cache,
      tenant,
      loads,
    );
  });

  it('findOne caches per company and answers 404 for a driver outside it', async () => {
    const id = hex();
    drivers.findInCompany = vi.fn(async () => null);
    await expect(service.findOne(id)).rejects.toBeInstanceOf(NotFoundException);
    expect(drivers.findInCompany).toHaveBeenCalledWith(id, companyId);
    expect(cache.wrap.mock.calls[0]?.slice(0, 3)).toEqual([
      CACHE.drivers,
      companyId,
      `id:${id}`,
    ]);
  });

  it('create refuses a user outside the company', async () => {
    users.findInCompany = vi.fn(async () => null);
    drivers.create = vi.fn();
    await expect(service.create(createBody())).rejects.toThrow(
      'User not found',
    );
    expect(drivers.create).not.toHaveBeenCalled();
  });

  it("create refuses a user whose role is not 'driver'", async () => {
    users.findInCompany = vi.fn(async () =>
      record<UserRecord>({ role: 'employee' }),
    );
    await expect(service.create(createBody())).rejects.toThrow(
      "User role must be 'driver'",
    );
  });

  it('create refuses a user who already has a driver profile', async () => {
    drivers.taken = vi.fn(async (field: string) => field === 'user');
    await expect(service.create(createBody())).rejects.toThrow(
      'User already has a driver profile',
    );
  });

  it('create refuses a taken email and a taken license number', async () => {
    drivers.taken = vi.fn(async (field: string) => field === 'email');
    await expect(
      service.create(createBody({ email: 'd@x.test' })),
    ).rejects.toThrow('Email already exists');
    drivers.taken = vi.fn(async (field: string) => field === 'licenseNumber');
    await expect(service.create(createBody())).rejects.toThrow(
      'License number already exists',
    );
  });

  it('create refuses a truck outside the company or one that is not available', async () => {
    trucks.statusOf = vi.fn(async () => null);
    await expect(
      service.create(createBody({ assignedTruck: hex() })),
    ).rejects.toThrow('Assigned truck not found');
    trucks.statusOf = vi.fn(async () => 'busy');
    await expect(
      service.create(createBody({ assignedTruck: hex() })),
    ).rejects.toThrow('Assigned truck must be available');
  });

  it('create stores ids as ObjectIds in the caller company and clears the cache', async () => {
    const userId = hex();
    const truckId = hex();
    trucks.statusOf = vi.fn(async () => 'available');
    drivers.create = vi.fn(async () => driver());
    await service.create(createBody({ user: userId, assignedTruck: truckId }));
    const [changes, scope] = drivers.create.mock.calls[0] ?? [];
    expect(scope).toBe(companyId);
    expect(changes?.user).toEqual(new Types.ObjectId(userId));
    expect(changes?.assignedTruck).toEqual(new Types.ObjectId(truckId));
    expect(users.findInCompany).toHaveBeenCalledWith(userId, companyId);
    expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.drivers);
  });

  it('update answers 404 for a driver outside the company without uploading', async () => {
    drivers.exists = vi.fn(async () => false);
    drive.upload = vi.fn();
    await expect(service.update(hex(), {}, [file])).rejects.toThrow(
      'Driver not found',
    );
    expect(drive.upload).not.toHaveBeenCalled();
  });

  it('update passes the uploaded documents and excludes the driver from uniqueness checks', async () => {
    const id = hex();
    drivers.exists = vi.fn(async () => true);
    drive.upload = vi.fn(async () => [stored]);
    drivers.update = vi.fn(async () => driver());
    await service.update(id, { email: 'new@x.test' }, [file]);
    expect(drivers.taken).toHaveBeenCalledWith(
      'email',
      'new@x.test',
      companyId,
      id,
    );
    expect(drivers.update.mock.calls[0]?.[4]).toEqual([stored]);
  });

  it('update removes the uploaded files when the write fails', async () => {
    drivers.exists = vi.fn(async () => true);
    drive.upload = vi.fn(async () => [stored]);
    drive.removeQuietly = vi.fn(async () => undefined);
    drivers.update = vi.fn(async () => null);
    await expect(service.update(hex(), {}, [file])).rejects.toThrow(
      'No document found',
    );
    expect(drive.removeQuietly).toHaveBeenCalledWith(['file-1']);
    expect(cache.invalidate).not.toHaveBeenCalled();
  });

  it('update without files skips Drive', async () => {
    drivers.exists = vi.fn(async () => true);
    drivers.update = vi.fn(async () => driver());
    await service.update(hex(), { name: 'Dana' }, []);
    expect(drivers.update.mock.calls[0]?.[4]).toEqual([]);
  });

  it('refuses to delete a driver that loads reference, and deletes nothing', async () => {
    const id = hex();
    loads.countReferencing = vi.fn(async () => 2);
    drivers.delete = vi.fn(async () => true);
    await expect(service.remove(id)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.remove(id)).rejects.toThrow(
      "This driver is used by 2 loads and cannot be deleted. Set its status to 'inactive' instead.",
    );
    expect(loads.countReferencing).toHaveBeenCalledWith(
      'driverId',
      id,
      companyId,
    );
    expect(drivers.delete).not.toHaveBeenCalled();
  });

  it('remove deletes within the company and clears the cache', async () => {
    const id = hex();
    drivers.delete = vi.fn(async () => true);
    await service.remove(id);
    expect(drivers.delete).toHaveBeenCalledWith(id, companyId);
    expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.drivers);
  });

  it('remove answers 404 for a driver outside the company', async () => {
    drivers.delete = vi.fn(async () => false);
    await expect(service.remove(hex())).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
