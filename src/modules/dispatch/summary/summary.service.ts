import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { weekPeriod } from '../../../common/utils/week-period.util.js';
import { refValue } from '../../../common/utils/sanitize.util.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import { TrucksRepository } from '../../fleet/trucks/repository/trucks.repository.js';
import type { Load } from '../entities/load.schema.js';
import { toLoadResponse } from '../loads/dto/load.dto.js';
import { LoadsRepository } from '../loads/repository/loads.repository.js';
import { SettingsRepository } from '../settings/repository/settings.repository.js';
import type { PeriodQuery } from './dto/summary.dto.js';
import {
  fleetTotals,
  formatFinancials,
  subDays,
  truckFinancials,
  type CostedLoad,
  type CostRates,
} from './summary.calculations.js';

const DAY = 24 * 60 * 60 * 1000;

/** Both bounds, or this pay week (Friday to Thursday). */
const periodOf = ({ from, to }: PeriodQuery) =>
  from && to ? { from, to } : weekPeriod();

const numberOrZero = (value: unknown) =>
  typeof value === 'number' ? value : 0;

const costed = (load: Load): CostedLoad => ({
  distanceMiles: load.distanceMiles,
  totalPrice: load.totalPrice,
  bonus: load.bonus,
  detention: load.detention,
  deduction: load.deduction,
  driverPricePerMile: numberOrZero(refValue(load.driverId, 'pricePerMile')),
});

@Injectable()
export class SummaryService {
  private readonly logger = new Logger(SummaryService.name);

  constructor(
    private readonly loads: LoadsRepository,
    private readonly trucks: TrucksRepository,
    private readonly drivers: DriversRepository,
    private readonly settings: SettingsRepository,
    private readonly tenant: TenantService,
  ) {}

  /** A driver's delivered loads and earnings for a period, by delivery date (whole days, UTC). */
  async driver(id: string, query: PeriodQuery) {
    const companyId = this.tenant.companyId();
    const driver = await this.drivers.findInCompany(id, companyId);
    if (!driver)
      throw new NotFoundException('🛑 Driver not found in your company');

    const period = periodOf(query);
    const loads = await this.loads.delivered(
      companyId,
      { driverId: id },
      {
        field: 'deliveredAt',
        from: new Date(`${period.from.slice(0, 10)}T00:00:00.000Z`),
        to: new Date(`${period.to.slice(0, 10)}T23:59:59.999Z`),
      },
      { driver: 'driverId name phone', truck: 'truckId model plateNumber' },
    );

    const milesFactor = driver.toggle ? 0.85 : 1;
    const pricePerMile = driver.pricePerMile || 0;
    const totalMiles = loads.reduce(
      (sum, l) => sum + (l.distanceMiles || 0) * milesFactor,
      0,
    );
    const totalBonus = loads.reduce((sum, l) => sum + (l.bonus || 0), 0);
    const totalDetention = loads.reduce(
      (sum, l) => sum + (l.detention || 0),
      0,
    );
    const totalDeduction = loads.reduce(
      (sum, l) => sum + (l.deduction || 0),
      0,
    );
    const baseEarnings = totalMiles * pricePerMile;

    this.logger.log(`Driver summary ${id}: ${loads.length} loads`);
    return {
      id,
      totalLoads: loads.length,
      totalMiles,
      pricePerMile,
      currency: driver.currency || 'USD',
      period,
      earnings: {
        baseEarnings,
        totalBonus,
        totalDetention,
        totalDeduction,
        totalEarnings: Number(
          (baseEarnings + totalBonus + totalDetention - totalDeduction).toFixed(
            2,
          ),
        ),
      },
      loads: loads.map((l) => {
        const distanceMiles = Number(
          ((l.distanceMiles || 0) * milesFactor).toFixed(2),
        );
        return {
          ...toLoadResponse(l),
          distanceMiles,
          totalPrice: Number((distanceMiles * pricePerMile).toFixed(2)),
        };
      }),
    };
  }

