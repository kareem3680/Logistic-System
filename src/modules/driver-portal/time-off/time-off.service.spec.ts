import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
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
import type { Driver } from '../../fleet/entities/driver.schema.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import type { TimeOff } from '../entities/time-off.schema.js';
import {
  createTimeOffSchema,
  timeOffDecisionSchema,
  timeOffListQuerySchema,
} from './dto/time-off.dto.js';
import { TimeOffRepository } from './repository/time-off.repository.js';
import { TimeOffService } from './time-off.service.js';

const page = { currentPage: 1, limit: 10, totalDocs: 1, totalPages: 1 };
const decision = (status: 'approved' | 'rejected') =>
  timeOffDecisionSchema.parse({ status });
const body = (from: string, to: string) =>
  createTimeOffSchema.parse({ from, to, reason: 'Family' });

describe('TimeOffService', () => {
  let timeOffs: ReturnType<typeof double<TimeOffRepository>>;
  let drivers: ReturnType<typeof double<DriversRepository>>;
  let notifications: ReturnType<typeof double<NotificationsService>>;
  let cache: ReturnType<typeof passThroughCache>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let driver: Driver;
  let service: TimeOffService;

  const stored = (fields: Partial<TimeOff> = {}) =>
    record<TimeOff>({
      _id: oid(),
      requestId: 100,
      driver: driver._id,
      status: 'pending',
      ...fields,
    });

  const build = (role: 'driver' | 'admin') => {
    tenant = tenantOf({ role });
    companyId = tenant.companyId();
    service = new TimeOffService(
      timeOffs,
      drivers,
      notifications,
      cache,
      tenant,
    );
  };

  beforeEach(() => {
    driver = record<Driver>({ _id: oid(), name: 'Dan', driverId: 501 });
    timeOffs = double<TimeOffRepository>();
    drivers = double<DriversRepository>({
      idOfUser: vi.fn(async () => driver._id),
      findByUser: vi.fn(async () => driver),
    });
    notifications = double<NotificationsService>({
      notify: vi.fn(async () => record({})),
    });
    cache = passThroughCache();
    build('driver');
  });

  describe('create', () => {
    it('stores the request for the caller’s driver profile and tells the admins', async () => {
      timeOffs.create = vi.fn(async () => stored());
      const result = await service.create(body('2026-12-10', '2026-12-12'));
      expect(timeOffs.create).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'Family' }),
        driver._id,
        companyId,
      );
      expect(result).toMatchObject({ requestId: 100, status: 'pending' });
      expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.timeOff);
      expect(notifications.notify).toHaveBeenCalledWith(
        companyId,
        expect.objectContaining({
          title: 'New TimeOff Request',
          toRole: ['admin'],
          module: 'drivers',
        }),
      );
    });

    it('refuses reversed dates and more than three days', async () => {
      timeOffs.create = vi.fn(async () => stored());
      await expect(
        service.create(body('2026-12-12', '2026-12-10')),
      ).rejects.toThrow("'From' date cannot be after 'To' date");
      await expect(
        service.create(body('2026-12-10', '2026-12-13')),
      ).rejects.toThrow('TimeOff request cannot exceed 3 days');
      expect(timeOffs.create).not.toHaveBeenCalled();
    });

    it('404 when the user has no driver profile in the company', async () => {
      drivers.findByUser = vi.fn(async () => null);
      await expect(
        service.create(body('2026-12-10', '2026-12-10')),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('a failed notification does not undo the request', async () => {
      timeOffs.create = vi.fn(async () => stored());
      notifications.notify = vi.fn(async () => {
        throw new Error('down');
      });
      await expect(
        service.create(body('2026-12-10', '2026-12-10')),
      ).resolves.toMatchObject({ status: 'pending' });
    });
  });

  describe('lists', () => {
    it('listMine reads only the caller’s driver profile', async () => {
      timeOffs.listForDriver = vi.fn(async () => ({
        results: 1,
        data: [stored()],
        paginationResult: page,
        filter: {},
      }));
      const result = await service.listMine({});
      expect(timeOffs.listForDriver).toHaveBeenCalledWith(
        companyId,
        driver._id,
        {},
      );
      expect(result.results).toBe(1);
      drivers.idOfUser = vi.fn(async () => null);
      await expect(service.listMine({ page: '2' })).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('list returns the company’s requests with stats narrowed like the list', async () => {
      build('admin');
      const driverId = hex();
      timeOffs.list = vi.fn(async () => ({
        results: 1,
        data: [stored()],
        paginationResult: page,
        filter: {},
      }));
      timeOffs.statusStats = vi.fn(async () => ({
        total: 1,
        pending: 1,
        approved: 0,
        rejected: 0,
        cancelled: 0,
      }));
      const result = await service.list({
        status: 'pending',
        driver: driverId,
      });
      expect(timeOffs.statusStats).toHaveBeenCalledWith(companyId, {
        status: 'pending',
        driver: expect.objectContaining({ toHexString: expect.any(Function) }),
      });
      expect(result.stats.total).toBe(1);
      await service.list({ driver: 'not-an-id' });
      expect(timeOffs.statusStats).toHaveBeenLastCalledWith(companyId, {
        status: undefined,
        driver: undefined,
      });
    });
  });

  describe('decide', () => {
    beforeEach(() => build('admin'));

    it('approves and tells the driver’s user', async () => {
      const user = oid();
      timeOffs.ownerOf = vi.fn(async () => stored());
      timeOffs.decide = vi.fn(async () =>
        stored({
          status: 'approved',
          driver: record({ _id: driver._id, user }) as never,
        }),
      );
      const result = await service.decide(hex(), decision('approved'));
      expect(result).toMatchObject({ status: 'approved' });
      expect(notifications.notify).toHaveBeenCalledWith(
        companyId,
        expect.objectContaining({
          title: 'TimeOff approved',
          toUser: [String(user)],
        }),
      );
    });

    it('skips the notification when the driver has no user', async () => {
      timeOffs.ownerOf = vi.fn(async () => stored());
      timeOffs.decide = vi.fn(async () => stored({ status: 'rejected' }));
      await service.decide(hex(), decision('rejected'));
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('404 outside the company; 400 once cancelled, also when the cancel races the decision', async () => {
      timeOffs.ownerOf = vi.fn(async () => null);
      await expect(
        service.decide(hex(), decision('approved')),
      ).rejects.toBeInstanceOf(NotFoundException);
      timeOffs.ownerOf = vi.fn(async () => stored({ status: 'cancelled' }));
      await expect(
        service.decide(hex(), decision('approved')),
      ).rejects.toBeInstanceOf(BadRequestException);
      timeOffs.ownerOf = vi.fn(async () => stored());
      timeOffs.decide = vi.fn(async () => null);
      await expect(
        service.decide(hex(), decision('approved')),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('cancel', () => {
    it('cancels the caller’s own pending request and tells the admins', async () => {
      timeOffs.ownerOf = vi.fn(async () => stored());
      timeOffs.cancel = vi.fn(async () => stored({ status: 'cancelled' }));
      const result = await service.cancel(hex());
      expect(result).toMatchObject({ status: 'cancelled' });
      expect(notifications.notify).toHaveBeenCalledWith(
        companyId,
        expect.objectContaining({ title: 'TimeOff Cancelled' }),
      );
    });

    it('404 without a profile or request, 403 for another driver’s, 400 unless pending', async () => {
      drivers.findByUser = vi.fn(async () => null);
      await expect(service.cancel(hex())).rejects.toBeInstanceOf(
        NotFoundException,
      );
      drivers.findByUser = vi.fn(async () => driver);
      timeOffs.ownerOf = vi.fn(async () => null);
      await expect(service.cancel(hex())).rejects.toBeInstanceOf(
        NotFoundException,
      );
      timeOffs.ownerOf = vi.fn(async () => stored({ driver: oid() }));
      await expect(service.cancel(hex())).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      timeOffs.ownerOf = vi.fn(async () => stored({ status: 'approved' }));
      await expect(service.cancel(hex())).rejects.toBeInstanceOf(
        BadRequestException,
      );
      timeOffs.ownerOf = vi.fn(async () => stored());
      timeOffs.cancel = vi.fn(async () => null);
      await expect(service.cancel(hex())).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('validation', () => {
    it('accepts only the legacy statuses and an object id driver filter', () => {
      expect(
        timeOffListQuerySchema.safeParse({ status: 'pending' }).success,
      ).toBe(true);
      expect(
        timeOffListQuerySchema.safeParse({ status: 'cancelled' }).success,
      ).toBe(false);
      expect(timeOffListQuerySchema.safeParse({ driverId: 'x' }).success).toBe(
        false,
      );
      expect(
        timeOffDecisionSchema.parse({ status: 'rejected', adminNote: ' ' }),
      ).toEqual({ status: 'rejected' });
    });
  });
});
