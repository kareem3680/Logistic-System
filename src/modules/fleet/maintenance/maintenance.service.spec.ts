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
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import type { Maintenance } from '../entities/maintenance.schema.js';
import { ServiceCentersRepository } from '../service-centers/repository/service-centers.repository.js';
import { TrucksRepository } from '../trucks/repository/trucks.repository.js';
import {
  createMaintenanceSchema,
  updateMaintenanceSchema,
} from './dto/maintenance.dto.js';
import {
  MaintenanceService,
  nextDueDate,
  nextDueMile,
} from './maintenance.service.js';
import {
  MaintenancesRepository,
  type MaintenanceFields,
} from './repository/maintenances.repository.js';

const page = { currentPage: 1, limit: 10, totalDocs: 1, totalPages: 1 };
const T1 = hex();
const T2 = hex();

describe('MaintenanceService', () => {
  let maintenances: ReturnType<typeof double<MaintenancesRepository>>;
  let trucks: ReturnType<typeof double<TrucksRepository>>;
  let centers: ReturnType<typeof double<ServiceCentersRepository>>;
  let notifications: ReturnType<typeof double<NotificationsService>>;
  let cache: ReturnType<typeof passThroughCache>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let service: MaintenanceService;

  const stored = (fields: Partial<Maintenance & { __v: number }> = {}) =>
    record<Maintenance & { __v?: number }>({
      _id: oid(),
      type: 'Oil',
      repeatBy: 'time',
      intervalDays: 30,
      intervalMile: null,
      __v: 3,
      statusPerTruck: [
        record({
          _id: oid(),
          truck: new Types.ObjectId(T1),
          status: 'overdue',
          lastDoneAt: new Date('2026-11-01T00:00:00.000Z'),
          lastDoneMile: null,
          nextDueDate: new Date('2026-12-01T00:00:00.000Z'),
          nextDueMile: null,
        }),
      ] as never,
      ...fields,
    });
  const written = () =>
    maintenances.replace.mock.calls[0]?.[3] as MaintenanceFields;

  beforeEach(() => {
    maintenances = double<MaintenancesRepository>();
    trucks = double<TrucksRepository>({
      platesInCompany: vi.fn(
        async (ids: readonly string[]) =>
          new Map(
            ids
              .filter((id) => id === T1 || id === T2)
              .map((id) => [id, id === T1 ? 'P1' : 'P2']),
          ),
      ),
    });
    centers = double<ServiceCentersRepository>({
      exists: vi.fn(async () => true),
    });
    notifications = double<NotificationsService>({
      notify: vi.fn(async () => record({})),
    });
    cache = passThroughCache();
    tenant = tenantOf({ role: 'admin' });
    companyId = tenant.companyId();
    service = new MaintenanceService(
      maintenances,
      trucks,
      centers,
      notifications,
      cache,
      tenant,
    );
  });

  it('schedule arithmetic keeps zero as a valid reading', () => {
    expect(nextDueDate(new Date('2026-12-01T00:00:00.000Z'), 30)).toEqual(
      new Date('2026-12-31T00:00:00.000Z'),
    );
    expect(nextDueDate(null, 30)).toBeNull();
    expect(nextDueMile(0, 5000)).toBe(5000);
    expect(nextDueMile(100, null)).toBeNull();
  });

  describe('create', () => {
    const body = (fields: Record<string, unknown> = {}) =>
      createMaintenanceSchema.parse({
        type: 'Oil',
        repeatBy: 'mile',
        intervalMile: 5000,
        remindBeforeMile: 500,
        statusPerTruck: [{ truck: T1, lastDoneMile: 0 }],
        ...fields,
      });

    it('stores computed entries for the company’s trucks and tells the admins', async () => {
      maintenances.create = vi.fn(async () => stored());
      await service.create(body({ serviceCenter: hex() }));
      const [data, company] = maintenances.create.mock.calls[0] ?? [];
      expect(company).toBe(companyId);
      expect(data?.statusPerTruck?.[0]).toMatchObject({
        status: 'upcoming',
        lastDoneMile: 0,
        nextDueMile: 5000,
        nextDueDate: null,
      });
      expect(data?.serviceCenter).toBeDefined();
      expect(notifications.notify).toHaveBeenCalledWith(
        companyId,
        expect.objectContaining({
          title: 'New Maintenance Scheduled',
          message: 'New maintenance created for trucks: P1',
        }),
      );
      expect(cache.invalidate).toHaveBeenCalledWith(
        companyId,
        CACHE.maintenances,
      );
    });

    it('404 for a truck or service center outside the company, or a repeated truck', async () => {
      await expect(
        service.create(
          body({ statusPerTruck: [{ truck: hex(), lastDoneMile: 1 }] }),
        ),
      ).rejects.toThrow('One or more trucks not found in your company');
      await expect(
        service.create(
          body({
            statusPerTruck: [
              { truck: T1, lastDoneMile: 1 },
              { truck: T1, lastDoneMile: 2 },
            ],
          }),
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      centers.exists = vi.fn(async () => false);
      await expect(
        service.create(body({ serviceCenter: hex() })),
      ).rejects.toThrow('Service center not found in your company');
    });
  });

  describe('update', () => {
    const patch = (input: Record<string, unknown>) =>
      updateMaintenanceSchema.parse(input);

    it('moves a last service, clears overdue and tells the admins', async () => {
      maintenances.findRaw = vi.fn(async () => stored());
      maintenances.replace = vi.fn(async () => stored());
      await service.update(
        'm1',
        patch({
          statusPerTruck: [
            { truck: T1, lastDoneAt: '2026-12-10T00:00:00.000Z' },
          ],
        }),
      );
      expect(maintenances.replace.mock.calls[0]?.[2]).toBe(3);
      expect(written().statusPerTruck?.[0]).toMatchObject({
        status: 'upcoming',
        nextDueDate: new Date('2027-01-09T00:00:00.000Z'),
      });
      expect(notifications.notify).toHaveBeenCalledWith(
        companyId,
        expect.objectContaining({
          title: 'Maintenance Updated',
          message: 'Maintenance for truck P1 has been updated',
        }),
      );
    });

    it('adds a new truck and recomputes every entry when the interval changes', async () => {
      maintenances.findRaw = vi.fn(async () => stored());
      maintenances.replace = vi.fn(async () => stored());
      await service.update(
        'm1',
        patch({
          intervalDays: 10,
          statusPerTruck: [
            { truck: T2, lastDoneAt: '2026-12-05T00:00:00.000Z' },
          ],
        }),
      );
      const entries = written().statusPerTruck ?? [];
      expect(entries.map((e) => e.nextDueDate)).toEqual([
        new Date('2026-11-11T00:00:00.000Z'),
        new Date('2026-12-15T00:00:00.000Z'),
      ]);
      expect(written().intervalDays).toBe(10);
      expect(notifications.notify).toHaveBeenCalledWith(
        companyId,
        expect.objectContaining({ title: 'New Maintenance Added' }),
      );
    });

    it('mile schedules recompute by mileage; the service center can be cleared', async () => {
      maintenances.findRaw = vi.fn(async () =>
        stored({
          repeatBy: 'mile',
          intervalMile: 1000,
          statusPerTruck: [
            record({
              truck: oid(),
              status: 'upcoming',
              lastDoneMile: 0,
              lastDoneAt: null,
            }),
          ] as never,
        }),
      );
      maintenances.replace = vi.fn(async () => stored());
      await service.update(
        'm1',
        patch({ intervalMile: 2000, serviceCenter: null }),
      );
      expect(written()).toMatchObject({
        serviceCenter: null,
        intervalMile: 2000,
      });
      expect(written().statusPerTruck?.[0]?.nextDueMile).toBe(2000);

      maintenances.replace = vi.fn(async () => stored());
      await service.update(
        'm1',
        patch({
          statusPerTruck: [{ truck: T1, lastDoneMile: 300 }],
        }),
      );
      expect(written().statusPerTruck?.[1]).toMatchObject({
        lastDoneMile: 300,
        nextDueMile: 1300,
      });
    });

    it('an existing time entry gets a new mileage without a new due date', async () => {
      maintenances.findRaw = vi.fn(async () => stored());
      maintenances.replace = vi.fn(async () => stored());
      await service.update(
        'm1',
        patch({
          statusPerTruck: [{ truck: T1, lastDoneMile: 50 }],
        }),
      );
      expect(written().statusPerTruck?.[0]).toMatchObject({
        lastDoneMile: 50,
        nextDueDate: new Date('2026-12-01T00:00:00.000Z'),
      });
    });

    it('nothing to change returns the record without writing', async () => {
      maintenances.replace = vi.fn(async () => stored());
      maintenances.findRaw = vi.fn(async () => stored());
      maintenances.findInCompany = vi.fn(async () => stored());
      await service.update('m1', {});
      expect(maintenances.replace).not.toHaveBeenCalled();
      maintenances.findInCompany = vi.fn(async () => null);
      await expect(service.update('m1', {})).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('404 outside the company or for a foreign truck or center; 409 when changed in between', async () => {
      maintenances.findRaw = vi.fn(async () => null);
      await expect(service.update('m1', patch({ type: 'x' }))).rejects.toThrow(
        'Maintenance not found in your company',
      );
      maintenances.findRaw = vi.fn(async () => stored());
      const stranger = hex();
      await expect(
        service.update('m1', patch({ statusPerTruck: [{ truck: stranger }] })),
      ).rejects.toThrow(`Truck with ID ${stranger} not found in your company`);
      centers.exists = vi.fn(async () => false);
      await expect(
        service.update('m1', patch({ serviceCenter: hex() })),
      ).rejects.toThrow('Service center not found in your company');

      maintenances.replace = vi.fn(async () => null);
      await expect(
        service.update('m1', patch({ type: 'x' })),
      ).rejects.toBeInstanceOf(ConflictException);
      maintenances.findRaw = vi
        .fn()
        .mockResolvedValueOnce(stored())
        .mockResolvedValueOnce(null);
      await expect(
        service.update('m1', patch({ type: 'x' })),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('list, findOne and remove stay in the company', async () => {
    maintenances.list = vi.fn(async () => ({
      results: 1,
      data: [stored()],
      paginationResult: page,
      filter: {},
    }));
    maintenances.truckStats = vi.fn(async () => ({
      total: 1,
      upcoming: 0,
      overdue: 1,
    }));
    expect((await service.list({})).stats.overdue).toBe(1);
    maintenances.findInCompany = vi.fn(async () => null);
    await expect(service.findOne('m1')).rejects.toThrow(
      'Maintenance not found',
    );
    maintenances.delete = vi.fn(async () => false);
    await expect(service.remove('m1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    maintenances.delete = vi.fn(async () => true);
    await service.remove('m1');
    expect(maintenances.delete).toHaveBeenLastCalledWith('m1', companyId);
  });

  it('validation keeps the legacy messages', () => {
    const issues = (input: unknown) =>
      createMaintenanceSchema
        .safeParse(input)
        .error?.issues.map((i) => i.message);
    expect(issues({ type: 'x', statusPerTruck: [{ truck: T1 }] })).toContain(
      'repeatBy is required',
    );
    expect(
      issues({
        type: 'x',
        repeatBy: 'time',
        intervalDays: 1,
        remindBeforeDays: 1,
        statusPerTruck: [{}],
      }),
    ).toEqual([
      'truck is required at index 0',
      'lastDoneAt is required for truck at index 0',
    ]);
    expect(
      issues({
        type: 'x',
        repeatBy: 'mile',
        intervalMile: 1,
        remindBeforeMile: 1,
      }),
    ).toEqual(['statusPerTruck is required']);
    expect(
      updateMaintenanceSchema.safeParse({ repeatBy: 'week' }).error?.issues[0]
        ?.message,
    ).toBe('repeatBy must be: time | mile');
  });
});
