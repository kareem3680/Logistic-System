import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  endOfDayUtc,
  startOfDayUtc,
  weekPeriod,
} from '../../../common/utils/week-period.util.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { LoadsRepository } from '../../dispatch/loads/repository/loads.repository.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';

const round2 = (n: number) => Number(n.toFixed(2));
const sum = <T>(
  items: readonly T[],
  read: (item: T) => number | null | undefined,
) => items.reduce((total, item) => total + (read(item) || 0), 0);

/** The signed-in driver's pay for this pay week (Friday to Thursday), from the loads delivered in it. */
@Injectable()
export class PayCheckService {
  private readonly logger = new Logger(PayCheckService.name);

  constructor(
    private readonly drivers: DriversRepository,
    private readonly loads: LoadsRepository,
    private readonly tenant: TenantService,
  ) {}

  async current() {
    const companyId = this.tenant.companyId();
    const driver = await this.drivers.findByUser(
      this.tenant.user().id,
      companyId,
    );
    if (!driver)
      throw new NotFoundException('Driver not found for the logged-in user');

    const period = weekPeriod();
    const loads = await this.loads.delivered(
      companyId,
      { driverId: String(driver._id) },
      {
        field: 'deliveredAt',
        from: startOfDayUtc(period.from),
        to: endOfDayUtc(period.to),
      },
    );

    const milesFactor = driver.toggle ? 0.85 : 1;
    const pricePerMile = driver.pricePerMile || 0;
    const totalMiles = round2(sum(loads, (l) => l.distanceMiles) * milesFactor);
    const totalBonus = sum(loads, (l) => l.bonus);
    const totalDetention = sum(loads, (l) => l.detention);
    const totalDeduction = sum(loads, (l) => l.deduction);
    const baseEarnings = round2(totalMiles * pricePerMile);

    this.logger.log(
      `Pay check for driver ${String(driver._id)}: ${loads.length} loads`,
    );
    return {
      driverId: driver.driverId,
      assignedTruck: driver.assignedTruck,
      rate: `${driver.pricePerMile}$`,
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
        totalEarnings: round2(
          baseEarnings + totalBonus + totalDetention - totalDeduction,
        ),
      },
      loads: loads.map((l) => {
        const miles = round2((l.distanceMiles || 0) * milesFactor);
        return {
          origin: l.origin,
          destination: l.destination,
          totalMiles: miles,
          price: round2(miles * pricePerMile),
          bonus: l.bonus,
          detention: l.detention,
          deduction: l.deduction,
          reason: l.reason,
        };
      }),
    };
  }
}
