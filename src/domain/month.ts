import { daysIntoWeek, type FirstWeekday } from "./training-days";

/** A month of the calendar; `month` is 1 for January. */
export interface Month {
  year: number;
  month: number;
}

export function addMonths({ year, month }: Month, by: number): Month {
  const at = year * 12 + month - 1 + by;
  return { year: Math.floor(at / 12), month: (at % 12) + 1 };
}

/** The month of a date written year-month-day. */
export function monthOf(date: string): Month {
  const [year, month] = date.split("-").map(Number);
  return { year: year!, month: month! };
}

/** The dates of a month, year-month-day, in weeks of seven from `firstWeekday`; null for a day of the month before or after it. */
export function weeksOf({ year, month }: Month, firstWeekday: FirstWeekday): (string | null)[][] {
  const two = (n: number) => String(n).padStart(2, "0");
  // Day 0 of the next month is the last of this one. In UTC, where every day has 24 hours.
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const before = daysIntoWeek((new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7, firstWeekday);
  return Array.from({ length: Math.ceil((before + days) / 7) }, (_week, week) =>
    Array.from({ length: 7 }, (_day, weekday) => {
      const day = week * 7 + weekday - before + 1;
      return day < 1 || day > days ? null : `${year}-${two(month)}-${two(day)}`;
    }),
  );
}