  /** One truck's costs and profit for a period (by load creation date), with the 7 periods before it. */
  async truck(id: string, query: PeriodQuery) {
    const companyId = this.tenant.companyId();
    const truck = await this.trucks.findForSummary(id, companyId);
    if (!truck)
      throw new NotFoundException('🛑 Truck not found in your company');

    const period = periodOf(query);
    const rates = await this.rates(companyId, truck.fuelPerMile);
    const start = new Date(period.from);
    const end = new Date(period.to);
    const length = end.getTime() - start.getTime();
    const deliveredIn = async (from: Date, to: Date) =>
      (
        await this.loads.delivered(
          companyId,
          { truckId: id },
          { field: 'createdAt', from, to },
          { driver: 'driverId name phone pricePerMile currency' },
        )
      ).map(costed);

    const current = truckFinancials(await deliveredIn(start, end), rates);
    const previous = await Promise.all(
      [1, 2, 3, 4, 5, 6, 7].map(async (i) => {
        const before = truckFinancials(
          await deliveredIn(
            new Date(start.getTime() - length * i),
            new Date(end.getTime() - length * i),
          ),
          rates,
        );
        return Number(before.netProfit.toFixed(2));
      }),
    );
    const summary = formatFinancials(current);

    this.logger.log(`Truck summary ${id}: ${current.totalLoads} loads`);
    return {
      period,
      truckId: truck.truckId,
      truckInfo: {
        model: truck.model,
        plateNumber: truck.plateNumber,
        source: truck.source,
        type: truck.type,
        year: truck.year,
        capacity: truck.capacity,
        assignedDriver: truck.assignedDriver ?? null,
        fuelPerMile: truck.fuelPerMile,
      },
      summary,
      netProfitHistory: { current: summary.netProfit, previous },
    };
  }

  /** Every truck of the company for a period (by load creation date), against the period of the same length before. */
  async allTrucks(query: PeriodQuery) {
    const companyId = this.tenant.companyId();
    const period = periodOf(query);
    const start = new Date(period.from);
    const end = new Date(period.to);
    const days = Math.ceil((end.getTime() - start.getTime()) / DAY);
    const populate = { driver: 'pricePerMile' };

    const [trucks, rates, currentLoads, previousLoads] = await Promise.all([
      this.trucks.listForSummary(companyId),
      this.rates(companyId, 0),
      this.loads.delivered(
        companyId,
        {},
        { field: 'createdAt', from: start, to: end },
        populate,
      ),
      this.loads.delivered(
        companyId,
        {},
        {
          field: 'createdAt',
          from: subDays(start, days),
          to: subDays(end, days),
        },
        populate,
      ),
    ]);
    if (!trucks.length)
      throw new NotFoundException('🛑 No trucks found in your company');

    const byTruck = (loads: Load[]) => {
      const map = new Map<string, CostedLoad[]>();
      for (const load of loads) {
        const key = String(load.truckId);
        map.set(key, [...(map.get(key) ?? []), costed(load)]);
      }
      return map;
    };
    const currentByTruck = byTruck(currentLoads);
    const previousByTruck = byTruck(previousLoads);

    const perTruck = trucks.map((truck) => {
      const truckRates: CostRates = {
        ...rates,
        fuelPerMile: truck.fuelPerMile || 0,
      };
      return {
        truck,
        current: truckFinancials(
          currentByTruck.get(String(truck._id)) ?? [],
          truckRates,
        ),
        previous: truckFinancials(
          previousByTruck.get(String(truck._id)) ?? [],
          truckRates,
        ),
      };
    });

    this.logger.log(
      `All-trucks summary: ${trucks.length} trucks in company ${companyId}`,
    );
    return {
      period,
      totalTrucks: trucks.length,
      truckCompany: trucks.filter((t) => t.source === 'company').length,
      truckOther: trucks.filter((t) => t.source === 'other').length,
      trucksSummary: perTruck.map(({ truck, current }) => ({
        _id: truck._id,
        truckId: truck.truckId,
        plateNumber: truck.plateNumber,
        source: truck.source,
        summary: formatFinancials(current),
      })),
      totalSummary: {
        totalTrucks: trucks.length,
        ...fleetTotals(
          perTruck.map((t) => t.current),
          perTruck.map((t) => t.previous),
        ),
      },
    };
  }

  /** Repair and insurance rates per mile from the company's own settings (0 when unset). */
  private async rates(
    companyId: string,
    fuelPerMile: number | null | undefined,
  ): Promise<CostRates> {
    const settings = await this.settings.findByKeys(companyId, [
      'repairPerMile',
      'insurancePerMile',
    ]);
    const value = (key: string) =>
      settings.find((s) => s.key === key)?.value || 0;
    return {
      fuelPerMile: fuelPerMile || 0,
      repairPerMile: value('repairPerMile'),
      insurancePerMile: value('insurancePerMile'),
    };
  }
}
