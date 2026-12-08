import { NotFoundException } from '@nestjs/common';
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
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import type { ServiceCenter } from '../entities/service-center.schema.js';
import {
  createServiceCenterSchema,
  updateServiceCenterSchema,
} from './dto/service-center.dto.js';
import { ServiceCentersRepository } from './repository/service-centers.repository.js';
import { ServiceCentersService } from './service-centers.service.js';

const page = { currentPage: 1, limit: 10, totalDocs: 1, totalPages: 1 };
const body = {
  name: 'North Garage',
  city: 'Dallas',
  state: 'TX',
  phone: '1',
  location: { coordinates: [-96.8, 32.7] },
};

describe('ServiceCentersService', () => {
  let centers: ReturnType<typeof double<ServiceCentersRepository>>;
  let notifications: ReturnType<typeof double<NotificationsService>>;
  let cache: ReturnType<typeof passThroughCache>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let service: ServiceCentersService;
  const center = (fields: Partial<ServiceCenter> = {}) =>
    record<ServiceCenter>({ _id: oid(), name: 'North Garage', ...fields });

  beforeEach(() => {
    centers = double<ServiceCentersRepository>();
    notifications = double<NotificationsService>({
      notify: vi.fn(async () => record({})),
    });
    cache = passThroughCache();
    tenant = tenantOf({ role: 'admin' });
    companyId = tenant.companyId();
    service = new ServiceCentersService(centers, notifications, cache, tenant);
  });

  it('lists the company’s centers with active counts', async () => {
    centers.list = vi.fn(async () => ({
      results: 1,
      data: [center({ active: false })],
      paginationResult: page,
      filter: {},
    }));
    centers.activeStats = vi.fn(async () => ({
      total: 1,
      active: 0,
      inactive: 1,
    }));
    const result = await service.list({});
    expect(centers.list).toHaveBeenCalledWith(companyId, {});
    expect(result.stats).toEqual({ total: 1, active: 0, inactive: 1 });
    expect(result.data[0]).toMatchObject({ active: false });
  });

  it('stats and findOne read the caller’s company; findOne 404s outside it', async () => {
    centers.stats = vi.fn(async () => ({
      total: 0,
      active: 0,
      inactive: 0,
      uniqueCities: 0,
      avgServicesPerCenter: 0,
    }));
    await service.stats();
    expect(centers.stats).toHaveBeenCalledWith(companyId);
    centers.findInCompany = vi.fn(async () => null);
    await expect(service.findOne(hex())).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(cache.wrap.mock.calls[1]?.slice(0, 2)).toEqual([
      CACHE.serviceCenters,
      companyId,
    ]);
  });

  it('creates, invalidates and tells the admins; a failed notice is only logged', async () => {
    centers.create = vi.fn(async () => center());
    notifications.notify = vi.fn(async () => {
      throw new Error('down');
    });
    const result = await service.create(createServiceCenterSchema.parse(body));
    expect(result).toMatchObject({ name: 'North Garage' });
    expect(centers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        location: { type: 'Point', coordinates: [-96.8, 32.7] },
      }),
      companyId,
      tenant.user().id,
    );
    expect(cache.invalidate).toHaveBeenCalledWith(
      companyId,
      CACHE.serviceCenters,
    );
  });

  it('update writes only given fields; nothing given returns the record untouched', async () => {
    centers.update = vi.fn(async () => center({ city: 'Austin' }));
    await service.update(
      'id1',
      updateServiceCenterSchema.parse({ city: 'Austin' }),
    );
    expect(centers.update).toHaveBeenCalledWith(
      'id1',
      companyId,
      { city: 'Austin' },
      tenant.user().id,
    );
    expect(notifications.notify).toHaveBeenCalledWith(
      companyId,
      expect.objectContaining({ title: 'Service Center Updated' }),
    );

    centers.findInCompany = vi.fn(async () => center());
    await service.update('id1', {});
    expect(centers.update).toHaveBeenCalledTimes(1);
    centers.findInCompany = vi.fn(async () => null);
    await expect(service.update('id1', {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
    centers.update = vi.fn(async () => null);
    await expect(
      service.update('id1', { city: 'Austin' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('remove deletes in the company and clears centers and maintenances', async () => {
    centers.delete = vi.fn(async () => true);
    await service.remove('id1');
    expect(cache.invalidate).toHaveBeenCalledWith(
      companyId,
      CACHE.serviceCenters,
      CACHE.maintenances,
    );
    centers.delete = vi.fn(async () => false);
    await expect(service.remove('id1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('validation keeps the legacy messages', () => {
    const issues = (input: unknown) =>
      createServiceCenterSchema
        .safeParse(input)
        .error?.issues.map((i) => i.message);
    expect(issues({ ...body, location: undefined })).toEqual([
      'location is required',
    ]);
    expect(issues({ ...body, location: 'x' })).toEqual([
      'location must be an object',
    ]);
    expect(issues({ ...body, location: { coordinates: [1] } })).toEqual([
      'location.coordinates must be [longitude, latitude]',
    ]);
    expect(issues({ ...body, active: 'yes' })).toEqual([
      'active must be a boolean value',
    ]);
    expect(issues({ ...body, email: 'nope' })).toEqual([
      'Please provide a valid email address',
    ]);
  });
});
