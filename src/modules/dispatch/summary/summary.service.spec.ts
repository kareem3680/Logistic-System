import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  double,
  hex,
  oid,
  record,
  tenantOf,
} from '../../../../test/support/unit.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import type { Driver } from '../../fleet/entities/driver.schema.js';
import type { Truck } from '../../fleet/entities/truck.schema.js';
import { TrucksRepository } from '../../fleet/trucks/repository/trucks.repository.js';
import type { Load } from '../entities/load.schema.js';
import type { Setting } from '../entities/setting.schema.js';
import { LoadsRepository } from '../loads/repository/loads.repository.js';
import { SettingsRepository } from '../settings/repository/settings.repository.js';
import { SummaryService } from './summary.service.js';

type SummaryTruck = Awaited<
  ReturnType<TrucksRepository['listForSummary']>
>[number];

const load = (over: Partial<Load> = {}) =>
  record<Load>({
    _id: oid(),
    loadId: 'L',
    distanceMiles: 100,
    totalPrice: 500,
    ...over,
  });

describe('SummaryService', () => {
  let loads: ReturnType<typeof double<LoadsRepository>>;
  let trucks: ReturnType<typeof double<TrucksRepository>>;
  let drivers: ReturnType<typeof double<DriversRepository>>;
  let settings: ReturnType<typeof double<SettingsRepository>>;
  let companyId: string;
  let service: SummaryService;
  const period = {
    from: '2026-11-01T00:00:00.000Z',
    to: '2026-11-08T00:00:00.000Z',
  };

  beforeEach(() => {
    loads = double<LoadsRepository>({ delivered: vi.fn(async () => []) });
    trucks = double<TrucksRepository>();
    drivers = double<DriversRepository>();
    settings = double<SettingsRepository>({
      findByKeys: vi.fn(async () => [
        record<Setting>({ key: 'repairPerMile', value: 0.5 }),
        record<Setting>({ key: 'insurancePerMile', value: 0.25 }),
      ]),
    });
    const tenant = tenantOf({ role: 'admin' });
    companyId = tenant.companyId();
    service = new SummaryService(loads, trucks, drivers, settings, tenant);
  });

  describe('driver', () => {
    it('answers 404 for a driver outside the company', async () => {
      drivers.findInCompany = vi.fn(async () => null);
      await expect(service.driver(hex(), period)).rejects.toThrow(
        'Driver not found in your company',
      );
    });

    it('reads delivered loads by whole UTC days and pays 85% of the miles when toggled', async () => {
      const id = hex();
      drivers.findInCompany = vi.fn(async () =>
        record<Driver>({ _id: oid(), toggle: true, pricePerMile: 2 }),
      );
      loads.delivered = vi.fn(async () => [
        load({ distanceMiles: 100, bonus: 10, detention: 5, deduction: 3 }),
      ]);
      const result = await service.driver(id, period);
      const [scope, match, range] = loads.delivered.mock.calls[0] ?? [];
      expect(scope).toBe(companyId);
      expect(match).toEqual({ driverId: id });
      expect(range).toEqual({
        field: 'deliveredAt',
        from: new Date('2026-11-01T00:00:00.000Z'),
        to: new Date('2026-11-08T23:59:59.999Z'),
      });
      expect(result.totalMiles).toBe(85);
      expect(result.currency).toBe('USD');
      expect(result.earnings).toEqual({
        baseEarnings: 170,
        totalBonus: 10,
        totalDetention: 5,
        totalDeduction: 3,
        totalEarnings: 182,
      });
      expect(result.loads[0]).toMatchObject({
        distanceMiles: 85,
        totalPrice: 170,
      });
    });
  });

  describe('truck', () => {
    it('answers 404 for a truck outside the company', async () => {
      trucks.findForSummary = vi.fn(async () => null);
      await expect(service.truck(hex(), period)).rejects.toThrow(
        'Truck not found in your company',
      );
    });

    it('costs the period with the company rates and returns 7 earlier periods', async () => {
      trucks.findForSummary = vi.fn(async () =>
        record<Truck>({ _id: oid(), fuelPerMile: 1, plateNumber: 'P' }),
      );
      loads.delivered = vi.fn(async () => [load()]);
      const result = await service.truck(hex(), period);
      expect(settings.findByKeys).toHaveBeenCalledWith(companyId, [
        'repairPerMile',
        'insurancePerMile',
      ]);
      expect(loads.delivered).toHaveBeenCalledTimes(8);
      expect(result.summary).toMatchObject({
        totalMiles: 100,
        totalRevenue: 500,
        fuelCost: 100,
        repairCost: 50,
        insuranceCost: 25,
        netProfit: 325,
      });
      expect(result.netProfitHistory.previous).toHaveLength(7);
      expect(result.truckInfo.assignedDriver).toBeNull();
    });
  });

  describe('allTrucks', () => {
    it('answers 404 when the company has no trucks', async () => {
      trucks.listForSummary = vi.fn(async () => []);
      await expect(service.allTrucks(period)).rejects.toThrow(
        'No trucks found in your company',
      );
    });

    it('groups the loads by truck and counts trucks by source', async () => {
      const a = record<SummaryTruck>({
        _id: oid(),
        source: 'company',
        fuelPerMile: 1,
      });
      const b = record<SummaryTruck>({
        _id: oid(),
        source: 'other',
        fuelPerMile: 0,
      });
      trucks.listForSummary = vi.fn(async () => [a, b]);
      loads.delivered = vi
        .fn<LoadsRepository['delivered']>()
        .mockResolvedValueOnce([
          load({ truckId: a._id }),
          load({ truckId: a._id }),
        ])
        .mockResolvedValueOnce([]);
      const result = await service.allTrucks(period);
      expect(trucks.listForSummary).toHaveBeenCalledWith(companyId);
      expect(result.truckCompany).toBe(1);
      expect(result.truckOther).toBe(1);
      expect(result.trucksSummary.map((t) => t.summary.totalLoads)).toEqual([
        2, 0,
      ]);
      expect(result.trucksSummary[0]?.summary.fuelCost).toBe(200);
    });
  });
});
