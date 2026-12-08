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
import { LoadsRepository } from '../../dispatch/loads/repository/loads.repository.js';
import { DriversRepository } from '../drivers/repository/drivers.repository.js';
import type { Truck } from '../entities/truck.schema.js';
import { TrucksRepository } from './repository/trucks.repository.js';
import { TrucksService } from './trucks.service.js';

const truck = (over: Partial<Truck> = {}) =>
  record<Truck>({
    _id: oid(),
    plateNumber: 'ABC-1',
    status: 'available',
    ...over,
  });

const createBody = {
  plateNumber: 'ABC-1',
  model: 'Volvo',
  type: 'reefer',
  source: 'company',
  year: 2020,
  totalMileage: 0,
  capacity: 10,
  fuelPerMile: 1,
} as Parameters<TrucksService['create']>[0];

describe('TrucksService', () => {
  let trucks: ReturnType<typeof double<TrucksRepository>>;
  let drivers: ReturnType<typeof double<DriversRepository>>;
  let loads: ReturnType<typeof double<LoadsRepository>>;
  let cache: ReturnType<typeof passThroughCache>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let service: TrucksService;

  beforeEach(() => {
    trucks = double<TrucksRepository>();
    drivers = double<DriversRepository>();
    loads = double<LoadsRepository>({
      countReferencing: vi.fn(async () => 0),
    });
    cache = passThroughCache();
    tenant = tenantOf({ role: 'admin' });
    companyId = tenant.companyId();
    service = new TrucksService(trucks, drivers, cache, tenant, loads);
  });

  it('lists the caller company trucks with their status stats', async () => {
    trucks.list = vi.fn(async () => ({
      results: 1,
      data: [truck()],
      paginationResult: {
        currentPage: 1,
        limit: 10,
        totalDocs: 1,
        totalPages: 1,
      },
      filter: {},
    }));
    trucks.statusStats = vi.fn(async () => ({
      total: 1,
      available: 1,
      busy: 0,
      inactive: 0,
    }));
    const result = await service.list({});
    expect(trucks.list).toHaveBeenCalledWith(companyId, {});
    expect(trucks.statusStats).toHaveBeenCalledWith(companyId);
    expect(result.stats).toEqual({
      total: 1,
      available: 1,
      busy: 0,
      inactive: 0,
    });
    expect(result.data).toHaveLength(1);
    expect(cache.wrap.mock.calls[0]?.[1]).toBe(companyId);
  });

  it('findOne answers 404 for a truck outside the company', async () => {
    trucks.findInCompany = vi.fn(async () => null);
    await expect(service.findOne(hex())).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('create refuses a driver from another company', async () => {
    const driverId = hex();
    drivers.statusOf = vi.fn(async () => null);
    trucks.create = vi.fn();
    await expect(
      service.create({ ...createBody, assignedDriver: driverId }),
    ).rejects.toThrow(`Driver not found for ID: ${driverId}`);
    expect(drivers.statusOf).toHaveBeenCalledWith(driverId, companyId);
    expect(trucks.create).not.toHaveBeenCalled();
  });

  it('create refuses a driver who is not available', async () => {
    drivers.statusOf = vi.fn(async () => 'busy');
    await expect(
      service.create({ ...createBody, assignedDriver: hex() }),
    ).rejects.toThrow('Driver must be available');
  });

  it('create refuses a plate number already in use', async () => {
    trucks.plateTaken = vi.fn(async () => true);
    await expect(service.create(createBody)).rejects.toThrow(
      "Plate number 'ABC-1' is already in use",
    );
  });

  it('create stores the truck in the caller company and clears the cache', async () => {
    const driverId = hex();
    drivers.statusOf = vi.fn(async () => 'available');
    trucks.plateTaken = vi.fn(async () => false);
    trucks.create = vi.fn(async () => truck());
    await service.create({ ...createBody, assignedDriver: driverId });
    const [changes, scope, actor] = trucks.create.mock.calls[0] ?? [];
    expect(scope).toBe(companyId);
    expect(actor).toBe(tenant.user().id);
    expect(changes?.assignedDriver).toEqual(new Types.ObjectId(driverId));
    expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.trucks);
  });

  it('update answers 404 before checking references for an unknown truck', async () => {
    const id = hex();
    trucks.statusOf = vi.fn(async () => null);
    await expect(service.update(id, { plateNumber: 'X' })).rejects.toThrow(
      `Cannot update. No truck found with ID: ${id}`,
    );
  });

  it('update excludes the truck itself from the plate check and drops undefined fields', async () => {
    const id = hex();
    trucks.statusOf = vi.fn(async () => 'available');
    trucks.plateTaken = vi.fn(async () => false);
    trucks.update = vi.fn(async () => truck());
    await service.update(id, { plateNumber: 'NEW-1', model: undefined });
    expect(trucks.plateTaken).toHaveBeenCalledWith('NEW-1', companyId, id);
    expect(trucks.update.mock.calls[0]?.[2]).toEqual({ plateNumber: 'NEW-1' });
  });

  it('update answers 404 when the truck disappears before the write', async () => {
    trucks.statusOf = vi.fn(async () => 'available');
    trucks.update = vi.fn(async () => null);
    await expect(service.update(hex(), {})).rejects.toThrow(
      'No document found',
    );
    expect(cache.invalidate).not.toHaveBeenCalled();
  });

  it('remove answers 404 for a truck outside the company and keeps the cache', async () => {
    trucks.delete = vi.fn(async () => false);
    await expect(service.remove(hex())).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(cache.invalidate).not.toHaveBeenCalled();
  });

  it('remove deletes within the company and clears the cache', async () => {
    const id = hex();
    trucks.delete = vi.fn(async () => true);
    await service.remove(id);
    expect(trucks.delete).toHaveBeenCalledWith(id, companyId);
    expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.trucks);
  });

  it('refuses to delete a truck that loads reference, and deletes nothing', async () => {
    const id = hex();
    loads.countReferencing = vi.fn(async () => 2);
    trucks.delete = vi.fn(async () => true);
    await expect(service.remove(id)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.remove(id)).rejects.toThrow(
      "This truck is used by 2 loads and cannot be deleted. Set its status to 'inactive' instead.",
    );
    expect(loads.countReferencing).toHaveBeenCalledWith(
      'truckId',
      id,
      companyId,
    );
    expect(trucks.delete).not.toHaveBeenCalled();
  });

  it('refuses a caller without a company', async () => {
    service = new TrucksService(
      trucks,
      drivers,
      cache,
      tenantOf({ role: 'admin', companyId: null }),
      loads,
    );
    await expect(service.remove(hex())).rejects.toThrow('Company not found');
  });
});
