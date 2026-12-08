import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  double,
  oid,
  record,
  tenantOf,
} from '../../../../test/support/unit.js';
import type { Load } from '../../dispatch/entities/load.schema.js';
import { LoadsRepository } from '../../dispatch/loads/repository/loads.repository.js';
import type { Driver } from '../../fleet/entities/driver.schema.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import { PayCheckService } from './pay-check.service.js';

describe('PayCheckService', () => {
  let drivers: ReturnType<typeof double<DriversRepository>>;
  let loads: ReturnType<typeof double<LoadsRepository>>;
  let tenant: ReturnType<typeof tenantOf>;
  let service: PayCheckService;

  beforeEach(() => {
    drivers = double<DriversRepository>();
    loads = double<LoadsRepository>({ delivered: vi.fn(async () => []) });
    tenant = tenantOf({ role: 'driver' });
    service = new PayCheckService(drivers, loads, tenant);
  });

  it('404 when the user has no driver profile in the company', async () => {
    drivers.findByUser = vi.fn(async () => null);
    await expect(service.current()).rejects.toThrow(
      'Driver not found for the logged-in user',
    );
    expect(drivers.findByUser).toHaveBeenCalledWith(
      tenant.user().id,
      tenant.companyId(),
    );
  });

  it('pays 85% of the miles when the toggle is on, plus bonus and detention, minus deductions', async () => {
    const driver = record<Driver>({
      _id: oid(),
      driverId: 501,
      toggle: true,
      pricePerMile: 2,
    });
    drivers.findByUser = vi.fn(async () => driver);
    loads.delivered = vi.fn(async () => [
      record<Load>({
        distanceMiles: 100,
        bonus: 10,
        detention: 5,
        deduction: 3,
      }),
      record<Load>({ distanceMiles: 50 }),
    ]);
    const pay = await service.current();
    const [scope, match, range] = loads.delivered.mock.calls[0] ?? [];
    expect(scope).toBe(tenant.companyId());
    expect(match).toEqual({ driverId: String(driver._id) });
    expect(range?.field).toBe('deliveredAt');
    expect(range?.from.toISOString()).toBe(`${pay.period.from}T00:00:00.000Z`);
    expect(range?.to.toISOString()).toBe(`${pay.period.to}T23:59:59.999Z`);
    expect(pay).toMatchObject({
      rate: '2$',
      totalLoads: 2,
      totalMiles: 127.5,
      currency: 'USD',
      earnings: {
        baseEarnings: 255,
        totalBonus: 10,
        totalDetention: 5,
        totalDeduction: 3,
        totalEarnings: 267,
      },
    });
    expect(pay.loads.map((l) => [l.totalMiles, l.price])).toEqual([
      [85, 170],
      [42.5, 85],
    ]);
  });
});
