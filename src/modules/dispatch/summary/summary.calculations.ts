/** The legacy summary arithmetic (`summaryService.js`), unchanged, as pure functions. */

export interface CostedLoad {
  distanceMiles?: number | null;
  totalPrice?: number | null;
  bonus?: number | null;
  detention?: number | null;
  deduction?: number | null;
  driverPricePerMile?: number | null;
}

export interface CostRates {
  fuelPerMile: number;
  repairPerMile: number;
  insurancePerMile: number;
}

export interface Financials {
  totalLoads: number;
  totalMiles: number;
  totalRevenue: number;
  fuelCost: number;
  repairCost: number;
  insuranceCost: number;
  totalDriverPay: number;
  totalExpenses: number;
  netProfit: number;
  avgRevenuePerMile: number;
  avgExpensePerMile: number;
  avgProfitPerMile: number;
  profitMargin: number;
}

const sum = <T>(items: readonly T[], value: (item: T) => number) =>
  items.reduce((total, item) => total + value(item), 0);
const round2 = (n: number) => Number(n.toFixed(2));

export function truckFinancials(
  loads: readonly CostedLoad[],
  rates: CostRates,
): Financials {
  const totalMiles = sum(loads, (l) => l.distanceMiles || 0);
  const totalRevenue = sum(loads, (l) => l.totalPrice || 0);
  const fuelCost = totalMiles * rates.fuelPerMile;
  const repairCost = totalMiles * rates.repairPerMile;
  const insuranceCost = totalMiles * rates.insurancePerMile;
  const totalDriverPay = sum(
    loads,
    (l) =>
      (l.driverPricePerMile || 0) * (l.distanceMiles || 0) +
      (l.bonus || 0) +
      (l.detention || 0) -
      (l.deduction || 0),
  );
  const totalExpenses = fuelCost + repairCost + insuranceCost + totalDriverPay;
  const netProfit = totalRevenue - totalExpenses;
  const avgRevenuePerMile = totalMiles ? totalRevenue / totalMiles : 0;
  const avgExpensePerMile = totalMiles ? totalExpenses / totalMiles : 0;
  return {
    totalLoads: loads.length,
    totalMiles,
    totalRevenue,
    fuelCost,
    repairCost,
    insuranceCost,
    totalDriverPay,
    totalExpenses,
    netProfit,
    avgRevenuePerMile,
    avgExpensePerMile,
    avgProfitPerMile: avgRevenuePerMile - avgExpensePerMile,
    profitMargin: totalRevenue ? (netProfit / totalRevenue) * 100 : 0,
  };
}

export function formatFinancials(f: Financials) {
  return {
    totalLoads: f.totalLoads,
    totalMiles: f.totalMiles,
    totalRevenue: round2(f.totalRevenue),
    fuelCost: round2(f.fuelCost),
    repairCost: round2(f.repairCost),
    insuranceCost: round2(f.insuranceCost),
    driverPay: round2(f.totalDriverPay),
    totalExpenses: round2(f.totalExpenses),
    netProfit: round2(f.netProfit),
    avgRevenuePerMile: round2(f.avgRevenuePerMile),
    avgExpensePerMile: round2(f.avgExpensePerMile),
    avgProfitPerMile: round2(f.avgProfitPerMile),
    profitMargin: Math.round(f.profitMargin),
    currency: 'USD',
  };
}

export const percentageChange = (current: number, previous: number) =>
  previous ? Math.round(((current - previous) / previous) * 100) : 0;

/** Totals over several trucks' financials, with the change from the previous period (the all-trucks summary). */
export function fleetTotals(
  current: readonly Financials[],
  previous: readonly Financials[],
) {
  const add = (list: readonly Financials[]) => ({
    loads: sum(list, (f) => f.totalLoads),
    miles: sum(list, (f) => f.totalMiles),
    revenue: sum(list, (f) => f.totalRevenue),
    fuel: sum(list, (f) => f.fuelCost),
    repair: sum(list, (f) => f.repairCost),
    insurance: sum(list, (f) => f.insuranceCost),
    driverPay: sum(list, (f) => f.totalDriverPay),
  });
  const ratios = (t: ReturnType<typeof add>) => {
    const expenses = t.fuel + t.repair + t.insurance + t.driverPay;
    const revenuePerMile = t.miles ? t.revenue / t.miles : 0;
    const expensePerMile = t.miles ? expenses / t.miles : 0;
    return {
      expenses,
      netProfit: t.revenue - expenses,
      revenuePerMile,
      expensePerMile,
      profitPerMile: revenuePerMile - expensePerMile,
      margin: t.revenue ? ((t.revenue - expenses) / t.revenue) * 100 : 0,
    };
  };
  const now = add(current);
  const before = add(previous);
  const r = ratios(now);
  const p = ratios(before);
  return {
    totalLoads: now.loads,
    totalMiles: now.miles,
    totalRevenue: round2(now.revenue),
    fuelCost: round2(now.fuel),
    repairCost: round2(now.repair),
    insuranceCost: round2(now.insurance),
    driverPay: round2(now.driverPay),
    totalExpenses: round2(r.expenses),
    netProfit: round2(r.netProfit),
    avgRevenuePerMile: round2(r.revenuePerMile),
    avgExpensePerMile: round2(r.expensePerMile),
    avgProfitPerMile: round2(r.profitPerMile),
    profitMargin: Math.round(r.margin),
    fuelCostChange: percentageChange(now.fuel, before.fuel),
    repairCostChange: percentageChange(now.repair, before.repair),
    insuranceCostChange: percentageChange(now.insurance, before.insurance),
    driverPayChange: percentageChange(now.driverPay, before.driverPay),
    avgRevenuePerMileChange: percentageChange(
      r.revenuePerMile,
      p.revenuePerMile,
    ),
    avgExpensePerMileChange: percentageChange(
      r.expensePerMile,
      p.expensePerMile,
    ),
    avgProfitPerMileChange: percentageChange(r.profitPerMile, p.profitPerMile),
    profitMarginChange: percentageChange(r.margin, p.margin),
    currency: 'USD',
  };
}

/** `date-fns` `subDays`, which the legacy code used: calendar days in local time. */
export function subDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() - days);
  return result;
}
