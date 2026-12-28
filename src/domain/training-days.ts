/**
 * A calendar day where the user is, as "2026-12-28": no moment and no time zone, so neither a clock change nor a journey moves it, and
 * two compare as text.
 */
export type Day = string;

/** The weekdays a Program is trained on and the time of day; a Program without them has an order only. */
export interface TrainingDays {
  /** Monday is 0. In the order of the week, each once, at least one. */
  weekdays: readonly number[];
  /** Minutes after midnight. */
  time: number;
}

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
/** The weekday a week begins with, for whoever counts it from Sunday. */
export const FIRST_WEEKDAYS = [0, 6] as const;
export type FirstWeekday = (typeof FIRST_WEEKDAYS)[number];
/** How many days into the week a weekday is. */
export const daysIntoWeek = (weekday: number, first: FirstWeekday): number => (weekday - first + 7) % 7;
/** The seven weekdays in the order of the week. */
export const weekdaysFrom = (first: FirstWeekday): number[] => WEEKDAYS.map((_, i) => (first + i) % 7);
/** What a week runs from and to, e.g. "Monday to Sunday". */
export const weekText = (first: FirstWeekday): string => `${WEEKDAYS[first]} to ${WEEKDAYS[(first + 6) % 7]}`;
export const DAY_MINUTES = 24 * 60;

const pad = (n: number, digits = 2) => String(n).padStart(digits, "0");
const textOf = (year: number, month: number, day: number): Day => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
const partsOf = (day: Day) => day.split("-").map(Number) as [number, number, number];

/** The calendar day `time` is on, where the phone is. */
export function dayOf(time: number): Day {
  const date = new Date(time);
  return textOf(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** Reckoned in UTC, where every day has 24 hours. */
const utcOf = (day: Day) => {
  const [year, month, date] = partsOf(day);
  return new Date(Date.UTC(year, month - 1, date));
};

export function addDays(day: Day, days: number): Day {
  const date = utcOf(day);
  date.setUTCDate(date.getUTCDate() + days);
  return textOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** How many days `day` is after `from`. */
export const daysBetween = (from: Day, day: Day): number => (utcOf(day).getTime() - utcOf(from).getTime()) / 86_400_000;

/** Monday is 0. */
export const weekdayOf = (day: Day): number => (utcOf(day).getUTCDay() + 6) % 7;

/** Whether this is a day of the calendar, written as one. */
export const isDay = (value: unknown): value is Day =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(utcOf(value).getTime()) && addDays(value, 0) === value;

/** Midnight at the start of `day`, where the phone is. */
export function startOf(day: Day): number {
  const [year, month, date] = partsOf(day);
  return new Date(year, month - 1, date).getTime();
}

/** The time of day as it is said, e.g. "18:00". */
export const clockText = (time: number): string => `${pad(Math.floor(time / 60))}:${pad(time % 60)}`;

export const isTrainingDays = ({ weekdays, time }: TrainingDays): boolean =>
  weekdays.length > 0 &&
  weekdays.every((day, i) => Number.isInteger(day) && day >= 0 && day < 7 && (i === 0 || day > weekdays[i - 1]!)) &&
  Number.isInteger(time) &&
  time >= 0 &&
  time < DAY_MINUTES;

/** The first day trained on, from `from` on. */
export function nextTrainingDay(weekdays: readonly number[], from: Day): Day {
  const ahead = weekdays.map((weekday) => (weekday - weekdayOf(from) + 7) % 7);
  return addDays(from, Math.min(...ahead));
}

/**
 * The day the Next Up is planned for, and the one it would be without its push-back.
 *
 * Today counts until midnight, also once the time of day has passed, and no longer once a Session was done today. A day that went by
 * without the workout is not held against anybody: it is planned for the next one. A push-back is for this one workout, and says
 * nothing any more once its day has gone by.
 */
export function plannedDay(
  weekdays: readonly number[],
  { today, trainedToday, pushedBackTo }: { today: Day; trainedToday: boolean; pushedBackTo: Day | null },
): { day: Day; usualDay: Day } {
  const from = trainedToday ? addDays(today, 1) : today;
  const usualDay = nextTrainingDay(weekdays, from);
  return { day: pushedBackTo !== null && pushedBackTo >= from ? pushedBackTo : usualDay, usualDay };
}

/**
 * The days planned from the Next Up's `day` up to `until`: that one, then the usual ones after it. A push-back onto a Training Day or past
 * it takes its place, so that no day holds two workouts.
 */
export function plannedDays(weekdays: readonly number[], day: Day, until: Day): Day[] {
  const days: Day[] = [];
  for (let next = day; next <= until; next = nextTrainingDay(weekdays, addDays(next, 1))) days.push(next);
  return days;
}

/** The days a workout planned for `day` can be pushed back to with one press: one day, two days, and the next of the Training Days. */
export const pushBackDays = (weekdays: readonly number[], day: Day): Day[] =>
  [...new Set([addDays(day, 1), addDays(day, 2), nextTrainingDay(weekdays, addDays(day, 1))])].sort();

/** How long before a Planned Day's time its Reminder comes, in minutes; null for none. */
const REMINDER_MINUTES = { off: null, "at-time": 0, "30m": 30, "1h": 60, "2h": 120, "3h": 180 } as const;

export type Reminder = keyof typeof REMINDER_MINUTES;
export const REMINDERS = Object.keys(REMINDER_MINUTES) as Reminder[];
export const DEFAULT_REMINDER: Reminder = "1h";
export const isReminder = (value: unknown): value is Reminder => REMINDERS.some((reminder) => reminder === value);
export const reminderMinutes = (reminder: Reminder): number | null => REMINDER_MINUTES[reminder];
