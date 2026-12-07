const toDateOnly = (input?: string | Date | null): string => {
  if (!input) return new Date().toISOString().slice(0, 10);
  if (input instanceof Date) return input.toISOString().slice(0, 10);
  return input.split('T')[0] ?? '';
};

const format = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The pay week, Friday to Thursday, containing the given day (dates only, no time zone shift). */
export function weekPeriod(input?: string | Date | null): {
  from: string;
  to: string;
} {
  const [year = Number.NaN, month = Number.NaN, day = Number.NaN] = toDateOnly(
    input,
  )
    .split('-')
    .map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0);
  const weekday = date.getDay();
  const lastFriday = new Date(date);
  const nextThursday = new Date(date);

  if (weekday === 5) {
    nextThursday.setDate(lastFriday.getDate() + 6);
  } else if (weekday === 4) {
    lastFriday.setDate(date.getDate() - 6);
  } else {
    lastFriday.setDate(date.getDate() - ((weekday + 2) % 7));
    nextThursday.setDate(lastFriday.getDate() + 6);
  }
  return { from: format(lastFriday), to: format(nextThursday) };
}

export const startOfDayUtc = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const endOfDayUtc = (day: string) => new Date(`${day}T23:59:59.999Z`);
