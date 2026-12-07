import { describe, expect, it } from 'vitest';
import {
  fleetTotals,
  formatFinancials,
  percentageChange,
  subDays,
  truckFinancials,
} from './summary.calculations.js';

describe('summary calculations (legacy arithmetic)', () => {
  const rates = {
    fuelPerMile: 0.5,
    repairPerMile: 0.1,
    insurancePerMile: 0.05,
  };
  const loads = [
    {
      distanceMiles: 100,
      totalPrice: 300,
      driverPricePerMile: 1,
      bonus: 20,
      detention: 10,
      deduction: 5,
    },
    { distanceMiles: 200, totalPrice: 500, driverPricePerMile: 1 },
  ];

  it('computes revenue, costs, driver pay and margins per truck', () => {
    const f = truckFinancials(loads, rates);
    // miles 300; fuel 150, repair 30, insurance 15; driver pay 100+20+10-5 + 200 = 325
    expect(f).toMatchObject({
      totalLoads: 2,
      totalMiles: 300,
      totalRevenue: 800,
      fuelCost: 150,
      totalDriverPay: 325,
    });
    expect(f.repairCost).toBeCloseTo(30);
    expect(f.insuranceCost).toBeCloseTo(15);
    expect(f.netProfit).toBeCloseTo(280);
    expect(formatFinancials(f)).toMatchObject({
      driverPay: 325,
      netProfit: 280,
      profitMargin: 35,
      currency: 'USD',
    });
  });

  it('answers zeros for a truck with no loads', () => {
    expect(formatFinancials(truckFinancials([], rates))).toMatchObject({
      totalLoads: 0,
      netProfit: 0,
      profitMargin: 0,
    });
  });

  it('percentage change is 0 without a previous value', () => {
    expect(percentageChange(150, 100)).toBe(50);
    expect(percentageChange(150, 0)).toBe(0);
  });

  it('fleet totals add the trucks and compare with the previous period', () => {
    const current = [truckFinancials(loads, rates), truckFinancials([], rates)];
    const previous = [truckFinancials([loads[1] ?? {}], rates)];
    const totals = fleetTotals(current, previous);
    expect(totals).toMatchObject({
      totalLoads: 2,
      totalMiles: 300,
      totalRevenue: 800,
      fuelCost: 150,
      fuelCostChange: 50,
    });
  });

  it('subDays moves by calendar days', () => {
    expect(subDays(new Date(2026, 2, 10, 12), 7).getDate()).toBe(3);
  });
});
